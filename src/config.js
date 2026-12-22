const MOVIE_URL = "https://starcineplex.com/movies/avengers-doomsday";

const TIMEZONE = "Asia/Dhaka";

const TARGET_BRANCHES = [
  "Bashundhara City Shopping Mall, Panthapath",
  "Centrepoint, Uttara",
  "SKS Tower, Mohakhali",
  "Sony Square, Mirpur",
];

const MINIMUM_SEATS = 4;

const SCHEDULE = "0 9-21 * * *";

const REQUEST_DELAY = 3000;

const MESSAGE_LIMIT = 1900;

module.exports = {
  MOVIE_URL,
  TIMEZONE,
  TARGET_BRANCHES,
  MINIMUM_SEATS,
  SCHEDULE,
  REQUEST_DELAY,
  MESSAGE_LIMIT,
};
