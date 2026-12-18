export type ScoringMode = 'dynamic' | 'fixed';

/**
 * Computes current challenge point value.
 *
 * Dynamic formula (parabolic decay):
 *   points(S) = max(minPoints, ceil(basePoints - (basePoints - minPoints) * (max(0, S - 1) / decay)^2))
 *
 * - Before any solve (S = 0) and for the first solver (S = 1), value is full `basePoints`.
 * - As solves increase up to `decay + 1`, value smoothly decays down to `minPoints`.
 */
export function computeChallengePoints(params: {
  scoringMode: ScoringMode;
  basePoints: number;
  minPoints: number;
  decay: number;
  solveCount: number;
}): number {
  if (params.scoringMode === 'fixed') {
    return params.basePoints;
  }

  const { basePoints, minPoints, decay, solveCount } = params;
  if (solveCount <= 1 || basePoints <= minPoints) {
    return basePoints;
  }

  const effectiveSolves = Math.min(decay, Math.max(0, solveCount - 1));
  const ratio = effectiveSolves / decay;
  const computed = Math.ceil(basePoints - (basePoints - minPoints) * ratio * ratio);
  return Math.max(minPoints, Math.min(basePoints, computed));
}

/**
 * Encodes integer totalPoints + earlier-solve tiebreaker into a Redis ZSET score.
 * Floor of the returned float is always exact `totalPoints` (up to 10M points).
 * Earlier `lastSolveMs` gets a strictly larger fractional part within [0, 0.5).
 */
const MAX_EPOCH_MS = 4_102_444_800_000; // 2100-01-01T00:00:00Z

export function encodeLeaderboardScore(totalPoints: number, lastSolveMs: number): number {
  if (totalPoints <= 0) return 0;
  const clampedMs = Math.min(MAX_EPOCH_MS, Math.max(0, lastSolveMs));
  const tieBreakerSec = Math.floor((MAX_EPOCH_MS - clampedMs) / 1000); // ~2.3e9 seconds
  const fractional = tieBreakerSec / 1e10; // strictly < 0.42
  return totalPoints + fractional;
}
