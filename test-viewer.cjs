// Optional UI smoke test. Install playwright-core and point BROWSER to Chromium.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1240, height: 920 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      require("node:url").pathToFileURL(__dirname + "/index.html").href,
    );

    await page.waitForFunction(() =>
      document.querySelector("#frameTag").textContent.includes("3286"),
    );
    assert.equal(await page.locator("#clips button").count(), 6);
    for (let i of [1, 2, 3, 4, 5, 0]) {
      await page.locator("#clips button").nth(i).click();
      await page.waitForFunction(() => !document.querySelector("#go").disabled);
      await page.click("#prev");
      assert.equal(await page.locator("#timeTag").textContent(), "-31.25 ms");
      await page.click("#go");
      await page.waitForFunction(
        () => document.querySelector("#timeTag").textContent === "0 ms",
      );
    }
    for (const sel of ["#zoom", "#trail"]) {
      await page.click(sel);
      await page.click(sel);
    }
    for (const width of [1240, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.env.PREVIEW)
        await page.screenshot({
          path: process.env.PREVIEW + "pov" + width + ".png",
          fullPage: true,
        });
    }
    await page.locator("summary").click();
    const names = () => page.locator("strong").allTextContents();
    console.log(await names(), errors);
    assert.equal(await page.locator("svg").count(), 2);
    assert.match((await names())[0], /NiKo/);
    const summary = require("./summary.json");
    const source = page.getByLabel("來源", { exact: true }).first();
    for (const [id, n] of [
      ["pilot", summary.pilot.n],
      ["extra", summary.additional.n],
      ["hf", summary.hf.contact.n],
    ]) {
      await source.selectOption(id);
      assert.equal(
        await page.locator(".count").first().innerText(),
        "1 / " + n,
      );
    }
    await page.click("#pair2");
    assert.ok((await names()).every((x) => x.includes("s1mple")));
    await page.click("#pair3");
    assert.ok((await names()).every((x) => x.includes("dust2")));
    const prev = await page.locator(".detail").first().innerText();
    await page.getByLabel("下一段").first().click();
    assert.notEqual(prev, await page.locator(".detail").first().innerText());
    await page.click("#play");
    await page.waitForFunction(
      () => document.querySelector("#scrub").value < 0,
    );
    await page.waitForFunction(
      () => document.querySelector("#play").textContent === "慢速重播",
    );
    await page.locator("#scrub").press("ArrowLeft");
    assert.equal(await page.locator("#clock").textContent(), "-31.25 ms");
    await page.locator("input[type=search]").first().fill("xyznotfound");
    assert.equal(await page.locator("svg").count(), 1);
    await page.click("#pair1");
    for (const width of [1240, 390]) {
      await page.setViewportSize({ width, height: 900 });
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
    assert.deepEqual(errors, []);
    console.log("viewer OK");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
