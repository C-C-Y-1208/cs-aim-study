// Offline build, Node 24. Each anonymous identifier is local to a map recording.
const fs = require("node:fs"),
  z = require("node:zlib"),
  assert = require("node:assert/strict");
const { rad, profile, burst } = require("./motion.cjs"),
  app = require("./control.cjs");
process.chdir(__dirname);
const read = (f) =>
  z.gunzipSync(fs.readFileSync("data/" + f + ".gz")).toString();
const hf = read("hf.jsonl")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
const old = JSON.parse(read("legacy.json")),
  sources = require("./data/sources.json");
assert.deepEqual(
  hf.map((x) => x.id),
  sources.map((x) => x.id),
);
assert.equal(
  new Set([
    ...sources.map((x) => x.demo_sha256),
    ...require("./data/legacy-sources.json").map((x) => x.sha256),
  ]).size,
  sources.length + 13,
);
const out = (file, text) =>
  fs.writeFileSync(file, text.replaceAll("\r\n", "\n"));
const csv = (file, rows) =>
  out(
    file,
    [
      Object.keys(rows[0]).join(","),
      ...rows.map((row) =>
        Object.values(row)
          .map((x) => (typeof x === "string" ? JSON.stringify(x) : x))
          .join(","),
      ),
    ].join("\n") + "\n",
  );
const near = (x) => x.distance >= 8 && x.distance <= 12;
const rows = [];
const native64 = [];
function collect(source, d, player, round, tick, contact, angles, rate) {
  if (source === "hf" && contact) {
    const v = burst(angles, 0, 64);
    if (v && near(v))
      native64.push({
        id: d.id,
        map: d.map,
        round,
        player,
        tick,
        distance: v.distance,
        vmax: v.vmax,
        ms: v.ms,
        eff: v.eff,
        reaccel: v.reaccel,
      });
  }
  const m = profile(angles, 0, rate);
  if (!m) return;
  const {
    distance,
    travel,
    eff,
    ms,
    vmax,
    reaccel,
    path,
    lo,
    hi,
    early,
    coarse,
  } = m;
  assert(
    path.length >= 4 &&
      path.every(
        (v, i) => v[0] === (i * 1000) / rate - ms && v.every(Number.isFinite),
      ) &&
      eff <= 1.0001 &&
      distance >= 4 &&
      distance <= 20,
  );
  rows.push({
    source,
    rate,
    id: d.id,
    map: d.map.slice(3),
    player,
    round,
    tick,
    contact,
    distance,
    travel,
    eff,
    ms,
    vmax,
    reaccel,
    path,
    lo,
    hi,
    early,
    coarse,
  });
}
for (const d of old)
  for (const [player, t, hit, a] of d.windows)
    collect(
      "demo",
      d,
      player,
      "",
      t,
      hit,
      a.map(([ms, yaw, pitch, dead]) => ({ ms, yaw, pitch, dead })),
      d.rate,
    );
for (const d of hf)
  for (const [round, p, t, hit, y, a] of d.rows) {
    assert(y.length === 35 && a.length === 35);
    collect(
      "hf",
      d,
      "P" + p,
      round,
      t,
      hit,
      y.map((v, i) => ({
        ms: (i - 34) * 15.625,
        yaw: v * rad,
        pitch: a[i] * rad,
      })),
      64,
    );
  }
assert.equal(
  new Set(rows.map((x) => [x.id, x.round, x.player, x.tick].join("/"))).size,
  rows.length,
);
const med = (g, f) => {
  let a = g.map(f).sort((a, b) => a - b);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
const fmt = (n) => +n.toFixed(1);
function stats(g) {
  if (!g.length) return { n: 0 };
  const q = (k, p) => {
    const a = g.map((x) => x[k]).sort((a, b) => a - b),
      i = (a.length - 1) * p;
    return fmt(
      a[Math.floor(i)] + (i % 1) * (a[Math.ceil(i)] - a[Math.floor(i)]),
    );
  };
  return {
    n: g.length,
    files: new Set(g.map((x) => x.id)).size,
    speed: [0.25, 0.5, 0.75].map((p) => q("vmax", p)),
    ms: [0.25, 0.5, 0.75].map((p) => q("ms", p)),
    straight: fmt(med(g, (x) => x.eff) * 100),
    again: g.filter((x) => x.reaccel).length,
    percent: fmt((100 * g.filter((x) => x.reaccel).length) / g.length),
  };
}
const statsBySource = {};
for (const source of ["demo", "hf"]) {
  const a = rows.filter((x) => x.source === source),
    b = a.filter(near),
    c = b.filter((x) => x.contact);
  const bands = [
    (x) => x.distance < 8,
    near,
    (x) => x.distance > 12 && x.distance <= 16,
    (x) => x.distance > 16,
  ];
  statsBySource[source] = {
    all: stats(a),
    mid: stats(b),
    contact: stats(c),
    byAngle: bands.map((fn) => stats(a.filter(fn).filter((x) => x.contact))),
    maps: Object.fromEntries(
      Object.entries(Object.groupBy(a, (x) => x.map)).map(([map, g]) => [
        map,
        stats(g.filter(near).filter((x) => x.contact)),
      ]),
    ),
  };
}

const checks = {};
const focus = rows.filter((x) => x.source === "hf" && near(x) && x.contact);
for (const k of ["lo", "hi", "early", "coarse"]) {
  const g = focus.filter((x) => x[k] && near(x[k]));
  const pair = (f) => [fmt(med(g, (x) => f(x))), fmt(med(g, (x) => f(x[k])))];
  checks[k] = {
    n: g.length,
    speed: pair((x) => x.vmax ?? x.peak),
    again: [
      g.filter((x) => x.reaccel).length,
      g.filter((x) => x[k].reaccel).length,
    ],
  };
}
const control = JSON.parse(read("control.json")).flatMap((d) => {
  const g = app(d);
  assert.equal(g.length, d.result.oneFlick.count);
  assert.equal(
    g.filter((x) => x.original.landed).length,
    d.result.oneFlick.landed,
  );
  return g;
});
assert.equal(control.length, 593);
const sampling = {
  n: control.length,
  original: control.filter((x) => x.original.landed).length,
};
for (const h of [16, 32, 64, 128])
  sampling[h] = Array.from(
    { length: 8 },
    (_, j) => control.filter((x) => x.down[h].phases[j]).length,
  );
const summary = {
  rounds: sources.reduce((n, s) => n + s.rounds, 0),
  flow: [0, 1, 2].map((i) => hf.reduce((n, x) => n + x.counts[i], 0)),
  ...statsBySource,
  demoRates: Object.fromEntries(
    [64, 128].map((rate) => [
      rate,
      stats(rows.filter((x) => x.source === "demo" && x.rate === rate)),
    ]),
  ),
  checks,
  sampling,
};
const { snapshot, uncertainty } = require("./context.cjs");
const context = snapshot(hf);
summary.context = context.summary;
const named = Object.groupBy(
  rows.filter((x) => x.source === "demo"),
  (x) => x.player,
);
csv(
  "players.csv",
  Object.keys(named)
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), "en"))
    .map((player) => {
      const g = named[player],
        mid = g.filter(near),
        m = stats(mid);
      return {
        選手: player,
        "取樣 Hz": [...new Set(g.map((x) => x.rate))]
          .sort((a, b) => a - b)
          .join("/"),
        回放數: new Set(g.map((x) => x.id)).size,
        "4–20°": g.length,
        "8–12°": mid.length,
        其中同刻命中: mid.filter((x) => x.contact).length,
        "峰速中位 °/s": m.speed?.[1],
        "耗時中位 ms": m.ms?.[1],
        "直線率中位 %": m.straight,
        再次加速次數: m.again,
        "再次加速 %": m.percent,
      };
    }),
);
summary.uncertainty = uncertainty(focus, sources, context.all);
summary.native64 = stats(native64);
assert.deepEqual(summary.native64, summary.hf.contact);
csv("native64.csv", native64);
csv(
  "recordings.csv",
  sources.map((s) => {
    const g = focus.filter((x) => x.id === s.id);
    return {
      id: s.id,
      map: s.map,
      rounds: s.rounds,
      turns: g.length,
      again: g.filter((x) => x.reaccel).length,
    };
  }),
);
csv("orientation.csv", context.all);
out("summary.json", JSON.stringify(summary, null, 2) + "\n");
csv(
  "segments.csv",
  rows.map(({ path, lo, hi, early, coarse, ...row }) => row),
);
csv(
  "sampling.csv",
  control.map((x) => ({
    run: x.file,
    ms: x.time,
    original: +x.original.landed,
    ...Object.fromEntries(
      [16, 32, 64, 128].flatMap((h) =>
        x.down[h].phases.map((y, i) => ["hz" + h + "_" + i, y]),
      ),
    ),
  })),
);
console.log(
  JSON.stringify({
    ...summary,
    demo: summary.demo.contact,
    hf: { ...summary.hf, maps: undefined },
  }),
);

const clips = require("./frames/camera.json").map(({ tick, track }) => {
  const row = rows.find(
    (x) => x.id === "0312516b8d" && x.tick === tick && x.contact,
  );
  assert.equal(track.at(-1)[0], tick);
  assert.equal(track.length, 17);
  const frames = track.map(([t, frame, right, up, forward], i) => {
    assert.equal(t, tick + 2 * (i - 16));
    assert(Math.abs(Math.hypot(...forward) - 1) < 1e-5);
    const img = fs.readFileSync(
      "frames/" + tick + "-" + String(i).padStart(2, "0") + ".jpg",
    );
    return "data:image/jpeg;base64," + img.toString("base64");
  });
  assert(row.ms <= 500 && row.rate === 64);
  return {
    id: row.id,
    round: row.round,
    player: row.player,
    tick,
    track,
    frames,
  };
});
for (const c of JSON.parse(
  z.gunzipSync(fs.readFileSync("frames/extra.json.gz")),
)) {
  const r = rows.find(
    (x) =>
      x.id === c.id &&
      x.player === c.player &&
      x.round === c.round &&
      x.tick === c.tick,
  );
  assert(
    r &&
      c.frames.length === c.track.length &&
      c.track[0][0] <= r.tick - r.ms * 0.064 &&
      c.track.at(-1)[0] >= r.tick - 1,
  );
  clips.push(c);
}
const videoRows = require("./open-pov.cjs").rows();
const videos = JSON.parse(
  z.gunzipSync(fs.readFileSync("frames/players.json.gz")),
);
for (const r of videoRows) {
  const found = videos.find((c) => c.id === r.id && c.tick === r.tick);
  if (found) {
    assert.equal(found.frames.length, r.track.length);
    clips.push({ ...found, track: r.track, round: r.round, player: r.player });
  }
}
assert.equal(videos.length, 16);
csv(
  "videos.csv",
  videoRows.map(({ id, player, match, map, round, tick, ms, file }) => ({
    player,
    match,
    map,
    round,
    tick,
    ms,
    media_id: id,
    embedded: videos.some((c) => c.id === id && c.tick === tick),
    url:
      "https://huggingface.co/datasets/blanchon/opencs2_dataset/resolve/" +
      require("./open-pov.cjs").rev +
      "/" +
      file,
  })),
);

const cn = require("./zh-CN.json");
const translate = (text) =>
  text.replace(/[\u3400-\u9fff]+/g, (k) => cn[k] ?? k);
for (const name of ["players.csv", "data/players-32hz.csv"]) {
  const [header, ...body] = fs.readFileSync(name, "utf8").split("\n");
  out(
    name.replace(".csv", ".zh-CN.csv"),
    [translate(header), ...body].join("\n"),
  );
}
const template = fs
  .readFileSync("viewer.html", "utf8")
  .replace('"__POV_WORKER__"', () =>
    JSON.stringify(fs.readFileSync("pov-worker.bundle.js", "utf8")).replaceAll(
      "<",
      "\\u003c",
    ),
  );
const clipData = JSON.stringify(clips);
const trajectories = JSON.stringify(
  z
    .gzipSync(
      JSON.stringify([
        ...videoRows,
        ...rows.map(({ lo, hi, early, coarse, ...r }) => r),
      ]),
    )
    .toString("base64"),
);
for (const [file, html] of [
  ["index.html", template],
  ["index.zh-CN.html", translate(template).replace("zh-Hant", "zh-Hans")],
]) {
  out(
    file,
    html
      .replace('"__CLIP_DATA__"', () => clipData)
      .replace('"__TRAJECTORY_DATA__"', () => trajectories),
  );
}
