import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { classKeys } from "@/lib/query-keys";
import { getClassDetailsFn } from "@/server/functions/classes";

export const Route = createFileRoute("/_app/classes/$classId")({
  head: () => ({ meta: [{ title: `Class Details · ${APP_NAME}` }] }),
  component: ClassDetailPage,
});

function ClassDetailPage() {
  const { classId } = Route.useParams();
  const q = useQuery({ queryKey: classKeys.detail(classId), queryFn: () => getClassDetailsFn({ data: { classId } }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;

  return (
    <ProtectedRoute permission="classes.view" screenCode="SCR-CLS-03">
      <div className="space-y-6">
        <PageHeader
          title={c?.name ?? "Class"}
          description={c ? `${c.code} · ${c.programName} · ${c.categoryName} · ${c.durationMinutes} min` : ""}
          actions={<Button asChild size="sm"><Link to="/scheduling/new">Schedule this class</Link></Button>}
        />
        {c && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">Capacity</CardTitle></CardHeader>
              <CardContent className="text-2xl font-semibold">{c.minCapacity} – {c.maxCapacity}</CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">Facility Required</CardTitle></CardHeader>
              <CardContent><Badge variant={c.requiresFacility ? "default" : "outline"}>{c.requiresFacility ? "Required" : "Optional"}</Badge></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-sm text-muted-foreground">Status</CardTitle></CardHeader>
              <CardContent><Badge className="capitalize">{c.status}</Badge></CardContent>
            </Card>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
