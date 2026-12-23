import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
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
import { Switch } from "@/components/ui/switch";
import { discountsQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { createDiscountFn, toggleDiscountStatusFn } from "@/server/functions/discounts";

export const Route = createFileRoute("/_app/discounts/")({
  head: () => ({ meta: [{ title: `Discounts · ${APP_NAME}` }] }),
  component: DiscountsPage,
});

function DiscountsPage() {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = React.useState("10");
  const [currency, setCurrency] = React.useState("EGP");
  const [minPurchase, setMinPurchase] = React.useState("0");
  const [maxDiscount, setMaxDiscount] = React.useState("");
  const [maxUses, setMaxUses] = React.useState("");
  const [overrideReq, setOverrideReq] = React.useState(false);

  const query = useQuery(discountsQueryOptions);

  const createMutation = useMutation({
    mutationFn: () =>
      createDiscountFn({
        data: {
          code: code.trim() ? code.trim().toUpperCase() : null,
          name: name.trim(),
          discountType: type,
          value: Number(value),
          currencyCode: type === "fixed" ? currency.toUpperCase() : null,
          minPurchaseAmount: Number(minPurchase || 0),
          maxDiscountAmount: maxDiscount ? Number(maxDiscount) : null,
          maxTotalUses: maxUses ? Number(maxUses) : null,
          appliesToAllPlans: true,
          appliesToAllBranches: true,
          requiresOverridePermission: overrideReq,
        },
      }),
    onSuccess: async () => {
      toast.success("Discount rule created.");
      setOpen(false);
      setCode("");
      setName("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.discounts.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggleMutation = useMutation({
    mutationFn: (vars: { discountId: string; active: boolean }) => toggleDiscountStatusFn({ data: vars }),
    onSuccess: async () => {
      toast.success("Discount updated.");
      await queryClient.invalidateQueries({ queryKey: financeKeys.discounts.all() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="discounts.view" screenCode="SCR-DSC-01">
      <div className="space-y-6">
        <PageHeader
          title="Discounts & Promo Rules"
          description="Authorized fixed/percentage discounts with validity windows, caps, usage limits, and normalized plan/branch targeting."
          actions={
            <PermissionGuard permission="discounts.create">
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                New Discount
              </Button>
            </PermissionGuard>
          }
        />

        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (query.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No discounts configured yet.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(query.data ?? []).map((d) => (
              <Card key={d.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{d.name}</CardTitle>
                      <CardDescription className="font-mono text-xs">{d.code ?? "Automatic / Internal"}</CardDescription>
                    </div>
                    <Badge variant={d.isActive ? "default" : "secondary"}>{d.isActive ? "Active" : "Inactive"}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="text-lg font-bold font-mono">
                    {d.discountType === "percentage" ? `${d.value}% OFF` : `${d.value} ${d.currencyCode ?? ""} OFF`}
                  </div>
                  <div className="text-muted-foreground space-y-0.5">
                    <div>Min purchase: {d.minPurchaseAmount} {d.maxDiscountAmount ? `· Cap: ${d.maxDiscountAmount}` : ""}</div>
                    <div>Uses: {d.usedCount}{d.maxTotalUses ? ` / ${d.maxTotalUses}` : ""}</div>
                    <div>{d.requiresOverridePermission ? "Requires override permission" : "Standard discount permission"}</div>
                  </div>
                  <PermissionGuard permission="discounts.deactivate">
                    <Button size="sm" variant="outline" className="mt-2" disabled={toggleMutation.isPending} onClick={() => toggleMutation.mutate({ discountId: d.id, active: !d.isActive })}>
                      {d.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </PermissionGuard>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Create Discount Rule</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label>Code (optional)</Label><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SAVE10" /></div>
                <div className="space-y-1"><Label>Name *</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Winter Promo" /></div>
                <div className="space-y-1">
                  <Label>Type</Label>
                  <Select value={type} onValueChange={(v) => setType(v as "percentage" | "fixed")}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="percentage">Percentage (%)</SelectItem>
                      <SelectItem value="fixed">Fixed Amount</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1"><Label>Value *</Label><Input type="number" min={0.01} step="0.01" value={value} onChange={(e) => setValue(e.target.value)} /></div>
                {type === "fixed" ? (
                  <div className="space-y-1"><Label>Currency *</Label><Input maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></div>
                ) : null}
                <div className="space-y-1"><Label>Min Purchase</Label><Input type="number" min={0} step="0.01" value={minPurchase} onChange={(e) => setMinPurchase(e.target.value)} /></div>
                <div className="space-y-1"><Label>Max Discount Cap</Label><Input type="number" min={0.01} step="0.01" value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} /></div>
                <div className="space-y-1"><Label>Max Total Uses</Label><Input type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></div>
              </div>
              <div className="flex items-center justify-between rounded-md border p-3">
                <div><p className="text-sm font-medium">Require Manager Override</p><p className="text-xs text-muted-foreground">Needs discounts.override_limit</p></div>
                <Switch checked={overrideReq} onCheckedChange={setOverrideReq} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={createMutation.isPending || name.trim().length < 2 || Number(value) <= 0} onClick={() => createMutation.mutate()}>Create Discount</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
