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
        require("node:url").pathToFileURL(__dirname + "/index.html").href,
    );
    const ready = () =>
      page.waitForFunction(
        () => document.querySelectorAll(".stage div:empty").length === 2,
      );
    await ready();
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
    for (let j = 0; j < 6; j++) {
      await first.locator(".pick").selectOption(String(j));
      await ready();
    }
    await page.click("#prev");
    assert.equal(await page.inputValue("#time"), "-15.625");
    await page.click("#next");
    await page.click("#zoom");
    await page.click("#trail");
    await page.click("#pros");
    assert.equal(await page.getAttribute("#time", "step"), "7.8125");
    await page.click("#same");
    await page.click("#play");
    await page.waitForFunction(
      () => document.querySelector("#play").textContent === "重播",
    );
    await page.click("#dust");
    await ready();
    await first.locator(".source").selectOption("");
    assert.match(await first.locator(".count").innerText(), /39,302/);
    await first.locator("input").fill("0312516b8d");
    await first.locator("input").fill("P2 4883 0312516b8d");
    assert.match(await first.locator(".count").innerText(), /1 \/ 1/);
    if (process.env.STUDY_URL) {
      await first.locator(".stage button").click();
      await ready();
    }
    assert.deepEqual(errors, []);
    console.log(
      "OK: A/B viewer, six POVs, timeline, filtering, mobile",
      process.env.STUDY_URL || "offline",
    );
  } finally {
    await browser.close();
  }
})();
