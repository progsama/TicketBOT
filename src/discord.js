const path = require("node:path");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function webhookUrl() {
  require("dotenv").config({
    path: path.join(__dirname, "../.env"),
    quiet: true,
  });

  const value = process.env.DISCORD_WEBHOOK_URL;

  if (!value) {
    throw new Error("DISCORD_WEBHOOK_URL is missing.");
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid Discord webhook URL.");
  }

  if (
    url.protocol !== "https:" ||
    url.hostname !== "discord.com" ||
    url.port ||
    url.username ||
    url.password ||
    !/^\/api\/webhooks\/\d+\/[^/]+\/?$/.test(url.pathname)
  ) {
    throw new Error("Invalid Discord webhook URL.");
  }

  url.search = "";

  url.searchParams.set("wait", "true");

  return url.toString();
}

function createDiscordSender({
  fetchImpl = globalThis.fetch,
  getUrl = webhookUrl,
  sleepImpl = sleep,
} = {}) {
  return async function sendDiscordMessage(message) {
    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 2000
    ) {
      throw new Error("Invalid Discord message length.");
    }

    const url = getUrl();

    for (let attempt = 0; attempt < 3; attempt++) {
      let response;

      try {
        response = await fetchImpl(url, {
          method: "POST",

          redirect: "error",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            username: "Doomsday Ticket Alerts",

            content: message,

            allowed_mentions: {
              parse: [],
            },

            flags: 4,
          }),

          signal: AbortSignal.timeout(15000),
        });
      } catch {
        throw new Error("Discord request failed; delivery is unconfirmed.");
      }

      if (response.ok) {
        console.log("Discord notification accepted.");

        return;
      }

      if (response.status === 429 && attempt < 2) {
        let retryAfter;

        try {
          retryAfter = Number((await response.json()).retry_after);
        } catch {}

        if (!Number.isFinite(retryAfter) || retryAfter < 0 || retryAfter > 60) {
          throw new Error("Discord rate limit; retry delayed until next scan.");
        }

        await sleepImpl(Math.ceil(retryAfter * 1000) + 100);

        continue;
      }

      throw new Error(
        `Discord HTTP ${response.status}; message not confirmed.`,
      );
    }
  };
}

const sendDiscordMessage = createDiscordSender();

module.exports = {
  sendDiscordMessage,
  createDiscordSender,
  webhookUrl,
};
