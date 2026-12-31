import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { SmartCheckinFlow } from "@/features/member-portal/components/smart-checkin-flow";
import { getPublicBranchQrFn } from "@/server/functions/member-portal";

export const Route = createFileRoute("/check-in/branch/$publicCode")({
  loader: async ({ params }) => {
    const branchSummary = await getPublicBranchQrFn({
      data: { publicCode: params.publicCode },
    });
    return { branchSummary };
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: `${loaderData?.branchSummary.branchName ?? "Branch"} Check-in · ${APP_NAME}`,
      },
    ],
  }),
  component: PublicBranchCheckinPage,
});

function PublicBranchCheckinPage() {
  const { publicCode } = Route.useParams();
  const { branchSummary } = Route.useLoaderData();
  return <SmartCheckinFlow publicCode={publicCode} branchSummary={branchSummary} />;
}
