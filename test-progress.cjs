const simplified = process.env.STUDY_LANG === "zh-CN";
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1240, height: 860 },
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => console.log(msg.text().slice(0, 100)));
    await page.goto(
      require("node:url").pathToFileURL(
        __dirname + (simplified ? "/index.zh-CN.html" : "/index.html"),
      ).href,
    );
    const a = page.locator("article").first();
    await a.locator("input").fill("electronic 117888");
    await a.locator("progress").waitFor();
    await a.locator(".source").selectOption("video:NiKo");
    await page.waitForFunction(
      () => sides[0].media && sides[0].r.player === "NiKo",
    );
    assert.equal(await a.locator("progress").count(), 0);
    await page.evaluate(() => {
      window.states = [];
      const el = document.querySelector("article .stage div");
      new MutationObserver(() => {
        const m = el.querySelector("progress");
        states.push([el.textContent, m?.value, m?.max]);
      }).observe(el, { subtree: true, childList: true, attributes: true });
    });
    await a.locator("input").fill("electronic 117888");
    await page.waitForFunction(
      () => states.some(([s, v, m]) => v > 0 && v < m && s.includes("MB/s")),
      null,
      { timeout: 100000 },
    );
    if (process.env.PREVIEW)
      await page.screenshot({ path: process.env.PREVIEW + "progress.png" });
    await page.waitForFunction(
      () => sides[0].media && sides[0].r.tick === 117888 && animation !== 0,
      null,
      { timeout: 145000 },
    );
    const events = await page.evaluate(() => states);
    const progress = events.filter(([s, v]) => v !== undefined);
    assert(
      progress.every(
        ([s, v, m], i) =>
          m === 62249006 &&
          s.includes(
            simplified
              ? "正在下载 electronic 的回放"
              : "正在下載 electronic 的回放",
          ) &&
          (!i || v >= progress[i - 1][1]),
      ),
    );
    assert.equal(progress.at(-1)[1], 62249006);
    assert(
      events.some(([s]) =>
        s.includes(simplified ? "正在解码视频" : "正在解碼影片"),
      ),
    );
    console.log(
      "progress",
      progress.length,
      progress[Math.floor(progress.length / 2)],
      progress.at(-1),
    );
    await page.waitForFunction(() => !animation);
    await page.context().setOffline(true);
    await a.locator("input").fill("electronic 117896");
    await page.click("#prev");
    const pos = await page.inputValue("#time");
    await page.waitForFunction(
      () => sides[0].media && sides[0].r.tick === 117896,
    );
    assert.equal(await page.inputValue("#time"), pos);
    assert.equal(await page.evaluate(() => animation), 0);
    assert.deepEqual(errors, []);
    console.log(
      "OK: cancellation, streamed bytes, decode, autoplay, offline cache and manual scrub",
    );
  } finally {
    await browser.close();
  }
})();
