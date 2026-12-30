import type { validateMembershipAccessFn } from "@/server/functions/access";

/** Strict server return shape for QR and manual access validation requests. */
export type AccessDecisionResult = Awaited<ReturnType<typeof validateMembershipAccessFn>>;
