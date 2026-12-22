const { checkTickets } = require("./monitor");
const { formatNotifications } = require("./formatter");

async function testMonitor() {
  // Simulate a 9 PM check.
  const TEST_HOUR = 21;

  console.log("Starting live monitoring test...");

  const results = await checkTickets(TEST_HOUR);

  const messages = formatNotifications(results);

  console.log("\n==============================");
  console.log("     NOTIFICATION PREVIEW");
  console.log("==============================");

  if (messages.length === 0) {
    console.log("No screenings with 4 adjacent seats.");
    return;
  }

  for (const message of messages) {
    console.log("\n" + message);
    console.log("\nCharacter count:", message.length);
    console.log("------------------------------");
  }
}

testMonitor().catch((error) => {
  console.error("Test failed:", error.message);
  process.exitCode = 1;
});
