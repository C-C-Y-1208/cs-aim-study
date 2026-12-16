// Include very small movements. Reference = camera direction at the recorded event.
const { delta, rad } = require("./motion.cjs");
const round = (x) => +x.toFixed(2);
const median = (a) => {
  a.sort((a, b) => a - b);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
function snapshot(hf) {
  const all = hf.flatMap((d) =>
    d.rows.map(([round, player, tick, hit, y, p]) => {
      const at = (i) => ({ yaw: y.at(i) * rad, pitch: p.at(i) * rad });
      const dist = (k) => delta(at(-1 - k), at(-1));
      return {
        id: d.id,
        map: d.map,
        round,
        player,
        tick,
        hit,
        d250: dist(16),
        d125: dist(8),
      };
    }),
  );
  const stats = (a) =>
    Object.fromEntries(
      ["d250", "d125"].map((k) => [
        k,
        {
          count: a.length,
          median: round(median(a.map((x) => x[k]))),
          within2: a.filter((x) => x[k] <= 2).length,
          within4: a.filter((x) => x[k] <= 4).length,
        },
      ]),
    );
  return {
    all,
    summary: {
      all: stats(all),
      contact: stats(all.filter((x) => x.hit)),
      rest: stats(all.filter((x) => !x.hit)),
    },
  };
}
// Keep all recordings (including those with zero selected turns) in their map.
function uncertainty(focus, sources, context) {
  const turns = Object.groupBy(focus, (x) => x.id);
  const totals = new Map(
    sources.map((s) => [s.id, { rows: turns[s.id] ?? [], n: 0, close: 0 }]),
  );
  for (const x of context)
    if (x.hit && totals.has(x.id)) {
      const s = totals.get(x.id);
      s.n++;
      if (x.d250 <= 4) s.close++;
    }
  const groups = Object.values(Object.groupBy(sources, (s) => s.map)).map((g) =>
    Object.keys(Object.groupBy(g, (s) => s.id)).map((id) => totals.get(id)),
  );
  if (groups.length !== 8) throw Error("check strata");
  let seed = 20261216;
  const draw = (size) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * size);
  };
  const trials = Array.from({ length: 2000 }, () => {
    const a = [];
    let close = 0,
      n = 0;
    for (const g of groups)
      for (let i = 0; i < g.length; i++) {
        const s = g[draw(g.length)];
        a.push(...s.rows);
        close += s.close;
        n += s.n;
      }
    return [
      median(a.map((x) => x.vmax)),
      median(a.map((x) => x.ms)),
      (100 * a.filter((x) => x.reaccel).length) / a.length,
      (100 * close) / n,
    ];
  });
  return ["vmax", "ms", "againPct", "within4Pct"].map((metric, i) => {
    const a = trials.map((x) => x[i]).sort((a, b) => a - b);
    return { metric, low: round(a[49]), high: round(a[1949]) };
  });
}
module.exports = { snapshot, uncertainty };
