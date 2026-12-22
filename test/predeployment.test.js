const test = require("node:test");
const assert = require("node:assert/strict");

const { TARGET_BRANCHES, MESSAGE_LIMIT, SCHEDULE } = require("../src/config");

const {
  dateKeys,
  getBangladeshHour,
  isScheduledHour,
  timeToMinutes,
  shouldCheckScreening,
  isEligible,
  verifyScreening,
  findConsecutiveSeats,
  summarizeSeats,
} = require("../src/logic");

const { formatNotifications } = require("../src/formatter");

const { createDiscordSender } = require("../src/discord");

const { createRunner } = require("../src/scheduler");

// Simulated screening.
const example = {
  date: "2026-12-21",
  branch: TARGET_BRANCHES[0],
  hall: "Hall 3",
  time: "3:45 PM",
  format: "3D",
  availableSeats: 12,
  groupsOfFour: 2,
  largestGroup: 8,
  minPrice: 600,
  maxPrice: 700,
  bookingUrl: "https://starcineplex.com/shows/example/seats",
};

// Generate simulated cinema seats.
function row(
  n,
  { row = "A", sold = [], aisle = [], reverse = false, price = 600 } = {},
) {
  let left = 34;

  return Array.from({ length: n }, (_, i) => {
    if (aisle.includes(i + 1)) {
      left += 40;
    }

    const seat = {
      id: row + (i + 1),
      row,
      column: reverse ? n - i : i + 1,
      left,
      width: 44,
      price,
      available: !sold.includes(i + 1),
    };

    left += 48;

    return seat;
  });
}

// TEST 1
test("Bangladesh timezone and date rollover", () => {
  assert.deepEqual(dateKeys(new Date("2026-12-31T18:30:00Z")), [
    "2027-01-01",
    "2027-01-02",
    "2027-01-03",
  ]);

  assert.equal(getBangladeshHour(new Date("2026-12-19T09:00:00Z")), 15);

  assert.deepEqual(dateKeys(new Date("2026-12-19T09:00:00Z")), [
    "2026-12-19",
    "2026-12-20",
    "2026-12-21",
  ]);
});

// TEST 2
test("Exactly 13 daily scheduled checks", () => {
  assert.equal(SCHEDULE, "0 9-21 * * *");

  assert.deepEqual(
    Array.from({ length: 24 }, (_, hour) => hour).filter(isScheduledHour),

    [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
  );
});

// TEST 3
test("Showtime conversion", () => {
  assert.equal(timeToMinutes("12:00 AM"), 0);

  assert.equal(timeToMinutes("12:00 PM"), 720);

  assert.equal(timeToMinutes("4:05 PM"), 965);

  assert.throws(() => timeToMinutes("13:99 PM"));
});

// TEST 4
test("Dynamic third-day cutoff", () => {
  assert.equal(shouldCheckScreening(0, "11:30 PM", 15), true);

  assert.equal(shouldCheckScreening(1, "11:30 PM", 15), true);

  assert.equal(shouldCheckScreening(2, "4:00 PM", 15), true);

  assert.equal(shouldCheckScreening(2, "4:01 PM", 15), false);

  assert.equal(shouldCheckScreening(2, "10:00 PM", 21), true);

  assert.equal(shouldCheckScreening(2, "10:01 PM", 21), false);

  assert.equal(shouldCheckScreening(3, "9:00 AM", 15), false);
});

// TEST 5
test("Four selected branches only", () => {
  for (const branch of TARGET_BRANCHES) {
    assert.equal(
      isEligible(
        {
          ...example,
          branch,
          bookable: true,
        },
        2,
        15,
      ),
      true,
    );
  }

  assert.equal(
    isEligible(
      {
        ...example,
        branch: "Bali Arcade, Chattogram",
        bookable: true,
      },
      0,
      15,
    ),
    false,
  );

  assert.equal(
    isEligible(
      {
        ...example,
        bookable: false,
      },
      0,
      15,
    ),
    false,
  );

  assert.equal(
    isEligible(
      {
        ...example,
        time: "4:01 PM",
        bookable: true,
      },
      2,
      15,
    ),
    false,
  );
});

// TEST 6
test("Correct groups of four", () => {
  assert.equal(summarizeSeats(row(3)).groupsOfFour, 0);

  assert.equal(summarizeSeats(row(4)).groupsOfFour, 1);

  assert.equal(summarizeSeats(row(7)).groupsOfFour, 1);

  assert.equal(summarizeSeats(row(8)).groupsOfFour, 2);

  assert.equal(summarizeSeats(row(13)).groupsOfFour, 3);
});

// TEST 7
test("Sold seats, aisles and rows break groups", () => {
  assert.equal(summarizeSeats(row(7, { sold: [4] })).groupsOfFour, 0);

  assert.equal(summarizeSeats(row(6, { aisle: [4] })).groupsOfFour, 0);

  assert.equal(
    summarizeSeats([...row(3), ...row(3, { row: "B" })]).groupsOfFour,
    0,
  );

  assert.equal(summarizeSeats(row(8, { aisle: [5] })).groupsOfFour, 2);
});

// TEST 8
test("Reverse numbering and invalid seat geometry", () => {
  assert.equal(summarizeSeats(row(5, { reverse: true })).groupsOfFour, 1);

  assert.throws(() =>
    findConsecutiveSeats([
      {
        ...row(1)[0],
        width: 0,
      },
    ]),
  );

  assert.throws(() => findConsecutiveSeats([...row(1), ...row(1)]));
});

// TEST 9
test("Ticket prices from qualifying seats only", () => {
  const seats = [
    ...row(4, { price: 700 }),
    ...row(3, {
      row: "B",
      price: 400,
    }),
  ];

  assert.equal(summarizeSeats(seats).minPrice, 700);

  assert.equal(summarizeSeats(seats).availableSeats, 7);

  seats[0].price = null;

  assert.equal(summarizeSeats(seats).partialPrice, true);
});

// TEST 10
test("Verify actual booking page details", () => {
  const data = {
    title: "Avengers: Doomsday",

    format: "3D",

    url: example.bookingUrl,

    body:
      "Avengers: Doomsday\n" +
      example.branch +
      "\nMon, 21 Dec 2026 3:45 PM\nChoose your seats",
  };

  assert.doesNotThrow(() => verifyScreening(data, example));

  assert.throws(() =>
    verifyScreening(
      {
        ...data,
        body: data.body.replace("21 Dec", "20 Dec"),
      },
      example,
    ),
  );

  assert.throws(() =>
    verifyScreening(
      {
        ...data,
        body: data.body.replace("3:45 PM", "4:45 PM"),
      },
      example,
    ),
  );

  assert.throws(() =>
    verifyScreening(
      {
        ...data,
        format: "2D",
      },
      example,
    ),
  );

  assert.throws(() =>
    verifyScreening(
      {
        ...data,
        title: "Other movie",
      },
      example,
    ),
  );

  assert.throws(() =>
    verifyScreening(
      {
        ...data,
        body: data.body.replace(example.branch, "Other cinema"),
      },
      example,
    ),
  );
});

// TEST 11
test("Notification formatting", () => {
  assert.deepEqual(formatNotifications([]), []);

  const [message] = formatNotifications(
    [
      {
        ...example,
        groupsOfFour: 1,
      },
    ],
    {
      test: true,
      partial: true,
    },
  );

  assert.match(message, /1 qualifying show across 1 branch/);

  assert.match(message, /1 group of 4/);

  assert.match(message, /BDT 600-700\/seat/);

  assert.match(message, /TEST ALERT/);

  assert.match(message, /Partial scan/);

  assert.ok(message.includes(example.bookingUrl));

  assert.equal(
    formatNotifications([
      example,
      {
        ...example,
        date: "2026-12-20",
        bookingUrl: example.bookingUrl + "2",
      },
    ]).length,
    2,
  );
});

// TEST 12
test("Long Discord messages split correctly", () => {
  const shows = Array.from({ length: 80 }, (_, i) => ({
    ...example,

    branch: TARGET_BRANCHES[i % 4],

    bookingUrl:
      "https://starcineplex.com/shows/test-" +
      String(i).padStart(3, "0") +
      "/seats",
  }));

  const messages = formatNotifications(shows);

  assert.ok(messages.length > 1);

  for (const message of messages) {
    assert.ok(message.length <= MESSAGE_LIMIT);

    assert.ok(message.includes("Screening date: 2026-12-21"));

    assert.ok(message.includes("Book now:"));
  }

  const combined = messages.join("\n");

  for (const show of shows) {
    assert.equal(combined.split(show.bookingUrl).length - 1, 1);
  }

  assert.match(
    formatNotifications([example, example])[0],

    /1 qualifying show/,
  );
});

// TEST 13
test("Discord rate limiting and message length", async () => {
  const calls = [];
  const waits = [];

  const send = createDiscordSender({
    getUrl: () => "https://discord.com/api/webhooks/123/fake",

    sleepImpl: async (ms) => waits.push(ms),

    fetchImpl: async (url, config) => {
      calls.push(JSON.parse(config.body));

      return calls.length === 1
        ? {
            ok: false,
            status: 429,
            json: async () => ({
              retry_after: 0.01,
            }),
          }
        : {
            ok: true,
            status: 200,
          };
    },
  });

  await send("Test");

  assert.equal(calls.length, 2);

  assert.deepEqual(calls[0].allowed_mentions, { parse: [] });

  assert.equal(waits.length, 1);

  await assert.rejects(send("x".repeat(2001)), /length/);
});

// TEST 14
test("Unconfirmed Discord failures are not retried", async () => {
  let calls = 0;

  const send = createDiscordSender({
    getUrl: () => "https://discord.com/api/webhooks/123/fake",

    fetchImpl: async () => {
      calls++;

      throw new Error("Simulated network failure");
    },
  });

  await assert.rejects(send("Test"), /delivery is unconfirmed/);

  assert.equal(calls, 1);
});

const daytime = new Date("2026-12-19T09:00:00Z");

const report = (results) => ({
  results,
  complete: true,
  checkedAt: daytime.toISOString(),
});

// TEST 15
test("Repeat qualifying alerts every hour; skip overnight", async () => {
  const sent = [];

  let scanned = 0;

  const run = createRunner({
    scan: async () => {
      scanned++;

      return report([example]);
    },

    send: async (message) => sent.push(message),

    pause: async () => {},

    clock: () => daytime,
  });

  await run();

  await run({
    now: new Date("2026-12-19T10:00:00Z"),
  });

  // Unchanged availability sends two alerts.
  assert.equal(sent.length, 2);

  // 10 PM Bangladesh time.
  await run({
    now: new Date("2026-12-19T16:00:00Z"),
  });

  assert.equal(scanned, 2);

  const zero = createRunner({
    scan: async () => report([]),

    send: async () => {
      assert.fail("No alert expected");
    },

    clock: () => daytime,
  });

  assert.equal((await zero()).sent, 0);
});

// TEST 16
test("Prevent overlapping scans and recover after failure", async () => {
  let release;

  const pending = new Promise((resolve) => {
    release = resolve;
  });

  let calls = 0;

  const run = createRunner({
    scan: async () => {
      calls++;

      if (calls === 1) {
        await pending;

        throw new Error("Simulated failure");
      }

      return report([]);
    },

    clock: () => daytime,
  });

  const first = run();

  assert.equal((await run()).skipped, "overlap");

  release();

  await assert.rejects(first, /Simulated failure/);

  await run();

  assert.equal(calls, 2);
});

// TEST 17
test("Test mode and preview do not overwrite or send unnecessarily", async () => {
  const run = createRunner({
    scan: async (hour, options) => {
      assert.equal(hour, 21);

      assert.equal(options.save, false);

      return report([example]);
    },

    send: async () => {
      assert.fail("Preview must not send");
    },

    clock: () => new Date("2026-12-19T00:00:00Z"),
  });

  assert.equal(
    (
      await run({
        test: true,
        preview: true,
      })
    ).sent,

    0,
  );
});
