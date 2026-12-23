import { describe, expect, it } from "vitest";
import { evaluatePermission } from "@/lib/permissions";

/**
 * Verifies the least-privilege role-permission matrix defined in
 * `specs/001-membership-lifecycle/contracts/rbac-and-screens.md`.
 */
const ROLE_PERMS: Record<string, string[]> = {
  org_owner: [
    "members.view",
    "members.block",
    "membership_plans.create",
    "subscriptions.freeze",
    "payments.verify",
    "payments.refund",
    "membership_access.override",
    "membership_reports.view",
  ],
  branch_manager: [
    "members.view",
    "members.block",
    "membership_plans.view",
    "subscriptions.create",
    "subscriptions.freeze",
    "payments.verify",
    "membership_access.override",
    "attendance.reports",
    "membership_reports.view",
  ],
  receptionist: [
    "members.view",
    "members.create",
    "membership_plans.view",
    "subscriptions.create",
    "subscriptions.renew",
    "payments.create",
    "membership_access.validate",
    "attendance.check_in",
    "attendance.check_out",
  ],
  accountant: [
    "members.view",
    "membership_plans.view",
    "subscriptions.view",
    "payments.view",
    "payments.verify",
    "payments.refund",
    "membership_reports.view",
  ],
  attendance_staff: [
    "members.view",
    "subscriptions.view",
    "membership_access.validate",
    "attendance.view",
    "attendance.check_in",
    "attendance.check_out",
    "attendance.reports",
  ],
  trainer: ["members.view", "membership_plans.view", "subscriptions.view", "attendance.view"],
  auditor: [
    "members.view",
    "membership_plans.view",
    "subscriptions.view",
    "payments.view",
    "attendance.view",
    "attendance.reports",
    "membership_reports.view",
  ],
  member: ["members.self.view", "members.self.update"],
};

const ctxFor = (role: string) => ({
  isPlatformAdmin: false,
  permissions: ROLE_PERMS[role] ?? [],
  screens: [],
});

describe("membership lifecycle RBAC matrix", () => {
  it("isolates trainer from financial, plan management, and override actions", () => {
    const trainer = ctxFor("trainer");
    expect(evaluatePermission(trainer, "payments.view")).toBe(false);
    expect(evaluatePermission(trainer, "payments.refund")).toBe(false);
    expect(evaluatePermission(trainer, "membership_plans.create")).toBe(false);
    expect(evaluatePermission(trainer, "membership_access.override")).toBe(false);
  });

  it("isolates receptionist from refunds, discounts, and plan creation", () => {
    const recep = ctxFor("receptionist");
    expect(evaluatePermission(recep, "payments.refund")).toBe(false);
    expect(evaluatePermission(recep, "payments.verify")).toBe(false);
    expect(evaluatePermission(recep, "subscriptions.discount")).toBe(false);
    expect(evaluatePermission(recep, "membership_plans.create")).toBe(false);
  });

  it("isolates attendance_staff from payments and member editing", () => {
    const staff = ctxFor("attendance_staff");
    expect(evaluatePermission(staff, "membership_access.validate")).toBe(true);
    expect(evaluatePermission(staff, "attendance.check_in")).toBe(true);
    expect(evaluatePermission(staff, "payments.view")).toBe(false);
    expect(evaluatePermission(staff, "members.create")).toBe(false);
  });

  it("grants accountant financial verification and reporting without plan or attendance mutation", () => {
    const acct = ctxFor("accountant");
    expect(evaluatePermission(acct, "payments.verify")).toBe(true);
    expect(evaluatePermission(acct, "payments.refund")).toBe(true);
    expect(evaluatePermission(acct, "membership_reports.view")).toBe(true);
    expect(evaluatePermission(acct, "membership_plans.create")).toBe(false);
    expect(evaluatePermission(acct, "attendance.check_in")).toBe(false);
  });

  it("restricts member role strictly to self-service", () => {
    const member = ctxFor("member");
    expect(evaluatePermission(member, "members.self.view")).toBe(true);
    expect(evaluatePermission(member, "members.view")).toBe(false);
    expect(evaluatePermission(member, "payments.view")).toBe(false);
  });

  it("isolates plan publish, approval, and audit permissions across roles", () => {
    const recep = ctxFor("receptionist");
    expect(evaluatePermission(recep, "membership_plans.publish")).toBe(false);
    expect(evaluatePermission(recep, "membership_plans.approve")).toBe(false);
    expect(evaluatePermission(recep, "membership_plans.view_audit")).toBe(false);

    const trainer = ctxFor("trainer");
    expect(evaluatePermission(trainer, "membership_plans.create_version")).toBe(false);
    expect(evaluatePermission(trainer, "membership_plans.archive")).toBe(false);
  });
});
