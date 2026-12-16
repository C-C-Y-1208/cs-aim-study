const simplified = process.env.STUDY_LANG === "zh-CN";
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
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
    page.on("pageerror", (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    await page.goto(
      process.env.STUDY_URL ||
        require("node:url").pathToFileURL(
          __dirname + (simplified ? "/index.zh-CN.html" : "/index.html"),
        ).href,
    );
    const ready = () =>
      page.waitForFunction(
        () =>
          typeof sides !== "undefined" &&
          sides.length === 2 &&
          sides.every((s) => !!s.media),
      );
    await ready();
    assert.equal(
      await page.title(),
      simplified ? "CS ／ 瞄准回放" : "CS ／ 瞄準回放",
    );
    for (const width of [1240, 390]) {
      await page.setViewportSize({ width, height: 860 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PREVIEW)
        await page.screenshot({
          path: process.env.PREVIEW + width + ".png",
          fullPage: true,
        });
    }
    await page.setViewportSize({ width: 1240, height: 860 });
    const first = page.locator("article").first();
    assert.equal(await first.locator(".source").inputValue(), "video:s1mple");
    for (const name of await first
      .locator(".videoNames option")
      .allTextContents()) {
      await first.locator(".source").selectOption("video:" + name);
      await ready();
      assert.equal(
        await page.evaluate(() => sides[0].media.images[0].naturalWidth),
        768,
      );
    }
    await first.locator(".source").selectOption("clip");
    for (let j = 0; j < 31; j++) {
      await first.locator(".pick").selectOption(String(j));
      await ready();
    }
    await page.click("#prev");
    assert.equal(await page.inputValue("#time"), "-15.625");
    await page.click("#next");
    await page.click("#zoom");
    await page.click("#trail");
    await first.locator(".source").selectOption("player:s1mple");
    assert.match(await first.locator(".count").innerText(), /1 \/ 51$/);
    assert.equal(await page.getAttribute("#time", "step"), "7.8125");

    await page.click("#play");
    await page.waitForFunction(
      () => document.querySelector("#play").textContent === "重播",
    );
    await first.locator(".source").selectOption("clip");
    await ready();
    await first.locator(".source").selectOption("");
    assert.match(await first.locator(".count").innerText(), /39,858/);
    await first.locator("input").fill("0312516b8d");
    await first.locator("input").fill("P8 8277 0312516b8d");
    assert.match(await first.locator(".count").innerText(), /1 \/ 1/);
    await ready();
    await first.locator("input").fill("P5 2930 0312516b8d");
    assert.match(await first.locator(".stage div").innerText(), /正在/);
    await first.locator(".source").selectOption("player:NiKo");
    assert.match(await first.locator(".stage div").innerText(), /Demo/);
    assert.deepEqual(errors, []);
    console.log(
      "OK: A/B viewer, 31 POVs, timeline, filtering, mobile",
      process.env.STUDY_URL || "offline",
    );
  } finally {
    await browser.close();
  }
})();
