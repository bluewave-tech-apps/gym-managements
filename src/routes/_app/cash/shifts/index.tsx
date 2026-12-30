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
import { CurrencySelect } from "@/features/finance/components/currency-select";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { cashRegistersQueryOptions, cashShiftsListQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useOrgCurrency } from "@/hooks/use-org-currency";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, getLocalizedErrorMessage } from "@/lib/i18n-utils";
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

function CashShiftsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.cash.shifts.title", "Cash Shifts");

  const { currencyCode: orgCurrency } = useOrgCurrency();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = React.useState(false);
  const [registerId, setRegisterId] = React.useState("");
  const [openingBalance, setOpeningBalance] = React.useState("0");
  const [currencyCode, setCurrencyCode] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  React.useEffect(() => {
    if (open && orgCurrency) {
      setCurrencyCode(orgCurrency);
    }
  }, [open, orgCurrency]);
  const effectiveCurrencyCode = currencyCode || orgCurrency || "";

  const shiftsQuery = useQuery(cashShiftsListQueryOptions({ page: 1, pageSize: 50 }));
  const registersQuery = useQuery(cashRegistersQueryOptions());

  const availableRegisters = (registersQuery.data ?? []).filter(
    (r) => r.status === "active" && !r.activeShift,
  );
  const effectiveRegId = registerId || availableRegisters[0]?.id || "";
  const selectedReg = availableRegisters.find((r) => r.id === effectiveRegId);

  const columns = React.useMemo<ColumnDef<ShiftRow>[]>(
    () => [
      {
        accessorKey: "shiftNumber",
        header: t("finance.cash.shifts.col.shiftNumber", "Shift #"),
        cell: ({ row }) => (
          <Link
            to="/cash/shifts/$shiftId"
            params={{ shiftId: row.original.id }}
            dir="ltr"
            className="font-mono text-xs font-medium text-primary hover:underline inline-block"
          >
            {row.original.shiftNumber}
          </Link>
        ),
      },
      { accessorKey: "branchName", header: t("finance.cash.shifts.col.branch", "Branch") },
      {
        id: "register",
        header: t("finance.cash.shifts.col.register", "Register"),
        cell: ({ row }) => (
          <span>
            {row.original.registerName} (<span dir="ltr">{row.original.registerCode}</span>)
          </span>
        ),
      },
      {
        accessorKey: "responsibleEmployeeName",
        header: t("finance.cash.shifts.col.employee", "Employee"),
      },
      {
        id: "opening",
        header: t("finance.cash.shifts.col.opening", "Opening"),
        cell: ({ row }) => (
          <MoneyDisplay
            amount={row.original.openingBalance}
            currencyCode={row.original.currencyCode}
            className="text-xs"
          />
        ),
      },
      {
        id: "diff",
        header: t("finance.cash.shifts.col.difference", "Difference"),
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
      {
        accessorKey: "status",
        header: t("finance.cash.shifts.col.status", "Status"),
        cell: ({ row }) => <FinanceStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "openedAt",
        header: t("finance.cash.shifts.col.opened", "Opened"),
        cell: ({ row }) => formatLocaleDateTime(row.original.openedAt, locale),
      },
    ],
    [t, locale],
  );

  const openMutation = useMutation({
    mutationFn: () => {
      if (!selectedReg) {
        throw new Error(
          t(
            "finance.cash.shifts.selectRegisterError",
            "Select an active register without an open shift.",
          ),
        );
      }
      return openCashShiftFn({
        data: {
          branchId: selectedReg.branchId,
          registerId: selectedReg.id,
          openingBalance: Number(openingBalance),
          ...(effectiveCurrencyCode ? { currencyCode: effectiveCurrencyCode } : {}),
          notes: notes.trim() || null,
          idempotencyKey,
        },
      });
    },
    onSuccess: async (res) => {
      toast.success(
        t(
          "finance.cash.shifts.openedToast",
          { shiftNumber: res.shiftNumber },
          `Cash shift ${res.shiftNumber} opened.`,
        ),
      );
      setOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashRegisters.all() }),
      ]);
      await navigate({ to: "/cash/shifts/$shiftId", params: { shiftId: res.shiftId } });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (shiftsQuery.isError) return <ErrorState error={shiftsQuery.error} onRetry={() => void shiftsQuery.refetch()} />;

  return (
    <ProtectedRoute permission="cash_shifts.view" screenCode="SCR-CSH-02">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.cash.shifts.title", "Cash Shifts")}
          description={t(
            "finance.cash.shifts.description",
            "Open and close register shifts, track expected cash balances, and submit closing reconciliations.",
          )}
          actions={
            <div className="flex gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/cash/registers">
                  {t("finance.cash.shifts.registersBtn", "Registers")}
                </Link>
              </Button>
              <PermissionGuard permission="cash_shifts.open">
                <Button size="sm" onClick={() => setOpen(true)}>
                  <Play className="size-4" aria-hidden="true" />
                  {t("finance.cash.shifts.openBtn", "Open Shift")}
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <DataTable
          columns={columns}
          data={shiftsQuery.data?.items ?? []}
          isLoading={shiftsQuery.isPending}
          emptyMessage={t("finance.cash.shifts.empty", "No cash shifts recorded yet.")}
        />

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("finance.cash.shifts.dialogTitle", "Open Cash Register Shift")}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "finance.cash.shifts.dialogDescription",
                  "Opening cash balance is mandatory and only one open shift is allowed per register.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("finance.cash.shifts.registerLabel", "Cash Register *")}</Label>
                <Select value={effectiveRegId} onValueChange={setRegisterId}>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={t(
                        "finance.cash.shifts.registerPlaceholder",
                        "Choose available register…",
                      )}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {availableRegisters.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.name} (<span dir="ltr">{r.registerCode}</span>) — {r.branchName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="open-currency">
                  {t("finance.cash.shifts.currencyLabel", "Currency *")}
                </Label>
                <CurrencySelect
                  id="open-currency"
                  value={effectiveCurrencyCode}
                  onValueChange={setCurrencyCode}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="open-bal">
                  {t("finance.cash.shifts.openingBalanceLabel", "Opening Cash Balance *")}
                </Label>
                <Input
                  id="open-bal"
                  dir="ltr"
                  type="number"
                  min={0}
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="open-notes">
                  {t("finance.cash.shifts.notesLabel", "Notes (optional)")}
                </Label>
                <Textarea
                  id="open-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                disabled={
                  openMutation.isPending ||
                  !selectedReg ||
                  !effectiveCurrencyCode ||
                  Number(openingBalance) < 0
                }
                onClick={() => openMutation.mutate()}
              >
                {t("finance.cash.shifts.openBtn", "Open Shift")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
