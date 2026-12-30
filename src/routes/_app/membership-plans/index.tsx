import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Copy, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { planSettingsQueryOptions, plansListQueryOptions } from "@/features/membership-plans/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import {
  duplicatePlanFn,
  type PlanSummaryRow,
  updatePlanApprovalSettingFn,
} from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/")({
  head: () => ({ meta: [{ title: `Membership Plans · ${APP_NAME}` }] }),
  component: MembershipPlansPage,
});

function MembershipPlansPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("plans.title");
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [dupTarget, setDupTarget] = React.useState<PlanSummaryRow | null>(null);
  const [dupCode, setDupCode] = React.useState("");
  const [dupName, setDupName] = React.useState("");

  const query = useQuery(plansListQueryOptions({ page: 1, pageSize: 50 }));
  const settingsQuery = useQuery(planSettingsQueryOptions);

  const toggleApprovalMutation = useMutation({
    mutationFn: updatePlanApprovalSettingFn,
    onSuccess: async (res) => {
      toast.success(
        res.requireMembershipPlanApproval
          ? t("plans.approvalEnabledToast")
          : t("plans.approvalDisabledToast"),
      );
      await queryClient.invalidateQueries({ queryKey: [...membershipKeys.plans.all(), "settings"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const duplicateMutation = useMutation({
    mutationFn: duplicatePlanFn,
    onSuccess: async (res) => {
      toast.success(t("plans.duplicatedToast"));
      setDupTarget(null);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
      await navigate({ to: "/membership-plans/$planId", params: { planId: res.id } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const formatDurationLabel = React.useCallback(
    (label: string) => {
      const m = label.match(/^(\d+)\s+(days|weeks|months|years)$/i);
      if (!m || !m[1] || !m[2]) return label;
      return `${formatLocaleNumber(Number(m[1]), locale)} ${formatStatusLabel(m[2], locale, "plans.durationUnit")}`;
    },
    [locale],
  );

  const formatPriceLabel = React.useCallback(
    (label: string) => {
      const m = label.match(/^([\d.,]+)\s+([A-Z]{3})$/);
      if (!m || !m[1] || !m[2]) return label;
      return formatLocaleCurrency(Number(m[1].replace(/,/g, "")), m[2], locale);
    },
    [locale],
  );

  const columns = React.useMemo<ColumnDef<PlanSummaryRow>[]>(
    () => [
      {
        accessorKey: "planCode",
        header: t("plans.col.code"),
        cell: ({ row }) => (
          <Link
            to="/membership-plans/$planId"
            params={{ planId: row.original.id }}
            dir="ltr"
            className="inline-block font-mono text-xs font-medium text-primary hover:underline"
          >
            {row.original.planCode}
          </Link>
        ),
      },
      {
        accessorKey: "name",
        header: t("plans.col.name"),
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <Link
              to="/membership-plans/$planId"
              params={{ planId: row.original.id }}
              className="font-medium hover:underline"
            >
              {row.original.name}
            </Link>
            <div className="text-xs text-muted-foreground">
              {formatStatusLabel(row.original.planType, locale, "plans.type")}
            </div>
          </div>
        ),
      },
      {
        id: "versions",
        header: t("plans.col.versions"),
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            {row.original.publishedVersionNumber != null ? (
              <Badge variant="default">
                {t("plans.version.publishedBadge", {
                  version: row.original.publishedVersionNumber,
                })}
              </Badge>
            ) : (
              <Badge variant="outline">{t("plans.version.unpublished")}</Badge>
            )}
            {row.original.hasPendingApproval && (
              <Badge variant="secondary">{t("plans.version.pendingApproval")}</Badge>
            )}
            {row.original.latestVersionNumber !== row.original.publishedVersionNumber &&
              row.original.latestVersionNumber != null && (
                <Badge variant="outline">
                  {t("plans.version.tag", {
                    version: row.original.latestVersionNumber,
                    status: formatStatusLabel(
                      row.original.latestVersionStatus,
                      locale,
                      "plans.versionStatus",
                    ),
                  })}
                </Badge>
              )}
          </div>
        ),
      },
      {
        accessorKey: "durationLabel",
        header: t("plans.col.duration"),
        cell: ({ row }) => formatDurationLabel(row.original.durationLabel),
      },
      {
        accessorKey: "priceLabel",
        header: t("plans.col.price"),
        cell: ({ row }) => (
          <span dir="ltr" className="inline-block font-mono text-xs">
            {formatPriceLabel(row.original.priceLabel)}
          </span>
        ),
      },
      {
        accessorKey: "entitlementsCount",
        header: t("plans.col.entitlements"),
        cell: ({ row }) => (
          <span dir="ltr" className="inline-block">
            {formatLocaleNumber(row.original.entitlementsCount, locale)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: t("plans.col.status"),
        cell: ({ row }) => (
          <Badge variant={row.original.status === "active" ? "default" : "secondary"}>
            {formatStatusLabel(row.original.status, locale, "plans.status")}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <PermissionGuard permission="membership_plans.duplicate">
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("plans.duplicate.action")}
              title={t("plans.duplicate.action")}
              onClick={() => {
                setDupTarget(row.original);
                setDupCode(`${row.original.planCode}-COPY`);
                setDupName(t("plans.duplicate.nameSuffix", { name: row.original.name }));
              }}
            >
              <Copy className="size-4" aria-hidden="true" />
            </Button>
          </PermissionGuard>
        ),
      },
    ],
    [t, locale, formatDurationLabel, formatPriceLabel],
  );

  return (
    <ProtectedRoute permission="membership_plans.view" screenCode="SCR-PLN-01">
      <div className="space-y-6">
        <PageHeader
          title={t("plans.title")}
          description={t("plans.subtitle")}
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <PermissionGuard permission="settings.update">
                <div className="flex items-center gap-2 rounded-md border px-3 py-1.5">
                  <Label htmlFor="requirePlanApproval" className="text-xs whitespace-nowrap">
                    {t("plans.requireApproval")}
                  </Label>
                  <Switch
                    id="requirePlanApproval"
                    disabled={toggleApprovalMutation.isPending || settingsQuery.isPending}
                    checked={settingsQuery.data?.requireMembershipPlanApproval ?? false}
                    onCheckedChange={(checked) =>
                      toggleApprovalMutation.mutate({
                        data: { requireMembershipPlanApproval: checked },
                      })
                    }
                  />
                </div>
              </PermissionGuard>
              <PermissionGuard permission="membership_plans.create">
                <Button asChild size="sm">
                  <Link to="/membership-plans/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("plans.newPlan")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            data={query.data?.items ?? []}
            isLoading={query.isPending}
            searchPlaceholder={t("plans.searchPlaceholder")}
          />
        )}

        <Dialog open={Boolean(dupTarget)} onOpenChange={(o) => !o && setDupTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("plans.duplicate.title")}</DialogTitle>
              <DialogDescription>
                {t("plans.duplicate.description", { name: dupTarget?.name ?? "" })}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <Label>{t("plans.duplicate.newCode")}</Label>
                <Input
                  dir="ltr"
                  value={dupCode}
                  onChange={(e) => setDupCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1">
                <Label>{t("plans.duplicate.newName")}</Label>
                <Input value={dupName} onChange={(e) => setDupName(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDupTarget(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                disabled={duplicateMutation.isPending || !dupCode || !dupName}
                onClick={() =>
                  dupTarget &&
                  duplicateMutation.mutate({
                    data: {
                      sourcePlanId: dupTarget.id,
                      newPlanCode: dupCode,
                      newName: dupName,
                    },
                  })
                }
              >
                {t("plans.duplicate.submit")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
