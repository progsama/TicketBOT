const fs = require("node:fs");
const path = require("node:path");

const ALERTS_FILE = path.join(__dirname, "../sent-alerts.json");

// Load previously sent alerts.
function loadAlerts() {
  if (!fs.existsSync(ALERTS_FILE)) {
    return {};
  }

  return JSON.parse(fs.readFileSync(ALERTS_FILE, "utf8"));
}

// Save alert history to disk.
function saveAlerts(alerts) {
  const temporaryFile = ALERTS_FILE + ".tmp";

  fs.writeFileSync(temporaryFile, JSON.stringify(alerts, null, 2));

  fs.renameSync(temporaryFile, ALERTS_FILE);
}

// Determine which screenings deserve an alert.
function getNewAlerts(results, previousAlerts) {
  return results.filter((show) => {
    const previous = previousAlerts[show.bookingUrl];

    // First time detecting this screening.
    if (!previous) {
      return true;
    }

    // More groups of four than previously reported.
    if (show.groupsOfFour > previous.groupsOfFour) {
      return true;
    }

    return false;
  });
}

// Record successfully delivered alerts.
function recordAlerts(results, previousAlerts) {
  for (const show of results) {
    previousAlerts[show.bookingUrl] = {
      date: show.date,
      branch: show.branch,
      hall: show.hall,
      time: show.time,
      format: show.format,
      groupsOfFour: show.groupsOfFour,
      availableSeats: show.availableSeats,
      minPrice: show.minPrice,
      maxPrice: show.maxPrice,
      lastAlertedAt: new Date().toISOString(),
    };
  }

  saveAlerts(previousAlerts);
}

module.exports = {
  loadAlerts,
  getNewAlerts,
  recordAlerts,
};
