/*
 * Regenerates the README screenshots from a running app with the demo seed:
 *
 *   npm run db:seed && npm run build && npm start
 *   BASE_URL=http://localhost:3000 npm run screenshots
 *
 * Set CHROMIUM_PATH to use a preinstalled browser.
 */
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "@playwright/test";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const out = "docs/screenshots";

async function signIn(page: Page, locale: string) {
  await page.goto(`${base}/${locale}/admin/login`);
  await page.locator("input[name=email]").fill("owner@bustan-dental.example");
  await page.locator("input[name=password]").fill("mawid-demo-2026");
  await page.locator("button[type=submit]").click();
  await page.waitForURL(new RegExp(`/${locale}/admin$`));
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

try {
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: "ar-SA" });
  const page = await desktop.newPage();
  await page.goto(`${base}/ar/c/bustan-dental`);
  await page.getByRole("link", { name: /استشارة/ }).click();
  await page.getByRole("link", { name: /سارة القحطاني/ }).click();
  await page.locator("label:has(input[name=start])").nth(2).click();
  await page.getByLabel("الاسم الكامل").fill("نورة العتيبي");
  await page.getByLabel("رقم الجوال").fill("٠٥٢١٨٧٤٤٧٣");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({ path: `${out}/booking-ar.png`, fullPage: true });

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "ar-SA", isMobile: true });
  const phone = await mobile.newPage();
  await phone.goto(page.url());
  // The slot list streams in after the shell; wait until it has replaced the skeleton.
  await phone.getByRole("button", { name: "تأكيد الحجز" }).waitFor();
  await phone.screenshot({ path: `${out}/booking-ar-mobile.png` });

  const admin = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  const staff = await admin.newPage();
  await signIn(staff, "en");
  await staff.getByRole("region").first().waitFor();
  await staff.screenshot({ path: `${out}/admin-schedule-en.png` });
  await staff.goto(`${base}/ar/admin`);
  await staff.getByRole("region").first().waitFor();
  await staff.screenshot({ path: `${out}/admin-schedule-ar.png` });

  console.log(`screenshots written to ${out}`);
} finally {
  await browser.close();
}
