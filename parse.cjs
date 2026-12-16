const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process");
const root = path.join(__dirname, "cache/dem"),
  cache = path.join(__dirname, "cache/parsed");
fs.mkdirSync(cache, { recursive: true });
const jobs = fs.readdirSync(root).filter((f) => f.endsWith(".dem"));
function run(f) {
  const file = path.join(root, f),
    id = f.slice(0, -4),
    info = require("./data/legacy-sources.json").find((x) => x.file === f);
  if (
    !info ||
    require("crypto")
      .createHash("sha256")
      .update(fs.readFileSync(file))
      .digest("hex") !== info.sha256
  )
    throw Error("Invalid demo " + f);
  const out = path.join(cache, id),
    people = info.players,
    ix = new Map(people.map((p, i) => [p, i]));
  const rec = {
    id,
    people,
    game: info.game,
    map: info.map,
    events: [],
    hz: 64,
  };
  const fd = fs.openSync(out + ".bin", "w"),
    buf = Buffer.alloc(32 * 8192);
  let offset = 0,
    rows = 0;
  function write(t, i, team, alive, yaw, pitch, x, y, z) {
    if (
      i === undefined ||
      !(team === 2 || team === 3) ||
      !Number.isFinite(yaw + pitch)
    )
      return;
    buf.writeInt32LE(t, offset);
    buf[offset + 4] = i;
    buf[offset + 5] = team;
    buf[offset + 6] = alive ? 1 : 0;
    buf.writeFloatLE(yaw, offset + 8);
    buf.writeFloatLE(pitch, offset + 12);
    buf.writeFloatLE(x, offset + 16);
    buf.writeFloatLE(y, offset + 20);
    buf.writeFloatLE(z, offset + 24);
    offset += 32;
    rows++;
    if (offset === buf.length) {
      fs.writeSync(fd, buf);
      offset = 0;
    }
  }
  function finish() {
    if (offset) fs.writeSync(fd, buf, 0, offset);
    fs.closeSync(fd);
    if (rows < 10000 || rec.events.length < 100) throw Error(id + " empty");
    rec.rows = rows;
    fs.writeFileSync(out + ".json", JSON.stringify(rec));
    console.log(id, rec.hz, rows, rec.events.length);
  }
  const types = [
    "round_start",
    "round_end",
    "round_freeze_end",
    "weapon_fire",
    "player_hurt",
    "player_death",
  ];
  if (info.game === "CSGO") {
    const { DemoFile } = require("demofile"),
      d = new DemoFile();
    const who = (uid) => ix.get(d.entities.getByUserId(uid)?.name);
    for (const kind of types)
      d.gameEvents.on(kind, (e) => {
        rec.events.push([
          d.currentTick,
          kind,
          who(e.userid),
          who(e.attacker),
          e.weapon,
          !!d.gameRules?.isWarmup,
        ]);
      });
    d.on("tickend", (t) => {
      if (t <= 0) return;
      for (const p of d.players) {
        if (p.teamNumber !== 2 && p.teamNumber !== 3) continue;
        const { yaw, pitch } = p.eyeAngles,
          { x, y, z } = p.position;
        write(t, ix.get(p.name), p.teamNumber, p.isAlive, yaw, pitch, x, y, z);
      }
    });
    d.on("error", (e) => {
      throw e;
    });
    d.on("end", (e) => {
      if (e.error || e.incomplete) throw e.error || Error("incomplete");
      rec.hz = Math.round(d.tickRate);
      finish();
    });
    d.parseStream(fs.createReadStream(file));
  } else {
    const p = require("@laihoe/demoparser2");
    for (const e of p.parseEvents(file, types, [], ["is_warmup_period"]))
      rec.events.push([
        e.tick,
        e.event_name,
        ix.get(e.user_name),
        ix.get(e.attacker_name),
        e.weapon,
        e.is_warmup_period,
      ]);
    const data = p.parseTicks(
      file,
      ["yaw", "pitch", "is_alive", "team_num", "X", "Y", "Z"],
      null,
      null,
      true,
    );
    for (let j = 0; j < data.tick.length; j++)
      write(
        data.tick[j],
        ix.get(data.name[j]),
        data.team_num[j],
        data.is_alive[j],
        data.yaw[j],
        data.pitch[j],
        data.X[j],
        data.Y[j],
        data.Z[j],
      );
    finish();
  }
}
if (process.argv[2]) run(process.argv[2]);
else {
  const queue = jobs
    .filter((f) => !fs.existsSync(path.join(cache, f.slice(0, -4) + ".json")))
    .sort(
      (a, b) =>
        fs.statSync(path.join(root, a)).size -
        fs.statSync(path.join(root, b)).size,
    );
  function next() {
    if (!queue.length) return;
    const child = spawn(process.execPath, [__filename, queue.shift()], {
      stdio: "inherit",
      env: { ...process.env, RAYON_NUM_THREADS: "3" },
    });
    child.on("exit", (code) => {
      if (code !== 0) process.exitCode = 1;
      next();
    });
  }
  next();
  next();
}
