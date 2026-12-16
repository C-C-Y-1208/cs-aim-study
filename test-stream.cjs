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
      await first.locator("input").fill("P5 2930 0312516b8d");
      await page.waitForFunction(
        (simplified) =>
          document
            .querySelector("article .pick")
            ?.selectedOptions[0]?.textContent.includes("2930") &&
          ((sides[0].media && !animation) ||
            document
              .querySelector(".stage div")
              .textContent.includes(simplified ? "重试" : "重試")),
        simplified,
        { timeout: 175000 },
      );
      assert.match(await first.locator(".stage div").innerText(), /31.25 ms/);
      const result = await page.evaluate(() => [
        sides[0].media.track.at(-1).slice(0, 2),
        sides[0].media.images.at(-1).width,
      ]);
      assert.equal(result[0][0], 2930);
      assert.equal(result[1], 1280);
      console.log(offline ? "cached" : "network", result);
      if (process.env.PREVIEW)
        await page.screenshot({ path: process.env.PREVIEW + "stream.png" });
    }
  } finally {
    await browser.close();
  }
})();
