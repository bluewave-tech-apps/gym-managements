import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, Clock, FileText, QrCode, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import {
  listSelfCheckinRequestsFn,
  reviewSelfCheckinRequestFn,
} from "@/server/functions/branch-qr-admin";

export const Route = createFileRoute("/_app/access/self-check-in")({
  head: () => ({ meta: [{ title: `Self Check-in Activity · ${APP_NAME}` }] }),
  component: SelfCheckinActivityPage,
});

function SelfCheckinActivityPage() {
  const { locale, t } = useI18n();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["access", "self-check-in", "pending"],
    queryFn: () => listSelfCheckinRequestsFn({ data: { status: "pending" } }),
    refetchInterval: 10_000,
  });

  const reviewMutation = useMutation({
    mutationFn: (vars: { requestId: string; decision: "approve" | "reject" }) =>
      reviewSelfCheckinRequestFn({ data: vars }),
    onSuccess: (res) => {
      toast.success(res.status === "approved" ? t("admin.sci.approve") : t("admin.sci.reject"));
      void qc.invalidateQueries({ queryKey: ["access", "self-check-in"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const fmtTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));

  return (
    <ProtectedRoute permission="attendance.self_check_in.view">
      <div className="space-y-6">
        <PageHeader
          title={t("admin.sci.title")}
          description={t("admin.sci.subtitle")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <Link to="/access/branch-qr">
                  <QrCode className="size-4" aria-hidden="true" />
                  {t("admin.sci.manageQr")}
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <Link to="/access/self-check-in/logs">
                  <FileText className="size-4" aria-hidden="true" />
                  {t("admin.sci.viewLogs")}
                </Link>
              </Button>
            </div>
          }
        />

        {q.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
        ) : q.isError || !q.data ? (
          <ErrorState
            error={q.error}
            onRetry={() => void q.refetch()}
          />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("admin.sci.kpi.verified")}</p>
                    <p className="text-2xl font-bold">{q.data.summary24h.verified}</p>
                  </div>
                  <ShieldCheck className="size-6 text-emerald-500" aria-hidden="true" />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("admin.sci.kpi.soft")}</p>
                    <p className="text-2xl font-bold">{q.data.summary24h.soft_fallback}</p>
                  </div>
                  <Clock className="size-6 text-blue-500" aria-hidden="true" />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("admin.sci.kpi.pending")}</p>
                    <p className="text-2xl font-bold">{q.data.items.length}</p>
                  </div>
                  <ShieldAlert className="size-6 text-amber-500" aria-hidden="true" />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs text-muted-foreground">{t("admin.sci.kpi.rejected")}</p>
                    <p className="text-2xl font-bold">{q.data.summary24h.rejected}</p>
                  </div>
                  <X className="size-6 text-destructive" aria-hidden="true" />
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("admin.sci.kpi.pending")}</CardTitle>
              </CardHeader>
              <CardContent>
                {q.data.items.length === 0 ? (
                  <EmptyState title={t("admin.sci.emptyQueue")} />
                ) : (
                  <div className="divide-y">
                    {q.data.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-4 py-3.5"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">{item.memberName}</span>
                            <Badge variant="outline" className="font-mono text-xs">
                              {item.memberNumber}
                            </Badge>
                            <Badge variant="secondary" className="text-xs">
                              {item.branchName}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {item.reasonCode}
                            {item.distanceMeters !== null ? ` · ${Math.round(item.distanceMeters)}m` : ""}
                            {item.accuracyMeters !== null ? ` (±${Math.round(item.accuracyMeters)}m)` : ""}
                            {" · "}
                            {fmtTime(item.createdAt)} → exp {fmtTime(item.expiresAt)}
                          </p>
                        </div>

                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            disabled={reviewMutation.isPending}
                            onClick={() =>
                              reviewMutation.mutate({ requestId: item.id, decision: "approve" })
                            }
                            className="gap-1.5"
                          >
                            <Check className="size-4" aria-hidden="true" />
                            {t("admin.sci.approve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={reviewMutation.isPending}
                            onClick={() =>
                              reviewMutation.mutate({ requestId: item.id, decision: "reject" })
                            }
                            className="gap-1.5 text-destructive"
                          >
                            <X className="size-4" aria-hidden="true" />
                            {t("admin.sci.reject")}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
