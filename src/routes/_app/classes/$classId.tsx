import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { classKeys } from "@/lib/query-keys";
import { getClassDetailsFn } from "@/server/functions/classes";

export const Route = createFileRoute("/_app/classes/$classId")({
  head: () => ({ meta: [{ title: `Class Details · ${APP_NAME}` }] }),
  component: ClassDetailPage,
});

function ClassDetailPage() {
  useDocumentTitle("classes.detail.title");
  const { locale, t } = useI18n();
  const { classId } = Route.useParams();
  const q = useQuery({ queryKey: classKeys.detail(classId), queryFn: () => getClassDetailsFn({ data: { classId } }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;

  return (
    <ProtectedRoute permission="classes.view" screenCode="SCR-CLS-03">
      <div className="space-y-6">
        <PageHeader
          title={c?.name ?? t("classes.detail.fallbackTitle")}
          description={
            c
              ? t("classes.detail.description", {
                  code: c.code,
                  program: c.programName,
                  category: c.categoryName,
                  duration: formatLocaleNumber(c.durationMinutes, locale),
                })
              : ""
          }
          actions={
            <Button asChild size="sm">
              <Link to="/scheduling/new">{t("classes.detail.scheduleAction")}</Link>
            </Button>
          }
        />
        {c && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("classes.detail.capacity")}</CardTitle></CardHeader>
              <CardContent className="text-2xl font-semibold">
                <span dir="ltr" className="inline-block tabular-nums">
                  {formatLocaleNumber(c.minCapacity, locale)} – {formatLocaleNumber(c.maxCapacity, locale)}
                </span>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("classes.detail.facilityRequired")}</CardTitle></CardHeader>
              <CardContent>
                <Badge variant={c.requiresFacility ? "default" : "outline"}>
                  {c.requiresFacility ? t("common.required") : t("common.optional")}
                </Badge>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("classes.detail.status")}</CardTitle></CardHeader>
              <CardContent>
                <Badge>{formatStatusLabel(c.status, locale, "classes.status")}</Badge>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
