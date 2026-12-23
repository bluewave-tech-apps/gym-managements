import { test, expect } from "@playwright/test";

/**
 * Class Scheduling E2E smoke & guard verification.
 * Full authenticated multi-step workflows run when E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD are set.
 */
test.describe("Class Scheduling routes & auth guards", () => {
  test("redirects unauthenticated visitors from /scheduling to /login", async ({ page }) => {
    await page.goto("/scheduling");
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects unauthenticated visitors from /scheduling/new to /login", async ({ page }) => {
    await page.goto("/scheduling/new");
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects unauthenticated visitors from /scheduling/settings to /login", async ({ page }) => {
    await page.goto("/scheduling/settings");
    await expect(page).toHaveURL(/\/login/);
  });

  test("authenticated admin can visit scheduling dashboard, calendar, list, series, conflicts, exceptions, history, and settings", async ({
    page,
  }) => {
    const email = process.env.E2E_ADMIN_EMAIL;
    const password = process.env.E2E_ADMIN_PASSWORD;
    test.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run authenticated workflow.");

    await page.goto("/login");
    await page.getByLabel(/email/i).fill(email!);
    await page.getByLabel(/password/i).fill(password!);
    await page.getByRole("button", { name: /sign in|log in/i }).click();
    await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15_000 });

    const routes = [
      "/scheduling/dashboard",
      "/scheduling",
      "/scheduling/list",
      "/scheduling/new",
      "/scheduling/series",
      "/scheduling/trainers",
      "/scheduling/facilities",
      "/scheduling/conflicts",
      "/scheduling/exceptions",
      "/scheduling/history",
      "/scheduling/settings",
      "/facilities",
      "/trainers",
      "/training-programs",
      "/classes",
    ];
    for (const r of routes) {
      await page.goto(r);
      await expect(page.locator("body")).not.toContainText(/something went wrong|unexpected error/i);
    }
  });
});
