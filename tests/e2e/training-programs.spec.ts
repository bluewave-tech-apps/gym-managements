import { expect, test } from "@playwright/test";

test.describe("Training Programs Module — Smoke & Auth Redirects", () => {
  const protectedPaths = [
    "/training-programs",
    "/training-programs/dashboard",
    "/training-programs/goals",
    "/training-programs/reports",
    "/training-programs/audit",
    "/exercises",
    "/exercises/new",
    "/exercises/catalogs",
    "/assessments",
    "/assessments/new",
    "/program-assignments",
    "/program-assignments/new",
    "/workouts",
    "/workouts/reviews",
    "/my-training",
    "/my-training/progress",
    "/settings/training-programs",
  ];

  for (const path of protectedPaths) {
    test(`unauthenticated user visiting ${path} redirects to /login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    });
  }
});
