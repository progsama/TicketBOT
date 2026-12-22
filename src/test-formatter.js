const { formatNotifications } = require("./formatter");

const testResults = [
  {
    date: "Mon 21 Dec",
    branch: "Bashundhara City Shopping Mall, Panthapath",
    hall: "Hall 3",
    time: "11:00 AM",
    format: "3D",
    availableSeats: 54,
    groupsOfFour: 8,
    minPrice: 900,
    maxPrice: 900,
    bookingUrl: "https://starcineplex.com/movies/avengers-doomsday",
  },
  {
    date: "Mon 21 Dec",
    branch: "Centrepoint, Uttara",
    hall: "Hall 2",
    time: "1:45 PM",
    format: "3D",
    availableSeats: 120,
    groupsOfFour: 20,
    minPrice: 700,
    maxPrice: 800,
    bookingUrl: "https://starcineplex.com/movies/avengers-doomsday",
  },
  {
    date: "Mon 21 Dec",
    branch: "SKS Tower, Mohakhali",
    hall: "Hall 1",
    time: "2:00 PM",
    format: "2D",
    availableSeats: 18,
    groupsOfFour: 3,
    minPrice: 600,
    maxPrice: 600,
    bookingUrl: "https://starcineplex.com/movies/avengers-doomsday",
  },
  {
    date: "Mon 21 Dec",
    branch: "Sony Square, Mirpur",
    hall: "Hall 3",
    time: "3:30 PM",
    format: "3D",
    availableSeats: 32,
    groupsOfFour: 6,
    minPrice: 600,
    maxPrice: 600,
    bookingUrl: "https://starcineplex.com/movies/avengers-doomsday",
  },
];

const messages = formatNotifications(testResults);

for (const message of messages) {
  console.log(message);
  console.log("\nCharacter count:", message.length);
}
