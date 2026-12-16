import { expect, test } from "@playwright/test";

/**
 * Foundation smoke tests (dev server, AUTH_DEV_MODE=true).
 * These prove the shell, server-function pipeline, table search params and
 * form/server validation error mapping all work end-to-end via SSR.
 */
test.describe("gym foundation smoke", () => {
  test("dashboard loads with shell, stats and nav", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await expect(page.getByText("Active members")).toBeVisible();
    await expect(page.getByText("Check-ins this week")).toBeVisible();

    // Sidebar navigation (desktop)
    await expect(page.getByRole("link", { name: /Members/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settings" })).toBeVisible();

    // Security headers are applied by the global request middleware.
    const response = await page.request.get("/");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers()["x-request-id"]).toBeTruthy();
  });

  test("members preview paginates/sorts via validated search params", async ({ page }) => {
    await page.goto("/members");
    // SSR HTML is visible before hydration attaches handlers; interactive
    // steps must wait for the client to be ready.
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
    await expect(page.getByText("Foundation preview")).toBeVisible();
    await expect(page.getByRole("cell", { name: /Amelia/ }).first()).toBeVisible();
    await expect(page.getByText(/Page 1 of/)).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    expect(page.url()).toContain("page=2");
  });

  test("theme toggle switches to dark mode", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Toggle theme" }).click();
    await page.getByRole("menuitem", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("settings form maps a server field error back to the email field", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Full name").fill("Alex Morgan");
    await page.getByLabel("Email", { exact: true }).fill("taken@gym.local");

    await page.getByLabel("Home branch").click();
    await page.getByRole("option", { name: "Downtown" }).click();

    await page.getByRole("button", { name: /Save profile/ }).click();

    await expect(page.getByText("This email is already in use.").first()).toBeVisible();
  });

  test("login placeholder explains the deferred auth phase", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText(/Sign in to/)).toBeVisible();
    await expect(page.getByText(/AUTH_DEV_MODE enabled/)).toBeVisible();
  });
});
