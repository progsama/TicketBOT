const fs = require("node:fs");
const path = require("node:path");

const { MOVIE_URL, TIMEZONE, REQUEST_DELAY } = require("./config");

const {
  dateKeys,
  getBangladeshHour,
  formatDate,
  normalize,
  isEligible,
  verifyScreening,
  summarizeSeats,
} = require("./logic");

const RESULTS_FILE = path.join(__dirname, "../results.json");

const SEAT_SELECTOR = "#seat-map button[data-seat-id]";

class BlockedError extends Error {}

// ==========================================
// DATE NAVIGATION
// ==========================================

function dateTabs(page) {
  return page.locator('button[role="tab"]').filter({
    hasText: /\d{1,2}\s+[A-Za-z]{3}/,
  });
}

async function readSchedule(page) {
  return page.locator(".stub").evaluateAll((elements) =>
    elements.map((el) => {
      const hall = el.closest("li");
      const branch = hall?.closest("ul")?.parentElement;

      const text = el.innerText || "";

      const capacity = hall?.innerText.match(/([\d,]+)\s+seats\b/i)?.[1];

      return {
        branch: branch?.innerText.split("\n")[0].trim(),

        hall: hall?.innerText.split("\n")[0].trim(),

        time: el.querySelector(".stub__time")?.textContent.trim(),

        format: el.querySelector("[data-format]")?.getAttribute("data-format"),

        label: el.getAttribute("aria-label"),

        capacity: capacity ? Number(capacity.replace(/,/g, "")) : null,

        bookable:
          el.tagName === "BUTTON" &&
          /from\s*৳/i.test(text) &&
          !/sold\s*out/i.test(text) &&
          !el.disabled &&
          el.getAttribute("aria-disabled") !== "true",
      };
    }),
  );
}

async function selectDate(page, dateKey, assertAllowed) {
  const tabs = dateTabs(page);

  await tabs.first().waitFor({
    timeout: 30000,
  });

  const wanted = formatDate(dateKey, false);

  const labels = (await tabs.allTextContents()).map(normalize);

  const index = labels.findIndex(
    (text) => text.match(/\d{1,2}\s+[A-Za-z]{3}$/)?.[0] === wanted,
  );

  if (index < 0) {
    throw new Error(`Date tab not found: ${dateKey}`);
  }

  const tab = tabs.nth(index);

  const alreadySelected = (await tab.getAttribute("aria-selected")) === "true";

  const previous = await readSchedule(page);

  const oldSignature = JSON.stringify(previous);

  if (!alreadySelected) {
    await tab.click();
  }

  const deadline = Date.now() + 22000;

  let last = null;
  let stable = 0;

  // Wait for the new date's showtimes to stabilize.
  while (Date.now() < deadline) {
    assertAllowed();

    await page.waitForTimeout(alreadySelected ? 1500 : REQUEST_DELAY);

    const selected = (await tab.getAttribute("aria-selected")) === "true";

    const schedule = await readSchedule(page);

    const signature = JSON.stringify(schedule);

    if (
      selected &&
      schedule.length &&
      (alreadySelected || !previous.length || signature !== oldSignature)
    ) {
      stable = signature === last ? stable + 1 : 1;

      last = signature;

      if (stable >= 2) {
        if (
          schedule.some((s) => !s.branch || !s.hall || !s.time || !s.format)
        ) {
          throw new Error("Unexpected showtime layout.");
        }

        return schedule;
      }
    } else {
      stable = 0;
      last = null;
    }
  }

  throw new Error(`Could not verify loaded showtimes for ${dateKey}.`);
}

// ==========================================
// OPEN BOOKING PAGE
// ==========================================

async function openScreening(page, target) {
  const buttons = page.locator("button.stub");

  const matches = await buttons.evaluateAll(
    (elements, expected) =>
      elements.flatMap((el, index) => {
        const hall = el.closest("li");

        const branch = hall
          ?.closest("ul")
          ?.parentElement.innerText.split("\n")[0]
          .trim();

        const text = el.innerText || "";

        const matchesScreening =
          branch === expected.branch &&
          hall?.innerText.split("\n")[0].trim() === expected.hall &&
          el.getAttribute("aria-label") === expected.label &&
          /from\s*৳/i.test(text) &&
          !/sold\s*out/i.test(text) &&
          !el.disabled &&
          el.getAttribute("aria-disabled") !== "true";

        return matchesScreening ? [index] : [];
      }),
    target,
  );

  if (matches.length !== 1) {
    throw new Error(
      matches.length ? "Ambiguous screening." : "Screening no longer bookable.",
    );
  }

  await buttons.nth(matches[0]).click({
    timeout: 15000,
  });

  await page.waitForURL(/\/shows\/[^/]+\/seats\/?(?:\?.*)?$/, {
    timeout: 30000,
  });
}

// ==========================================
// EXTRACT INDIVIDUAL SEATS
// ==========================================

async function readSeats(page) {
  return page.locator(SEAT_SELECTOR).evaluateAll((elements) =>
    elements.map((el) => ({
      id: el.getAttribute("data-seat-id"),

      row: el.closest("[data-row-label]")?.getAttribute("data-row-label"),

      column: Number(el.getAttribute("aria-colindex")),

      state: el.getAttribute("data-seat-state"),

      price:
        Number(
          (
            el.getAttribute("aria-label")?.match(/৳\s*([\d,]+)/)?.[1] || "0"
          ).replace(/,/g, ""),
        ) || null,

      left: el.offsetLeft,

      width: el.offsetWidth,

      available:
        el.getAttribute("data-seat-state") === "available" &&
        el.getAttribute("aria-disabled") !== "true" &&
        !el.disabled,
    })),
  );
}

// ==========================================
// VERIFY SEAT MAP
// ==========================================

async function getVerifiedSeats(page, expected, assertAllowed) {
  const title = page.getByTestId("tenant-seats-title");

  await title.waitFor({
    timeout: 30000,
  });

  try {
    await page.locator(SEAT_SELECTOR).first().waitFor({
      timeout: 30000,
    });
  } catch (error) {
    const verificationText = await page.locator("body").innerText();

    if (
      /verify (?:that )?you are human|checking your browser|security verification|complete (?:the )?captcha/i.test(
        verificationText,
      )
    ) {
      throw new BlockedError(
        "Website requires human verification. Scan stopped.",
      );
    }

    throw error;
  }

  assertAllowed();

  const details = {
    body: await page.locator("body").innerText(),

    title: await title.innerText(),

    format: await title
      .locator("[data-format]")
      .first()
      .getAttribute("data-format"),

    url: page.url(),
  };

  verifyScreening(details, expected);

  const deadline = Date.now() + 15000;

  let prior = null;

  // Verify that the seat map is complete and stable.
  while (Date.now() < deadline) {
    assertAllowed();

    const seats = await readSeats(page);

    const rowCount = Number(
      await page.getByTestId("seat-grid").getAttribute("aria-rowcount"),
    );

    const actualRows = new Set(seats.map((seat) => seat.row)).size;

    const signature = JSON.stringify(seats);

    if (
      seats.length &&
      actualRows === rowCount &&
      seats.every((seat) => seat.state) &&
      (!expected.capacity || seats.length === expected.capacity) &&
      signature === prior
    ) {
      return seats;
    }

    prior = signature;

    await page.waitForTimeout(1000);
  }

  throw new Error(
    "Seat map did not stabilize or seat count did not match hall metadata.",
  );
}

// ==========================================
// MAIN MONITOR
// ==========================================

async function checkTickets(testHour = null, options = {}) {
  const { chromium } = require("playwright");

  const now = options.now || new Date();

  const checkHour = testHour ?? getBangladeshHour(now);

  if (!Number.isInteger(checkHour) || checkHour < 0 || checkHour > 23) {
    throw new Error("Invalid check hour.");
  }

  const dates = dateKeys(now);

  const report = {
    startedAt: now.toISOString(),
    checkedAt: null,
    testMode: testHour !== null,
    checkHour,
    thirdDayCutoff: `${checkHour + 1}:00`,
    totalScreenings: 0,
    successfulChecks: 0,
    failedChecks: 0,
    qualifyingScreenings: 0,
    dateReports: [],
    errors: [],
    results: [],
    complete: true,
  };

  console.log("\n=== DOOMSDAY TICKET MONITOR ===");

  console.log(
    "Scan started:",
    new Date().toLocaleString("en-GB", {
      timeZone: TIMEZONE,
    }),
  );

  console.log("Third-day cutoff:", report.thirdDayCutoff, "BDT");

  if (report.testMode) {
    console.log("TEST MODE: Simulated check hour only.");
  }

  let browser;
  let blockReason = null;

  function assertAllowed() {
    if (blockReason) {
      throw new BlockedError(blockReason);
    }
  }

  function recordError(error, context) {
    report.complete = false;

    report.errors.push({
      context,
      message: error.message,
    });

    console.error("CHECK ERROR:", context, "-", error.message);
  }

  try {
    browser = await chromium.launch({
      headless: true,
    });

    const page = await browser.newPage({
      timezoneId: TIMEZONE,
      locale: "en-GB",
    });

    page.setDefaultTimeout(15000);

    // Detect website access restrictions or rate limiting.
    page.on("response", (response) => {
      try {
        const url = new URL(response.url());

        if (url.origin !== "https://starcineplex.com") {
          return;
        }

        const status = response.status();

        const type = response.request().resourceType();

        if (
          status === 429 ||
          (type === "document" && (status === 403 || status === 401))
        ) {
          blockReason =
            `Website returned HTTP ${status}. ` + "Stopping this scan.";
        }
      } catch {}
    });

    async function loadMovie() {
      assertAllowed();

      const response = await page.goto(MOVIE_URL, {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      });

      assertAllowed();

      if (!response?.ok()) {
        throw new Error(`Movie page HTTP ${response?.status() || "unknown"}`);
      }

      if (new URL(page.url()).pathname !== new URL(MOVIE_URL).pathname) {
        throw new Error("Movie page redirected unexpectedly.");
      }
    }

    // Scan today, tomorrow and the third day.
    for (const [offset, date] of dates.entries()) {
      assertAllowed();

      const day = {
        date,
        eligible: 0,
        checked: 0,
        failed: 0,
        loaded: false,
      };

      report.dateReports.push(day);

      let screenings;

      try {
        await loadMovie();

        const schedule = await selectDate(page, date, assertAllowed);

        screenings = schedule.filter((screening) =>
          isEligible(screening, offset, checkHour),
        );

        day.loaded = true;

        day.eligible = screenings.length;

        report.totalScreenings += screenings.length;

        console.log(`\n--- ${date} ---`);

        console.log("Eligible screenings:", screenings.length);
      } catch (error) {
        recordError(error, date);

        assertAllowed();

        continue;
      }

      // Check each eligible screening individually.
      for (const [index, screening] of screenings.entries()) {
        assertAllowed();

        console.log(`\n[${index + 1}/${screenings.length}]`);

        console.log("Branch:", screening.branch);
        console.log("Hall:", screening.hall);
        console.log("Time:", screening.time);
        console.log("Format:", screening.format);

        try {
          await loadMovie();

          await selectDate(page, date, assertAllowed);

          await openScreening(page, screening);

          const seats = await getVerifiedSeats(
            page,
            {
              ...screening,
              date,
            },
            assertAllowed,
          );

          const summary = summarizeSeats(seats);

          report.successfulChecks++;

          day.checked++;

          console.log("Available seats:", summary.availableSeats);

          console.log("Groups of 4:", summary.groupsOfFour);

          if (summary.groupsOfFour > 0) {
            const result = {
              date,
              ...screening,
              ...summary,

              bookingUrl: page.url(),

              observedAt: new Date().toISOString(),
            };

            report.results.push(result);

            console.log("ALERT: Tickets available together!");

            for (const group of summary.groups) {
              console.log(
                `Row ${group.row} (${group.count} seats):`,
                group.seats.join(", "),
              );
            }

            console.log("Price range:", summary.minPrice, summary.maxPrice);

            console.log("Book:", result.bookingUrl);
          } else {
            console.log("No qualifying seats.");
          }
        } catch (error) {
          report.failedChecks++;

          day.failed++;

          if (error instanceof BlockedError) {
            blockReason = error.message;
          }

          recordError(
            error,
            `${date} ${screening.branch} ` +
              `${screening.hall} ${screening.time}`,
          );

          assertAllowed();
        } finally {
          await page.waitForTimeout(REQUEST_DELAY);
        }
      }
    }
  } catch (error) {
    recordError(error, "scan");
  } finally {
    if (browser) {
      await browser
        .close()
        .catch((error) => recordError(error, "browser close"));
    }

    report.checkedAt = new Date().toISOString();

    report.qualifyingScreenings = report.results.length;

    if (
      report.dateReports.length !== 3 ||
      report.dateReports.some((day) => !day.loaded) ||
      report.failedChecks > 0 ||
      report.totalScreenings !== report.successfulChecks
    ) {
      report.complete = false;
    }

    // Test mode does not overwrite production results.
    if (options.save ?? !report.testMode) {
      const tempFile = RESULTS_FILE + ".tmp";

      fs.writeFileSync(tempFile, JSON.stringify(report, null, 2));

      fs.renameSync(tempFile, RESULTS_FILE);
    }

    console.log("\n=== FINAL SCAN RESULTS ===");

    console.log("Complete:", report.complete);

    console.table(report.dateReports);

    console.log("Eligible screenings:", report.totalScreenings);

    console.log("Successful checks:", report.successfulChecks);

    console.log("Failed checks:", report.failedChecks);

    console.log("Qualifying screenings:", report.qualifyingScreenings);

    console.log("Errors:", report.errors.length);
  }

  return options.report ? report : report.results;
}

module.exports = {
  checkTickets,
  selectDate,
  getVerifiedSeats,
};

if (require.main === module) {
  checkTickets(null, { report: true })
    .then((report) => {
      if (!report.complete) {
        process.exitCode = 1;
      }
    })
    .catch((error) => {
      console.error("Monitoring error:", error.message);

      process.exitCode = 1;
    });
}
