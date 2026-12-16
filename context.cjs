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
// Draw five complete replay files with replacement within each map.
function uncertainty(focus) {
  const groups = Object.values(Object.groupBy(focus, (x) => x.map)).map((g) =>
    Object.values(Object.groupBy(g, (x) => x.id)),
  );
  if (groups.length !== 8 || groups.some((g) => g.length !== 5))
    throw Error("check strata");
  let seed = 20261216;
  const draw = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * 5);
  };
  const trials = Array.from({ length: 2000 }, () => {
    const a = groups.flatMap((g) => g.flatMap(() => g[draw()]));
    return [
      median(a.map((x) => x.vmax)),
      median(a.map((x) => x.ms)),
      (100 * a.filter((x) => x.reaccel).length) / a.length,
    ];
  });
  return ["vmax", "ms", "againPct"].map((metric, i) => {
    const a = trials.map((x) => x[i]).sort((a, b) => a - b);
    return { metric, low: round(a[49]), high: round(a[1949]) };
  });
}
module.exports = { snapshot, uncertainty };
