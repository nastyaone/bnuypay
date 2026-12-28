/* core: one clock, springs, scroll tracks, beats. Every other file hangs off this. */
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const range = (x, a, b) => clamp((x - a) / (b - a || 1e-6));
export const smooth = (t) => t * t * (3 - 2 * t);
export const outCubic = (t) => 1 - Math.pow(1 - t, 3);
export const back = (t) =>
  1 + 2.6 * Math.pow(t - 1, 3) + 1.6 * Math.pow(t - 1, 2);

/* A spring keeps its speed when the target changes, so nothing ever jumps.
   stiffness 40 = heavy, 80 = settled, 150 = light, 300 = twitch. damping 1 = no overshoot, .6 = one soft overshoot. */
export const spring = (x = 0) => ({ x, v: 0 });
export const pull = (s, to, stiffness, damping, dt) => {
  s.v +=
    ((to - s.x) * stiffness - s.v * 2 * damping * Math.sqrt(stiffness)) * dt;
  s.x += s.v * dt;
  return s.x;
};
