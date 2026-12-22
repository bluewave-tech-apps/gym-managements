import { expect, test } from "@playwright/test";

/**
 * Smoke tests (dev server).
 * Prove the dashboard shell and server-function pipeline render end-to-end via SSR.
 */
test.describe("gym app smoke", () => {
  test("dashboard loads with shell, stats and nav", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(page.getByText("Active members")).toBeVisible();
    await expect(page.getByText("Check-ins this week")).toBeVisible();

    // Sidebar navigation (desktop)
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  });

  test("theme toggle switches to dark mode", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.getByRole("menuitem", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});
