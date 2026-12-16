// Auxiliary video library. Keep the study sample unchanged.
const fs = require("fs"),
  z = require("zlib"),
  { profile, rad } = require("./motion.cjs");
const rev = "8d7deddcd30c081fb197b75f58b4a0fba1117b9d";
function rows() {
  const examples = JSON.parse(
    z.gunzipSync(fs.readFileSync("data/open-pov.json.gz")),
  );
  const output = [];
  for (const x of examples) {
    const m = profile(
      x.angles.map(([y, p], i) => ({
        ms: (i - 34) * 15.625,
        yaw: y * rad,
        pitch: p * rad,
      })),
      0,
      64,
    );
    if (!m) continue;
    const { id, player, match, round, tick, slot, bytes, key } = x;
    const { path, distance, ms, vmax, reaccel } = m;
    const track = [];
    const last = Math.floor((tick - x.start) / 2),
      first = Math.floor((tick - x.start - ms * 0.064) / 2);
    for (let i = first; i <= last; i++) {
      const t = x.start + 2 * i;
      const [y, p] = x.angles[t - tick + 34].map((a) => a * rad);
      const c = Math.cos(y),
        s = Math.sin(y),
        cp = Math.cos(p),
        sp = Math.sin(p);
      track.push([
        t,
        i,
        [s, -c, 0],
        [sp * c, sp * s, cp],
        [c * cp, s * cp, -sp],
        0.75,
        4 / 3,
      ]);
    }
    const file =
      "rounds/match_id=" +
      id +
      "/map_name=" +
      x.map +
      "/round=" +
      String(round).padStart(2, "0") +
      "/player=" +
      String(slot).padStart(2, "0") +
      "/video.mp4";
    output.push({
      source: "pov",
      contact: x.events.includes(tick),
      eventNear: x.events.some((k) => k >= tick && k - tick <= 6),
      id: key,
      map: x.map.slice(3),
      match,
      round,
      player,
      tick,
      rate: 64,
      bytes,
      file,
      track,
      path,
      distance,
      ms,
      vmax,
      reaccel,
    });
  }
  return output.sort(
    (a, b) =>
      a.player.localeCompare(b.player, "en") ||
      Number(b.ms >= 125) - Number(a.ms >= 125) ||
      Number(b.eventNear) - Number(a.eventNear) ||
      a.bytes - b.bytes ||
      a.tick - b.tick,
  );
}
module.exports = { rows, rev };
if (require.main === module) {
  const all = rows();
  const picks = Object.values(Object.groupBy(all, (r) => r.player)).map(
    (g) => g[0],
  );
  console.log(
    all.length,
    picks.map((r) => [r.player, r.bytes, r.tick, r.ms]),
  );
  fs.writeFileSync("cache/selected-pov.json", JSON.stringify(picks));
}
