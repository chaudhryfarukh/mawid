import { expect, test } from "@playwright/test";
import { addDays, todayIn, weekdayOf } from "../../src/lib/time";
import { signIn } from "./helpers";

/** The most recent past day the Riyadh demo clinic was open (it closes on Fridays). */
function lastOpenDay(): string {
  let day = addDays(todayIn("Asia/Riyadh", new Date()), -1);
  while (weekdayOf(day) === 5) day = addDays(day, -1);
  return day;
}

test("front-desk staff record a no-show and find it under the status filter", async ({ page }) => {
  await signIn(page, "reception@bustan-dental.example");
  const day = lastOpenDay();
  await page.goto(`/en/admin?date=${day}`);

  const row = page.getByRole("row").filter({ hasText: "Completed" }).first();
  const reference = (await row.locator("td.font-mono").textContent())!.trim();
  await row.getByRole("link").click();
  await expect(page.getByRole("heading", { name: `Appointment ${reference}` })).toBeVisible();

  await page.getByRole("button", { name: "Mark no-show" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "No-show" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set back to booked" })).toBeVisible();

  await page.goto(`/en/admin?date=${day}`);
  const filters = page.getByRole("navigation", { name: "Filter appointments by status" });
  await filters.getByRole("link", { name: /^No-show/ }).click();
  await expect(page).toHaveURL(/status=no_show/);
  await expect(page.getByRole("row", { name: new RegExp(reference) })).toBeVisible();
  // Every listed appointment carries the filtered status.
  for (const status of await page.locator("tbody td:last-child").allTextContents()) expect(status).toBe("No-show");
});

test("cancelled appointments are hidden until asked for", async ({ page }) => {
  await signIn(page, "owner@bustan-dental.example");
  await page.goto(`/en/admin?date=${lastOpenDay()}`);
  await expect(page.locator("tbody td:last-child").filter({ hasText: "Cancelled" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Filter appointments by status" }).getByRole("link", { name: /^Cancelled/ }).click();
  await expect(page).toHaveURL(/status=cancelled/);
  for (const status of await page.locator("tbody td:last-child").allTextContents()) expect(status).toBe("Cancelled");
});
