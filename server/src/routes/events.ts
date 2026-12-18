import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { Server as SocketIOServer } from 'socket.io';
import { DatabaseClient } from '../db/client.js';
import { CacheClient } from '../cache/redis.js';
import {
  AuthenticatedRequest,
  optionalAuth,
  requireAuth,
} from '../lib/auth.js';
import { SUIT_COLORS } from './auth.js';
import { verifyChallengeFlag } from '../lib/flags.js';
import { computeChallengePoints } from '../lib/scoring.js';
import { resolveSafeAttachmentPath, sanitizeDisplayFilename } from '../lib/uploads.js';
import {
  AttachmentRow,
  EventRow,
  getEventLifecycleStatus,
  SafeChallengeRow,
  toIsoString,
  toParticipantChallengeDto,
  toPublicEventDto,
} from '../lib/dto.js';
import { getEventScoreboard, rebuildEventLeaderboard } from '../cache/leaderboard.js';
import { checkFlagSubmissionRateLimit } from '../cache/rateLimiter.js';
import { emitScoreboardUpdate } from '../sockets/index.js';

const createTeamSchema = z.object({
  name: z.string().trim().min(2, 'Crew name must be at least 2 characters').max(36),
  suitColor: z.enum(SUIT_COLORS).default('red'),
});

const joinTeamSchema = z.object({
  inviteCode: z.string().trim().min(3, 'Invite code required').max(24),
});

const submitFlagSchema = z.object({
  flag: z.string().trim().min(1, 'Flag cannot be empty').max(300),
});

function paramStr(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function generateInviteCode(): string {
  return `CREW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function getUserTeamForEvent(db: DatabaseClient, eventId: string, userId: string) {
  const teamRes = await db.query<{
    id: string;
    name: string;
    invite_code: string;
    suit_color: string;
    is_solo: boolean;
    captain_user_id: string | null;
    created_at: unknown;
  }>(
    `SELECT t.id, t.name, t.invite_code, t.suit_color, t.is_solo, t.captain_user_id, t.created_at
     FROM teams t
     JOIN team_members tm ON tm.team_id = t.id
     WHERE tm.event_id = $1 AND tm.user_id = $2`,
    [eventId, userId],
  );
  const team = teamRes.rows[0];
  if (!team) return null;

  const [membersRes, solvesRes] = await Promise.all([
    db.query<{
      user_id: string;
      username: string;
      suit_color: string;
      joined_at: unknown;
    }>(
      `SELECT u.id AS user_id, u.username, u.suit_color, tm.joined_at
       FROM team_members tm
       JOIN users u ON u.id = tm.user_id
       WHERE tm.team_id = $1
       ORDER BY tm.joined_at ASC`,
      [team.id],
    ),
    db.query<{
      challenge_id: string;
      challenge_title: string;
      category: string;
      user_id: string;
      username: string;
      is_first_blood: boolean;
      created_at: unknown;
    }>(
      `SELECT s.challenge_id, c.title AS challenge_title, c.category,
              s.user_id, u.username, s.is_first_blood, s.created_at
       FROM solves s
       JOIN challenges c ON c.id = s.challenge_id
       JOIN users u ON u.id = s.user_id
       WHERE s.team_id = $1
       ORDER BY s.created_at DESC`,
      [team.id],
    ),
  ]);

  return {
    id: team.id,
    name: team.name,
    inviteCode: team.invite_code,
    suitColor: team.suit_color,
    isSolo: team.is_solo,
    captainUserId: team.captain_user_id,
    members: membersRes.rows.map((m) => ({
      userId: m.user_id,
      username: m.username,
      suitColor: m.suit_color,
      joinedAt: toIsoString(m.joined_at),
    })),
    solves: solvesRes.rows.map((s) => ({
      challengeId: s.challenge_id,
      challengeTitle: s.challenge_title,
      category: s.category,
      solvedByUserId: s.user_id,
      solvedByUsername: s.username,
      isFirstBlood: s.is_first_blood,
      solvedAt: toIsoString(s.created_at),
    })),
  };
}

export function createEventsRouter(
  db: DatabaseClient,
  cache: CacheClient,
  getIo: () => SocketIOServer | null,
): Router {
  const router = Router();

  router.get('/', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventsRes = await db.query<
        EventRow & { team_count: number; solve_count: number }
      >(
        `SELECT e.*,
                (SELECT COUNT(*)::int FROM teams t WHERE t.event_id = e.id) AS team_count,
                (SELECT COUNT(*)::int FROM solves s WHERE s.event_id = e.id) AS solve_count
         FROM events e
         WHERE e.is_published = TRUE
         ORDER BY e.start_time DESC`,
      );

      res.json({
        events: eventsRes.rows.map((row) => ({
          ...toPublicEventDto(row),
          teamCount: row.team_count,
          solveCount: row.solve_count,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:eventId', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || (!evt.is_published && req.user?.role !== 'admin')) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const myTeam = req.user ? await getUserTeamForEvent(db, eventId!, req.user.sub) : null;
      res.json({
        event: toPublicEventDto(evt),
        myTeam,
      });
    } catch (err) {
      next(err);
    }
  });

  // Scoreboard served directly from Redis Sorted Set cache
  router.get('/:eventId/scoreboard', optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || (!evt.is_published && req.user?.role !== 'admin')) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const scoreboard = await getEventScoreboard(db, cache, eventId!);
      res.json({
        event: toPublicEventDto(evt),
        scoreboard,
      });
    } catch (err) {
      next(err);
    }
  });

  // Team management
  router.get('/:eventId/teams/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || (!evt.is_published && req.user?.role !== 'admin')) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const myTeam = await getUserTeamForEvent(db, eventId!, req.user!.sub);
      res.json({ team: myTeam });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:eventId/teams', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || !evt.is_published) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const status = getEventLifecycleStatus(evt.is_published, evt.start_time, evt.end_time);
      if (status === 'ENDED') {
        res.status(403).json({ error: 'Event has ended; team rosters are locked', code: 'EVENT_ENDED' });
        return;
      }

      const parsed = createTeamSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid team fields',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const userId = req.user!.sub;
      const existingMembership = await db.query<{ id: string }>(
        'SELECT id FROM team_members WHERE event_id = $1 AND user_id = $2',
        [eventId, userId],
      );
      if (existingMembership.rows.length > 0) {
        res.status(409).json({
          error: 'You are already assigned to a crew in this mission',
          code: 'ALREADY_ON_TEAM',
        });
        return;
      }

      const nameTaken = await db.query<{ id: string }>(
        'SELECT id FROM teams WHERE event_id = $1 AND LOWER(name) = $2',
        [eventId, parsed.data.name.toLowerCase()],
      );
      if (nameTaken.rows.length > 0) {
        res.status(409).json({ error: 'A crew with that name already exists in this event', code: 'TEAM_NAME_TAKEN' });
        return;
      }

      const teamId = crypto.randomUUID();
      const inviteCode = generateInviteCode();

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO teams (id, event_id, name, invite_code, suit_color, is_solo, captain_user_id)
           VALUES ($1, $2, $3, $4, $5, FALSE, $6)`,
          [teamId, eventId, parsed.data.name, inviteCode, parsed.data.suitColor, userId],
        );
        await tx.query(
          `INSERT INTO team_members (id, event_id, team_id, user_id)
           VALUES ($1, $2, $3, $4)`,
          [crypto.randomUUID(), eventId, teamId, userId],
        );
      });

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      const team = await getUserTeamForEvent(db, eventId!, userId);
      res.status(201).json({ team });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:eventId/teams/solo', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || !evt.is_published) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const status = getEventLifecycleStatus(evt.is_published, evt.start_time, evt.end_time);
      if (status === 'ENDED') {
        res.status(403).json({ error: 'Event has ended; roster registration is closed', code: 'EVENT_ENDED' });
        return;
      }

      const userId = req.user!.sub;
      const existingMembership = await db.query<{ id: string }>(
        'SELECT id FROM team_members WHERE event_id = $1 AND user_id = $2',
        [eventId, userId],
      );
      if (existingMembership.rows.length > 0) {
        const team = await getUserTeamForEvent(db, eventId!, userId);
        res.json({ team });
        return;
      }

      let soloName = `${req.user!.username} (Solo)`;
      const nameCheck = await db.query<{ id: string }>(
        'SELECT id FROM teams WHERE event_id = $1 AND LOWER(name) = $2',
        [eventId, soloName.toLowerCase()],
      );
      if (nameCheck.rows.length > 0) {
        soloName = `${req.user!.username}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const teamId = crypto.randomUUID();
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO teams (id, event_id, name, invite_code, suit_color, is_solo, captain_user_id)
           VALUES ($1, $2, $3, $4, $5, TRUE, $6)`,
          [teamId, eventId, soloName, generateInviteCode(), req.user!.suitColor, userId],
        );
        await tx.query(
          `INSERT INTO team_members (id, event_id, team_id, user_id)
           VALUES ($1, $2, $3, $4)`,
          [crypto.randomUUID(), eventId, teamId, userId],
        );
      });

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      const team = await getUserTeamForEvent(db, eventId!, userId);
      res.status(201).json({ team });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:eventId/teams/join', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || !evt.is_published) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const status = getEventLifecycleStatus(evt.is_published, evt.start_time, evt.end_time);
      if (status === 'ENDED') {
        res.status(403).json({ error: 'Event has ended; roster changes are locked', code: 'EVENT_ENDED' });
        return;
      }

      const parsed = joinTeamSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invite code required',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const userId = req.user!.sub;
      const existingMembership = await db.query<{ id: string }>(
        'SELECT id FROM team_members WHERE event_id = $1 AND user_id = $2',
        [eventId, userId],
      );
      if (existingMembership.rows.length > 0) {
        res.status(409).json({
          error: 'Leave your current crew before joining another',
          code: 'ALREADY_ON_TEAM',
        });
        return;
      }

      const teamRes = await db.query<{
        id: string;
        is_solo: boolean;
        member_count: number;
      }>(
        `SELECT t.id, t.is_solo, COUNT(tm.id)::int AS member_count
         FROM teams t
         LEFT JOIN team_members tm ON tm.team_id = t.id
         WHERE t.event_id = $1 AND UPPER(t.invite_code) = $2
         GROUP BY t.id`,
        [eventId, parsed.data.inviteCode.toUpperCase()],
      );

      const targetTeam = teamRes.rows[0];
      if (!targetTeam) {
        res.status(404).json({ error: 'Invalid crew invite code for this event', code: 'INVALID_INVITE' });
        return;
      }
      if (targetTeam.is_solo) {
        res.status(403).json({ error: 'Solo crews do not accept additional members', code: 'SOLO_TEAM_LOCKED' });
        return;
      }
      if (targetTeam.member_count >= evt.max_team_size) {
        res.status(409).json({
          error: `Crew is at capacity (${evt.max_team_size} operatives max)`,
          code: 'TEAM_FULL',
        });
        return;
      }

      await db.query(
        'INSERT INTO team_members (id, event_id, team_id, user_id) VALUES ($1, $2, $3, $4)',
        [crypto.randomUUID(), eventId, targetTeam.id, userId],
      );

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      const team = await getUserTeamForEvent(db, eventId!, userId);
      res.json({ team });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:eventId/teams/leave', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const userId = req.user!.sub;

      const myTeam = await getUserTeamForEvent(db, eventId!, userId);
      if (!myTeam) {
        res.status(404).json({ error: 'You are not in a crew for this event', code: 'NO_TEAM' });
        return;
      }

      const personalSolves = await db.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM solves WHERE event_id = $1 AND user_id = $2',
        [eventId, userId],
      );
      if ((personalSolves.rows[0]?.count ?? 0) > 0) {
        res.status(403).json({
          error: 'Operatives who already captured flags cannot switch crews mid-mission',
          code: 'SOLVER_LOCKED_TO_TEAM',
        });
        return;
      }

      await db.withTransaction(async (tx) => {
        await tx.query('DELETE FROM team_members WHERE event_id = $1 AND user_id = $2', [
          eventId,
          userId,
        ]);
        const rem = await tx.query<{ count: number }>(
          'SELECT COUNT(*)::int AS count FROM team_members WHERE team_id = $1',
          [myTeam.id],
        );
        if ((rem.rows[0]?.count ?? 0) === 0 && myTeam.solves.length === 0) {
          await tx.query('DELETE FROM teams WHERE id = $1', [myTeam.id]);
        }
      });

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      res.json({ left: true });
    } catch (err) {
      next(err);
    }
  });

  // Participant challenge list (server-enforced timing & safe DTO)
  router.get('/:eventId/challenges', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const eventId = paramStr(req.params.eventId);
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt || (!evt.is_published && req.user!.role !== 'admin')) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const status = getEventLifecycleStatus(evt.is_published, evt.start_time, evt.end_time);
      if (status === 'UPCOMING' && req.user!.role !== 'admin') {
        res.status(403).json({
          error: 'Mission tasks are sealed until the event launch time',
          code: 'EVENT_NOT_STARTED',
          startsAt: toIsoString(evt.start_time),
        });
        return;
      }

      const myTeam = await getUserTeamForEvent(db, eventId!, req.user!.sub);

      // Explicit safe column projection: NEVER selects flag_hash, flag_salt, or dynamic_prefix
      const chalRes = await db.query<SafeChallengeRow>(
        `SELECT c.id, c.event_id, c.title, c.description, c.category, c.difficulty,
                c.base_points, c.min_points, c.decay, c.flag_mode, c.is_active,
                c.created_at, c.updated_at,
                COUNT(s.id)::int AS solve_count
         FROM challenges c
         LEFT JOIN solves s ON s.challenge_id = c.id
         WHERE c.event_id = $1 AND c.is_active = TRUE
         GROUP BY c.id
         ORDER BY c.category ASC, c.base_points ASC, c.created_at ASC`,
        [eventId],
      );

      const attRes = await db.query<AttachmentRow>(
        `SELECT ca.id, ca.challenge_id, ca.original_name, ca.mime_type, ca.size_bytes, ca.sha256, ca.created_at
         FROM challenge_attachments ca
         JOIN challenges c ON c.id = ca.challenge_id
         WHERE c.event_id = $1 AND c.is_active = TRUE
         ORDER BY ca.created_at ASC`,
        [eventId],
      );

      const attMap = new Map<string, AttachmentRow[]>();
      for (const att of attRes.rows) {
        const list = attMap.get(att.challenge_id) ?? [];
        list.push(att);
        attMap.set(att.challenge_id, list);
      }

      const teamSolveMap = new Map<
        string,
        { userId: string; username: string; createdAt: unknown }
      >();
      if (myTeam) {
        for (const s of myTeam.solves) {
          teamSolveMap.set(s.challengeId, {
            userId: s.solvedByUserId,
            username: s.solvedByUsername,
            createdAt: s.solvedAt,
          });
        }
      }

      res.json({
        event: toPublicEventDto(evt),
        team: myTeam,
        challenges: chalRes.rows.map((row) =>
          toParticipantChallengeDto(
            row,
            evt.scoring_mode,
            attMap.get(row.id) ?? [],
            teamSolveMap.get(row.id) ?? null,
          ),
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  // Attachment download (gated by auth + event timing + safe path traversal defense)
  router.get(
    '/:eventId/attachments/:attachmentId/download',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const eventId = paramStr(req.params.eventId);
        const attachmentId = paramStr(req.params.attachmentId);
        const attRes = await db.query<{
          id: string;
          original_name: string;
          stored_name: string;
          file_data: Buffer | Uint8Array | null;
          is_active: boolean;
          is_published: boolean;
          start_time: unknown;
          end_time: unknown;
        }>(
          `SELECT ca.id, ca.original_name, ca.stored_name, ca.file_data,
                  c.is_active, e.is_published, e.start_time, e.end_time
           FROM challenge_attachments ca
           JOIN challenges c ON c.id = ca.challenge_id
           JOIN events e ON e.id = c.event_id
           WHERE ca.id = $1 AND e.id = $2`,
          [attachmentId, eventId],
        );

        const att = attRes.rows[0];
        if (!att || (!att.is_published && req.user!.role !== 'admin')) {
          res.status(404).json({ error: 'Attachment not found', code: 'NOT_FOUND' });
          return;
        }
        if (!att.is_active && req.user!.role !== 'admin') {
          res.status(404).json({ error: 'Attachment unavailable', code: 'NOT_FOUND' });
          return;
        }

        const status = getEventLifecycleStatus(att.is_published, att.start_time, att.end_time);
        if (status === 'UPCOMING' && req.user!.role !== 'admin') {
          res.status(403).json({
            error: 'Mission artifacts unlock when the event begins',
            code: 'EVENT_NOT_STARTED',
          });
          return;
        }

        const fileBuf = att.file_data
          ? Buffer.from(att.file_data)
          : await fs.readFile(resolveSafeAttachmentPath(att.stored_name));
        const safeName = sanitizeDisplayFilename(att.original_name);

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(fileBuf);
      } catch (err) {
        next(err);
      }
    },
  );

  // Flag submission & validation
  router.post(
    '/:eventId/challenges/:challengeId/submit',
    requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const eventId = paramStr(req.params.eventId);
        const challengeId = paramStr(req.params.challengeId);
        const parsed = submitFlagSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: parsed.error.issues[0]?.message ?? 'Flag input is required',
            code: 'VALIDATION_ERROR',
          });
          return;
        }

        const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
        const evt = evtRes.rows[0];
        if (!evt || !evt.is_published) {
          res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
          return;
        }

        const status = getEventLifecycleStatus(evt.is_published, evt.start_time, evt.end_time);
        if (status === 'UPCOMING') {
          res.status(403).json({
            error: 'Submissions are locked until event launch',
            code: 'EVENT_NOT_STARTED',
            startsAt: toIsoString(evt.start_time),
          });
          return;
        }
        if (status === 'ENDED') {
          res.status(403).json({
            error: 'Mission window has closed. Submissions are no longer accepted.',
            code: 'EVENT_ENDED',
          });
          return;
        }

        const userId = req.user!.sub;
        const teamRes = await db.query<{ id: string; name: string; suit_color: string }>(
          `SELECT t.id, t.name, t.suit_color
           FROM teams t
           JOIN team_members tm ON tm.team_id = t.id
           WHERE tm.event_id = $1 AND tm.user_id = $2`,
          [eventId, userId],
        );
        const team = teamRes.rows[0];
        if (!team) {
          res.status(400).json({
            error: 'Join a crew or launch solo before submitting flags',
            code: 'TEAM_REQUIRED',
          });
          return;
        }

        const chalRes = await db.query<{
          id: string;
          title: string;
          base_points: number;
          min_points: number;
          decay: number;
          flag_mode: 'static' | 'dynamic';
          flag_salt: string;
          flag_hash: string;
          dynamic_prefix: string;
          is_active: boolean;
        }>(
          `SELECT id, title, base_points, min_points, decay,
                  flag_mode, flag_salt, flag_hash, dynamic_prefix, is_active
           FROM challenges
           WHERE id = $1 AND event_id = $2`,
          [challengeId, eventId],
        );
        const challenge = chalRes.rows[0];
        if (!challenge || !challenge.is_active) {
          res.status(404).json({ error: 'Challenge not found', code: 'NOT_FOUND' });
          return;
        }

        // Enforce Redis rate limit before flag oracle check
        const rate = await checkFlagSubmissionRateLimit(cache, userId, challenge.id);
        if (!rate.allowed) {
          res.setHeader('Retry-After', String(rate.retryAfterSeconds));
          res.status(429).json({
            status: 'rate_limited',
            error: `Too many flag attempts. Cooling down for ${rate.retryAfterSeconds}s.`,
            retryAfterSeconds: rate.retryAfterSeconds,
            scope: rate.scope,
            code: 'RATE_LIMITED',
          });
          return;
        }

        const alreadyRes = await db.query<{ id: string }>(
          'SELECT id FROM solves WHERE challenge_id = $1 AND team_id = $2',
          [challenge.id, team.id],
        );
        if (alreadyRes.rows.length > 0) {
          await db.query(
            `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result)
             VALUES ($1, $2, $3, $4, $5, '[ALREADY_SOLVED]', 'already_solved')`,
            [crypto.randomUUID(), eventId, challenge.id, userId, team.id],
          );
          res.json({
            status: 'already_solved',
            message: 'Your crew has already captured this challenge flag.',
            remainingAttempts: rate.remaining,
          });
          return;
        }

        const candidate = parsed.data.flag.trim();
        const isCorrect = verifyChallengeFlag({
          candidateFlag: candidate,
          flagMode: challenge.flag_mode,
          flagSalt: challenge.flag_salt,
          flagHash: challenge.flag_hash,
          dynamicPrefix: challenge.dynamic_prefix,
          challengeId: challenge.id,
          teamId: team.id,
        });

        if (!isCorrect) {
          const safePreview = candidate.slice(0, 64);
          await db.query(
            `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result)
             VALUES ($1, $2, $3, $4, $5, $6, 'incorrect')`,
            [crypto.randomUUID(), eventId, challenge.id, userId, team.id, safePreview],
          );
          res.json({
            status: 'incorrect',
            message: 'Flag mismatch — telemetry rejected.',
            remainingAttempts: rate.remaining,
          });
          return;
        }

        // Valid flag: record solve atomically and enforce single-award per team
        const txOutcome = await db.withTransaction(async (tx) => {
          const solveId = crypto.randomUUID();
          const insertSolve = await tx.query<{ id: string; created_at: unknown }>(
            `INSERT INTO solves (id, event_id, challenge_id, team_id, user_id, is_first_blood)
             VALUES ($1, $2, $3, $4, $5, FALSE)
             ON CONFLICT (challenge_id, team_id) DO NOTHING
             RETURNING id, created_at`,
            [solveId, eventId, challenge.id, team.id, userId],
          );

          if (insertSolve.rows.length === 0) {
            await tx.query(
              `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result)
               VALUES ($1, $2, $3, $4, $5, '[ALREADY_SOLVED]', 'already_solved')`,
              [crypto.randomUUID(), eventId, challenge.id, userId, team.id],
            );
            return { duplicate: true as const };
          }

          const countRes = await tx.query<{ count: number }>(
            'SELECT COUNT(*)::int AS count FROM solves WHERE challenge_id = $1',
            [challenge.id],
          );
          const totalSolves = countRes.rows[0]?.count ?? 1;
          const isFirstBlood = totalSolves === 1;

          if (isFirstBlood) {
            await tx.query('UPDATE solves SET is_first_blood = TRUE WHERE id = $1', [solveId]);
          }

          await tx.query(
            `INSERT INTO submissions (id, event_id, challenge_id, user_id, team_id, submitted_preview, result)
             VALUES ($1, $2, $3, $4, $5, '[REDACTED_VALID_FLAG]', 'correct')`,
            [crypto.randomUUID(), eventId, challenge.id, userId, team.id],
          );

          const pointsAwarded = computeChallengePoints({
            scoringMode: evt.scoring_mode,
            basePoints: challenge.base_points,
            minPoints: challenge.min_points,
            decay: challenge.decay,
            solveCount: totalSolves,
          });

          return {
            duplicate: false as const,
            solveId,
            createdAt: toIsoString(insertSolve.rows[0]!.created_at),
            isFirstBlood,
            pointsAwarded,
          };
        });

        if (txOutcome.duplicate) {
          res.json({
            status: 'already_solved',
            message: 'A teammate captured this flag just ahead of you.',
          });
          return;
        }

        const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
        emitScoreboardUpdate(getIo(), eventId!, {
          eventId: eventId!,
          scoreboard,
          latestSolve: {
            challengeId: challenge.id,
            challengeTitle: challenge.title,
            teamId: team.id,
            teamName: team.name,
            suitColor: team.suit_color,
            solverUserId: userId,
            solverUsername: req.user!.username,
            pointsAwarded: txOutcome.pointsAwarded,
            isFirstBlood: txOutcome.isFirstBlood,
            createdAt: txOutcome.createdAt,
          },
        });

        res.json({
          status: 'correct',
          message: txOutcome.isFirstBlood
            ? `FIRST BLOOD! +${txOutcome.pointsAwarded} pts awarded to ${team.name}!`
            : `Flag verified! +${txOutcome.pointsAwarded} pts awarded to ${team.name}.`,
          pointsAwarded: txOutcome.pointsAwarded,
          isFirstBlood: txOutcome.isFirstBlood,
          challengeId: challenge.id,
          teamId: team.id,
          scoreboard,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
