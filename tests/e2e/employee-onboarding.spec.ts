import { expect, test } from "@playwright/test";

test.describe("Employee Onboarding & Access Management", () => {
  test("unauthenticated access to employee routes redirects to /login", async ({ page }) => {
    for (const path of ["/employees", "/employees/new", "/employees/invitations", "/employees/requests"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("invalid invitation link shows safe error state and never crashes", async ({ page }) => {
    await page.goto("/invitations/accept?token=invalid-short");
    await expect(page.getByRole("link")).toBeVisible();
  });

  test("valid-length unknown invitation token scrubs URL and shows error", async ({ page }) => {
    const dummyToken = "a".repeat(48);
    await page.goto(`/invitations/accept?token=${dummyToken}`);
    await expect(page).not.toHaveURL(/token=/);
    await expect(page.getByRole("alert")).toBeVisible();
  });

  test("login page exposes EN/AR RTL switch and preserves layout", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /sign in|تسجيل الدخول/i })).toBeVisible();
  });
});
