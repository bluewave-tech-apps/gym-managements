import { createFileRoute } from "@tanstack/react-router";
import { zodValidator } from "@tanstack/zod-adapter";
import { z } from "zod";
import { APP_NAME } from "@/config/app";
import { MembersPage } from "@/features/members/components/members-page";
import { membersQueryOptions } from "@/features/members/queries";

/**
 * URL search params for the members list, validated with Zod (+ adapter).
 * `.catch()` fallbacks keep malformed URLs from breaking navigation:
 * invalid values degrade to sane defaults instead of throwing.
 */
export const membersSearchSchema = z.object({
  page: z.coerce.number().int().min(1).default(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10).catch(10),
  query: z.string().max(100).optional().catch(undefined),
  sortBy: z.enum(["name", "plan", "status", "joinedAt"]).default("name").catch("name"),
  sortDir: z.enum(["asc", "desc"]).default("asc").catch("asc"),
});

export const Route = createFileRoute("/_app/members")({
  head: () => ({
    meta: [{ title: `Members · ${APP_NAME}` }],
  }),
  validateSearch: zodValidator(membersSearchSchema),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    await context.queryClient.ensureQueryData(membersQueryOptions(deps));
  },
  component: MembersRouteComponent,
});

function MembersRouteComponent() {
  const search = Route.useSearch();
  return <MembersPage search={search} />;
}
