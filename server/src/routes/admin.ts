import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import type { Server as SocketIOServer } from 'socket.io';
import { DatabaseClient } from '../db/client.js';
import { CacheClient } from '../cache/redis.js';
import { requireAdmin, requireAuth, AuthenticatedRequest } from '../lib/auth.js';
import {
  deriveDynamicTeamFlag,
  generateRandomFlag,
  generateSalt,
  hashFlag,
} from '../lib/flags.js';
import { computeChallengePoints } from '../lib/scoring.js';
import {
  attachmentUploadMiddleware,
  resolveSafeAttachmentPath,
  saveSafeAttachmentBuffer,
} from '../lib/uploads.js';
import { EventRow, toIsoString, toPublicEventDto } from '../lib/dto.js';
import { invalidateEventLeaderboard, rebuildEventLeaderboard } from '../cache/leaderboard.js';
import { emitScoreboardUpdate } from '../sockets/index.js';

const eventCreateSchema = z.object({
  name: z.string().trim().min(3, 'Event name must be at least 3 characters').max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must use lowercase letters, numbers, and hyphens')
    .optional(),
  tagline: z.string().trim().max(180).default(''),
  description: z.string().trim().max(5000).default(''),
  startTime: z.string().datetime({ offset: true }),
  endTime: z.string().datetime({ offset: true }),
  isPublished: z.boolean().default(true),
  scoringMode: z.enum(['dynamic', 'fixed']).default('dynamic'),
  themeColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Theme color must be a hex color like #5CE1E6')
    .default('#5CE1E6'),
  bannerMotif: z.enum(['skeld', 'mira', 'polus', 'airship']).default('skeld'),
  maxTeamSize: z.coerce.number().int().min(1).max(20).default(4),
});

const eventUpdateSchema = eventCreateSchema.partial();

const challengeCreateSchema = z.object({
  title: z.string().trim().min(2, 'Challenge title is required').max(100),
  description: z.string().trim().min(4, 'Markdown description is required').max(15000),
  category: z.enum(['Web', 'Crypto', 'Pwn', 'Forensics', 'Misc']),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).default('Medium'),
  basePoints: z.coerce.number().int().min(10).max(10000),
  minPoints: z.coerce.number().int().min(10).max(10000),
  decay: z.coerce.number().int().min(1).max(500).default(10),
  flagMode: z.enum(['static', 'dynamic']).default('static'),
  flag: z.string().trim().max(256).optional(),
  dynamicPrefix: z.string().trim().min(2).max(40).default('CTF{'),
  isActive: z.boolean().default(true),
});

const challengeUpdateSchema = challengeCreateSchema.partial();

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `mission-${crypto.randomBytes(3).toString('hex')}`;
}

export function createAdminRouter(
  db: DatabaseClient,
  cache: CacheClient,
  getIo: () => SocketIOServer | null,
): Router {
  const router = Router();

  // Every route in this router strictly requires authenticated Organizer ('admin') role
  router.use(requireAuth, requireAdmin);

  router.get('/overview', async (_req, res, next) => {
    try {
      const [eventsRes, chalRes, teamsRes, solvesRes, subsRes] = await Promise.all([
        db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM events'),
        db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM challenges'),
        db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM teams'),
        db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM solves'),
        db.query<{ count: number }>('SELECT COUNT(*)::int AS count FROM submissions'),
      ]);

      res.json({
        stats: {
          events: eventsRes.rows[0]?.count ?? 0,
          challenges: chalRes.rows[0]?.count ?? 0,
          teams: teamsRes.rows[0]?.count ?? 0,
          solves: solvesRes.rows[0]?.count ?? 0,
          submissions: subsRes.rows[0]?.count ?? 0,
        },
        runtime: {
          databaseMode: db.mode,
          cacheMode: cache.mode,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/events', async (_req, res, next) => {
    try {
      const eventsRes = await db.query<
        EventRow & { challenge_count: number; team_count: number; solve_count: number }
      >(
        `SELECT e.*,
                (SELECT COUNT(*)::int FROM challenges c WHERE c.event_id = e.id) AS challenge_count,
                (SELECT COUNT(*)::int FROM teams t WHERE t.event_id = e.id) AS team_count,
                (SELECT COUNT(*)::int FROM solves s WHERE s.event_id = e.id) AS solve_count
         FROM events e
         ORDER BY e.start_time DESC`,
      );

      res.json({
        events: eventsRes.rows.map((row) => ({
          ...toPublicEventDto(row),
          challengeCount: row.challenge_count,
          teamCount: row.team_count,
          solveCount: row.solve_count,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/events', async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = eventCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid event fields',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const data = parsed.data;
      const startMs = new Date(data.startTime).getTime();
      const endMs = new Date(data.endTime).getTime();
      if (endMs <= startMs) {
        res.status(400).json({
          error: 'End time must be strictly after start time',
          code: 'INVALID_WINDOW',
        });
        return;
      }

      let slug = data.slug || slugify(data.name);
      const slugCheck = await db.query<{ id: string }>('SELECT id FROM events WHERE slug = $1', [slug]);
      if (slugCheck.rows.length > 0) {
        slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
      }

      const id = crypto.randomUUID();
      const inserted = await db.query<EventRow>(
        `INSERT INTO events (
           id, slug, name, tagline, description, start_time, end_time,
           is_published, scoring_mode, theme_color, banner_motif, max_team_size, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          id,
          slug,
          data.name,
          data.tagline,
          data.description,
          data.startTime,
          data.endTime,
          data.isPublished,
          data.scoringMode,
          data.themeColor,
          data.bannerMotif,
          data.maxTeamSize,
          req.user!.sub,
        ],
      );

      const eventDto = toPublicEventDto(inserted.rows[0]!);
      await rebuildEventLeaderboard(db, cache, id);

      res.status(201).json({ event: eventDto });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/events/:eventId', async (req, res, next) => {
    try {
      const eventId = req.params.eventId;
      const existingRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const parsed = eventUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid event update',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const data = parsed.data;
      const nextStart = data.startTime ?? toIsoString(existing.start_time);
      const nextEnd = data.endTime ?? toIsoString(existing.end_time);
      if (new Date(nextEnd).getTime() <= new Date(nextStart).getTime()) {
        res.status(400).json({ error: 'End time must be after start time', code: 'INVALID_WINDOW' });
        return;
      }

      const updatedRes = await db.query<EventRow>(
        `UPDATE events
         SET name = COALESCE($1, name),
             tagline = COALESCE($2, tagline),
             description = COALESCE($3, description),
             start_time = COALESCE($4, start_time),
             end_time = COALESCE($5, end_time),
             is_published = COALESCE($6, is_published),
             scoring_mode = COALESCE($7, scoring_mode),
             theme_color = COALESCE($8, theme_color),
             banner_motif = COALESCE($9, banner_motif),
             max_team_size = COALESCE($10, max_team_size),
             updated_at = NOW()
         WHERE id = $11
         RETURNING *`,
        [
          data.name ?? null,
          data.tagline ?? null,
          data.description ?? null,
          data.startTime ?? null,
          data.endTime ?? null,
          data.isPublished ?? null,
          data.scoringMode ?? null,
          data.themeColor ?? null,
          data.bannerMotif ?? null,
          data.maxTeamSize ?? null,
          eventId,
        ],
      );

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      res.json({ event: toPublicEventDto(updatedRes.rows[0]!) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/events/:eventId', async (req, res, next) => {
    try {
      const eventId = req.params.eventId;
      const attRes = await db.query<{ stored_name: string }>(
        `SELECT ca.stored_name
         FROM challenge_attachments ca
         JOIN challenges c ON c.id = ca.challenge_id
         WHERE c.event_id = $1`,
        [eventId],
      );

      const delRes = await db.query<{ id: string }>(
        'DELETE FROM events WHERE id = $1 RETURNING id',
        [eventId],
      );
      if (delRes.rows.length === 0) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      await invalidateEventLeaderboard(cache, eventId!);
      for (const att of attRes.rows) {
        await fs.unlink(resolveSafeAttachmentPath(att.stored_name)).catch(() => {});
      }

      res.json({ deleted: true, eventId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/events/:eventId/challenges', async (req, res, next) => {
    try {
      const eventId = req.params.eventId;
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const chalRes = await db.query<{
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
        dynamic_prefix: string;
        is_active: boolean;
        solve_count: number;
        created_at: unknown;
        updated_at: unknown;
      }>(
        `SELECT c.id, c.event_id, c.title, c.description, c.category, c.difficulty,
                c.base_points, c.min_points, c.decay, c.flag_mode, c.dynamic_prefix,
                c.is_active, c.created_at, c.updated_at,
                COUNT(s.id)::int AS solve_count
         FROM challenges c
         LEFT JOIN solves s ON s.challenge_id = c.id
         WHERE c.event_id = $1
         GROUP BY c.id
         ORDER BY c.category ASC, c.base_points ASC, c.created_at ASC`,
        [eventId],
      );

      const attRes = await db.query<{
        id: string;
        challenge_id: string;
        original_name: string;
        mime_type: string;
        size_bytes: number;
        sha256: string;
        created_at: unknown;
      }>(
        `SELECT ca.id, ca.challenge_id, ca.original_name, ca.mime_type, ca.size_bytes, ca.sha256, ca.created_at
         FROM challenge_attachments ca
         JOIN challenges c ON c.id = ca.challenge_id
         WHERE c.event_id = $1
         ORDER BY ca.created_at ASC`,
        [eventId],
      );

      const attMap = new Map<string, typeof attRes.rows>();
      for (const att of attRes.rows) {
        const list = attMap.get(att.challenge_id) ?? [];
        list.push(att);
        attMap.set(att.challenge_id, list);
      }

      res.json({
        challenges: chalRes.rows.map((ch) => ({
          id: ch.id,
          eventId: ch.event_id,
          title: ch.title,
          description: ch.description,
          category: ch.category,
          difficulty: ch.difficulty,
          basePoints: ch.base_points,
          minPoints: ch.min_points,
          decay: ch.decay,
          currentPoints: computeChallengePoints({
            scoringMode: evt.scoring_mode,
            basePoints: ch.base_points,
            minPoints: ch.min_points,
            decay: ch.decay,
            solveCount: ch.solve_count,
          }),
          solveCount: ch.solve_count,
          flagMode: ch.flag_mode,
          dynamicPrefix: ch.dynamic_prefix,
          hasFlagConfigured: true,
          isActive: ch.is_active,
          attachments: (attMap.get(ch.id) ?? []).map((a) => ({
            id: a.id,
            filename: a.original_name,
            mimeType: a.mime_type,
            sizeBytes: a.size_bytes,
            sha256: a.sha256,
          })),
          createdAt: toIsoString(ch.created_at),
          updatedAt: toIsoString(ch.updated_at),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/challenges/generate-flag', (req, res) => {
    const prefix = typeof req.body?.prefix === 'string' && req.body.prefix.trim() ? req.body.prefix.trim() : 'CTF{';
    const label = typeof req.body?.label === 'string' ? req.body.label : 'mission';
    res.json({ flag: generateRandomFlag(prefix, label) });
  });

  router.post('/events/:eventId/challenges', async (req, res, next) => {
    try {
      const eventId = req.params.eventId;
      const evtRes = await db.query<EventRow>('SELECT * FROM events WHERE id = $1', [eventId]);
      const evt = evtRes.rows[0];
      if (!evt) {
        res.status(404).json({ error: 'Event not found', code: 'NOT_FOUND' });
        return;
      }

      const parsed = challengeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid challenge fields',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const data = parsed.data;
      if (data.minPoints > data.basePoints) {
        res.status(400).json({
          error: 'Minimum points cannot exceed base points',
          code: 'INVALID_POINTS',
        });
        return;
      }

      if (data.flagMode === 'static' && (!data.flag || !data.flag.trim())) {
        res.status(400).json({
          error: 'A flag value is required for static flag challenges',
          code: 'FLAG_REQUIRED',
        });
        return;
      }

      const id = crypto.randomUUID();
      const salt = generateSalt();
      const flagMaterial =
        data.flagMode === 'static'
          ? data.flag!.trim()
          : `${data.dynamicPrefix}dynamic_${crypto.randomBytes(8).toString('hex')}}`;
      const flagHash = hashFlag(flagMaterial, salt);

      await db.query(
        `INSERT INTO challenges (
           id, event_id, title, description, category, difficulty,
           base_points, min_points, decay, flag_mode, flag_salt, flag_hash, dynamic_prefix, is_active
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          id,
          eventId,
          data.title,
          data.description,
          data.category,
          data.difficulty,
          data.basePoints,
          data.minPoints,
          data.decay,
          data.flagMode,
          salt,
          flagHash,
          data.dynamicPrefix,
          data.isActive,
        ],
      );

      const scoreboard = await rebuildEventLeaderboard(db, cache, eventId!);
      emitScoreboardUpdate(getIo(), eventId!, { eventId: eventId!, scoreboard });

      res.status(201).json({
        challenge: {
          id,
          eventId,
          title: data.title,
          description: data.description,
          category: data.category,
          difficulty: data.difficulty,
          basePoints: data.basePoints,
          minPoints: data.minPoints,
          decay: data.decay,
          currentPoints: data.basePoints,
          solveCount: 0,
          flagMode: data.flagMode,
          dynamicPrefix: data.dynamicPrefix,
          hasFlagConfigured: true,
          isActive: data.isActive,
          attachments: [],
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/challenges/:challengeId', async (req, res, next) => {
    try {
      const challengeId = req.params.challengeId;
      const existingRes = await db.query<{
        id: string;
        event_id: string;
        base_points: number;
        min_points: number;
        flag_mode: 'static' | 'dynamic';
        flag_salt: string;
        flag_hash: string;
        dynamic_prefix: string;
      }>('SELECT * FROM challenges WHERE id = $1', [challengeId]);

      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Challenge not found', code: 'NOT_FOUND' });
        return;
      }

      const parsed = challengeUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid challenge update',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const data = parsed.data;
      const nextBase = data.basePoints ?? existing.base_points;
      const nextMin = data.minPoints ?? existing.min_points;
      if (nextMin > nextBase) {
        res.status(400).json({ error: 'Minimum points cannot exceed base points', code: 'INVALID_POINTS' });
        return;
      }

      let nextSalt = existing.flag_salt;
      let nextHash = existing.flag_hash;
      if (data.flag && data.flag.trim()) {
        nextSalt = generateSalt();
        nextHash = hashFlag(data.flag.trim(), nextSalt);
      }

      const updated = await db.query<{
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
        dynamic_prefix: string;
        is_active: boolean;
      }>(
        `UPDATE challenges
         SET title = COALESCE($1, title),
             description = COALESCE($2, description),
             category = COALESCE($3, category),
             difficulty = COALESCE($4, difficulty),
             base_points = COALESCE($5, base_points),
             min_points = COALESCE($6, min_points),
             decay = COALESCE($7, decay),
             flag_mode = COALESCE($8, flag_mode),
             dynamic_prefix = COALESCE($9, dynamic_prefix),
             is_active = COALESCE($10, is_active),
             flag_salt = $11,
             flag_hash = $12,
             updated_at = NOW()
         WHERE id = $13
         RETURNING id, event_id, title, description, category, difficulty,
                   base_points, min_points, decay, flag_mode, dynamic_prefix, is_active`,
        [
          data.title ?? null,
          data.description ?? null,
          data.category ?? null,
          data.difficulty ?? null,
          data.basePoints ?? null,
          data.minPoints ?? null,
          data.decay ?? null,
          data.flagMode ?? null,
          data.dynamicPrefix ?? null,
          data.isActive ?? null,
          nextSalt,
          nextHash,
          challengeId,
        ],
      );

      const row = updated.rows[0]!;
      const scoreboard = await rebuildEventLeaderboard(db, cache, row.event_id);
      emitScoreboardUpdate(getIo(), row.event_id, { eventId: row.event_id, scoreboard });

      res.json({
        challenge: {
          id: row.id,
          eventId: row.event_id,
          title: row.title,
          description: row.description,
          category: row.category,
          difficulty: row.difficulty,
          basePoints: row.base_points,
          minPoints: row.min_points,
          decay: row.decay,
          flagMode: row.flag_mode,
          dynamicPrefix: row.dynamic_prefix,
          hasFlagConfigured: true,
          isActive: row.is_active,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/challenges/:challengeId', async (req, res, next) => {
    try {
      const challengeId = req.params.challengeId;
      const attRes = await db.query<{ stored_name: string }>(
        'SELECT stored_name FROM challenge_attachments WHERE challenge_id = $1',
        [challengeId],
      );

      const delRes = await db.query<{ id: string; event_id: string }>(
        'DELETE FROM challenges WHERE id = $1 RETURNING id, event_id',
        [challengeId],
      );
      const deleted = delRes.rows[0];
      if (!deleted) {
        res.status(404).json({ error: 'Challenge not found', code: 'NOT_FOUND' });
        return;
      }

      for (const att of attRes.rows) {
        await fs.unlink(resolveSafeAttachmentPath(att.stored_name)).catch(() => {});
      }

      const scoreboard = await rebuildEventLeaderboard(db, cache, deleted.event_id);
      emitScoreboardUpdate(getIo(), deleted.event_id, {
        eventId: deleted.event_id,
        scoreboard,
      });

      res.json({ deleted: true, challengeId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/challenges/:challengeId/preview-dynamic-flag', async (req, res, next) => {
    try {
      const challengeId = req.params.challengeId;
      const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId.trim() : '';
      if (!teamId) {
        res.status(400).json({ error: 'teamId is required to preview a dynamic flag', code: 'VALIDATION_ERROR' });
        return;
      }

      const chRes = await db.query<{
        id: string;
        flag_mode: 'static' | 'dynamic';
        flag_salt: string;
        dynamic_prefix: string;
      }>('SELECT id, flag_mode, flag_salt, dynamic_prefix FROM challenges WHERE id = $1', [challengeId]);

      const ch = chRes.rows[0];
      if (!ch) {
        res.status(404).json({ error: 'Challenge not found', code: 'NOT_FOUND' });
        return;
      }
      if (ch.flag_mode !== 'dynamic') {
        res.status(400).json({
          error: 'Challenge is configured for static hashed flag mode',
          code: 'NOT_DYNAMIC_MODE',
        });
        return;
      }

      const previewFlag = deriveDynamicTeamFlag(ch.id, ch.flag_salt, ch.dynamic_prefix, teamId);
      res.json({ challengeId: ch.id, teamId, flag: previewFlag });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/challenges/:challengeId/attachments',
    attachmentUploadMiddleware.single('file'),
    async (req, res, next) => {
      try {
        const challengeId = req.params.challengeId;
        const chRes = await db.query<{ id: string }>('SELECT id FROM challenges WHERE id = $1', [
          challengeId,
        ]);
        if (chRes.rows.length === 0) {
          res.status(404).json({ error: 'Challenge not found', code: 'NOT_FOUND' });
          return;
        }

        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'Attachment file is required', code: 'FILE_REQUIRED' });
          return;
        }

        const saved = await saveSafeAttachmentBuffer(file.buffer, file.originalname);
        const attId = crypto.randomUUID();
        const mime = file.mimetype || 'application/octet-stream';

        await db.query(
          `INSERT INTO challenge_attachments (id, challenge_id, original_name, stored_name, mime_type, size_bytes, sha256, file_data)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [attId, challengeId, saved.originalName, saved.storedName, mime, saved.sizeBytes, saved.sha256, file.buffer],
        );

        res.status(201).json({
          attachment: {
            id: attId,
            filename: saved.originalName,
            mimeType: mime,
            sizeBytes: saved.sizeBytes,
            sha256: saved.sha256,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/attachments/:attachmentId', async (req, res, next) => {
    try {
      const attachmentId = req.params.attachmentId;
      const delRes = await db.query<{ stored_name: string }>(
        'DELETE FROM challenge_attachments WHERE id = $1 RETURNING stored_name',
        [attachmentId],
      );
      const row = delRes.rows[0];
      if (!row) {
        res.status(404).json({ error: 'Attachment not found', code: 'NOT_FOUND' });
        return;
      }

      await fs.unlink(resolveSafeAttachmentPath(row.stored_name)).catch(() => {});
      res.json({ deleted: true, attachmentId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/events/:eventId/submissions', async (req, res, next) => {
    try {
      const eventId = req.params.eventId;
      const [subsRes, teamsRes] = await Promise.all([
        db.query<{
          id: string;
          submitted_preview: string;
          result: string;
          created_at: unknown;
          username: string;
          suit_color: string;
          team_name: string;
          challenge_title: string;
          category: string;
        }>(
          `SELECT sub.id, sub.submitted_preview, sub.result, sub.created_at,
                  u.username, u.suit_color,
                  t.name AS team_name,
                  c.title AS challenge_title, c.category
           FROM submissions sub
           JOIN users u ON u.id = sub.user_id
           JOIN teams t ON t.id = sub.team_id
           JOIN challenges c ON c.id = sub.challenge_id
           WHERE sub.event_id = $1
           ORDER BY sub.created_at DESC
           LIMIT 100`,
          [eventId],
        ),
        db.query<{
          id: string;
          name: string;
          invite_code: string;
          suit_color: string;
          is_solo: boolean;
          member_count: number;
          solve_count: number;
        }>(
          `SELECT t.id, t.name, t.invite_code, t.suit_color, t.is_solo,
                  (SELECT COUNT(*)::int FROM team_members tm WHERE tm.team_id = t.id) AS member_count,
                  (SELECT COUNT(*)::int FROM solves s WHERE s.team_id = t.id) AS solve_count
           FROM teams t
           WHERE t.event_id = $1
           ORDER BY solve_count DESC, t.created_at ASC`,
          [eventId],
        ),
      ]);

      res.json({
        submissions: subsRes.rows.map((s) => ({
          id: s.id,
          submittedPreview: s.submitted_preview,
          result: s.result,
          createdAt: toIsoString(s.created_at),
          username: s.username,
          suitColor: s.suit_color,
          teamName: s.team_name,
          challengeTitle: s.challenge_title,
          category: s.category,
        })),
        teams: teamsRes.rows.map((t) => ({
          id: t.id,
          name: t.name,
          inviteCode: t.invite_code,
          suitColor: t.suit_color,
          isSolo: t.is_solo,
          memberCount: t.member_count,
          solveCount: t.solve_count,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
