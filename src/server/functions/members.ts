import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePermission } from "@/server/auth/middleware";
import type { PaginatedResult } from "@/types/api";

/**
 * Members list — FOUNDATION PREVIEW with deterministic mock data.
 *
 * Demonstrates the production list pattern end-to-end:
 * - Zod-validated input (`.strict()` rejects unexpected fields —
 *   mass-assignment protection on the write side mirrors this pattern).
 * - Server-side filtering, sorting and pagination (the client never
 *   receives the full dataset).
 * - Permission enforcement via server middleware.
 *
 * TODO(database phase): replace the mock generator with Prisma queries
 * scoped to the session's branch/company data scope.
 */

export const listMembersInputSchema = z
  .object({
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(10),
    query: z.string().trim().max(100).optional(),
    sortBy: z.enum(["name", "plan", "status", "joinedAt"]).default("name"),
    sortDir: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export type ListMembersInput = z.infer<typeof listMembersInputSchema>;

export interface MemberPreviewRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  branch: string;
  plan: string;
  status: "Active" | "Expiring" | "Frozen" | "Expired";
  joinedAt: string;
}

const FIRST_NAMES = [
  "Amelia",
  "Liam",
  "Sofia",
  "Noah",
  "Maya",
  "Ethan",
  "Zoe",
  "Lucas",
  "Ines",
  "Omar",
];
const LAST_NAMES = [
  "Haddad",
  "Brooks",
  "Nasser",
  "Klein",
  "Osei",
  "Petrov",
  "Garcia",
  "Kim",
  "Novak",
  "Reyes",
];
const BRANCHES = ["Downtown", "Northgate", "Riverside"];
const PLANS = ["Monthly", "Quarterly", "Annual", "Student"];
const STATUSES: MemberPreviewRow["status"][] = [
  "Active",
  "Active",
  "Active",
  "Expiring",
  "Frozen",
  "Expired",
];

function mockMembers(): MemberPreviewRow[] {
  const rows: MemberPreviewRow[] = [];
  for (let i = 0; i < 48; i += 1) {
    const first = FIRST_NAMES[i % FIRST_NAMES.length] ?? "Member";
    const last = LAST_NAMES[Math.floor(i / FIRST_NAMES.length) % LAST_NAMES.length] ?? "Preview";
    const month = String((i % 12) + 1).padStart(2, "0");
    rows.push({
      id: `member-${i + 1}`,
      name: `${first} ${last}`,
      email: `${first.toLowerCase()}.${last.toLowerCase()}@example.com`,
      phone: `+1 555 01${String(i).padStart(2, "0")}`,
      branch: BRANCHES[i % BRANCHES.length] ?? "Downtown",
      plan: PLANS[i % PLANS.length] ?? "Monthly",
      status: STATUSES[i % STATUSES.length] ?? "Active",
      joinedAt: `202${i % 4}-${month}-15`,
    });
  }
  return rows;
}

export const listMembers = createServerFn({ method: "GET" })
  .validator(listMembersInputSchema)
  .middleware([requirePermission("members.read")])
  .handler(async ({ data }): Promise<PaginatedResult<MemberPreviewRow>> => {
    const query = data.query?.toLowerCase();
    const filtered = mockMembers().filter((member) =>
      query
        ? member.name.toLowerCase().includes(query) ||
          member.email.toLowerCase().includes(query) ||
          member.phone.includes(query)
        : true,
    );

    const direction = data.sortDir === "desc" ? -1 : 1;
    const sorted = [...filtered].sort((a, b) => {
      const av = a[data.sortBy];
      const bv = b[data.sortBy];
      return av < bv ? -1 * direction : av > bv ? 1 * direction : 0;
    });

    const totalItems = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / data.pageSize));
    const page = Math.min(data.page, totalPages);
    const start = (page - 1) * data.pageSize;

    return {
      items: sorted.slice(start, start + data.pageSize),
      pagination: {
        page,
        pageSize: data.pageSize,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  });
