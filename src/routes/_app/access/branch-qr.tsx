import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  Ban,
  Copy,
  Printer,
  QrCode,
  RefreshCw,
  Settings,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { BranchQrPoster } from "@/components/portal/branch-qr-poster";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { useOrganizationStore } from "@/stores/organization-store";
import {
  generateBranchQrFn,
  listBranchQrCodesFn,
  regenerateBranchQrFn,
  revokeBranchQrFn,
} from "@/server/functions/branch-qr-admin";
import type { BranchQrCodeDto } from "@/server/member-portal/branch-qr-service";

export const Route = createFileRoute("/_app/access/branch-qr")({
  head: () => ({ meta: [{ title: `Branch QR Management · ${APP_NAME}` }] }),
  component: BranchQrManagementPage,
});

function BranchQrManagementPage() {
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const orgName = useOrganizationStore((s) => s.name ?? APP_NAME);

  const [selectedPoster, setSelectedPoster] = React.useState<BranchQrCodeDto | null>(null);
  const [revokeTarget, setRevokeTarget] = React.useState<BranchQrCodeDto | null>(null);
  const [revokeReason, setRevokeReason] = React.useState("");

  const q = useQuery({
    queryKey: ["access", "branch-qr"],
    queryFn: () => listBranchQrCodesFn(),
  });

  const generateMutation = useMutation({
    mutationFn: (branchId: string) => generateBranchQrFn({ data: { branchId } }),
    onSuccess: () => {
      toast.success(t("admin.bqr.active"));
      void qc.invalidateQueries({ queryKey: ["access", "branch-qr"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const regenerateMutation = useMutation({
    mutationFn: (branchId: string) =>
      regenerateBranchQrFn({
        data: { branchId, reason: "Rotated by administrator from Branch QR Management" },
      }),
    onSuccess: () => {
      toast.success(t("admin.bqr.regenerate"));
      void qc.invalidateQueries({ queryKey: ["access", "branch-qr"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const revokeMutation = useMutation({
    mutationFn: () =>
      revokeBranchQrFn({
        data: { qrId: revokeTarget!.id, reason: revokeReason.trim() || "Revoked by admin" },
      }),
    onSuccess: () => {
      toast.success(t("admin.bqr.revoked"));
      setRevokeTarget(null);
      setRevokeReason("");
      void qc.invalidateQueries({ queryKey: ["access", "branch-qr"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const getCheckinUrl = (publicCode: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/check-in/branch/${publicCode}`;
  };

  return (
    <ProtectedRoute permission="branch_qr.view">
      <div className="space-y-6">
        <PageHeader
          title={t("admin.bqr.title")}
          description={t("admin.bqr.subtitle")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <Link to="/access/self-check-in">
                  <Activity className="size-4" aria-hidden="true" />
                  {t("admin.sci.title")}
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <Link to="/access/policies">
                  <Settings className="size-4" aria-hidden="true" />
                  {t("access.policies.title")}
                </Link>
              </Button>
            </div>
          }
        />

        {q.isLoading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Skeleton className="h-44 rounded-xl" />
            <Skeleton className="h-44 rounded-xl" />
          </div>
        ) : q.isError || !q.data ? (
          <ErrorState
            error={q.error}
            onRetry={() => void q.refetch()}
          />
        ) : q.data.branches.length === 0 ? (
          <EmptyState title={t("admin.bqr.noQr")} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {q.data.branches.map((branch) => {
              const activeQr = q.data.items.find(
                (item) => item.branchId === branch.id && item.status === "active",
              );
              const checkinUrl = activeQr ? getCheckinUrl(activeQr.publicCode) : null;

              return (
                <Card key={branch.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">{branch.name}</CardTitle>
                        <CardDescription className="font-mono text-xs">
                          {branch.branchCode} ·{" "}
                          {branch.latitude !== null && branch.longitude !== null
                            ? `Geofence ${branch.geofenceRadiusMeters}m`
                            : "GPS coords not set"}
                        </CardDescription>
                      </div>
                      <Badge variant={activeQr ? "default" : "secondary"}>
                        {activeQr ? t("admin.bqr.active") : t("admin.bqr.noQr")}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {activeQr && checkinUrl ? (
                      <>
                        <div className="rounded-lg border bg-muted/40 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono">{checkinUrl}</span>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="size-7 shrink-0"
                              onClick={() => {
                                void navigator.clipboard.writeText(checkinUrl);
                                toast.success(t("admin.bqr.copied"));
                              }}
                              aria-label={t("admin.bqr.copyUrl")}
                            >
                              <Copy className="size-3.5" />
                            </Button>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2 text-muted-foreground">
                            <span>{t("admin.bqr.version", { v: activeQr.version })}</span>
                            <span>·</span>
                            <span>{t(`checkin.mode.${activeQr.selfCheckinVerificationMode}`)}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => setSelectedPoster(activeQr)}
                            className="gap-1.5"
                          >
                            <Printer className="size-3.5" aria-hidden="true" />
                            {t("admin.bqr.printStudio")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={regenerateMutation.isPending}
                            onClick={() => regenerateMutation.mutate(branch.id)}
                            className="gap-1.5"
                          >
                            <RefreshCw className="size-3.5" aria-hidden="true" />
                            {t("admin.bqr.regenerate")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="gap-1.5 text-destructive hover:text-destructive"
                            onClick={() => setRevokeTarget(activeQr)}
                          >
                            <Ban className="size-3.5" aria-hidden="true" />
                            {t("admin.bqr.revoke")}
                          </Button>
                        </div>
                      </>
                    ) : (
                      <Button
                        onClick={() => generateMutation.mutate(branch.id)}
                        disabled={generateMutation.isPending || branch.status !== "active"}
                        className="w-full gap-2"
                      >
                        <QrCode className="size-4" aria-hidden="true" />
                        {t("admin.bqr.generate")}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Print Poster Studio Dialog */}
        <Dialog
          open={Boolean(selectedPoster)}
          onOpenChange={(open) => !open && setSelectedPoster(null)}
        >
          <DialogContent className="max-w-3xl">
            <DialogHeader className="print:hidden">
              <DialogTitle>{selectedPoster?.branchName}</DialogTitle>
              <DialogDescription>{t("admin.bqr.subtitle")}</DialogDescription>
            </DialogHeader>
            {selectedPoster ? (
              <BranchQrPoster
                branchName={selectedPoster.branchName}
                organizationName={orgName}
                publicCode={selectedPoster.publicCode}
                checkinUrl={getCheckinUrl(selectedPoster.publicCode)}
                version={selectedPoster.version}
              />
            ) : null}
          </DialogContent>
        </Dialog>

        {/* Revoke Confirmation Dialog */}
        <Dialog
          open={Boolean(revokeTarget)}
          onOpenChange={(open) => !open && setRevokeTarget(null)}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("admin.bqr.revokeTitle")}</DialogTitle>
              <DialogDescription>{t("admin.bqr.revokeDesc")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              <Label htmlFor="revoke-reason">{t("admin.bqr.reasonLabel")}</Label>
              <Input
                id="revoke-reason"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Poster damaged or replaced"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRevokeTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={revokeMutation.isPending || revokeReason.trim().length < 3}
                onClick={() => revokeMutation.mutate()}
              >
                {t("admin.bqr.revoke")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
