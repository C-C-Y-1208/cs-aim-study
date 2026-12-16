const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { rad, delta, burst } = require("./motion.cjs");
process.chdir(__dirname);
const outputs = [
  "summary.json",
  "segments.csv",
  "recordings.csv",
  "native64.csv",
  "orientation.csv",
  "sampling.csv",
  "index.html",
];
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const before = outputs.map(hash);
execFileSync(process.execPath, ["build.cjs"], { stdio: "inherit" });
assert.deepEqual(
  outputs.map(hash),
  before,
  "Results differ. Inspect git diff.",
);
const s = require("./summary.json");
assert.equal(s.rounds, 6508);
assert.deepEqual(s.flow, [964257, 147490, 147184]);
assert.deepEqual(
  [s.hf.all.n, s.hf.mid.n, s.hf.contact.n, s.hf.contact.again, s.native64.n],
  [38104, 10050, 2199, 388, 2199],
);
assert.equal(s.context.contact.d250.within4, 21514);
assert.equal(require("./data/sources.json").length, 318);
assert.equal(s.pilot.recordings, 40);
assert.equal(s.additional.recordings, 278);
assert.equal(s.pilot.n + s.additional.n, s.hf.contact.n);
assert.equal(s.pilot.again + s.additional.again, s.hf.contact.again);
assert.equal(
  s.pilot.events + s.additional.events,
  s.context.contact.d250.count,
);
assert.equal(
  s.pilot.within4 + s.additional.within4,
  s.context.contact.d250.within4,
);
assert.equal(s.flow[2], s.context.all.d250.count);
assert.deepEqual(
  s.pilot.uncertainty.slice(0, 3).map((x) => [x.low, x.high]),
  [
    [110.18, 122.39],
    [156.25, 218.75],
    [14.52, 22.01],
  ],
);
assert.deepEqual(
  [s.pilot.rounds, s.pilot.n, s.pilot.again, s.pilot.events, s.pilot.within4],
  [862, 317, 58, 4200, 2841],
);
assert.equal(s.sampling.original, 135);
assert.equal(
  Object.values(s.hf.maps).reduce((n, x) => n + x.n, 0),
  s.hf.contact.n,
);
assert.equal(s.hf.byAngle[1].n, s.hf.contact.n);
assert(
  Math.abs(
    delta({ yaw: 179 * rad, pitch: 0 }, { yaw: -179 * rad, pitch: 0 }) - 2,
  ) < 1e-7,
);
assert.deepEqual([s.demoRates[64].n, s.demoRates[128].n], [286, 912]);
for (const rate of [64, 128]) {
  const n = rate / 2,
    dt = 1000 / rate;
  const mock = Array.from({ length: n + 1 }, (_, i) => ({
    ms: (i - n) * dt,
    yaw: Math.min(10, Math.max(0, ((i - n) * dt + 125) * 0.096)) * rad,
    pitch: 0,
  }));
  const m = burst(mock, 0, rate);
  assert.equal(m.distance, 10);
  assert.equal(m.path.length, m.ms / dt + 1);
  assert.equal(m.vmax, 96);
  assert.equal(burst(mock.slice(1), 0, rate), null);
}
const src = fs.readFileSync("index.html", "utf8");
assert(!src.includes("__TRAJECTORY_DATA__") && !src.includes("__CLIP_DATA__"));
assert.equal(src.split("data:image/jpeg;base64,").length - 1, 102);
for (const [name, n] of [
  ["segments", s.hf.all.n + s.demo.all.n],
  ["orientation", s.flow[2]],
  ["native64", s.native64.n],
  ["recordings", 318],
  ["sampling", 593],
])
  assert.equal(
    fs
      .readFileSync(name + ".csv", "utf8")
      .trim()
      .split("\n").length,
    n + 1,
  );
console.log("OK: offline rebuild, counts, time gaps, angle wrap and HTML");
