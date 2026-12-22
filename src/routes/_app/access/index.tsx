import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { CheckCircle2, QrCode, Search, ShieldAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { membersListQueryOptions } from "@/features/members/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  listAccessAttemptsFn,
  overrideAccessAndCheckInFn,
  validateMembershipAccessFn,
} from "@/server/functions/access";
import { checkInFn } from "@/server/functions/attendance";

export const Route = createFileRoute("/_app/access/")({
  head: () => ({ meta: [{ title: `Access Scanner · ${APP_NAME}` }] }),
  component: AccessScannerPage,
});

interface AttemptRow {
  id: string;
  branchName: string;
  memberName: string | null;
  memberNumber: string | null;
  entryMethod: string;
  accessResult: string;
  denialReasonCode: string | null;
  denialReasonMessage: string | null;
  evaluatedAt: string;
}

const attemptColumns: ColumnDef<AttemptRow>[] = [
  {
    accessorKey: "evaluatedAt",
    header: "Time",
    cell: ({ row }) => new Date(row.original.evaluatedAt).toLocaleTimeString(),
  },
  {
    accessorKey: "memberName",
    header: "Member",
    cell: ({ row }) =>
      row.original.memberName
        ? `${row.original.memberName} (${row.original.memberNumber})`
        : "Unknown / Forged QR",
  },
  { accessorKey: "branchName", header: "Branch" },
  {
    accessorKey: "entryMethod",
    header: "Method",
    cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.entryMethod.replace("_", " ")}</Badge>,
  },
  {
    accessorKey: "accessResult",
    header: "Result",
    cell: ({ row }) => (
      <Badge variant={row.original.accessResult === "allowed" ? "default" : "destructive"} className="capitalize">
        {row.original.accessResult}
      </Badge>
    ),
  },
  {
    accessorKey: "denialReasonMessage",
    header: "Reason",
    cell: ({ row }) => row.original.denialReasonMessage ?? "—",
  },
];

function AccessScannerPage() {
  const auth = useAuthorization();
  const queryClient = useQueryClient();

  const [branchId, setBranchId] = React.useState(auth.accessibleBranches[0]?.id ?? "");
  const [qrInput, setQrInput] = React.useState("");
  const [memberSearch, setMemberSearch] = React.useState("");
  const [autoCheckIn, setAutoCheckIn] = React.useState(true);
  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const [overrideMemberId, setOverrideMemberId] = React.useState("");
  const [overrideReason, setOverrideReason] = React.useState("");

  const effectiveBranchId = branchId || auth.accessibleBranches[0]?.id || "";

  const membersQuery = useQuery({
    ...membersListQueryOptions({ query: memberSearch.trim() || undefined, page: 1, pageSize: 10 }),
    enabled: memberSearch.trim().length >= 2,
  });

  const attemptsQuery = useQuery({
    queryKey: membershipKeys.access.attempts({ branchId: effectiveBranchId }),
    queryFn: () => listAccessAttemptsFn({ data: { branchId: effectiveBranchId || null, page: 1, pageSize: 20 } }),
  });

  const refreshLogs = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: membershipKeys.access.all() }),
      queryClient.invalidateQueries({ queryKey: membershipKeys.attendance.all() }),
    ]);
  };

  const validateMutation = useMutation({
    mutationFn: validateMembershipAccessFn,
    onSuccess: async (res) => {
      setQrInput("");
      await refreshLogs();
      if (res.result === "allowed") {
        if (res.duplicateOpenSession) {
          toast.warning("Access allowed, but member already has an open check-in session.");
        } else {
          toast.success(
            res.attendanceRecordId ? "Access Allowed — Checked In" : "Access Allowed",
          );
        }
      } else {
        toast.error(res.denialReasonMessage ?? "Access Denied");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const checkInMutation = useMutation({
    mutationFn: checkInFn,
    onSuccess: async () => {
      toast.success("Member checked in");
      await refreshLogs();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const overrideMutation = useMutation({
    mutationFn: overrideAccessAndCheckInFn,
    onSuccess: async () => {
      toast.warning("Emergency override logged & member checked in");
      setOverrideOpen(false);
      setOverrideReason("");
      await refreshLogs();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const decision = validateMutation.data;

  return (
    <ProtectedRoute permission="membership_access.validate" screenCode="SCR-ACC-01">
      <div className="space-y-6">
        <PageHeader
          title="Access Validation & Scanner"
          description="Fast front-desk QR validation and manual member search backed by the same 10-step engine."
          actions={
            <div className="flex items-center gap-3">
              <Select value={effectiveBranchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-48">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {auth.accessibleBranches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2 text-sm">
                <Switch
                  id="acc-auto-ci"
                  checked={autoCheckIn && auth.hasPermission("attendance.check_in")}
                  disabled={!auth.hasPermission("attendance.check_in")}
                  onCheckedChange={setAutoCheckIn}
                />
                <Label htmlFor="acc-auto-ci">Auto check-in</Label>
              </div>
            </div>
          }
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="size-4" aria-hidden="true" />
                Scan QR Credential
              </CardTitle>
              <CardDescription>
                USB scanner input or pasted opaque token (`gml_…`). Zero PII decoded on client.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!effectiveBranchId || !qrInput.trim()) return;
                  validateMutation.mutate({
                    data: {
                      branchId: effectiveBranchId,
                      entryMethod: "qr",
                      qrToken: qrInput.trim(),
                      autoCheckIn: autoCheckIn && auth.hasPermission("attendance.check_in"),
                    },
                  });
                }}
              >
                <Input
                  autoFocus
                  placeholder="Scan or enter QR token…"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                />
                <Button type="submit" disabled={validateMutation.isPending || !effectiveBranchId}>
                  Validate
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4" aria-hidden="true" />
                Manual Member Search
              </CardTitle>
              <CardDescription>Runs the exact same 10-step eligibility rules.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                placeholder="Type name, phone, member code, or national ID…"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
              />
              {memberSearch.trim().length >= 2 && (membersQuery.data?.items ?? []).length > 0 ? (
                <ul className="space-y-1.5">
                  {membersQuery.data!.items.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
                    >
                      <div>
                        <span className="font-medium">{m.fullName}</span>{" "}
                        <span className="font-mono text-xs text-muted-foreground">({m.memberNumber})</span>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          disabled={validateMutation.isPending || !effectiveBranchId}
                          onClick={() =>
                            validateMutation.mutate({
                              data: {
                                branchId: effectiveBranchId,
                                entryMethod: "manual_search",
                                memberId: m.id,
                                autoCheckIn: autoCheckIn && auth.hasPermission("attendance.check_in"),
                              },
                            })
                          }
                        >
                          Validate
                        </Button>
                        <PermissionGuard permission="membership_access.override">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setOverrideMemberId(m.id);
                              setOverrideOpen(true);
                            }}
                          >
                            <ShieldAlert className="size-3.5" aria-hidden="true" />
                          </Button>
                        </PermissionGuard>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {decision ? (
          <Card
            className={
              decision.result === "allowed"
                ? "border-emerald-500/50 bg-emerald-500/5"
                : "border-destructive/50 bg-destructive/5"
            }
          >
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                {decision.result === "allowed" ? (
                  <CheckCircle2 className="size-6 text-emerald-600" aria-hidden="true" />
                ) : (
                  <XCircle className="size-6 text-destructive" aria-hidden="true" />
                )}
                {decision.result === "allowed" ? "Access Allowed" : "Access Denied"}
              </CardTitle>
              {decision.denialReasonMessage ? (
                <CardDescription className="text-destructive font-medium">
                  {decision.denialReasonMessage}
                </CardDescription>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 text-sm">
              <div className="space-y-1">
                {decision.member ? (
                  <div>
                    <strong>{decision.member.fullName}</strong> ({decision.member.memberNumber}) · Member status:{" "}
                    <span className="capitalize">{decision.member.status}</span>
                  </div>
                ) : (
                  <div className="text-muted-foreground">No member matched (security event logged).</div>
                )}
                {decision.subscription ? (
                  <div className="text-muted-foreground">
                    Plan: {decision.subscription.planName} ({decision.subscription.startDate} → {decision.subscription.endDate})
                  </div>
                ) : null}
              </div>

              {decision.result === "allowed" && !decision.attendanceRecordId && !decision.duplicateOpenSession ? (
                <PermissionGuard permission="attendance.check_in">
                  <Button
                    disabled={checkInMutation.isPending}
                    onClick={() => checkInMutation.mutate({ data: { attemptId: decision.attemptId } })}
                  >
                    Check In Now
                  </Button>
                </PermissionGuard>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <div className="space-y-3">
          <h2 className="text-base font-semibold">Recent Access Attempts</h2>
          <DataTable
            columns={attemptColumns}
            data={attemptsQuery.data?.items ?? []}
            isLoading={attemptsQuery.isPending}
            emptyMessage="No access attempts recorded yet."
          />
        </div>

        <Dialog open={overrideOpen} onOpenChange={setOverrideOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Emergency Access Override</DialogTitle>
              <DialogDescription>
                Generates a high-severity security event and permanent audit log entry.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="ov-reason">Mandatory Override Reason *</Label>
              <Textarea
                id="ov-reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why emergency access is granted (min 5 characters)"
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOverrideOpen(false)}>Cancel</Button>
              <Button
                variant="destructive"
                disabled={overrideMutation.isPending || overrideReason.trim().length < 5}
                onClick={() =>
                  overrideMutation.mutate({
                    data: {
                      branchId: effectiveBranchId,
                      memberId: overrideMemberId,
                      reason: overrideReason.trim(),
                    },
                  })
                }
              >
                Grant Override & Check In
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
