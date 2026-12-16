// For regenerating the compact historical inputs from parser output
const fs = require("fs"),
  path = require("path"),
  z = require("zlib");
const { rad, windowed } = require("./motion.cjs");
const cache = process.argv[2] || "cache/parsed";
let windows = [];
function analyzeDemo(file) {
  const rec = JSON.parse(fs.readFileSync(path.join(cache, file)));
  const { people, hz, events, id } = rec;
  const data = fs.readFileSync(path.join(cache, id + ".bin"));
  if (data.length !== rec.rows * 32) throw Error("size");
  const players = people.map(() => []),
    dts = {};
  for (let i = 0; i < data.length; i += 32) {
    const t = data.readInt32LE(i),
      p = players[data[i + 4]],
      before = p.at(-1);
    if (before != null) {
      const dt = t - data.readInt32LE(before);
      if (dt === 0) {
        p.pop();
      } else if (dt < 0) throw Error("ticks " + id);
      else dts[dt] = (dts[dt] || 0) + 1;
    }
    p.push(i);
  }
  const step = +Object.keys(dts).sort((a, b) => dts[b] - dts[a])[0],
    rate = hz / step;
  const from = (index, finish) => {
    const ar = players[index];
    let lo = 0,
      hi = ar.length;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (data.readInt32LE(ar[m]) <= finish) lo = m + 1;
      else hi = m;
    }
    const a = [];
    for (let j = lo - 1; j >= 0; j--) {
      const i = ar[j],
        tick = data.readInt32LE(i);
      if (tick < finish - hz * 0.57) break;
      const pitch = data.readFloatLE(i + 12) * rad;
      a.push({
        ms: ((tick - finish) * 1000) / hz,
        yaw: data.readFloatLE(i + 8) * rad,
        pitch: Math.atan2(Math.sin(pitch), Math.cos(pitch)),
        dead: !data[i + 6],
        team: data[i + 5],
      });
    }
    return a.reverse();
  };
  let active = false,
    start = 0;
  const recent = people.map(() => -Infinity);
  const outcomes = new Map(),
    hasHurt = events.some((x) => x[1] === "player_hurt");
  const key = (t, i) => t * 20 + i;
  for (let [t, type, user, attacker, tag, warm] of events) {
    if (warm || attacker == null || attacker === user || user == null) continue;
    if (type === "player_hurt" || type === "player_death")
      outcomes.set(key(t, attacker), user);
  }

  for (const [t, type, i, att, tag, warm] of events) {
    if (warm) continue;
    if (type === "round_start" || type === "round_end") active = false;
    if (type === "round_freeze_end") {
      active = true;
      start = t;
    }
    if (!active || type !== "weapon_fire" || i == null) continue;
    const gap = (t - recent[i]) / hz;
    recent[i] = t;
    if (
      gap < 0.375 ||
      t - start < hz * 0.375 ||
      /knife|bayonet|grenade|flashbang|decoy|molotov|taser|incendiary/i.test(
        tag,
      )
    )
      continue;

    const a = from(i, t),
      v = outcomes.get(key(t, i));
    const contact = v != null && from(v, t).at(-1)?.team !== a.at(-1)?.team;

    const p = windowed(a, 0, rate);
    if (!p) continue;

    if (gap >= 0.53125 && t - start >= hz * 0.53125) {
      windows.push([
        people[i],
        t,
        contact,
        a.map((p) => [p.ms, p.yaw, p.pitch, +p.dead]),
      ]);
    }
  }
  return { summary: { id, rate } };
}

const records = require("./data/legacy-sources.json").map((info) => {
  windows = [];
  const { summary } = analyzeDemo(info.file.slice(0, -4) + ".json");
  return { id: summary.id, rate: summary.rate, map: info.map, windows };
});
fs.writeFileSync("data/legacy.json.gz", z.gzipSync(JSON.stringify(records)));
