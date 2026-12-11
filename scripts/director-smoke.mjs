/**
 * End-to-end smoke test of the director mode, run against a running app:
 *
 *   pnpm --dir excalidraw-app exec vite --port 5173 &
 *   node scripts/director-smoke.mjs http://localhost:5173
 *
 * Requires a Playwright browser (`pnpm exec playwright install chromium`), or
 * a Chrome/Chromium of your choice via $PLAYWRIGHT_CHROMIUM_EXECUTABLE.
 */
import { chromium } from "playwright";

import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const url = process.argv[2] ?? "http://localhost:5173";
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(`smoke failed: ${message}`);
  }
  console.log(`  ok  ${message}`);
};

const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

try {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForSelector(".excalidraw canvas", { timeout: 60000 });

  console.log("creating two frames with the frame tool");
  const canvas = await page.locator(".excalidraw canvas").first().boundingBox();
  await page.mouse.click(canvas.x + 20, canvas.y + 20);
  await page.keyboard.press("f");
  for (const offset of [0, 520]) {
    await page.mouse.move(360 + offset, 220);
    await page.mouse.down();
    await page.mouse.move(360 + offset + 420, 220 + 260, { steps: 8 });
    await page.mouse.up();
  }
  await page.keyboard.press("Escape");

  console.log("entering the director mode");
  await page.keyboard.press("Control+Alt+KeyP");
  await page.waitForSelector('[data-testid="director-timeline"]');
  const shots = page.locator('[data-testid="director-shot"]');
  assert((await shots.count()) === 2, "the timeline lists one card per frame");
  assert(
    (await page.locator('[data-testid="director-progress"]').textContent()) ===
      "1 / 2",
    "the first shot is current",
  );
  await page.waitForFunction(
    () =>
      document.querySelectorAll('[data-testid="director-shot"] canvas')
        .length === 2,
    undefined,
    { timeout: 30000 },
  );
  assert(true, "thumbnails are rendered");

  console.log("playback");
  await page.keyboard.press("Space");
  await page.waitForFunction(() =>
    document
      .querySelector('[data-testid="director-spotlight"]')
      ?.classList.contains("director-mask--on"),
  );
  assert(true, "the spotlight follows into playback");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="director-progress"]')
        ?.textContent === "2 / 2",
  );
  assert(true, "ArrowRight advances to the last shot");
  await page.waitForTimeout(1200);
  const hole = await page
    .locator('[data-testid="director-spotlight"] > div')
    .evaluate((node) => node.getBoundingClientRect().toJSON());
  const canvasBox = await page
    .locator(".excalidraw canvas")
    .first()
    .evaluate((node) => node.getBoundingClientRect().toJSON());
  assert(
    hole.x > canvasBox.x && hole.right < canvasBox.right && hole.width > 200,
    "the spotlight hole sits inside the viewport",
  );

  console.log("exit");
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-testid="director-timeline"]', {
    state: "detached",
  });
  assert(true, "Escape leaves the mode");

  console.log("exported page");
  await page.keyboard.press("Control+Alt+KeyP");
  await page.waitForSelector('[data-testid="director-export"]');
  const download = page.waitForEvent("download", { timeout: 30000 });
  await page.click('[data-testid="director-export"]');
  const file = await download;
  const html = await readFile(await file.path(), "utf8");
  assert(
    html.includes('id="director-data"'),
    "the export downloads a single HTML file",
  );
  assert(
    !/<script[^>]+src=|<link\b/i.test(html),
    "the page has no external references",
  );

  const dir = await mkdtemp(path.join(tmpdir(), "director-smoke-"));
  const exported = path.join(dir, "deck.html");
  await writeFile(exported, html);
  const deck = await context.newPage();
  const deckErrors = [];
  deck.on("pageerror", (error) => deckErrors.push(error.message));
  await deck.goto(pathToFileURL(exported).href, { waitUntil: "load" });
  assert(
    (await deck.locator("#director-progress").textContent()) === "1 / 2",
    "the exported page opens from file:// on the first shot",
  );
  assert(
    (await deck.locator("#director-spot").getAttribute("class")) === "on",
    "the exported page starts in playback with the spotlight",
  );
  await deck.keyboard.press("ArrowRight");
  await deck.waitForFunction(
    () => document.querySelector("#director-progress")?.textContent === "2 / 2",
  );
  await deck.waitForTimeout(1200);
  assert(true, "ArrowRight advances the exported page");
  assert(
    deckErrors.length === 0,
    `the exported page throws no errors (${deckErrors})`,
  );
  await deck.close();

  assert(errors.length === 0, `the editor throws no errors (${errors})`);
  console.log("\nsmoke passed");
} finally {
  await browser.close();
}
