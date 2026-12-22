const assert = require("node:assert/strict");

const cron = require("node-cron");

const { chromium } = require("playwright");

const { TIMEZONE, SCHEDULE } = require("../src/config");

const { webhookUrl } = require("../src/discord");

async function main() {
  console.log("Node:", process.version);

  assert.ok(
    Number(process.versions.node.split(".")[0]) >= 22,

    "Node 22+ required",
  );

  assert.equal(cron.validate(SCHEDULE), true);

  const task = cron.createTask(SCHEDULE, () => {}, {
    timezone: TIMEZONE,
    noOverlap: true,
  });

  task.start();

  console.log(
    "Next scheduled scan:",
    task.getNextRun()?.toLocaleString("en-GB", {
      timeZone: TIMEZONE,
    }),
  );

  await task.destroy();

  // Never print the actual webhook URL.
  webhookUrl();

  console.log("Webhook configuration: OK");

  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const page = await browser.newPage({
      timezoneId: TIMEZONE,
    });

    await page.setContent("<h1>Chromium OK</h1>");

    assert.equal(await page.locator("h1").innerText(), "Chromium OK");

    assert.equal(
      await page.evaluate(
        () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      ),

      TIMEZONE,
    );
  } finally {
    await browser.close();
  }

  console.log("Chromium and Asia/Dhaka: OK");

  console.log("ENVIRONMENT CHECK PASSED");
}

main().catch((error) => {
  console.error("ENVIRONMENT CHECK FAILED:", error.message);

  process.exitCode = 1;
});
