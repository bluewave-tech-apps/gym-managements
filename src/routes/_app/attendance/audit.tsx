import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "@/lib/i18n";
import { listAttendanceAuditFn } from "@/server/functions/branch-qr-admin";

export const Route = createFileRoute("/_app/attendance/audit")({
  head: () => ({ meta: [{ title: `Attendance Audit · ${APP_NAME}` }] }),
  component: AttendanceAuditPage,
});

function AttendanceAuditPage() {
  const { locale, t } = useI18n();

  const q = useQuery({
    queryKey: ["attendance", "audit"],
    queryFn: () => listAttendanceAuditFn({ data: { page: 1, pageSize: 50 } }),
  });

  const fmtDateTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));

  return (
    <ProtectedRoute permission="attendance.self_check_in.audit">
      <div className="space-y-5">
        <PageHeader
          title={t("admin.sci.audit.title")}
          description={t("admin.sci.audit.subtitle")}
        />

        <Card>
          <CardContent className="p-0">
            {q.isLoading ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : q.isError || !q.data ? (
              <div className="p-4">
                <ErrorState
                  error={q.error}
                  onRetry={() => void q.refetch()}
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data.items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                        No audit entries found yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    q.data.items.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {fmtDateTime(row.createdAt)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="font-mono text-xs">
                            {row.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.entityType}
                        </TableCell>
                        <TableCell className="text-sm">{row.branchName ?? "Org-wide"}</TableCell>
                        <TableCell className="text-sm">{row.actorName}</TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {row.ipAddress ?? "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
