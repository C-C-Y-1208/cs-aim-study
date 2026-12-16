const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { rad, delta, burst } = require("./motion.cjs");
process.chdir(__dirname);
const outputs = [
  "summary.json",
  "segments.csv",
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
assert.deepEqual(s.flow, [126007, 19174, 19141]);
assert.deepEqual(
  [s.hf.all.n, s.hf.mid.n, s.hf.contact.n, s.hf.contact.again],
  [4679, 1302, 297, 48],
);
assert.equal(s.sampling.original, 135);
assert.equal(s.context.contact.d250.count, 4200);
assert.equal(s.context.contact.d250.within4, 2841);
assert.equal(
  s.hf.byAngle.reduce((a, g) => a + g.n, 0),
  1050,
);
assert(
  Math.abs(
    delta({ yaw: 179 * rad, pitch: 0 }, { yaw: -179 * rad, pitch: 0 }) - 2,
  ) < 1e-7,
);
const mock = Array.from({ length: 17 }, (_, i) => ({
  ms: (i - 16) * 31.25,
  yaw: Math.min(10, Math.max(0, (i - 12) * 3)) * rad,
  pitch: 0,
}));
assert.equal(burst(mock, 0).distance, 10);
assert.equal(burst(mock.slice(1), 0), null);
const src = fs.readFileSync("index.html", "utf8");
assert(!src.includes("__TRAJECTORY_DATA__") && !src.includes("__CLIP_DATA__"));
assert.equal(src.split("data:image/jpeg;base64,").length - 1,102);
for (const [name, n] of [
  ["segments", 6728],
  ["orientation", 19141],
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
