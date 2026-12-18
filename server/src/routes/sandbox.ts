import { Router } from 'express';

/**
 * Isolated sandboxed HTTP endpoints backing the playable Web challenges
 * in the seeded Demo Event ("Airlock Beacon" and "Nav-Console Cookie Forgery").
 * These routes have no database access and expose only the sandbox puzzle clues.
 */
export function createSandboxRouter(): Router {
  const router = Router();

  // Demo Challenge 1: Airlock Beacon
  router.get('/airlock-beacon', (_req, res) => {
    const encodedToken = Buffer.from('CTF{airlock_c0mms_r3c0very}', 'utf8').toString('base64');
    res.setHeader('X-Crew-Sector', 'comms-bay');
    res.setHeader('X-Airlock-Token', encodedToken);
    res.json({
      beacon: 'online',
      sector: 'Comms Bay',
      telemetryVersion: '1.4.2',
      message: 'Check the response headers for X-Airlock-Token and decode Base64.',
    });
  });

  // Demo Challenge 2: Nav-Console Cookie Forgery
  router.get('/nav-console', (_req, res) => {
    const cadetBadge = Buffer.from(
      JSON.stringify({ crew: 'cadet', role: 'cadet', clearance: 1 }),
      'utf8',
    ).toString('base64');
    res.json({
      service: 'Nav-Console Bridge Auth',
      issuedBadge: cadetBadge,
      decodedPreview: { crew: 'cadet', role: 'cadet', clearance: 1 },
      vaultEndpoint: '/sandbox/nav-console/vault?badge=' + cadetBadge,
      hint: 'Forge a Base64 JSON badge with role="captain" and clearance >= 9.',
    });
  });

  router.get('/nav-console/vault', (req, res) => {
    const rawHeader = req.headers['x-crew-badge'];
    const rawBadge =
      typeof req.query.badge === 'string'
        ? req.query.badge
        : typeof rawHeader === 'string'
          ? rawHeader
          : '';

    if (!rawBadge) {
      res.status(401).json({
        access: 'denied',
        error: 'Missing crew badge (?badge=<base64> or X-Crew-Badge header)',
      });
      return;
    }

    try {
      const jsonStr = Buffer.from(rawBadge, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonStr) as { role?: string; clearance?: unknown };
      if (parsed.role === 'captain' && Number(parsed.clearance) >= 9) {
        res.json({
          access: 'granted',
          clearance: parsed.clearance,
          flag: 'CTF{c4pt41n_cl34r4nc3_gr4nt3d}',
        });
        return;
      }

      res.status(403).json({
        access: 'denied',
        currentRole: parsed.role ?? 'unknown',
        currentClearance: parsed.clearance ?? 0,
        hint: 'Captain role with clearance >= 9 required to unlock the vault.',
      });
    } catch {
      res.status(400).json({
        access: 'denied',
        error: 'Badge could not be decoded as Base64 JSON.',
      });
    }
  });

  return router;
}
