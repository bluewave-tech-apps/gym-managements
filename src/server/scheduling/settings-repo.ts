import type { Prisma, PrismaClient } from "@/server/db/generated/prisma/client";
import { mergeSchedulingSettings, type RawSchedulingSettingsRow } from "./settings";
import type { EffectiveSchedulingSettings } from "./types";

type DbLike = PrismaClient | Prisma.TransactionClient;

export async function loadEffectiveSchedulingSettings(
  db: DbLike,
  organizationId: string,
  branchId: string | null = null,
): Promise<EffectiveSchedulingSettings> {
  const rows = await db.class_scheduling_settings.findMany({
    where: {
      organization_id: organizationId,
      OR: branchId ? [{ branch_id: null }, { branch_id: branchId }] : [{ branch_id: null }],
    },
  });

  const orgRow = (rows.find((r) => r.branch_id === null) ?? null) as RawSchedulingSettingsRow | null;
  const branchRow = (branchId ? rows.find((r) => r.branch_id === branchId) ?? null : null) as
    | RawSchedulingSettingsRow
    | null;

  return mergeSchedulingSettings(organizationId, orgRow, branchRow, branchId);
}
