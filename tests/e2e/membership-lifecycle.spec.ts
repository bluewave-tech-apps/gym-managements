import { expect, test } from "@playwright/test";

test.describe("Membership Lifecycle E2E smoke", () => {
  test("unauthenticated access to protected lifecycle routes redirects to login", async ({ page }) => {
    for (const route of [
      "/members",
      "/membership-plans",
      "/subscriptions",
      "/payments",
      "/access",
      "/attendance",
      "/reports/memberships",
    ]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
