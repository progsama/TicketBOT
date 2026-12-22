const { sendDiscordMessage } = require("./discord");
const { formatNotifications } = require("./formatter");

const report = require("../results.json");

async function testDiscord() {
  await sendDiscordMessage(
    "**TEST: Doomsday Ticket Alerts**\n" +
      "Discord webhook connected successfully.",
  );

  const messages = formatNotifications(report.results);

  for (const message of messages) {
    await sendDiscordMessage(
      "**TEST ALERT — Previously scanned availability**\n\n" + message,
    );
  }
}

testDiscord().catch((error) => {
  console.error("Discord test failed:", error.message);
  process.exitCode = 1;
});
