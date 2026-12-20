import { readFile } from "node:fs/promises";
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

test("the week view shows one practitioner's week and links back to each day", async ({ page }) => {
  await signIn(page, "owner@bustan-dental.example");
  await page.getByRole("navigation", { name: "Calendar view" }).getByRole("link", { name: "Week" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/week\?date=/);

  const calendar = page.getByRole("region", { name: "Week calendar" });
  // Saudi weeks start on Sunday.
  const headers = calendar.locator("a[href*='?date=']");
  await expect(headers).toHaveCount(7);
  await expect(headers.first()).toHaveAccessibleName(/^Sun \d+ [A-Z][a-z]{2}$/);

  const people = page.getByRole("navigation", { name: "Practitioner" });
  await people.getByRole("link", { name: "Dr. Faisal Al-Harbi" }).click();
  await expect(people.getByRole("link", { name: "Dr. Faisal Al-Harbi" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Appointments this week" })).toBeVisible();

  const title = await page.getByRole("heading", { level: 1 }).textContent();
  await page.getByRole("link", { name: "Next week" }).click();
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(title!);
  await expect(page).toHaveURL(/practitioner=/);

  await headers.nth(3).click();
  await expect(page).toHaveURL(/\/en\/admin\?date=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("navigation", { name: "Calendar view" }).getByRole("link", { name: "Day" })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("the owner sees front-desk changes under recent activity in settings", async ({ page }) => {
  await signIn(page, "reception@bustan-dental.example");
  await page.goto("/en/admin/time-off");
  // Far past the booking horizon, so no other test loses a slot to it.
  const day = addDays(todayIn("Asia/Riyadh", new Date()), 400);
  await page.getByLabel("Who").selectOption({ label: "Dr. Faisal Al-Harbi" });
  await page.getByLabel("Start date").fill(day);
  await page.getByLabel("End date").fill(day);
  await page.getByLabel("Reason").fill("Training course");
  await page.getByRole("button", { name: "Add time off" }).click();
  const entry = page.getByRole("listitem").filter({ hasText: "Training course" });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "Remove" }).click();
  await expect(entry).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, "owner@bustan-dental.example");
  await page.goto("/en/admin/settings");
  const rows = page.getByRole("region", { name: "Recent activity" }).getByRole("row");
  await expect(rows.nth(1)).toContainText("Majed Al-Otaibi");
  await expect(rows.nth(1)).toContainText("Removed time off for Dr. Faisal Al-Harbi");
  await expect(rows.nth(2)).toContainText("Added time off for Dr. Faisal Al-Harbi");
});

test("the owner downloads a month of appointments as a spreadsheet", async ({ page }) => {
  await signIn(page, "owner@bustan-dental.example");
  await page.goto("/en/admin/settings");
  const download = page.waitForEvent("download");
  await page.getByRole("region", { name: "Export appointments" }).getByRole("button", { name: "Download CSV" }).click();
  const file = await download;

  expect(file.suggestedFilename()).toMatch(/^appointments-bustan-dental-\d{4}-\d{2}-01-to-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await file.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const [header, ...rows] = csv.slice(1).trimEnd().split("\r\n");
  expect(header).toBe("Reference,Date,Start,End,Status,Service,Practitioner,Patient,Phone,Email,Booked at");
  expect(rows.length).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByRole("region", { name: "Recent activity" }).getByRole("row").nth(1)).toContainText(
    `Exported appointments for`,
  );
});

test("only the owner can export appointments", async ({ page }) => {
  const url = "/en/admin/export?from=2026-01-01&to=2026-01-31";
  const signedOut = await page.request.get(url, { maxRedirects: 0 });
  expect(signedOut.status()).toBe(307);
  expect(signedOut.headers()["location"]).toMatch(/\/en\/admin\/login$/);

  await signIn(page, "reception@bustan-dental.example");
  expect((await page.request.get(url)).status()).toBe(403);
});
