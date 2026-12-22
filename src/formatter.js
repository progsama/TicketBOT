const {
  MOVIE_URL,
  TIMEZONE,
  TARGET_BRANCHES,
  MESSAGE_LIMIT,
} = require("./config");

const { timeToMinutes } = require("./logic");

const BRANCH_NAMES = {
  "Bashundhara City Shopping Mall, Panthapath": "Bashundhara City",
};

function formatPrice(show) {
  const { minPrice, maxPrice, partialPrice } = show;

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return "Price unavailable";
  }

  const range =
    minPrice === maxPrice ? `${minPrice}` : `${minPrice}-${maxPrice}`;

  return `BDT ${range}/seat` + (partialPrice ? " (some prices unknown)" : "");
}

function showLine(show) {
  return (
    `- [${show.time}](${show.bookingUrl})` +
    ` — ${show.hall} — ${show.format}` +
    ` | ${show.availableSeats} seats` +
    ` | ${show.groupsOfFour} ${
      show.groupsOfFour === 1 ? "group" : "groups"
    } of 4` +
    ` | largest: ${show.largestGroup ?? show.groups?.[0]?.count ?? "?"}` +
    ` | ${formatPrice(show)}`
  );
}

function formatNotifications(
  results,
  { checkedAt = new Date(), test = false, partial = false } = {},
) {
  const dates = new Map();

  const seen = new Set();

  for (const show of results) {
    if (!TARGET_BRANCHES.includes(show.branch) || !(show.groupsOfFour >= 1)) {
      continue;
    }

    // Prevent duplicate entries within one scan only.
    // Unchanged availability is still sent every hour.
    if (seen.has(show.bookingUrl)) {
      continue;
    }

    seen.add(show.bookingUrl);

    if (!dates.has(show.date)) {
      dates.set(show.date, new Map());
    }

    const branches = dates.get(show.date);

    if (!branches.has(show.branch)) {
      branches.set(show.branch, []);
    }

    branches.get(show.branch).push(show);
  }

  const messages = [];

  const checked = new Date(checkedAt).toLocaleString("en-GB", {
    timeZone: TIMEZONE,
  });

  const footer =
    `\n\n**Book now:** <${MOVIE_URL}>` + `\n**Checked:** ${checked} BDT`;

  for (const [date, branches] of [...dates].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const total = [...branches.values()].reduce(
      (count, shows) => count + shows.length,
      0,
    );

    const header =
      [
        test ? "**TEST ALERT — Not a scheduled scan**" : null,

        "**Avengers: Doomsday Tickets Available (Dhaka)!**",

        `**${total} qualifying ${
          total === 1 ? "show" : "shows"
        } across ${branches.size} ${
          branches.size === 1 ? "branch" : "branches"
        }!**`,

        `**Screening date: ${date}**`,

        partial ? "Partial scan — some screenings could not be checked." : null,
      ]
        .filter(Boolean)
        .join("\n") + "\n";

    let current = header;

    let currentBranch = null;

    for (const branch of TARGET_BRANCHES) {
      const shows = branches.get(branch);

      if (!shows) {
        continue;
      }

      shows.sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));

      for (const show of shows) {
        const branchHeader = `\n**${BRANCH_NAMES[branch] || branch}**\n`;

        const line = showLine(show) + "\n";

        let addition = (currentBranch === branch ? "" : branchHeader) + line;

        if ((current + addition + footer).length > MESSAGE_LIMIT) {
          if (current === header) {
            throw new Error("One screening exceeds message limit.");
          }

          messages.push(current.trimEnd() + footer);

          current = header;

          currentBranch = null;

          addition = branchHeader + line;
        }

        if ((current + addition + footer).length > MESSAGE_LIMIT) {
          throw new Error("One screening exceeds message limit.");
        }

        current += addition;

        currentBranch = branch;
      }
    }

    if (current !== header) {
      messages.push(current.trimEnd() + footer);
    }
  }

  return messages;
}

module.exports = {
  formatNotifications,
  formatPrice,
};
