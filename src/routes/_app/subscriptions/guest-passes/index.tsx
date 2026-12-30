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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";
import { formatLocaleDate, getLocalizedErrorMessage } from "@/lib/i18n-utils";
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

function GuestPassesPage() {
  const { t, locale, dir } = useI18n();
  useDocumentTitle("subscriptions.guestPasses.title");
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [passCode, setPassCode] = React.useState("");
  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";

  const query = useQuery(guestPassesQueryOptions({ page: 1, pageSize: 50 }));

  const columns = React.useMemo<ColumnDef<GuestPassRow>[]>(() => {
    const arrow = dir === "rtl" ? "←" : "→";
    return [
      {
        accessorKey: "subscriptionNumber",
        header: t("subscriptions.col.subscription"),
        cell: ({ row }) => (
          <span dir="ltr" className="inline-block font-mono text-xs">
            {row.original.subscriptionNumber}
          </span>
        ),
      },
      { accessorKey: "guestName", header: t("subscriptions.col.guest") },
      {
        accessorKey: "passCodePrefix",
        header: t("subscriptions.col.codePrefix"),
        cell: ({ row }) => (
          <span dir="ltr" className="inline-block font-mono text-xs">
            {row.original.passCodePrefix}…
          </span>
        ),
      },
      {
        id: "validity",
        header: t("subscriptions.col.validWindow"),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            {formatLocaleDate(row.original.validFrom, locale)} {arrow}{" "}
            {formatLocaleDate(row.original.validUntilExclusive, locale)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: t("subscriptions.col.status"),
        cell: ({ row }) => (
          <Badge variant="outline">
            {formatStatusLabel(row.original.status, locale, "subscriptions.status")}
          </Badge>
        ),
      },
      {
        accessorKey: "usedBranchName",
        header: t("subscriptions.col.usedAt"),
        cell: ({ row }) => row.original.usedBranchName ?? "—",
      },
    ];
  }, [t, locale, dir]);

  const verifyMutation = useMutation({
    mutationFn: verifyAndConsumeGuestPassFn,
    onSuccess: async (res) => {
      if (res.allowed) {
        toast.success(
          t("subscriptions.toast.guestPassRedeemed", { name: res.guestName ?? "" }),
        );
        setPassCode("");
        await queryClient.invalidateQueries({ queryKey: membershipKeys.subscriptions.all() });
      } else {
        toast.error(res.reason ?? t("subscriptions.toast.guestPassRejected"));
      }
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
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
              <CardTitle className="text-base">{t("subscriptions.guestPasses.verifyTitle")}</CardTitle>
              <CardDescription>{t("subscriptions.guestPasses.verifyDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-end gap-3">
              <div className="min-w-64 flex-1 space-y-1.5">
                <Label>{t("subscriptions.guestPasses.codeLabel")}</Label>
                <Input dir="ltr" value={passCode} onChange={(e) => setPassCode(e.target.value)} placeholder="gpass_..." />
              </div>
              <div className="w-56 space-y-1.5">
                <Label>{t("subscriptions.col.branch")}</Label>
                <Select value={effectiveBranchId} onValueChange={setBranchId}>
                  <SelectTrigger><SelectValue placeholder={t("subscriptions.guestPasses.selectBranch")} /></SelectTrigger>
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
                {t("subscriptions.guestPasses.verifyAndCheckIn")}
              </Button>
            </CardContent>
          </Card>
        </PermissionGuard>

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage={t("subscriptions.guestPasses.empty")}
        />
      </div>
    </ProtectedRoute>
  );
}
