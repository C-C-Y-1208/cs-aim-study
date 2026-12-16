const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { rad, delta, burst } = require("./motion.cjs");
process.chdir(__dirname);
const outputs = [
  "summary.json",
  "segments.csv",
  "videos.csv",
  "players.csv",
  "recordings.csv",
  "native64.csv",
  "orientation.csv",
  "sampling.csv",
  "index.html",
  "index.zh-CN.html",
  "players.zh-CN.csv",
  "data/players-32hz.zh-CN.csv",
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
assert.equal(s.flow[2], s.context.all.d250.count);
const players = fs
  .readFileSync("players.csv", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => line.split(","));
assert.deepEqual(
  [3, 4, 5].map((i) => players.reduce((n, p) => n + Number(p[i]), 0)),
  [1198, 342, 61],
);
assert.equal(players.length, 38);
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
const cn = fs.readFileSync("index.zh-CN.html", "utf8");
for (const text of [
  "zh-Hans",
  "瞄准回放",
  "正在下载",
  "正在解码视频",
  "视频加载失败",
  "正在读取缓存",
])
  assert(cn.includes(text), text);
for (const key of Object.keys(require("./zh-CN.json")))
  assert(!cn.includes(key), key);
for (const file of ["players", "data/players-32hz"])
  assert.equal(
    fs
      .readFileSync(file + ".csv", "utf8")
      .replaceAll("\r", "")
      .split("\n")
      .slice(1)
      .join("\n"),
    fs
      .readFileSync(file + ".zh-CN.csv", "utf8")
      .split("\n")
      .slice(1)
      .join("\n"),
  );

assert(
  !src.includes("__TRAJECTORY_DATA__") &&
    !src.includes("__CLIP_DATA__") &&
    !src.includes("__POV_WORKER__"),
);
assert.equal(
  src.split("data:image/jpeg;base64,").length - 1,
  102 +
    JSON.parse(
      require("zlib").gunzipSync(fs.readFileSync("frames/players.json.gz")),
    ).reduce((n, c) => n + c.frames.length, 0) +
    JSON.parse(
      require("zlib").gunzipSync(fs.readFileSync("frames/extra.json.gz")),
    ).reduce((n, c) => n + c.frames.length, 0),
);
for (const [name, n] of [
  ["videos", 556],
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
