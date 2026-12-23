import { expect, test } from "@playwright/test";

const PROTECTED_FINANCE_ROUTES = [
  "/payments",
  "/payments/overview",
  "/payments/new",
  "/payments/verifications",
  "/invoices",
  "/receipts",
  "/refunds",
  "/refunds/approvals",
  "/cash/registers",
  "/cash/shifts",
  "/cash/reconciliation",
  "/discounts",
  "/reports/financial",
  "/settings/financial",
  "/settings/financial-integrations",
];

for (const route of PROTECTED_FINANCE_ROUTES) {
  test(`unauthenticated access to ${route} redirects to login`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login/);
  });
}
