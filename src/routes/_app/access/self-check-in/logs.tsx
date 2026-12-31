import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { listSelfCheckinAttemptsFn } from "@/server/functions/branch-qr-admin";

export const Route = createFileRoute("/_app/access/self-check-in/logs")({
  head: () => ({ meta: [{ title: `Verification Logs · ${APP_NAME}` }] }),
  component: SelfCheckinLogsPage,
});

function SelfCheckinLogsPage() {
  const { locale, t } = useI18n();
  const [result, setResult] = React.useState<
    "all" | "verified" | "soft_fallback" | "pending_review" | "rejected"
  >("all");

  const q = useQuery({
    queryKey: ["access", "self-check-in", "logs", result],
    queryFn: () => listSelfCheckinAttemptsFn({ data: { result, page: 1, pageSize: 50 } }),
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
          title={t("admin.sci.logs.title")}
          description={t("admin.sci.logs.subtitle")}
          actions={
            <div className="flex items-center gap-2">
              <Select
                value={result}
                onValueChange={(v) => setResult(v as typeof result)}
              >
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All results</SelectItem>
                  <SelectItem value="verified">Verified</SelectItem>
                  <SelectItem value="soft_fallback">Soft fallback</SelectItem>
                  <SelectItem value="pending_review">Pending review</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" asChild className="gap-1.5">
                <Link to="/access/self-check-in">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  Back
                </Link>
              </Button>
            </div>
          }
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
                    <TableHead>Member</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead>Distance / Acc.</TableHead>
                    <TableHead>Flags</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data.items.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                        No verification attempts recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    q.data.items.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs">
                          {fmtDateTime(row.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="text-sm font-medium">{row.memberName}</div>
                          <div className="font-mono text-xs text-muted-foreground">
                            {row.memberNumber}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">{row.branchName}</TableCell>
                        <TableCell className="font-mono text-xs">{row.verificationMethod}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              row.verificationResult === "verified"
                                ? "default"
                                : row.verificationResult === "rejected"
                                  ? "destructive"
                                  : "secondary"
                            }
                            className="text-xs"
                          >
                            {row.verificationResult}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.distanceMeters !== null ? `${Math.round(row.distanceMeters)}m` : "—"}
                          {row.accuracyMeters !== null ? ` (±${Math.round(row.accuracyMeters)}m)` : ""}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {row.riskFlags.map((flag) => (
                              <Badge key={flag} variant="outline" className="text-[10px]">
                                {flag}
                              </Badge>
                            ))}
                          </div>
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
