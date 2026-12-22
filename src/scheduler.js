const { TIMEZONE, SCHEDULE, MOVIE_URL, TARGET_BRANCHES } = require("./config");

const { getBangladeshHour, isScheduledHour, dateKeys } = require("./logic");

const { checkTickets } = require("./monitor");

const { formatNotifications } = require("./formatter");

const { sendDiscordMessage, webhookUrl } = require("./discord");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createRunner({
  scan = checkTickets,
  format = formatNotifications,
  send = sendDiscordMessage,
  pause = sleep,
  clock = () => new Date(),
} = {}) {
  let running = false;

  return async function runScan({
    test = false,
    preview = false,
    now = clock(),
  } = {}) {
    const hour = getBangladeshHour(now);

    if (!test && !isScheduledHour(hour)) {
      console.log("Outside monitoring hours; skipping.");

      return {
        skipped: "outside-hours",
        sent: 0,
      };
    }

    if (running) {
      console.log("Previous scan still running; skipping.");

      return {
        skipped: "overlap",
        sent: 0,
      };
    }

    running = true;

    try {
      // Simulate the 9 PM cutoff during testing.
      const report = await scan(test ? 21 : null, {
        now,
        report: true,
        save: !test,
      });

      const messages = format(report.results, {
        checkedAt: report.checkedAt,
        test,
        partial: !report.complete,
      });

      if (!messages.length) {
        console.log(
          report.complete
            ? "No qualifying screenings. No notification sent."
            : "Scan incomplete; no qualifying screenings verified.",
        );
      }

      let sent = 0;

      for (const message of messages) {
        if (preview) {
          console.log("\n--- NOTIFICATION PREVIEW ---\n" + message);
        } else {
          await send(message);

          sent++;

          if (messages.length > 1) {
            await pause(1500);
          }
        }
      }

      console.log("Qualifying screenings:", report.results.length);

      console.log("Discord messages sent:", sent);

      return {
        complete: report.complete,
        sent,
        report,
      };
    } finally {
      running = false;
    }
  };
}

async function main() {
  const args = process.argv.slice(2);

  const runScan = createRunner();

  // Simulated Discord notification test.
  if (args.includes("--test-discord")) {
    const sample = {
      date: dateKeys()[2],

      branch: TARGET_BRANCHES[0],

      hall: "Sample hall",

      time: "3:00 PM",

      format: "3D",

      availableSeats: 12,

      groupsOfFour: 2,

      largestGroup: 8,

      minPrice: 600,

      maxPrice: 700,

      bookingUrl: MOVIE_URL,
    };

    const messages = formatNotifications([sample], { test: true });

    for (const message of messages) {
      await sendDiscordMessage(
        "**SIMULATED DATA ONLY — do not book based on this test.**\n\n" +
          message,
      );
    }

    return;
  }

  // One-shot test modes.
  // These do not start a background scheduler.
  if (args.includes("--test") || args.includes("--now")) {
    const test = args.includes("--test");

    const preview = args.includes("--preview");

    if (!preview) {
      webhookUrl();
    }

    const result = await runScan({
      test,
      preview,
    });

    if (result.complete === false) {
      process.exitCode = 1;
    }

    return;
  }

  if (args.length) {
    throw new Error("Unknown command-line arguments.");
  }

  // Validate Discord configuration before scheduling.
  webhookUrl();

  const cron = require("node-cron");

  const task = cron.schedule(
    SCHEDULE,
    async () => {
      try {
        await runScan();
      } catch (error) {
        console.error("Scheduled scan failed:", error.message);
      }
    },
    {
      timezone: TIMEZONE,
      noOverlap: true,
    },
  );

  console.log("=== DOOMSDAY BOT IS RUNNING ===");

  console.log("Hourly checks: 09:00–21:00 BDT");

  console.log("Daily scheduled checks: 13");

  console.log("Minimum adjacent seats: 4");

  console.log("Repeat alerts for unchanged qualifying availability: Enabled");

  console.log("Timezone:", TIMEZONE);

  console.log(
    "Next scheduled check:",
    task.getNextRun()?.toLocaleString("en-GB", {
      timeZone: TIMEZONE,
    }) ?? "unknown",
  );

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      task.stop();

      console.log("Scheduler stopped; any active scan may finish.");
    });
  }
}

module.exports = { createRunner };

if (require.main === module) {
  main().catch((error) => {
    console.error("Bot failed:", error.message);

    process.exitCode = 1;
  });
}
