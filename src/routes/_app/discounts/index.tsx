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
import { CurrencySelect } from "@/features/finance/components/currency-select";
import { discountsQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useOrgCurrency } from "@/hooks/use-org-currency";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleCurrency,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { createDiscountFn, toggleDiscountStatusFn } from "@/server/functions/discounts";

export const Route = createFileRoute("/_app/discounts/")({
  head: () => ({ meta: [{ title: `Discounts · ${APP_NAME}` }] }),
  component: DiscountsPage,
});

function DiscountsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.discounts.title", "Discounts");

  const { currencyCode: orgCurrency } = useOrgCurrency();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = React.useState("10");
  const [currency, setCurrency] = React.useState("");
  const [minPurchase, setMinPurchase] = React.useState("0");
  const [maxDiscount, setMaxDiscount] = React.useState("");
  const [maxUses, setMaxUses] = React.useState("");
  const [overrideReq, setOverrideReq] = React.useState(false);

  React.useEffect(() => {
    if (open && orgCurrency) {
      setCurrency(orgCurrency);
    }
  }, [open, orgCurrency]);
  const effectiveCurrency = currency || orgCurrency || "";

  const query = useQuery(discountsQueryOptions);

  const createMutation = useMutation({
    mutationFn: () =>
      createDiscountFn({
        data: {
          code: code.trim() ? code.trim().toUpperCase() : null,
          name: name.trim(),
          discountType: type,
          value: Number(value),
          currencyCode: type === "fixed" ? effectiveCurrency.toUpperCase() : null,
          minPurchaseAmount: Number(minPurchase || 0),
          maxDiscountAmount: maxDiscount ? Number(maxDiscount) : null,
          maxTotalUses: maxUses ? Number(maxUses) : null,
          appliesToAllPlans: true,
          appliesToAllBranches: true,
          requiresOverridePermission: overrideReq,
        },
      }),
    onSuccess: async () => {
      toast.success(t("finance.discounts.createdToast", "Discount rule created."));
      setOpen(false);
      setCode("");
      setName("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.discounts.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const toggleMutation = useMutation({
    mutationFn: (vars: { discountId: string; active: boolean }) => toggleDiscountStatusFn({ data: vars }),
    onSuccess: async () => {
      toast.success(t("finance.discounts.updatedToast", "Discount updated."));
      await queryClient.invalidateQueries({ queryKey: financeKeys.discounts.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="discounts.view" screenCode="SCR-DSC-01">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.discounts.headerTitle", "Discounts & Promo Rules")}
          description={t(
            "finance.discounts.description",
            "Authorized fixed/percentage discounts with validity windows, caps, usage limits, and normalized plan/branch targeting.",
          )}
          actions={
            <PermissionGuard permission="discounts.create">
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                {t("finance.discounts.newBtn", "New Discount")}
              </Button>
            </PermissionGuard>
          }
        />

        {query.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (query.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("finance.discounts.empty", "No discounts configured yet.")}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(query.data ?? []).map((d) => {
              const formattedValue =
                d.discountType === "percentage"
                  ? t(
                      "finance.discounts.percentOff",
                      { value: formatLocaleNumber(d.value, locale) },
                      `${d.value}% OFF`,
                    )
                  : t(
                      "finance.discounts.fixedOff",
                      {
                        value: d.currencyCode
                          ? formatLocaleCurrency(d.value, d.currencyCode, locale)
                          : formatLocaleNumber(d.value, locale),
                      },
                      `${d.value} ${d.currencyCode ?? ""} OFF`,
                    );
              return (
                <Card key={d.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle className="text-base">{d.name}</CardTitle>
                        <CardDescription className="font-mono text-xs">
                          {d.code ? (
                            <span dir="ltr">{d.code}</span>
                          ) : (
                            t("finance.discounts.autoInternal", "Automatic / Internal")
                          )}
                        </CardDescription>
                      </div>
                      <Badge variant={d.isActive ? "default" : "secondary"}>
                        {d.isActive
                          ? t("finance.discounts.active", "Active")
                          : t("finance.discounts.inactive", "Inactive")}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    <div className="text-lg font-bold font-mono">{formattedValue}</div>
                    <div className="text-muted-foreground space-y-0.5">
                      <div>
                        {t(
                          "finance.discounts.minPurchase",
                          { amount: formatLocaleNumber(d.minPurchaseAmount, locale) },
                          `Min purchase: ${d.minPurchaseAmount}`,
                        )}
                        {d.maxDiscountAmount
                          ? ` · ${t(
                              "finance.discounts.cap",
                              { amount: formatLocaleNumber(d.maxDiscountAmount, locale) },
                              `Cap: ${d.maxDiscountAmount}`,
                            )}`
                          : ""}
                      </div>
                      <div>
                        {t(
                          "finance.discounts.uses",
                          { count: formatLocaleNumber(d.usedCount, locale) },
                          `Uses: ${d.usedCount}`,
                        )}
                        {d.maxTotalUses ? (
                          <span dir="ltr">
                            {" "}
                            / {formatLocaleNumber(d.maxTotalUses, locale)}
                          </span>
                        ) : null}
                      </div>
                      <div>
                        {d.requiresOverridePermission
                          ? t("finance.discounts.requiresOverride", "Requires override permission")
                          : t("finance.discounts.standardPermission", "Standard discount permission")}
                      </div>
                    </div>
                    <PermissionGuard permission="discounts.deactivate">
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2"
                        disabled={toggleMutation.isPending}
                        onClick={() => toggleMutation.mutate({ discountId: d.id, active: !d.isActive })}
                      >
                        {d.isActive
                          ? t("finance.common.deactivate", "Deactivate")
                          : t("finance.common.reactivate", "Reactivate")}
                      </Button>
                    </PermissionGuard>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t("finance.discounts.dialogTitle", "Create Discount Rule")}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>{t("finance.discounts.codeLabel", "Code (optional)")}</Label>
                  <Input
                    dir="ltr"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder={t("finance.discounts.codePlaceholder", "e.g. SAVE10")}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.discounts.nameLabel", "Name *")}</Label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t("finance.discounts.namePlaceholder", "Winter Promo")}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.discounts.typeLabel", "Type")}</Label>
                  <Select value={type} onValueChange={(v) => setType(v as "percentage" | "fixed")}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="percentage">
                        {t("finance.discounts.type.percentage", "Percentage (%)")}
                      </SelectItem>
                      <SelectItem value="fixed">
                        {t("finance.discounts.type.fixed", "Fixed Amount")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.discounts.valueLabel", "Value *")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0.01}
                    step="0.01"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </div>
                {type === "fixed" ? (
                  <div className="space-y-1">
                    <Label htmlFor="discount-currency">
                      {t("finance.discounts.currencyLabel", "Currency *")}
                    </Label>
                    <CurrencySelect
                      id="discount-currency"
                      value={effectiveCurrency}
                      onValueChange={setCurrency}
                    />
                  </div>
                ) : null}
                <div className="space-y-1">
                  <Label>{t("finance.discounts.minPurchaseLabel", "Min Purchase")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    step="0.01"
                    value={minPurchase}
                    onChange={(e) => setMinPurchase(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.discounts.maxDiscountLabel", "Max Discount Cap")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0.01}
                    step="0.01"
                    value={maxDiscount}
                    onChange={(e) => setMaxDiscount(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("finance.discounts.maxUsesLabel", "Max Total Uses")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={1}
                    value={maxUses}
                    onChange={(e) => setMaxUses(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <p className="text-sm font-medium">
                    {t("finance.discounts.overrideTitle", "Require Manager Override")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("finance.discounts.overrideHint", "Needs discounts.override_limit permission")}
                  </p>
                </div>
                <Switch checked={overrideReq} onCheckedChange={setOverrideReq} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                disabled={createMutation.isPending || name.trim().length < 2 || Number(value) <= 0}
                onClick={() => createMutation.mutate()}
              >
                {t("finance.discounts.createSubmit", "Create Discount")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
