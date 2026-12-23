import { expect, test } from "@playwright/test";

const PROTECTED_MEMBER_ROUTES = [
  "/members",
  "/members/dashboard",
  "/members/new",
  "/members/duplicates",
  "/members/import",
  "/members/tags",
  "/members/settings",
];

for (const route of PROTECTED_MEMBER_ROUTES) {
  test(`unauthenticated visit to ${route} redirects to login`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  });
}
