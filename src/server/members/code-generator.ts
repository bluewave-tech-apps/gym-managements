import type { Prisma } from "@/server/db/generated/prisma/client";

export async function allocateNextMemberCode(
  tx: Prisma.TransactionClient,
  orgId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ code: string }>>`
    SELECT app_security.next_member_code(${orgId}::uuid) AS code
  `;
  const code = rows[0]?.code;
  if (!code) {
    throw new Error("Failed to allocate next member code.");
  }
  return code;
}
