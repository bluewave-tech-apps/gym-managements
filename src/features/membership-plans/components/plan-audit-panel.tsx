import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { planAuditTrailQueryOptions } from "@/features/membership-plans/queries";

export function PlanAuditPanel({ planId }: { planId: string }) {
  const query = useQuery(planAuditTrailQueryOptions(planId));

  if (query.isPending) return <Skeleton className="h-48 w-full" />;
  if (query.isError) return <p className="text-sm text-destructive">Failed to load audit trail.</p>;

  const { audits, publications, approvalLogs } = query.data;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Publication History</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {publications.length === 0 ? (
            <p className="text-sm text-muted-foreground">No publication events yet.</p>
          ) : (
            publications.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                <div>
                  <Badge variant="outline" className="capitalize mr-2">{p.action}</Badge>
                  <span className="font-medium">{p.actorName}</span>
                  {p.notes && <span className="text-muted-foreground"> — {p.notes}</span>}
                </div>
                <span className="text-xs text-muted-foreground">{new Date(p.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Approval History</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {approvalLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No approval events yet.</p>
          ) : (
            approvalLogs.map((l) => (
              <div key={l.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                <div>
                  <Badge variant="secondary" className="capitalize mr-2">{l.action}</Badge>
                  <span className="font-medium">{l.actorName}</span>
                  {l.comments && <span className="text-muted-foreground"> — {l.comments}</span>}
                </div>
                <span className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Audit Logs</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {audits.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit entries recorded.</p>
          ) : (
            audits.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
                <div>
                  <span className="font-mono text-xs mr-2">{a.action}</span>
                  <span className="font-medium">{a.actorName}</span>
                  {a.reason && <span className="text-muted-foreground"> — {a.reason}</span>}
                </div>
                <span className="text-xs text-muted-foreground">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
