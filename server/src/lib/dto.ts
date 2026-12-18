import { computeChallengePoints, ScoringMode } from './scoring.js';

export type EventLifecycleStatus = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'ENDED';

export function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

export function getEventLifecycleStatus(
  isPublished: boolean,
  startTime: unknown,
  endTime: unknown,
  now = new Date(),
): EventLifecycleStatus {
  if (!isPublished) return 'DRAFT';
  const start = new Date(toIsoString(startTime)).getTime();
  const end = new Date(toIsoString(endTime)).getTime();
  const current = now.getTime();
  if (current < start) return 'UPCOMING';
  if (current > end) return 'ENDED';
  return 'LIVE';
}

export interface EventRow {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  start_time: unknown;
  end_time: unknown;
  is_published: boolean;
  scoring_mode: ScoringMode;
  theme_color: string;
  banner_motif: string;
  max_team_size: number;
  created_at: unknown;
  updated_at: unknown;
}

export function toPublicEventDto(row: EventRow, now = new Date()) {
  const startTime = toIsoString(row.start_time);
  const endTime = toIsoString(row.end_time);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    tagline: row.tagline,
    description: row.description,
    startTime,
    endTime,
    isPublished: row.is_published,
    scoringMode: row.scoring_mode,
    themeColor: row.theme_color,
    bannerMotif: row.banner_motif,
    maxTeamSize: row.max_team_size,
    status: getEventLifecycleStatus(row.is_published, startTime, endTime, now),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export interface SafeChallengeRow {
  id: string;
  event_id: string;
  title: string;
  description: string;
  category: string;
  difficulty: string;
  base_points: number;
  min_points: number;
  decay: number;
  flag_mode: 'static' | 'dynamic';
  is_active: boolean;
  solve_count: number;
  created_at: unknown;
  updated_at: unknown;
}

export interface AttachmentRow {
  id: string;
  challenge_id: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  created_at: unknown;
}

export function toParticipantChallengeDto(
  row: SafeChallengeRow,
  scoringMode: ScoringMode,
  attachments: AttachmentRow[],
  teamSolve?: { userId: string; username: string; createdAt: unknown } | null,
) {
  const currentPoints = computeChallengePoints({
    scoringMode,
    basePoints: row.base_points,
    minPoints: row.min_points,
    decay: row.decay,
    solveCount: row.solve_count,
  });

  // Explicit allowlisted fields: flag_hash, flag_salt, and dynamic_prefix are NEVER included.
  return {
    id: row.id,
    eventId: row.event_id,
    title: row.title,
    description: row.description,
    category: row.category,
    difficulty: row.difficulty,
    basePoints: row.base_points,
    minPoints: row.min_points,
    decay: row.decay,
    currentPoints,
    solveCount: row.solve_count,
    flagMode: row.flag_mode,
    isActive: row.is_active,
    solvedByTeam: Boolean(teamSolve),
    solveInfo: teamSolve
      ? {
          solvedByUserId: teamSolve.userId,
          solvedByUsername: teamSolve.username,
          solvedAt: toIsoString(teamSolve.createdAt),
        }
      : null,
    attachments: attachments.map((att) => ({
      id: att.id,
      filename: att.original_name,
      mimeType: att.mime_type,
      sizeBytes: att.size_bytes,
      sha256: att.sha256,
    })),
    createdAt: toIsoString(row.created_at),
  };
}
