import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { cashRegistersQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { createCashRegisterFn, toggleCashRegisterStatusFn } from "@/server/functions/cash";

export const Route = createFileRoute("/_app/cash/registers")({
  head: () => ({ meta: [{ title: `Cash Registers · ${APP_NAME}` }] }),
  component: CashRegistersPage,
});

function CashRegistersPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.cash.registers.title", "Cash Registers");

  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchId, setBranchId] = React.useState("");
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");

  const query = useQuery(cashRegistersQueryOptions());
  const effectiveBranch = branchId || auth.accessibleBranches[0]?.id || "";

  const createMutation = useMutation({
    mutationFn: () =>
      createCashRegisterFn({
        data: {
          branchId: effectiveBranch,
          registerCode: code.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim() || null,
        },
      }),
    onSuccess: async () => {
      toast.success(t("finance.cash.registers.createdToast", "Cash register created."));
      setOpen(false);
      setCode("");
      setName("");
      setDescription("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.cashRegisters.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const toggleMutation = useMutation({
    mutationFn: (vars: { registerId: string; active: boolean }) => toggleCashRegisterStatusFn({ data: vars }),
    onSuccess: async () => {
      toast.success(t("finance.cash.registers.updatedToast", "Cash register updated."));
      await queryClient.invalidateQueries({ queryKey: financeKeys.cashRegisters.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="cash_registers.view" screenCode="SCR-CSH-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.cash.registers.title", "Cash Registers")}
          description={t(
            "finance.cash.registers.description",
            "Manage physical and virtual cash drawers per branch. Only one open shift is allowed per register.",
          )}
          actions={
            <PermissionGuard permission="cash_registers.create">
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                {t("finance.cash.registers.new", "New Register")}
              </Button>
            </PermissionGuard>
          }
        />

        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (query.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("finance.cash.registers.empty", "No cash registers configured yet.")}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(query.data ?? []).map((reg) => (
              <Card key={reg.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{reg.name}</CardTitle>
                      <CardDescription className="font-mono text-xs">
                        <span dir="ltr">{reg.registerCode}</span> · {reg.branchName}
                      </CardDescription>
                    </div>
                    <FinanceStatusBadge status={reg.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {reg.description ? <p className="text-xs text-muted-foreground">{reg.description}</p> : null}
                  {reg.activeShift ? (
                    <div className="rounded-md border bg-emerald-50/50 dark:bg-emerald-950/20 p-2.5 text-xs space-y-1">
                      <p className="font-medium">
                        {t("finance.cash.registers.openShift", "Open Shift")}:{" "}
                        <Link
                          to="/cash/shifts/$shiftId"
                          params={{ shiftId: reg.activeShift.id }}
                          dir="ltr"
                          className="font-mono text-primary hover:underline inline-block"
                        >
                          {reg.activeShift.shiftNumber}
                        </Link>
                      </p>
                      <p className="text-muted-foreground">
                        {t(
                          "finance.cash.registers.responsible",
                          { name: reg.activeShift.responsibleEmployeeName },
                          `Responsible: ${reg.activeShift.responsibleEmployeeName}`,
                        )}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {t("finance.cash.registers.noActiveShift", "No active shift")}
                    </p>
                  )}
                  <PermissionGuard permission="cash_registers.deactivate">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={toggleMutation.isPending}
                      onClick={() => toggleMutation.mutate({ registerId: reg.id, active: reg.status !== "active" })}
                    >
                      {reg.status === "active"
                        ? t("finance.common.deactivate", "Deactivate")
                        : t("finance.common.reactivate", "Reactivate")}
                    </Button>
                  </PermissionGuard>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("finance.cash.registers.dialogTitle", "Create Cash Register")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("finance.cash.registers.branchLabel", "Branch *")}</Label>
                <Select value={effectiveBranch} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {auth.accessibleBranches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} (<span dir="ltr">{b.branchCode}</span>)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="reg-code">
                  {t("finance.cash.registers.codeLabel", "Register Code *")}
                </Label>
                <Input
                  id="reg-code"
                  dir="ltr"
                  placeholder={t("finance.cash.registers.codePlaceholder", "e.g. REG-01")}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reg-name">
                  {t("finance.cash.registers.nameLabel", "Name *")}
                </Label>
                <Input
                  id="reg-name"
                  placeholder={t("finance.cash.registers.namePlaceholder", "Front Desk Drawer 1")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reg-desc">
                  {t("finance.cash.registers.descriptionLabel", "Description")}
                </Label>
                <Textarea
                  id="reg-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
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
                  createMutation.isPending ||
                  !effectiveBranch ||
                  code.trim().length < 2 ||
                  name.trim().length < 2
                }
                onClick={() => createMutation.mutate()}
              >
                {t("finance.cash.registers.createSubmit", "Create Register")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
