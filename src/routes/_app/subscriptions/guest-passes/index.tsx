import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { guestPassesQueryOptions } from "@/features/subscriptions/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { verifyAndConsumeGuestPassFn } from "@/server/functions/guest-passes";

export const Route = createFileRoute("/_app/subscriptions/guest-passes/")({
  head: () => ({ meta: [{ title: `Guest Passes · ${APP_NAME}` }] }),
  component: GuestPassesPage,
});

interface GuestPassRow {
  id: string;
  subscriptionNumber: string;
  guestName: string;
  guestPhone: string | null;
  passCodePrefix: string;
  validFrom: string;
  validUntilExclusive: string;
  status: string;
  usedBranchName: string | null;
}

const columns: ColumnDef<GuestPassRow>[] = [
  { accessorKey: "subscriptionNumber", header: "Subscription" },
  { accessorKey: "guestName", header: "Guest" },
  { accessorKey: "passCodePrefix", header: "Code Prefix", cell: ({ row }) => <span className="font-mono text-xs">{row.original.passCodePrefix}…</span> },
  { id: "validity", header: "Valid Window", cell: ({ row }) => `${row.original.validFrom} → ${row.original.validUntilExclusive}` },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.status}</Badge> },
  { accessorKey: "usedBranchName", header: "Used At", cell: ({ row }) => row.original.usedBranchName ?? "—" },
];

function GuestPassesPage() {
  const { t } = useI18n();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [passCode, setPassCode] = React.useState("");
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";

  const query = useQuery(guestPassesQueryOptions({ page: 1, pageSize: 50 }));

  const verifyMutation = useMutation({
    mutationFn: verifyAndConsumeGuestPassFn,
    onSuccess: async (res) => {
      if (res.allowed) {
        toast.success(`Guest pass verified & redeemed for ${res.guestName}`);
        setPassCode("");
        await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      } else {
        toast.error(res.reason ?? "Guest pass rejected");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="guest_passes.view" screenCode="SCR-GPS-01">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.guestPasses.title")}
          description={t("subscriptions.guestPasses.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.title")}</Link>
            </Button>
          }
        />

        <PermissionGuard permission="guest_passes.consume">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Verify & Redeem Guest Pass</CardTitle>
              <CardDescription>Rate-limited, hash-verified single-use redemption checked against materialized branch access.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="min-w-64 flex-1 space-y-1.5">
                <Label>Guest Pass Code</Label>
                <Input value={passCode} onChange={(e) => setPassCode(e.target.value)} placeholder="gpass_..." />
              </div>
              <div className="w-56 space-y-1.5">
                <Label>Branch</Label>
                <Select value={effectiveBranchId} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                disabled={!passCode.trim() || !effectiveBranchId || verifyMutation.isPending}
                onClick={() =>
                  verifyMutation.mutate({
                    data: { passCode: passCode.trim(), branchId: effectiveBranchId, consume: true },
                  })
                }
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                Verify & Check In
              </Button>
            </CardContent>
          </Card>
        </PermissionGuard>

        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} />
      </div>
    </ProtectedRoute>
  );
}
