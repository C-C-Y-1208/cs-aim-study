const { at, delta, measureOneFlick, OneFlickTracker } = require("./motion.cjs");
function app(d) {
  const tr = new OneFlickTracker(),
    rows = [];
  let a = [],
    last = -Infinity;
  for (const [k, t, aux, y, p, hit, targets] of d.events) {
    if (!["move", "frame", "shot"].includes(k)) continue;
    const pos = k === "move" ? { yaw: p, pitch: hit } : { yaw: y, pitch: p };
    a.push({ ...pos, ms: t });
    if (k !== "shot") {
      tr.aim(t, pos);
      continue;
    }
    const tg = targets.map(([id, rev, yaw, pitch, radius, verticalRadius]) => ({
      id,
      yaw,
      pitch,
      radius,
      verticalRadius,
    }));
    const goal =
      tg.find((g) => g.id === hit) ??
      tg.sort((u, v) => delta(u, pos) / u.radius - delta(v, pos) / v.radius)[0];
    const s = tr.shot(t, pos, tg, hit ?? undefined);
    if (s) {
      const line = {
        file: d.id,
        score: d.result.score,
        time: t,
        original: s,
        gap: t - last,
        contact: hit != null,
        down: {},
      };
      for (const hz of [16, 32, 64, 128]) {
        const phases = [];
        for (let phase = 0; phase < 8; phase++) {
          const q = [a[0]];
          for (
            let ms = a[0].ms + ((1 - phase / 8) * 1000) / hz;
            ms < t - 0.001;
            ms += 1000 / hz
          )
            q.push({ ...at(a, ms), ms });
          q.push(a.at(-1));
          const u = measureOneFlick(q, goal, line.contact);
          if (!u) throw Error("downsample");
          if (phase === 0)
            line.down[hz] = {
              landed: u.landed,
              first: u.endpoint,
              peak: u.peakDps,
              error: u.errorRadii,
            };
          phases.push(+u.landed);
        }
        line.down[hz].phases = phases;
      }
      rows.push(line);
    }
    last = t;
    a = [a.at(-1)];
  }
  const ref = d.result.oneFlick;
  if (ref)
    console.log(
      "App",
      d.result.score,
      rows.length,
      ref.count,
      rows.filter((a) => a.original.landed).length,
      ref.landed,
    );
  return rows;
}

module.exports = app;
