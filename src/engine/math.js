// Shared scalar helpers used across the snow engine.
//
// These replace the two tiny imports the original claude.ai chunks pulled from
// shared bundles: `clamp` (shared-l-p-m-w-4, export 346) and `lerp`
// (c2d47480a, export 0). Behaviour is identical.

/** Clamp `v` into [lo, hi]. */
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Linear interpolate from `a` to `b` by `t`. */
export const lerp = (a, b, t) => a + (b - a) * t;
