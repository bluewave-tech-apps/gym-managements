import { expect, test } from "@playwright/test";

test.describe("i18n Arabic (ar) switching and RTL", () => {
  test("switches /login to Arabic RTL and persists across reload without hydration warnings", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" || /hydration|did not match/i.test(msg.text())) {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.getByRole("button", { name: /Switch language to Arabic/i }).click();

    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "مرحبًا بعودتك" })).toBeVisible();

    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "مرحبًا بعودتك" })).toBeVisible();

    // Switch back to English
    await page.getByRole("button", { name: /Switch language to English/i }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

    const hydrationIssues = consoleErrors.filter((e) => /hydration|did not match/i.test(e));
    expect(hydrationIssues).toEqual([]);
  });

  test("authenticated Arabic RTL layout renders sidebar and dashboard without overflow", async ({
    page,
  }) => {
    const email = process.env.E2E_ADMIN_EMAIL;
    const password = process.env.E2E_ADMIN_PASSWORD;
    test.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run.");

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"));

    await page.getByRole("button", { name: /Switch language to Arabic/i }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "لوحة التحكم" })).toBeVisible();

    for (const vp of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
  });
});
