/**
 * Profile analysis for the elevation panel (Mountain & Trail Explorer 3.0, R6).
 *
 * Pure functions over a decoded scene's route arrays — no rendering, no I/O,
 * fully unit-testable. Every number is derived from the baked scene's real
 * samples; nothing is interpolated across missing stretches because the baked
 * route has no gaps to begin with (the baker refuses broken geometry).
 *
 * Grade convention: percentage rise over horizontal advance, central-difference
 * over a fixed metres window. Segments classify |grade| ≥ SLOPE_THRESHOLD_PCT
 * as up/down and everything else as flat — a reading aid, not a mountaineering
 * rating (the UI must say so).
 */

export interface ProfilePoint {
  /** Metres from the run's real start. */
  distance: number;
  /** Metres above sea level. */
  elevation: number;
}

export interface ProfileExtremes {
  summit: ProfilePoint;
  lowest: ProfilePoint;
}

export interface SegmentStats {
  /** Kilometres classified as climbing (grade ≥ +threshold). */
  upKm: number;
  downKm: number;
  flatKm: number;
  /** Share of the drawn route, 0–1 each; sums to 1. */
  upPct: number;
  downPct: number;
  flatPct: number;
}

export interface ProfileAnalysis {
  extremes: ProfileExtremes;
  segments: SegmentStats;
  /** Steepest sustained grade on the route, percent (positive = up). */
  maxGradePct: number;
  /** Total ascent accumulated over the drawn route, metres. */
  climbM: number;
}

/** |grade| at or above this counts the stretch as up/down (a reading aid). */
export const SLOPE_THRESHOLD_PCT = 3;

/** Window for the central-difference grade, metres ahead and behind. */
const GRADE_WINDOW_M = 250;

const gradeOf = (
  distance: ArrayLike<number>,
  elevation: ArrayLike<number>,
  i: number
): number => {
  const n = distance.length;
  if (n < 2) return 0;
  // Find the samples bracketing ±GRADE_WINDOW_M around i.
  let lo = i;
  let hi = i;
  const target = distance[i];
  while (lo > 0 && target - distance[lo - 1] <= GRADE_WINDOW_M) lo--;
  while (hi < n - 1 && distance[hi + 1] - target <= GRADE_WINDOW_M) hi++;
  const run = distance[hi] - distance[lo];
  if (run <= 0) return 0;
  return ((elevation[hi] - elevation[lo]) / run) * 100;
};

export const analyzeProfile = (
  distance: ArrayLike<number>,
  elevation: ArrayLike<number>
): ProfileAnalysis | null => {
  const n = Math.min(distance.length, elevation.length);
  if (n < 2) return null;

  let summitI = 0;
  let lowestI = 0;
  let climbM = 0;
  let maxGradePct = 0;
  let upM = 0;
  let downM = 0;
  let flatM = 0;

  for (let i = 0; i < n; i++) {
    if (elevation[i] > elevation[summitI]) summitI = i;
    if (elevation[i] < elevation[lowestI]) lowestI = i;
    if (i > 0) {
      const step = elevation[i] - elevation[i - 1];
      if (step > 0) climbM += step;
      const grade = gradeOf(distance, elevation, i);
      if (Math.abs(grade) > Math.abs(maxGradePct)) maxGradePct = grade;
      const advance = distance[i] - distance[i - 1];
      if (grade >= SLOPE_THRESHOLD_PCT) upM += advance;
      else if (grade <= -SLOPE_THRESHOLD_PCT) downM += advance;
      else flatM += advance;
    }
  }

  const totalM = upM + downM + flatM || 1;
  return {
    extremes: {
      summit: { distance: distance[summitI], elevation: elevation[summitI] },
      lowest: { distance: distance[lowestI], elevation: elevation[lowestI] },
    },
    segments: {
      upKm: upM / 1000,
      downKm: downM / 1000,
      flatKm: flatM / 1000,
      upPct: upM / totalM,
      downPct: downM / totalM,
      flatPct: flatM / totalM,
    },
    maxGradePct,
    climbM,
  };
};

/**
 * Cumulative ascent up to (and including) a distance, metres. Binary search on
 * the evenly spaced distance array; clamps at both ends.
 */
export const climbAt = (
  distance: ArrayLike<number>,
  elevation: ArrayLike<number>,
  metres: number
): number => {
  const n = Math.min(distance.length, elevation.length);
  if (n < 2) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (distance[mid] < metres) lo = mid + 1;
    else hi = mid;
  }
  let climb = 0;
  for (let i = 1; i <= lo; i++) {
    const step = elevation[i] - elevation[i - 1];
    if (step > 0) climb += step;
  }
  return climb;
};

/** Local grade at a distance, percent (central difference, same window). */
export const gradeAt = (
  distance: ArrayLike<number>,
  elevation: ArrayLike<number>,
  metres: number
): number => {
  const n = Math.min(distance.length, elevation.length);
  if (n < 2) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (distance[mid] < metres) lo = mid + 1;
    else hi = mid;
  }
  return gradeOf(distance, elevation, lo);
};

/** Elevation at a distance (nearest sample). */
export const elevationAt = (
  distance: ArrayLike<number>,
  elevation: ArrayLike<number>,
  metres: number
): number => {
  const n = Math.min(distance.length, elevation.length);
  if (n < 1) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (distance[mid] < metres) lo = mid + 1;
    else hi = mid;
  }
  return elevation[lo];
};
