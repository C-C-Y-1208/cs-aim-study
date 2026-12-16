const simplified = process.env.STUDY_LANG === "zh-CN";
const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER,
    headless: true,
  });
  try {
    const context = await browser.newContext(),
      page = await context.newPage();
    page.on("console", (m) => console.log(m.text().slice(0, 120)));
    page.on("pageerror", (e) => console.log(e.message));
    const url = require("node:url").pathToFileURL(
      __dirname + (simplified ? "/index.zh-CN.html" : "/index.html"),
    ).href;
    for (const offline of [false, true]) {
      await context.setOffline(offline);
      await page.goto(url);
      const first = page.locator("article").first();
      await first.locator(".pick").selectOption("1");
      await page.waitForFunction(
        (simplified) =>
          sides[0].r.tick === 104338 &&
          (sides[0].media ||
            document
              .querySelector(".stage div")
              .textContent.includes(simplified ? "重试" : "重試")),
        simplified,
        { timeout: 155000 },
      );
      const result = await page.evaluate(() => [
        sides[0].r.player,
        sides[0].media.track.at(-1).slice(0, 2),
        sides[0].media.images.at(-1).width,
      ]);
      assert.equal(result[0], "s1mple");
      assert(Math.abs(result[1][0] - 104338) <= 1);
      assert.equal(result[2], 1280);
      console.log(offline ? "cached" : "network", result);
      if (process.env.PREVIEW)
        await page.screenshot({ path: process.env.PREVIEW + "-online.png" });
    }
  } finally {
    await browser.close();
  }
})();
