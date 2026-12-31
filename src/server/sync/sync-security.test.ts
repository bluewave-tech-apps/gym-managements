// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionContext } from "@/server/auth/types";

const mockQueryRaw = vi.fn();
const mockExecuteRaw = vi.fn();
const mockFindFirstMember = vi.fn();
const mockFindManyMembers = vi.fn();
const mockFindManyBranches = vi.fn();
const mockFindManyPlans = vi.fn();
const mockFindManyClasses = vi.fn();
const mockFindManyCash = vi.fn();
const mockCheckUserPermission = vi.fn();
const mockLogSecurityEvent = vi.fn();

vi.mock("@/server/db/client", () => ({
  getPrisma: () => ({
    $queryRaw: mockQueryRaw,
    $executeRaw: mockExecuteRaw,
    members: { findFirst: mockFindFirstMember, findMany: mockFindManyMembers },
    branches: { findFirst: vi.fn(), findMany: mockFindManyBranches },
    membership_plans: { findMany: mockFindManyPlans },
    class_sessions: { findMany: mockFindManyClasses },
    cash_shifts: { findMany: mockFindManyCash },
  }),
}));

vi.mock("@/server/auth/authorization", () => ({
  checkUserPermission: (...args: unknown[]) => mockCheckUserPermission(...args),
}));

vi.mock("@/server/lib/audit", () => ({
  logAuditEvent: vi.fn(),
  logSecurityEvent: (...args: unknown[]) => mockLogSecurityEvent(...args),
}));

import { processSyncPushBatch, pullIncrementalChanges } from "./sync-service";

const ORG_ID = "10000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const BRANCH_A = "30000000-0000-4000-8000-00000000000a";
const BRANCH_B = "30000000-0000-4000-8000-00000000000b";
const DEVICE_ID = "40000000-0000-4000-8000-000000000001";
const OP_ID = "50000000-0000-4000-8000-000000000001";
const MEMBER_ID = "60000000-0000-4000-8000-000000000001";

const STAFF_SESSION: SessionContext = {
  userId: USER_ID,
  email: "staff@gym.local",
  emailVerified: true,
  fullName: "Staff A",
  displayName: null,
  avatarUrl: null,
  preferredLocale: "en",
  accountStatus: "active",
  isPlatformAdmin: false,
  isPlatformSuperAdmin: false,
  aal: "aal1",
  hasVerifiedMfaFactor: false,
  mfaRequired: false,
  mfaEnrollmentRequired: false,
  mustChangePassword: false,
  tempPasswordExpiresAt: null,
  passwordChangedAt: null,
  memberships: [],
  activeOrganizationId: ORG_ID,
};

describe("Sync Service Security Controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindManyBranches.mockResolvedValue([]);
    mockFindManyPlans.mockResolvedValue([]);
    mockFindManyClasses.mockResolvedValue([]);
    mockFindManyCash.mockResolvedValue([]);
  });

  it("rejects offline push operations when deviceId is missing or revoked", async () => {
    const missing = await processSyncPushBatch({
      session: STAFF_SESSION,
      organizationId: ORG_ID,
      body: {
        operations: [
          {
            id: OP_ID,
            idempotencyKey: "idem-missing-dev-1234",
            entityType: "member",
            entityId: MEMBER_ID,
            operationType: "UPDATE",
            schemaVersion: 1,
            clientCapturedAt: new Date().toISOString(),
            branchId: BRANCH_A,
            deviceId: null,
            payload: { firstName: "X" },
          },
        ],
      },
    });
    expect(missing.results[0]?.status).toBe("REJECTED");
    expect(missing.results[0]?.errorCode).toBe("FORBIDDEN");

    mockQueryRaw.mockResolvedValueOnce([{ is_revoked: true, user_id: USER_ID }]);
    const revoked = await processSyncPushBatch({
      session: STAFF_SESSION,
      organizationId: ORG_ID,
      body: {
        operations: [
          {
            id: OP_ID,
            idempotencyKey: "idem-revoked-dev-1234",
            entityType: "member",
            entityId: MEMBER_ID,
            operationType: "UPDATE",
            schemaVersion: 1,
            clientCapturedAt: new Date().toISOString(),
            branchId: BRANCH_A,
            deviceId: DEVICE_ID,
            payload: { firstName: "X" },
          },
        ],
      },
    });
    expect(revoked.results[0]?.status).toBe("REJECTED");
    expect(revoked.results[0]?.errorCode).toBe("FORBIDDEN");
  });

  it("rejects idempotency replay when caller user_id or payload_hash differs", async () => {
    mockQueryRaw
      .mockResolvedValueOnce([{ is_revoked: false, user_id: USER_ID }])
      .mockResolvedValueOnce([
        {
          id: "db-op-1",
          user_id: USER_ID,
          payload_hash: "different-hash-from-original",
          status: "SYNCED",
          result_entity_id: MEMBER_ID,
          error_code: null,
          error_message: null,
          server_processed_at: new Date(),
        },
      ]);

    const res = await processSyncPushBatch({
      session: STAFF_SESSION,
      organizationId: ORG_ID,
      body: {
        operations: [
          {
            id: OP_ID,
            idempotencyKey: "idem-replay-123456",
            entityType: "member",
            entityId: MEMBER_ID,
            operationType: "UPDATE",
            schemaVersion: 1,
            clientCapturedAt: new Date().toISOString(),
            branchId: BRANCH_A,
            deviceId: DEVICE_ID,
            payload: { firstName: "Tampered" },
          },
        ],
      },
    });
    expect(res.results[0]?.status).toBe("REJECTED");
    expect(res.results[0]?.errorCode).toBe("CONFLICT");
  });

  it("blocks cross-branch member UPDATE even when client spoofs op.branchId = BRANCH_A", async () => {
    mockQueryRaw
      .mockResolvedValueOnce([{ is_revoked: false, user_id: USER_ID }])
      .mockResolvedValueOnce([]) // no replay
      .mockResolvedValueOnce([{ id: "sync-op-db-1" }]) // INSERT PROCESSING
      .mockResolvedValueOnce([]); // finalize UPDATE

    mockFindFirstMember.mockResolvedValueOnce({
      id: MEMBER_ID,
      registration_branch_id: BRANCH_B,
      preferred_branch_id: null,
      first_name: "Alice",
      last_name: "B",
      primary_phone: "+201000000000",
      email: "alice@b.local",
      date_of_birth: null,
      gender: null,
      address: null,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      notes: null,
    });

    // Staff ONLY has members.update on BRANCH_A, NOT org-wide (null) or BRANCH_B
    mockCheckUserPermission.mockImplementation(
      async (_uid: string, _org: string, perm: string, branch: string | null) => ({
        allowed: perm === "members.update" && branch === BRANCH_A,
      }),
    );

    const res = await processSyncPushBatch({
      session: STAFF_SESSION,
      organizationId: ORG_ID,
      body: {
        operations: [
          {
            id: OP_ID,
            idempotencyKey: "idem-cross-branch-123",
            entityType: "member",
            entityId: MEMBER_ID,
            operationType: "UPDATE",
            schemaVersion: 1,
            clientCapturedAt: new Date().toISOString(),
            branchId: BRANCH_A,
            deviceId: DEVICE_ID,
            payload: { firstName: "Hacked" },
          },
        ],
      },
    });
    expect(res.results[0]?.status).toBe("REJECTED");
    expect(res.results[0]?.errorCode).toBe("FORBIDDEN");
    expect(mockLogSecurityEvent).toHaveBeenCalled();
  });

  it("masks phone and email in pullIncrementalChanges when caller lacks members.view_sensitive", async () => {
    mockCheckUserPermission.mockImplementation(
      async (_uid: string, _org: string, perm: string) => ({
        allowed: perm === "members.view",
      }),
    );
    mockFindManyMembers.mockResolvedValueOnce([
      {
        id: MEMBER_ID,
        organization_id: ORG_ID,
        registration_branch_id: BRANCH_A,
        member_number: "MEM-001",
        first_name: "Alice",
        last_name: "Smith",
        primary_phone: "+201001234567",
        email: "alice.smith@example.com",
        status: "active",
        updated_at: new Date("2026-12-01T00:00:00Z"),
        membership_subscriptions: [],
      },
    ]);

    const pull = await pullIncrementalChanges({
      session: STAFF_SESSION,
      organizationId: ORG_ID,
      branchId: BRANCH_A,
      since: null,
    });
    expect(pull.members[0]?.phone).toContain("4567");
    expect(pull.members[0]?.phone).not.toBe("+201001234567");
    expect(pull.members[0]?.email).toBe("a***@example.com");
  });
});
