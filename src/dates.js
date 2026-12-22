const { chromium } = require("playwright");

const MOVIE_URL = "https://starcineplex.com/movies/avengers-doomsday";

async function inspectDates() {
  const browser = await chromium.launch({
    headless: true,
  });

  try {
    const page = await browser.newPage();

    await page.goto(MOVIE_URL, {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });

    // Identify date tabs, excluding format filters.
    const dateTabs = page.locator('button[role="tab"]').filter({
      hasText: /\d{1,2}\s+[A-Za-z]{3}/,
    });

    await dateTabs.first().waitFor({
      timeout: 30000,
    });

    const dateCount = await dateTabs.count();

    console.log("Date tabs found:", dateCount);

    // Inspect only today and the next two days.
    for (let i = 0; i < Math.min(3, dateCount); i++) {
      const tab = dateTabs.nth(i);

      const date = (await tab.innerText()).replace(/\n/g, " ");

      await tab.click();

      await page.waitForTimeout(3000);

      const total = await page.locator(".stub").count();

      const available = await page
        .locator("button.stub")
        .filter({ hasText: /from\s*৳/i })
        .filter({ hasNotText: /sold\s*out/i })
        .count();

      console.log("\n--- DATE ---");
      console.log("Date:", date);
      console.log("Day offset:", i);
      console.log("Selected:", await tab.getAttribute("aria-selected"));
      console.log("Total showtimes:", total);
      console.log("Available showtimes:", available);
      console.log("URL:", page.url());
    }
  } catch (error) {
    console.error("Error:", error.message);
  } finally {
    await browser.close();
  }
}

inspectDates();
