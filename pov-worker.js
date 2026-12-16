import { parquetMetadata, parquetReadObjects } from "hyparquet";
import { decompress } from "fzstd";
const base =
  "https://huggingface.co/datasets/ArnieRamesh/CounterStrike-Dataset/resolve/2118d56506e5382ca70604e3771ad183bb7ed35a/";
const compressors = { ZSTD: (buf) => decompress(buf) };
const status = (text) => postMessage({ text });
function request(q) {
  return new Promise((resolve, reject) => {
    q.onsuccess = () => resolve(q.result);
    q.onerror = () => reject(q.error);
  });
}
async function openCache() {
  const q = indexedDB.open("cs-aim-study-video-v1", 1);
  q.onupgradeneeded = () => q.result.createObjectStore("files");
  return request(q);
}

async function receive(res, text, total) {
  const reader = res.body.getReader();
  const buffer = total ? new Uint8Array(total) : null,
    chunks = [];
  let loaded = 0,
    last = performance.now();
  const samples = [[last, 0]];
  for (;;) {
    const { value, done } = await reader.read();
    if (!done) {
      if (buffer) buffer.set(value, loaded);
      else chunks.push(value);
      loaded += value.byteLength;
    }
    const now = performance.now();
    if (done || now - last >= 125) {
      while (samples.length > 1 && samples[1][0] < now - 1200) samples.shift();
      const [start, bytes] = samples[0];
      const speed = ((loaded - bytes) * 1000) / Math.max(1, now - start);
      postMessage({ text, loaded, total, speed });
      samples.push([now, loaded]);
      last = now;
    }
    if (done) break;
  }
  if (buffer && total !== loaded) throw Error("incomplete response");
  return buffer ? buffer.buffer : new Blob(chunks).arrayBuffer();
}
async function load(path, range, size, player) {
  const url = size
    ? "https://huggingface.co/datasets/blanchon/opencs2_dataset/resolve/8d7deddcd30c081fb197b75f58b4a0fba1117b9d/" +
      path
    : base + path + (range ? "?offset=" + range[0] : "");
  const cache = await openCache().catch(() => null);
  const store = () =>
    cache.transaction("files", "readonly").objectStore("files");
  try {
    const saved = cache && (await request(store().get(url)));
    if (
      saved &&
      (size
        ? saved.byteLength === size
        : !range || saved.byteLength === range[1])
    )
      return saved;
    const text = player
      ? "正在下載 " + player + " 的回放…"
      : path.endsWith("cameras.parquet")
        ? "正在下載相機資料…"
        : "正在下載回放索引…";
    const expected = size || range?.[1] || 0;
    postMessage({ text, loaded: 0, total: expected, speed: 0 });
    const headers = range
      ? { Range: "bytes=" + range[0] + "-" + (range[0] + range[1] - 1) }
      : {};
    const res = await fetch(url, {
      headers,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(90000),
    });
    if (res.status !== (range ? 206 : 200)) {
      await res.body?.cancel();
      throw Error("HTTP " + res.status);
    }
    const total =
      expected ||
      (res.headers.get("Content-Encoding")
        ? 0
        : Number(res.headers.get("Content-Length")));
    const data = await receive(res, text, total);
    if (
      range || size
        ? data.byteLength !== (size || range[1]) ||
          new DataView(data).getUint32(4) !== 0x66747970
        : new DataView(data).getUint32(0) !== 0x50415231
    )
      throw Error("invalid data");
    if (cache)
      try {
        const keys = await request(store().getAllKeys());
        const tx = cache.transaction("files", "readwrite"),
          table = tx.objectStore("files");
        for (const key of keys
          .filter(
            (k) =>
              k.endsWith(".mp4") === !!size &&
              k.includes("/shards/") === !!range &&
              k.includes("/cameras.") === url.includes("/cameras."),
          )
          .slice(0, -(range ? 4 : 2)))
          table.delete(key);
        await request(table.put(data, url));
      } catch {}
    return data;
  } finally {
    cache?.close();
  }
}
async function getTrack(r, key, part) {
  const file = await load("labels/" + part + "cameras.parquet");
  status("對齊畫格…");
  const metadata = parquetMetadata(file),
    groups = metadata.row_groups;
  const first = r.tick - Math.round(r.ms * 0.064);
  let offset = 0;
  const data = [];
  for (const g of groups) {
    const rowStart = offset;
    offset += Number(g.num_rows);
    const sample = g.columns[0].meta_data.statistics,
      t = g.columns[4].meta_data.statistics;
    if (
      sample.min_value > key ||
      sample.max_value < key ||
      Number(t.min_value) > r.tick ||
      Number(t.max_value) < first - 1
    )
      continue;
    const batch = await parquetReadObjects({
      file,
      metadata,
      compressors,
      rowStart,
      rowEnd: offset,
      columns: [
        "sample_key",
        "camera_kind",
        "tick",
        "frame_idx",
        "view_matrix",
        "projection",
      ],
    });
    for (const a of batch) {
      const tick = Number(a.tick);
      if (
        a.sample_key !== key ||
        a.camera_kind !== "pov" ||
        tick < first - 1 ||
        tick > r.tick
      )
        continue;
      const v = Array.from(a.view_matrix),
        p = a.projection;
      data.push([
        tick,
        Number(a.frame_idx),
        v.slice(0, 3),
        v.slice(4, 7),
        v.slice(8, 11).map((n) => -n),
        p[0],
        p[5],
      ]);
    }
  }
  data.sort((a, b) => a[0] - b[0]);
  if (
    !data.length ||
    data[0][0] > first ||
    data.at(-1)[0] < r.tick - 1 ||
    data.some(([t, i], j) => t !== data[0][0] + j * 2 || i !== data[0][1] + j)
  )
    throw Error("alignment");
  return data;
}
self.onmessage = async ({ data: r }) => {
  try {
    if (r.source === "pov") {
      status("正在讀取快取…");
      const video = await load(r.file, null, r.bytes, r.player);
      postMessage({ video, track: r.track }, [video]);
      return;
    }
    const part = "map=de_" + r.map + "/match=" + r.id + "/";
    const key =
      "match_" +
      r.id +
      "__r" +
      String(r.round).padStart(3, "0") +
      "_p" +
      r.player.slice(1).padStart(2, "0");
    status("讀取回放索引…");
    const file = await load("indexes/members/" + part + "members.parquet");
    const info = (await parquetReadObjects({ file, compressors })).find(
      (a) => a.sample_key === key && a.member === "rgb.mp4",
    );
    if (!info || !info.shard_path.startsWith("shards/" + part))
      throw Error("index");
    status("讀取相機資料…");
    const track = await getTrack(r, key, part);
    const size = Number(info.byte_length);
    status("正在讀取影片快取…");
    const video = await load(
      info.shard_path,
      [Number(info.byte_offset), size],
      null,
      r.player,
    );
    postMessage({ video, track }, [video]);
  } catch (e) {
    postMessage({ error: e.message });
  }
};
