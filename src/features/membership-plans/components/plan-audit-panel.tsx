import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { planAuditTrailQueryOptions } from "@/features/membership-plans/queries";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";

export function PlanAuditPanel({ planId }: { planId: string }) {
  const { t, locale } = useI18n();
  const query = useQuery(planAuditTrailQueryOptions(planId));

  if (query.isPending) return <Skeleton className="h-48 w-full" />;
  if (query.isError) {
    return <p className="text-sm text-destructive">{t("plans.audit.loadError")}</p>;
  }

  const { audits, publications, approvalLogs } = query.data;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("plans.audit.publicationsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {publications.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("plans.audit.publicationsEmpty")}
            </p>
          ) : (
            publications.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div>
                  <Badge variant="outline" className="me-2">
                    {formatStatusLabel(p.action, locale, "plans.auditAction")}
                  </Badge>
                  <span className="font-medium">{p.actorName}</span>
                  {p.notes && <span className="text-muted-foreground"> — {p.notes}</span>}
                </div>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  {formatLocaleDateTime(p.createdAt, locale)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("plans.audit.approvalsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {approvalLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("plans.audit.approvalsEmpty")}
            </p>
          ) : (
            approvalLogs.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div>
                  <Badge variant="secondary" className="me-2">
                    {formatStatusLabel(l.action, locale, "plans.auditAction")}
                  </Badge>
                  <span className="font-medium">{l.actorName}</span>
                  {l.comments && (
                    <span className="text-muted-foreground"> — {l.comments}</span>
                  )}
                </div>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  {formatLocaleDateTime(l.createdAt, locale)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("plans.audit.logsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {audits.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("plans.audit.logsEmpty")}
            </p>
          ) : (
            audits.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div>
                  <span className="font-mono text-xs me-2 inline-block" dir="ltr">
                    {a.action}
                  </span>
                  <span className="font-medium">{a.actorName}</span>
                  {a.reason && <span className="text-muted-foreground"> — {a.reason}</span>}
                </div>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  {formatLocaleDateTime(a.createdAt, locale)}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
