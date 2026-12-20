import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("the root redirects to the visitor's language", async ({ browser }) => {
  const context = await browser.newContext({ locale: "ar-SA" });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await context.close();
});

test("switching language keeps the page and its query", async ({ page }) => {
  await page.goto("/en/c/larchmere-physio");
  await page.getByRole("link", { name: /Initial assessment/ }).click();
  await expect(page).toHaveURL(/service=/);
  await page.getByRole("link", { name: "العربية" }).click();
  await expect(page).toHaveURL(/\/ar\/c\/larchmere-physio\?service=/);
  await expect(page.getByRole("link", { name: /تقييم أولي/ })).toHaveAttribute("aria-current", "true");
});

test("the admin area requires a session", async ({ page }) => {
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
});

test("front-desk staff cannot reach owner settings", async ({ page }) => {
  await signIn(page, "reception@bustan-dental.example");
  const nav = page.getByRole("navigation", { name: "Clinic admin" });
  await expect(nav.getByRole("link", { name: "Schedule" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Services" })).toHaveCount(0);

  await page.goto("/en/admin/services");
  await expect(page).toHaveURL(/\/en\/admin$/);
});

test("signing out ends the session", async ({ page }) => {
  await signIn(page, "owner@larchmere-physio.example");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
});

test("the health endpoint reports database reachability", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});
