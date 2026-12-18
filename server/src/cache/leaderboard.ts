import { DatabaseClient } from '../db/client.js';
import { CacheClient } from './redis.js';
import { computeChallengePoints, encodeLeaderboardScore, ScoringMode } from '../lib/scoring.js';

export interface LeaderboardEntry {
  rank: number;
  teamId: string;
  teamName: string;
  suitColor: string;
  isSolo: boolean;
  score: number;
  solveCount: number;
  firstBloodCount: number;
  memberCount: number;
  lastSolveAt: string | null;
}

export interface SolveActivityItem {
  solveId: string;
  teamId: string;
  teamName: string;
  suitColor: string;
  solverUsername: string;
  challengeId: string;
  challengeTitle: string;
  category: string;
  points: number;
  isFirstBlood: boolean;
  createdAt: string;
}

export interface TeamHistorySeries {
  teamId: string;
  teamName: string;
  suitColor: string;
  points: Array<{
    timestamp: string;
    score: number;
    rank: number;
    challengeTitle: string;
  }>;
}

export interface ScoreboardPayload {
  eventId: string;
  scoringMode: ScoringMode;
  standings: LeaderboardEntry[];
  recentActivity: SolveActivityItem[];
  history: TeamHistorySeries[];
  updatedAt: string;
  cacheSource: 'redis-hit' | 'redis-hydrated';
}

const zsetKey = (eventId: string) => `leaderboard:z:${eventId}`;
const teamsHashKey = (eventId: string) => `leaderboard:teams:${eventId}`;
const activityKey = (eventId: string) => `leaderboard:activity:${eventId}`;
const snapshotKey = (eventId: string) => `leaderboard:snapshot:${eventId}`;

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return new Date(String(val)).toISOString();
}

export async function invalidateEventLeaderboard(cache: CacheClient, eventId: string): Promise<void> {
  await cache.del(
    zsetKey(eventId),
    teamsHashKey(eventId),
    activityKey(eventId),
    snapshotKey(eventId),
  );
}

/**
 * Recomputes standings, activity feed, and progression history from PostgreSQL,
 * persists ranked entries into Redis Sorted Sets + Hashes, and returns the payload.
 */
export async function rebuildEventLeaderboard(
  db: DatabaseClient,
  cache: CacheClient,
  eventId: string,
): Promise<ScoreboardPayload> {
  const eventRes = await db.query<{
    id: string;
    scoring_mode: ScoringMode;
    start_time: unknown;
  }>('SELECT id, scoring_mode, start_time FROM events WHERE id = $1', [eventId]);

  const eventRow = eventRes.rows[0];
  if (!eventRow) {
    throw new Error(`Event not found while rebuilding leaderboard: ${eventId}`);
  }

  const scoringMode: ScoringMode = eventRow.scoring_mode;
  const eventStartIso = toIso(eventRow.start_time);

  // Fetch challenges + solve counts
  const chalRes = await db.query<{
    id: string;
    title: string;
    category: string;
    base_points: number;
    min_points: number;
    decay: number;
    solve_count: number;
  }>(
    `SELECT c.id, c.title, c.category, c.base_points, c.min_points, c.decay,
            COUNT(s.id)::int AS solve_count
     FROM challenges c
     LEFT JOIN solves s ON s.challenge_id = c.id
     WHERE c.event_id = $1
     GROUP BY c.id`,
    [eventId],
  );

  const challengePointsMap = new Map<string, { points: number; title: string; category: string }>();
  for (const ch of chalRes.rows) {
    const pts = computeChallengePoints({
      scoringMode,
      basePoints: ch.base_points,
      minPoints: ch.min_points,
      decay: ch.decay,
      solveCount: ch.solve_count,
    });
    challengePointsMap.set(ch.id, { points: pts, title: ch.title, category: ch.category });
  }

  // Fetch all teams in event + member count
  const teamsRes = await db.query<{
    id: string;
    name: string;
    suit_color: string;
    is_solo: boolean;
    member_count: number;
  }>(
    `SELECT t.id, t.name, t.suit_color, t.is_solo, COUNT(tm.id)::int AS member_count
     FROM teams t
     LEFT JOIN team_members tm ON tm.team_id = t.id
     WHERE t.event_id = $1
     GROUP BY t.id
     ORDER BY t.created_at ASC`,
    [eventId],
  );

  // Fetch all solves ordered chronologically for accurate tie-breaking + history timeline
  const solvesRes = await db.query<{
    id: string;
    team_id: string;
    user_id: string;
    username: string;
    challenge_id: string;
    is_first_blood: boolean;
    created_at: unknown;
  }>(
    `SELECT s.id, s.team_id, s.user_id, u.username, s.challenge_id, s.is_first_blood, s.created_at
     FROM solves s
     JOIN users u ON u.id = s.user_id
     WHERE s.event_id = $1
     ORDER BY s.created_at ASC`,
    [eventId],
  );

  const teamStats = new Map<
    string,
    {
      teamId: string;
      teamName: string;
      suitColor: string;
      isSolo: boolean;
      score: number;
      solveCount: number;
      firstBloodCount: number;
      memberCount: number;
      lastSolveAt: string | null;
      lastSolveMs: number;
    }
  >();

  for (const t of teamsRes.rows) {
    teamStats.set(t.id, {
      teamId: t.id,
      teamName: t.name,
      suitColor: t.suit_color,
      isSolo: t.is_solo,
      score: 0,
      solveCount: 0,
      firstBloodCount: 0,
      memberCount: t.member_count,
      lastSolveAt: null,
      lastSolveMs: 0,
    });
  }

  const activityItems: SolveActivityItem[] = [];
  // Track cumulative score per team across chronological solve events for the animated chart
  const runningScoreByTeam = new Map<string, number>();
  const runningLastMsByTeam = new Map<string, number>();
  const historyEventsByTeam = new Map<
    string,
    Array<{ timestamp: string; score: number; rank: number; challengeTitle: string }>
  >();

  for (const t of teamsRes.rows) {
    runningScoreByTeam.set(t.id, 0);
    runningLastMsByTeam.set(t.id, 0);
    historyEventsByTeam.set(t.id, []);
  }

  for (const solve of solvesRes.rows) {
    const chInfo = challengePointsMap.get(solve.challenge_id);
    const stat = teamStats.get(solve.team_id);
    if (!chInfo || !stat) continue;

    const createdAtIso = toIso(solve.created_at);
    const createdAtMs = new Date(createdAtIso).getTime();

    stat.score += chInfo.points;
    stat.solveCount += 1;
    if (solve.is_first_blood) stat.firstBloodCount += 1;
    stat.lastSolveAt = createdAtIso;
    stat.lastSolveMs = createdAtMs;

    runningScoreByTeam.set(solve.team_id, stat.score);
    runningLastMsByTeam.set(solve.team_id, createdAtMs);

    // Compute rank snapshot at this solve timestamp
    const rankedIds = [...teamStats.values()]
      .filter((item) => (runningScoreByTeam.get(item.teamId) ?? 0) > 0)
      .sort((a, b) => {
        const sa = runningScoreByTeam.get(a.teamId) ?? 0;
        const sb = runningScoreByTeam.get(b.teamId) ?? 0;
        if (sb !== sa) return sb - sa;
        const ta = runningLastMsByTeam.get(a.teamId) ?? 0;
        const tb = runningLastMsByTeam.get(b.teamId) ?? 0;
        return ta - tb;
      })
      .map((item) => item.teamId);

    const rankAtPoint = rankedIds.indexOf(solve.team_id) + 1;
    const teamHistory = historyEventsByTeam.get(solve.team_id);
    if (teamHistory) {
      if (teamHistory.length === 0) {
        teamHistory.push({
          timestamp: eventStartIso,
          score: 0,
          rank: rankedIds.length + 1,
          challengeTitle: 'Mission Launch',
        });
      }
      teamHistory.push({
        timestamp: createdAtIso,
        score: stat.score,
        rank: rankAtPoint > 0 ? rankAtPoint : 1,
        challengeTitle: chInfo.title,
      });
    }

    activityItems.push({
      solveId: solve.id,
      teamId: solve.team_id,
      teamName: stat.teamName,
      suitColor: stat.suitColor,
      solverUsername: solve.username,
      challengeId: solve.challenge_id,
      challengeTitle: chInfo.title,
      category: chInfo.category,
      points: chInfo.points,
      isFirstBlood: solve.is_first_blood,
      createdAt: createdAtIso,
    });
  }

  // Reset Redis keys cleanly and write fresh Sorted Set + metadata hashes
  await invalidateEventLeaderboard(cache, eventId);

  for (const stat of teamStats.values()) {
    const composite = encodeLeaderboardScore(stat.score, stat.lastSolveMs);
    await cache.zadd(zsetKey(eventId), composite, stat.teamId);
    await cache.hset(teamsHashKey(eventId), stat.teamId, JSON.stringify(stat));
  }

  // Push recent activity newest-first
  const recentDesc = [...activityItems].reverse().slice(0, 30);
  for (let i = recentDesc.length - 1; i >= 0; i--) {
    const item = recentDesc[i];
    if (item) {
      await cache.lpushTrim(activityKey(eventId), JSON.stringify(item), 30);
    }
  }

  // Read sorted standings back directly from Redis Sorted Set
  const rankedMembers = await cache.zrevrangeWithScores(zsetKey(eventId), 0, -1);
  const standings: LeaderboardEntry[] = rankedMembers.map((entry, idx) => {
    const stat = teamStats.get(entry.member)!;
    return {
      rank: idx + 1,
      teamId: stat.teamId,
      teamName: stat.teamName,
      suitColor: stat.suitColor,
      isSolo: stat.isSolo,
      score: stat.score,
      solveCount: stat.solveCount,
      firstBloodCount: stat.firstBloodCount,
      memberCount: stat.memberCount,
      lastSolveAt: stat.lastSolveAt,
    };
  });

  // Top 6 teams with >0 points for progression chart
  const topTeamIds = standings
    .filter((s) => s.score > 0)
    .slice(0, 6)
    .map((s) => s.teamId);

  const history: TeamHistorySeries[] = topTeamIds.map((teamId) => {
    const stat = teamStats.get(teamId)!;
    return {
      teamId,
      teamName: stat.teamName,
      suitColor: stat.suitColor,
      points: historyEventsByTeam.get(teamId) ?? [],
    };
  });

  const updatedAt = new Date().toISOString();
  await cache.set(
    snapshotKey(eventId),
    JSON.stringify({
      scoringMode,
      history,
      updatedAt,
    }),
    300,
  );

  return {
    eventId,
    scoringMode,
    standings,
    recentActivity: recentDesc,
    history,
    updatedAt,
    cacheSource: 'redis-hydrated',
  };
}

/**
 * Reads leaderboard from Redis Sorted Set (`ZREVRANGE`), falling back to one-time
 * PostgreSQL hydration only if Redis has no cached leaderboard for this event.
 */
export async function getEventScoreboard(
  db: DatabaseClient,
  cache: CacheClient,
  eventId: string,
): Promise<ScoreboardPayload> {
  const [rankedMembers, rawSnapshot] = await Promise.all([
    cache.zrevrangeWithScores(zsetKey(eventId), 0, -1),
    cache.get(snapshotKey(eventId)),
  ]);

  if (rankedMembers.length === 0 || !rawSnapshot) {
    return rebuildEventLeaderboard(db, cache, eventId);
  }

  const [teamsHash, rawActivity] = await Promise.all([
    cache.hgetall(teamsHashKey(eventId)),
    cache.lrange(activityKey(eventId), 0, 29),
  ]);

  const snapshot = JSON.parse(rawSnapshot) as {
    scoringMode: ScoringMode;
    history: TeamHistorySeries[];
    updatedAt: string;
  };

  const standings: LeaderboardEntry[] = [];
  for (let i = 0; i < rankedMembers.length; i++) {
    const item = rankedMembers[i];
    if (!item) continue;
    const metaRaw = teamsHash[item.member];
    if (!metaRaw) {
      return rebuildEventLeaderboard(db, cache, eventId);
    }
    const meta = JSON.parse(metaRaw) as Omit<LeaderboardEntry, 'rank'>;
    standings.push({
      rank: i + 1,
      teamId: meta.teamId,
      teamName: meta.teamName,
      suitColor: meta.suitColor,
      isSolo: meta.isSolo,
      score: meta.score,
      solveCount: meta.solveCount,
      firstBloodCount: meta.firstBloodCount,
      memberCount: meta.memberCount,
      lastSolveAt: meta.lastSolveAt,
    });
  }

  const recentActivity = rawActivity.map((line) => JSON.parse(line) as SolveActivityItem);

  return {
    eventId,
    scoringMode: snapshot.scoringMode,
    standings,
    recentActivity,
    history: snapshot.history,
    updatedAt: snapshot.updatedAt,
    cacheSource: 'redis-hit',
  };
}
