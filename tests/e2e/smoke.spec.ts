import { expect, test } from "@playwright/test";

/**
 * Smoke tests verifying SSR auth protection, login screen, theme toggle,
 * and public status routes.
 */
test.describe("gym app phase 1 smoke", () => {
  test("unauthenticated dashboard redirects to /login", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Request to join an organization" }),
    ).toBeVisible();
  });

  test("theme toggle switches to dark mode on login", async ({ page }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.getByRole("menuitem", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("public auth status pages render cleanly", async ({ page }) => {
    await page.goto("/unauthorized");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();

    await page.goto("/session-expired");
    await expect(page.getByRole("heading", { name: "Session expired" })).toBeVisible();

    await page.goto("/account-suspended");
    await expect(page.getByRole("heading", { name: "Account suspended" })).toBeVisible();
  });
});
