const { chromium } = require("playwright");

const MOVIE_URL = "https://starcineplex.com/movies/avengers-doomsday";

const TARGET_BRANCHES = [
  "Bashundhara City Shopping Mall, Panthapath",
  "Centrepoint, Uttara",
  "SKS Tower, Mohakhali",
  "Sony Square, Mirpur",
];

// Get the current hour in Bangladesh.
function getBangladeshHour() {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );
}

// Convert a showtime into minutes after midnight.
function timeToMinutes(time) {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);

  if (!match) {
    throw new Error(`Invalid showtime: ${time}`);
  }

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3].toUpperCase();

  if (period === "AM" && hours === 12) {
    hours = 0;
  }

  if (period === "PM" && hours !== 12) {
    hours += 12;
  }

  return hours * 60 + minutes;
}

// Determine whether a screening should be checked.
function shouldCheckScreening(dayOffset, showtime, checkHour) {
  // Today and tomorrow: check the entire day.
  if (dayOffset === 0 || dayOffset === 1) {
    return true;
  }

  // Day after tomorrow: check until the next hour.
  if (dayOffset === 2) {
    const cutoff = (checkHour + 1) * 60;

    return timeToMinutes(showtime) <= cutoff;
  }

  // Ignore all other dates.
  return false;
}

// Find groups of consecutive available seats.
function findConsecutiveSeats(seats) {
  const rows = {};
  const groups = [];

  // Organize seats by row.
  for (const seat of seats) {
    if (!rows[seat.row]) {
      rows[seat.row] = [];
    }

    rows[seat.row].push(seat);
  }

  // Check each row separately.
  for (const row of Object.keys(rows)) {
    const rowSeats = rows[row].sort((a, b) => a.left - b.left);

    let currentGroup = [];

    function saveGroup() {
      if (currentGroup.length >= MINIMUM_SEATS) {
        groups.push({
          row: row,
          count: currentGroup.length,
          seats: currentGroup.map((seat) => seat.id),
        });
      }

      currentGroup = [];
    }

    for (const seat of rowSeats) {
      // Sold or unavailable seats break the group.
      if (!seat.available) {
        saveGroup();
        continue;
      }

      const previous = currentGroup[currentGroup.length - 1];

      if (previous) {
        const gap = seat.left - (previous.left + previous.width);

        const consecutiveColumn = seat.column === previous.column + 1;

        // Break the group if there is an aisle
        // or a missing seat between them.
        if (!consecutiveColumn || gap > previous.width * 0.25) {
          saveGroup();
        }
      }

      currentGroup.push(seat);
    }

    saveGroup();
  }

  return groups.sort((a, b) => b.count - a.count);
}

async function inspectSeats() {
  const browser = await chromium.launch({
    headless: true,
  });

  const results = [];
  let failedChecks = 0;

  try {
    const page = await browser.newPage();

    await page.goto(MOVIE_URL, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });

    await page.locator(".stub").first().waitFor({
      timeout: 30000,
    });

    const availableShows = page
      .locator("button.stub")
      .filter({ hasText: /from\s*৳/i })
      .filter({ hasNotText: /sold\s*out/i });

    // Collect screening details before navigating away.
    let screenings = await availableShows.evaluateAll((elements) =>
      elements
        .filter(
          (el) => !el.disabled && el.getAttribute("aria-disabled") !== "true",
        )
        .map((el) => ({
          branch: el
            .closest("li")
            ?.closest("ul")
            ?.parentElement.innerText.split("\n")[0],

          hall: el.closest("li")?.innerText.split("\n")[0],

          time: el.querySelector(".stub__time")?.textContent.trim(),

          format: el
            .querySelector("[data-format]")
            ?.getAttribute("data-format"),

          label: el.getAttribute("aria-label"),
        })),
    );

    // Only monitor our preferred branches.
    screenings = screenings.filter((screening) =>
      TARGET_BRANCHES.includes(screening.branch?.trim()),
    );

    console.log(`Found ${screenings.length} available screenings.`);

    // Visit every screening individually.
    for (let i = 0; i < screenings.length; i++) {
      const screening = screenings[i];

      console.log(`\n[${i + 1}/${screenings.length}] Checking...`);

      console.log("Branch:", screening.branch);
      console.log("Hall:", screening.hall);
      console.log("Time:", screening.time);
      console.log("Format:", screening.format);

      try {
        await page.goto(MOVIE_URL, {
          waitUntil: "domcontentloaded",
          timeout: 45000,
        });

        await page.locator(".stub").first().waitFor({
          timeout: 30000,
        });

        // Find the same screening again.
        const buttons = page.locator("button.stub");

        const index = await buttons.evaluateAll(
          (elements, target) =>
            elements.findIndex((el) => {
              const branch = el
                .closest("li")
                ?.closest("ul")
                ?.parentElement.innerText.split("\n")[0];

              return (
                branch === target.branch &&
                el.getAttribute("aria-label") === target.label &&
                /from\s*৳/i.test(el.innerText) &&
                !/sold\s*out/i.test(el.innerText) &&
                !el.disabled &&
                el.getAttribute("aria-disabled") !== "true"
              );
            }),
          screening,
        );

        if (index === -1) {
          failedChecks++;
          console.log("Screening no longer available.");
          continue;
        }

        await buttons.nth(index).click();

        await page
          .locator("#seat-map button[data-seat-id]")
          .first()
          .waitFor({ timeout: 30000 });

        // Extract all seats.
        const seats = await page
          .locator("#seat-map button[data-seat-id]")
          .evaluateAll((elements) =>
            elements.map((el) => ({
              id: el.getAttribute("data-seat-id"),

              row: el
                .closest("[data-row-label]")
                ?.getAttribute("data-row-label"),

              column: Number(el.getAttribute("aria-colindex")),

              state: el.getAttribute("data-seat-state"),

              category: el.getAttribute("data-category"),

              left: el.offsetLeft,

              width: el.offsetWidth,

              available:
                el.getAttribute("data-seat-state") === "available" &&
                el.getAttribute("aria-disabled") !== "true" &&
                !el.disabled,
            })),
          );

        const availableSeats = seats.filter((seat) => seat.available);

        const groups = findConsecutiveSeats(seats);

        console.log("Available seats:", availableSeats.length);

        console.log("Qualifying groups:", groups.length);

        if (groups.length > 0) {
          const result = {
            ...screening,
            availableSeats: availableSeats.length,
            groups,
            bookingUrl: page.url(),
          };

          results.push(result);

          console.log("ALERT: Consecutive seats found!");

          for (const group of groups) {
            console.log(`Row ${group.row}: ${group.seats.join(", ")}`);
          }

          console.log("Booking link:", page.url());
        } else {
          console.log("No qualifying seats.");
        }
      } catch (error) {
        failedChecks++;
        console.log("Screening check failed:", error.message);
      } finally {
        // Avoid sending rapid requests to the website.
        await page.waitForTimeout(3000);
      }
    }

    console.log("\n==============================");
    console.log("       FINAL SCAN RESULTS");
    console.log("==============================");

    console.log("Screenings found:", screenings.length);
    console.log("Failed or skipped:", failedChecks);
    console.log("Screenings with 5+ adjacent seats:", results.length);

    for (const result of results) {
      console.log("\nBranch:", result.branch);
      console.log("Hall:", result.hall);
      console.log("Time:", result.time);
      console.log("Format:", result.format);
      console.log("Available seats:", result.availableSeats);

      for (const group of result.groups) {
        console.log(
          `Row ${group.row} (${group.count} seats):`,
          group.seats.join(", "),
        );
      }

      console.log("Book:", result.bookingUrl);
    }

    return results;
  } catch (error) {
    console.error("Monitoring error:", error.message);
  } finally {
    await browser.close();
  }
}

inspectSeats();
