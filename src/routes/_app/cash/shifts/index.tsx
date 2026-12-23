import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Play } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { cashRegistersQueryOptions, cashShiftsListQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { openCashShiftFn } from "@/server/functions/cash";

export const Route = createFileRoute("/_app/cash/shifts/")({
  head: () => ({ meta: [{ title: `Cash Shifts · ${APP_NAME}` }] }),
  component: CashShiftsPage,
});

interface ShiftRow {
  id: string;
  shiftNumber: string;
  branchName: string;
  registerCode: string;
  registerName: string;
  responsibleEmployeeName: string;
  status: string;
  currencyCode: string;
  openingBalance: string;
  expectedClosingBalance: string | null;
  actualClosingBalance: string | null;
  differenceAmount: string | null;
  openedAt: string;
}

const columns: ColumnDef<ShiftRow>[] = [
  {
    accessorKey: "shiftNumber",
    header: "Shift #",
    cell: ({ row }) => (
      <Link to="/cash/shifts/$shiftId" params={{ shiftId: row.original.id }} className="font-mono text-xs font-medium text-primary hover:underline">
        {row.original.shiftNumber}
      </Link>
    ),
  },
  { accessorKey: "branchName", header: "Branch" },
  { id: "register", header: "Register", cell: ({ row }) => `${row.original.registerName} (${row.original.registerCode})` },
  { accessorKey: "responsibleEmployeeName", header: "Employee" },
  { id: "opening", header: "Opening", cell: ({ row }) => <MoneyDisplay amount={row.original.openingBalance} currencyCode={row.original.currencyCode} className="text-xs" /> },
  {
    id: "diff",
    header: "Difference",
    cell: ({ row }) =>
      row.original.differenceAmount !== null ? (
        <MoneyDisplay
          amount={row.original.differenceAmount}
          currencyCode={row.original.currencyCode}
          signed
          className={`text-xs ${Number(row.original.differenceAmount) !== 0 ? "text-amber-600 font-semibold" : ""}`}
        />
      ) : (
        "—"
      ),
  },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <FinanceStatusBadge status={row.original.status} /> },
  { accessorKey: "openedAt", header: "Opened", cell: ({ row }) => new Date(row.original.openedAt).toLocaleString() },
];

function CashShiftsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const [registerId, setRegisterId] = React.useState("");
  const [openingBalance, setOpeningBalance] = React.useState("0");
  const [notes, setNotes] = React.useState("");
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  const shiftsQuery = useQuery(cashShiftsListQueryOptions({ page: 1, pageSize: 50 }));
  const registersQuery = useQuery(cashRegistersQueryOptions());

  const availableRegisters = (registersQuery.data ?? []).filter((r) => r.status === "active" && !r.activeShift);
  const effectiveRegId = registerId || availableRegisters[0]?.id || "";
  const selectedReg = availableRegisters.find((r) => r.id === effectiveRegId);

  const openMutation = useMutation({
    mutationFn: () => {
      if (!selectedReg) throw new Error("Select an active register without an open shift.");
      return openCashShiftFn({
        data: {
          branchId: selectedReg.branchId,
          registerId: selectedReg.id,
          openingBalance: Number(openingBalance),
          notes: notes.trim() || null,
          idempotencyKey,
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(`Cash shift ${res.shiftNumber} opened.`);
      setOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashRegisters.all() }),
      ]);
      await navigate({ to: "/cash/shifts/$shiftId", params: { shiftId: res.shiftId } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (shiftsQuery.isError) return <ErrorState error={shiftsQuery.error} onRetry={() => void shiftsQuery.refetch()} />;

  return (
    <ProtectedRoute permission="cash_shifts.view" screenCode="SCR-CSH-02">
      <div className="space-y-6">
        <PageHeader
          title="Cash Shifts"
          description="Open and close register shifts, track expected cash balances, and submit closing reconciliations."
          actions={
            <div className="flex gap-2">
              <Button asChild size="sm" variant="outline"><Link to="/cash/registers">Registers</Link></Button>
              <PermissionGuard permission="cash_shifts.open">
                <Button size="sm" onClick={() => setOpen(true)}>
                  <Play className="size-4" aria-hidden="true" />
                  Open Shift
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <DataTable columns={columns} data={shiftsQuery.data?.items ?? []} isLoading={shiftsQuery.isPending} emptyMessage="No cash shifts recorded yet." />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Open Cash Register Shift</DialogTitle>
              <DialogDescription>Opening cash balance is mandatory and only one open shift is allowed per register.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Cash Register *</Label>
                <Select value={effectiveRegId} onValueChange={setRegisterId}>
                  <SelectTrigger><SelectValue placeholder="Choose available register…" /></SelectTrigger>
                  <SelectContent>
                    {availableRegisters.map((r) => (
                      <SelectItem key={r.id} value={r.id}>{r.name} ({r.registerCode}) — {r.branchName}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="open-bal">Opening Cash Balance *</Label>
                <Input id="open-bal" type="number" min={0} step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="open-notes">Notes (optional)</Label>
                <Textarea id="open-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={openMutation.isPending || !selectedReg || Number(openingBalance) < 0} onClick={() => openMutation.mutate()}>
                Open Shift
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
