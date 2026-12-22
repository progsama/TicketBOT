const assert = require("node:assert/strict");

const { chromium } = require("playwright");

const { TARGET_BRANCHES } = require("../src/config");

const { selectDate, getVerifiedSeats } = require("../src/monitor");

const { summarizeSeats } = require("../src/logic");

async function main() {
  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const page = await browser.newPage({
      timezoneId: "Asia/Dhaka",
    });

    const branch = TARGET_BRANCHES[0];

    const listing = `
      <button
        role="tab"
        aria-selected="true"
        onclick="select(0)"
      >
        Today <span>19 Dec</span>
      </button>

      <button
        role="tab"
        aria-selected="false"
        onclick="select(1)"
      >
        Tomorrow <span>20 Dec</span>
      </button>

      <div id="listing"></div>

      <script>
        function select(i) {
          document
            .querySelectorAll('[role=tab]')
            .forEach((el, n) =>
              el.setAttribute(
                'aria-selected',
                String(i === n)
              )
            );

          document.getElementById(
            'listing'
          ).innerHTML =
            '<div>${branch}<ul><li>Hall 3<div>4 seats</div>' +
            '<button class="stub" aria-label="' +
            (i === 0 ? '11:00 AM' : '3:45 PM') +
            ' 3D - Hall 3">' +
            '<span class="stub__time">' +
            (i === 0 ? '11:00 AM' : '3:45 PM') +
            '</span>' +
            '<span data-format="3D">3D</span> from ৳600' +
            '</button></li></ul></div>';
        }

        select(0);
      </script>
    `;

    const seatButtons = Array.from(
      { length: 4 },
      (_, i) => `
        <button
          data-seat-id="A${i + 1}"
          data-seat-state="available"
          aria-colindex="${i + 1}"
          aria-disabled="false"
          aria-label="Row A seat A${i + 1}, available, Premium, ৳600"
          style="
            position:absolute;
            left:${34 + 48 * i}px;
            width:44px;
            height:44px;
          "
        >
          A${i + 1}
        </button>
      `,
    ).join("");

    const seatMap = `
      <h1 data-testid="tenant-seats-title">
        Avengers: Doomsday
        <span data-format="3D">3D</span>
      </h1>

      <p>${branch}</p>

      <p>Sun, 20 Dec 2026 3:45 PM</p>

      <section id="seat-map">
        <div
          data-testid="seat-grid"
          aria-rowcount="1"
        >
          <div
            data-row-label="A"
            style="
              position:relative;
              height:44px;
            "
          >
            ${seatButtons}
          </div>
        </div>
      </section>
    `;

    // Intercept all requests locally.
    await page.route("**/*", (route) => {
      const pathname = new URL(route.request().url()).pathname;

      if (
        pathname === "/movies/avengers-doomsday" ||
        pathname === "/shows/fixture/seats"
      ) {
        return route.fulfill({
          status: 200,

          contentType: "text/html",

          body:
            "<!doctype html><meta charset=utf-8>" +
            (pathname.startsWith("/movies/") ? listing : seatMap),
        });
      }

      return route.abort();
    });

    await page.goto("https://starcineplex.com/movies/avengers-doomsday");

    const today = await selectDate(page, "2026-12-19", () => {});

    assert.equal(today[0].time, "11:00 AM");

    const tomorrow = await selectDate(page, "2026-12-20", () => {});

    assert.equal(tomorrow[0].time, "3:45 PM");

    assert.equal(tomorrow[0].branch, branch);

    assert.equal(tomorrow[0].bookable, true);

    await page.goto("https://starcineplex.com/shows/fixture/seats");

    const seats = await getVerifiedSeats(
      page,
      {
        ...tomorrow[0],
        date: "2026-12-20",
      },
      () => {},
    );

    const summary = summarizeSeats(seats);

    assert.equal(seats.length, 4);

    assert.equal(summary.groupsOfFour, 1);

    assert.equal(summary.minPrice, 600);

    // Incorrect screening dates must be rejected.
    await assert.rejects(
      getVerifiedSeats(
        page,
        {
          ...tomorrow[0],
          date: "2026-12-19",
        },
        () => {},
      ),
      /mismatch/,
    );

    console.log("BROWSER FIXTURE CHECK PASSED");

    console.log(
      "Date navigation, seat geometry, price extraction and wrong-date rejection verified.",
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error("BROWSER FIXTURE CHECK FAILED:", error.message);

  process.exitCode = 1;
});
