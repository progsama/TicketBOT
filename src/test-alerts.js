
const { getNewAlerts } = require("./alerts");

const show = {
  bookingUrl: "https://example.com/show-123",
  groupsOfFour: 1,
};

const previousAlerts = {
  [show.bookingUrl]: {
    groupsOfFour: 1,
  },
};

console.log(
  "New screening:",
  getNewAlerts([show], {}).length
);

console.log(
  "Duplicate screening:",
  getNewAlerts([show], previousAlerts).length
);

console.log(
  "Increased availability:",
  getNewAlerts(
    [{ ...show, groupsOfFour: 3 }],
    previousAlerts
  ).length
);

console.log(
  "Decreased availability:",
  getNewAlerts(
    [{ ...show, groupsOfFour: 0 }],
    previousAlerts
  ).length
);
