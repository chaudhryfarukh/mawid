import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fillPatient, openSaraConsultation, signIn } from "./helpers";

// WCAG 2.2 A and AA, plus axe's best practices (one h1, content inside landmarks, ...).
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

async function expectAccessible(page: Page) {
  // Pages stream in; scan once the heading is on screen, not the loading shell.
  await expect(page.locator("h1:visible").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const found = violations.map((v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.target.join(" ")).join(", ")}]`);
  expect(found, page.url()).toEqual([]);
}

for (const locale of ["en", "ar"] as const) {
  test(`public pages pass axe in ${locale}`, async ({ page }) => {
    for (const path of [`/${locale}`, `/${locale}/c/bustan-dental`, `/${locale}/admin/login`, `/${locale}/no-such-page`]) {
      await page.goto(path);
      await expectAccessible(page);
    }
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("booking, managing and rescheduling pass axe", async ({ page }) => {
    await openSaraConsultation(page);
    await expectAccessible(page);

    // The last slot, so tests that take the first free one are not affected.
    await page.locator("label:has(input[name=start]):visible").last().click();
    await fillPatient(page, "ريم الشهري", "0507712345");
    await page.getByRole("button", { name: "تأكيد الحجز" }).click();
    await expect(page).toHaveURL(/\/a\//);
    await expectAccessible(page);

    await page.getByRole("link", { name: "تغيير الموعد" }).click();
    await expect(page.getByRole("heading", { name: "اختر موعدًا جديدًا" })).toBeVisible();
    await expectAccessible(page);
  });
});

test("the staff console passes axe", async ({ page }) => {
  await signIn(page, "owner@bustan-dental.example");
  for (const path of [
    "/en/admin",
    "/ar/admin",
    "/en/admin/week",
    "/ar/admin/week",
    "/en/admin/time-off",
    "/en/admin/services",
    "/en/admin/services/new",
    "/en/admin/practitioners",
    "/en/admin/practitioners/new",
    "/en/admin/settings",
    "/ar/admin/settings",
  ]) {
    await page.goto(path);
    await expectAccessible(page);
  }

  await page.goto("/en/admin");
  await page.locator("tbody a").first().click();
  await expect(page).toHaveURL(/\/admin\/appointments\//);
  await expectAccessible(page);
});
