import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DatabaseClient } from '../db/client.js';
import {
  AuthenticatedRequest,
  hashPassword,
  requireAuth,
  signAuthToken,
  verifyPassword,
} from '../lib/auth.js';

export const SUIT_COLORS = [
  'red',
  'blue',
  'lime',
  'cyan',
  'yellow',
  'purple',
  'orange',
  'pink',
  'coral',
  'teal',
] as const;

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(24, 'Username must be at most 24 characters')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Username may contain only letters, numbers, _ and -'),
  email: z.string().trim().email('Valid email address required').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  suitColor: z.enum(SUIT_COLORS).default('cyan'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email required'),
  password: z.string().min(1, 'Password required'),
  requiredRole: z.enum(['admin', 'participant']).optional(),
});

const updateProfileSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  suitColor: z.enum(SUIT_COLORS).optional(),
});

export function createAuthRouter(db: DatabaseClient): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid registration details',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const { username, email, password, suitColor } = parsed.data;
      const normalizedEmail = email.toLowerCase();

      const existing = await db.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2',
        [normalizedEmail, username.toLowerCase()],
      );
      if (existing.rows.length > 0) {
        res.status(409).json({
          error: 'An operative with that email or callsign already exists',
          code: 'ACCOUNT_EXISTS',
        });
        return;
      }

      const id = crypto.randomUUID();
      const passwordHash = hashPassword(password);

      // Role is strictly fixed to 'participant' for public registration
      await db.query(
        `INSERT INTO users (id, username, email, password_hash, role, suit_color)
         VALUES ($1, $2, $3, $4, 'participant', $5)`,
        [id, username, normalizedEmail, passwordHash, suitColor],
      );

      const userPayload = {
        sub: id,
        username,
        email: normalizedEmail,
        role: 'participant' as const,
        suitColor,
      };

      const token = signAuthToken(userPayload);
      res.status(201).json({
        token,
        user: {
          id,
          username,
          email: normalizedEmail,
          role: 'participant',
          suitColor,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid credentials payload',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const { email, password, requiredRole } = parsed.data;
      const normalizedEmail = email.toLowerCase();

      const result = await db.query<{
        id: string;
        username: string;
        email: string;
        password_hash: string;
        role: 'admin' | 'participant';
        suit_color: string;
      }>(
        'SELECT id, username, email, password_hash, role, suit_color FROM users WHERE LOWER(email) = $1',
        [normalizedEmail],
      );

      const user = result.rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        res.status(401).json({
          error: 'Invalid email or password',
          code: 'INVALID_CREDENTIALS',
        });
        return;
      }

      if (requiredRole === 'admin' && user.role !== 'admin') {
        res.status(403).json({
          error: 'Organizer clearance required. Participant accounts cannot access the Command Console.',
          code: 'FORBIDDEN_ADMIN_ONLY',
        });
        return;
      }

      const token = signAuthToken({
        sub: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        suitColor: user.suit_color,
      });

      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          suitColor: user.suit_color,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.user!.sub;
      const result = await db.query<{
        id: string;
        username: string;
        email: string;
        role: 'admin' | 'participant';
        suit_color: string;
        created_at: unknown;
      }>('SELECT id, username, email, role, suit_color, created_at FROM users WHERE id = $1', [userId]);

      const user = result.rows[0];
      if (!user) {
        res.status(401).json({ error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' });
        return;
      }

      res.json({
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          suitColor: user.suit_color,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = updateProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Invalid profile update',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const userId = req.user!.sub;
      const { username, suitColor } = parsed.data;

      if (username) {
        const collision = await db.query<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(username) = $1 AND id <> $2',
          [username.toLowerCase(), userId],
        );
        if (collision.rows.length > 0) {
          res.status(409).json({ error: 'Callsign already claimed', code: 'USERNAME_TAKEN' });
          return;
        }
      }

      const updated = await db.query<{
        id: string;
        username: string;
        email: string;
        role: 'admin' | 'participant';
        suit_color: string;
      }>(
        `UPDATE users
         SET username = COALESCE($1, username),
             suit_color = COALESCE($2, suit_color)
         WHERE id = $3
         RETURNING id, username, email, role, suit_color`,
        [username ?? null, suitColor ?? null, userId],
      );

      const user = updated.rows[0]!;
      const token = signAuthToken({
        sub: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        suitColor: user.suit_color,
      });

      res.json({
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          suitColor: user.suit_color,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
