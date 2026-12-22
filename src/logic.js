const { TIMEZONE, MINIMUM_SEATS, TARGET_BRANCHES } = require("./config");

function dhakaParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function dateKeys(now = new Date()) {
  const { year, month, day } = dhakaParts(now);

  return [0, 1, 2].map((offset) => {
    return new Date(Date.UTC(+year, +month - 1, +day + offset))
      .toISOString()
      .slice(0, 10);
  });
}

function getBangladeshHour(now = new Date()) {
  return Number(dhakaParts(now).hour);
}

function isScheduledHour(hour) {
  return Number.isInteger(hour) && hour >= 9 && hour <= 21;
}

function timeToMinutes(time) {
  const match = time?.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);

  if (!match || +match[1] < 1 || +match[1] > 12 || +match[2] > 59) {
    throw new Error(`Invalid showtime: ${time}`);
  }

  return (
    ((+match[1] % 12) + (match[3].toUpperCase() === "PM" ? 12 : 0)) * 60 +
    +match[2]
  );
}

function shouldCheckScreening(dayOffset, time, checkHour) {
  if (!Number.isInteger(checkHour) || checkHour < 0 || checkHour > 23) {
    throw new Error("Invalid check hour.");
  }

  // Today and tomorrow: entire day.
  if (dayOffset === 0 || dayOffset === 1) {
    return true;
  }

  // Day after tomorrow: current hour + 1.
  if (dayOffset === 2) {
    return timeToMinutes(time) <= (checkHour + 1) * 60;
  }

  return false;
}

function isEligible(screening, dayOffset, checkHour) {
  return (
    screening.bookable === true &&
    TARGET_BRANCHES.includes(screening.branch) &&
    shouldCheckScreening(dayOffset, screening.time, checkHour)
  );
}

function formatDate(dateKey, includeYear = true) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(includeYear ? { year: "numeric" } : {}),
  }).format(new Date(dateKey + "T00:00:00Z"));
}

function normalize(text) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

// Verify that the seat map belongs to the correct screening.
function verifyScreening({ body, title, format, url }, expected) {
  const parsedUrl = new URL(url);

  if (
    parsedUrl.origin !== "https://starcineplex.com" ||
    !/^\/shows\/[^/]+\/seats\/?$/.test(parsedUrl.pathname)
  ) {
    throw new Error("Unexpected booking URL.");
  }

  if (!/avengers:\s*doomsday/i.test(title) || format !== expected.format) {
    throw new Error("Wrong movie or movie format.");
  }

  const lines = body.split(/\r?\n/).map(normalize);

  if (!lines.includes(normalize(expected.branch))) {
    throw new Error("Booking page branch does not match.");
  }

  const dateText = formatDate(expected.date);

  const wanted = normalize(dateText + " " + expected.time);

  const dateLine = lines.find(
    (line) => line.replace(/^[A-Za-z]{3},\s*/, "") === wanted,
  );

  if (!dateLine) {
    throw new Error(`Booking date/time mismatch: expected ${wanted}`);
  }
}

// Find physically adjacent available seats.
function findConsecutiveSeats(seats, minimum = MINIMUM_SEATS) {
  const rows = new Map();
  const groups = [];
  const seen = new Set();

  for (const seat of seats) {
    if (
      !seat.id ||
      !seat.row ||
      !Number.isInteger(seat.column) ||
      seat.column <= 0 ||
      !Number.isFinite(seat.left) ||
      !Number.isFinite(seat.width) ||
      seat.width <= 0 ||
      seen.has(seat.id)
    ) {
      throw new Error("Invalid or duplicate seat geometry.");
    }

    seen.add(seat.id);

    if (!rows.has(seat.row)) {
      rows.set(seat.row, []);
    }

    rows.get(seat.row).push(seat);
  }

  for (const [row, rowSeats] of rows) {
    rowSeats.sort((a, b) => a.left - b.left);

    let currentGroup = [];

    function saveGroup() {
      if (currentGroup.length >= minimum) {
        groups.push({
          row,
          count: currentGroup.length,
          seats: currentGroup.map((seat) => seat.id),
        });
      }

      currentGroup = [];
    }

    for (const seat of rowSeats) {
      if (!seat.available) {
        saveGroup();
        continue;
      }

      const previous = currentGroup.at(-1);

      if (previous) {
        const gap = seat.left - previous.left - previous.width;

        const columnsAdjacent = Math.abs(seat.column - previous.column) === 1;

        const aisleThreshold = Math.min(previous.width, seat.width) * 0.25;

        if (!columnsAdjacent || gap < -2 || gap > aisleThreshold) {
          saveGroup();
        }
      }

      currentGroup.push(seat);
    }

    saveGroup();
  }

  return groups.sort((a, b) => b.count - a.count);
}

function countGroupsOfFour(groups) {
  return groups.reduce(
    (total, group) => total + Math.floor(group.count / 4),
    0,
  );
}

function summarizeSeats(seats) {
  const groups = findConsecutiveSeats(seats);

  const qualifyingIds = new Set(groups.flatMap((group) => group.seats));

  const qualifyingSeats = seats.filter((seat) => qualifyingIds.has(seat.id));

  const prices = qualifyingSeats
    .map((seat) => seat.price)
    .filter((price) => Number.isFinite(price) && price > 0);

  return {
    availableSeats: seats.filter((seat) => seat.available).length,

    largestGroup: groups[0]?.count ?? 0,

    groupsOfFour: countGroupsOfFour(groups),

    minPrice: prices.length ? Math.min(...prices) : null,

    maxPrice: prices.length ? Math.max(...prices) : null,

    partialPrice: prices.length < qualifyingSeats.length,

    groups,
  };
}

module.exports = {
  dateKeys,
  getBangladeshHour,
  isScheduledHour,
  timeToMinutes,
  shouldCheckScreening,
  isEligible,
  formatDate,
  normalize,
  verifyScreening,
  findConsecutiveSeats,
  countGroupsOfFour,
  summarizeSeats,
};
