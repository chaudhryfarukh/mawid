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

test("repeated failed sign-ins for one email are refused for a while", async ({ page }) => {
  // An address nobody uses, so the lockout can't spill into other tests.
  const password = page.locator("input[name=password]");
  const attempt = async () => {
    await page.locator("input[name=email]").fill("nobody@larchmere-physio.example");
    await password.fill("not-the-password");
    await Promise.all([page.waitForResponse((r) => r.request().method() === "POST"), page.locator("button[type=submit]").click()]);
    // React resets the form once the action settles; filling before that would be wiped.
    await expect(password).toHaveValue("");
  };
  // Next's route announcer is also an alert; the form's own is inside the form.
  const alert = page.locator("form [role=alert]");
  await page.goto("/en/admin/login");
  for (let i = 0; i < 10; i++) {
    await attempt();
    await expect(alert).toHaveText("That email and password don't match an account.");
  }
  await attempt();
  await expect(alert).toHaveText(/Too many failed sign-ins/);
});

test("signing out ends the session", async ({ page }) => {
  await signIn(page, "owner@larchmere-physio.example");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
  await page.goto("/en/admin");
  await expect(page).toHaveURL(/\/en\/admin\/login$/);
});

test("an unknown path gets a 404 page that declares its languages", async ({ page }) => {
  const response = await page.goto("/en/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.locator("section[lang=ar][dir=rtl]")).toContainText("الصفحة غير موجودة");
});

test("the health endpoint reports database reachability", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
});
