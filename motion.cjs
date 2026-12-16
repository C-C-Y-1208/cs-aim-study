const { measureOneFlick, OneFlickTracker } = require("./OneFlick.mts");
const rad = Math.PI / 180,
  R = Math.atan(11.25 / 1816);

const r = (v, n = 2) => (Number.isFinite(v) ? +v.toFixed(n) : null);
function delta(a, b) {
  return (
    Math.hypot(
      Math.atan2(Math.sin(a.yaw - b.yaw), Math.cos(a.yaw - b.yaw)) *
        Math.cos(b.pitch),
      a.pitch - b.pitch,
    ) / rad
  );
}
function at(arr, t) {
  let l = 0,
    h = arr.length;
  while (l < h) {
    const m = (l + h) >>> 1;
    if (arr[m].ms > t + 0.00001) h = m;
    else l = m + 1;
  }
  return arr[l - 1];
}
function windowed(a, end, rate, span = 312.5) {
  const n = Math.round((span * rate) / 1000),
    dt = 1000 / rate,
    p = [];
  for (let j = n; j >= 0; j--) {
    const ms = end - j * dt,
      v = at(a, ms);
    if (!v || ms - v.ms > dt * 0.51 + 0.01 || v.dead) return;
    p.push({ ms: j === 0 ? span : (n - j) * dt, yaw: v.yaw, pitch: v.pitch });
  }
  return p;
}
function features(p) {
  if (!p) return;
  const end = p.at(-1),
    distance = delta(p[0], end);
  if (distance < 4 || distance > 20) return;
  const s = measureOneFlick(p, { ...end, radius: R }, false);
  if (!s) return;
  const residual = delta(at(p, end.ms - 62.5), end);
  let peak = 0,
    travel = 0,
    idx = 0;
  const d = p[1].ms - p[0].ms,
    k = Math.max(1, Math.round(31.25 / d));
  for (let i = 1; i < p.length; i++) {
    const dy = p[i - 1].yaw - p[i].yaw;
    travel +=
      Math.hypot(
        Math.atan2(Math.sin(dy), Math.cos(dy)) * Math.cos(end.pitch),
        p[i - 1].pitch - p[i].pitch,
      ) / rad;
    if (i >= k) {
      const speed = (delta(p[i - k], p[i]) * 1000) / (k * d);
      if (speed > peak) {
        peak = speed;
        idx = i;
      }
    }
  }
  return {
    distance: r(distance, 4),
    peak: r(peak),
    peakLead: r(end.ms - p[idx].ms + (k * d) / 2),
    residual: r(residual, 4),
    travel: r(travel),
    eff: r(distance / travel, 4),
    first: s.endpoint,
    error: s.endpoint === "click" ? null : r(s.errorRadii, 4),
    brake: s.endpoint === "click" ? null : r(s.brakeMs),
    push: s.secondPush,
    firstPeak: r(s.peakDps),
    lead: r(end.ms - s.landingMs),
  };
}

// A time-locked profile. Locate the largest 31.25 ms displacement in
// the final 375 ms. Search backward to the most recent quiet interval.
function burst(a, t, hz = 32, frac = 0.2, off = 0) {
  const dt = 1000 / hz,
    count = Math.round(500 / dt),
    width = Math.round(31.25 / dt);
  const pts = [];
  for (let i = 0; i <= count; i++) {
    const ms = t - off - (count - i) * dt,
      v = at(a, ms);
    if (!v || v.dead || ms - v.ms > dt * 0.51 + 0.01) return null;
    pts.push({ ...v, ms });
  }
  const speed = pts.map((q, i) =>
    i < width ? 0 : delta(pts[i - width], q) * 32,
  );
  let peak = count;
  for (let j = count - 1; j >= count - 375 / dt + width; j--)
    if (speed[j] > speed[peak]) peak = j;
  const vmax = speed[peak];
  if (vmax < 30) return null;
  let start = peak - width;
  while (start >= width && speed[start] > vmax * frac) start--;
  if (start < width) return null;
  const p = pts.slice(start).map((x) => ({ ...x, ms: x.ms - pts[start].ms }));
  if (p.length < 4 || p.at(-1).ms < 62.5) return null;
  const m = features(p);
  if (!m) return null;
  let after = 0,
    reaccel = false,
    valley = null,
    first = null;
  const end = p.at(-1);
  for (let j = peak + width; j <= count; j++) {
    if (speed[j] < vmax * 0.2 && (!valley || speed[j] < speed[valley]))
      valley = j;
    if (
      valley &&
      speed[j] >= 0.35 * vmax &&
      delta(pts[valley], pts[j]) >= 0.35
    ) {
      reaccel = true;
      break;
    }
  }
  for (let j = peak; j <= count; j++) {
    if (!first && speed[j] < vmax * 0.2) first = j;
    if (first && j > first) after += delta(pts[j - 1], pts[j]);
  }
  return {
    ...m,
    ms: r(end.ms),
    vmax: r(vmax),
    lag: r((count - peak + width / 2) * dt),
    reaccel,
    after: first ? r(after, 3) : null,
    path:
      hz === 32 && frac === 0.2 && off === 0
        ? p.map((q) => [
            r(q.ms - end.ms, 3),
            r(
              (Math.atan2(
                Math.sin(q.yaw - end.yaw),
                Math.cos(q.yaw - end.yaw),
              ) *
                Math.cos(end.pitch)) /
                rad,
              4,
            ),
            r((q.pitch - end.pitch) / rad, 4),
          ])
        : undefined,
  };
}
function profile(a, t, hz) {
  if (hz < 32) return null;
  const main = burst(a, t);
  if (!main) return null;
  const v = (x) =>
    x
      ? { peak: x.vmax, reaccel: x.reaccel, distance: x.distance, eff: x.eff }
      : null;
  return {
    ...main,
    early: v(burst(a, t, 32, 0.2, 31.25)),
    lo: v(burst(a, t, 32, 0.1)),
    hi: v(burst(a, t, 32, 0.3)),
    native: v(burst(a, t, hz)),
  };
}

module.exports = {
  burst,
  profile,
  features,
  windowed,
  at,
  delta,
  rad,
  measureOneFlick,
  OneFlickTracker,
};
