import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { CurrencySelect } from "@/features/finance/components/currency-select";
import { useOrgCurrency } from "@/hooks/use-org-currency";
import { useI18n } from "@/lib/i18n";
import type { AuthorizationBranch } from "@/server/functions/rbac";

export interface BenefitTypeItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  valueType: "boolean" | "integer" | "decimal" | "text" | "branch_list" | "json";
  unitLabel: string | null;
  isSystem: boolean;
}

export interface PlanFormValues {
  planCode: string;
  name: string;
  description: string;
  basePrice: number;
  minAllowedPrice: number;
  defaultDiscountAmount: number;
  currencyCode: string;
  taxRatePercent: number;
  durationValue: number;
  durationUnit: "days" | "weeks" | "months" | "years";
  startDatePolicy: "purchase_date" | "selected_date" | "next_billing_cycle" | "after_previous";
  allowCustomDuration: boolean;
  branchAvailabilityMode: "all_branches" | "selected_branches" | "home_branch_only";
  benefits: Array<{
    benefitTypeId: string;
    isEnabled: boolean;
    configValue: Record<string, unknown>;
  }>;
  branches: Array<{
    branchId: string;
    canSell: boolean;
    canAccess: boolean;
  }>;
}

interface PlanFormProps {
  mode: "create" | "edit";
  benefitTypes: BenefitTypeItem[];
  branches: AuthorizationBranch[];
  defaultCurrencyCode?: string;
  initialValues?: Partial<PlanFormValues>;
  isPending: boolean;
  onSubmit: (values: PlanFormValues) => void;
  onCancel?: () => void;
}

/**
 * Dynamic plan & benefit builder.
 * Renders benefit controls purely from `membership_benefit_types.value_type` (zero hardcoded benefit names).
 */
export function PlanForm({
  mode,
  benefitTypes,
  branches,
  defaultCurrencyCode,
  initialValues,
  isPending,
  onSubmit,
  onCancel,
}: PlanFormProps) {
  const { t } = useI18n();
  const { currencyCode: orgCurrency } = useOrgCurrency();
  const [planCode, setPlanCode] = React.useState(initialValues?.planCode ?? "");
  const [name, setName] = React.useState(initialValues?.name ?? "");
  const [description, setDescription] = React.useState(initialValues?.description ?? "");
  const [basePrice, setBasePrice] = React.useState(initialValues?.basePrice ?? 1000);
  const [minAllowedPrice, setMinAllowedPrice] = React.useState(initialValues?.minAllowedPrice ?? 800);
  const [defaultDiscountAmount, setDefaultDiscountAmount] = React.useState(
    initialValues?.defaultDiscountAmount ?? 0,
  );
  const [currencyCode, setCurrencyCode] = React.useState(
    initialValues?.currencyCode ?? defaultCurrencyCode ?? "",
  );
  const effectiveCurrencyCode = currencyCode || defaultCurrencyCode || orgCurrency || "";
  const [taxRatePercent, setTaxRatePercent] = React.useState(initialValues?.taxRatePercent ?? 0);
  const [durationValue, setDurationValue] = React.useState(initialValues?.durationValue ?? 1);
  const [durationUnit, setDurationUnit] = React.useState<PlanFormValues["durationUnit"]>(
    initialValues?.durationUnit ?? "months",
  );
  const [startDatePolicy, setStartDatePolicy] = React.useState<PlanFormValues["startDatePolicy"]>(
    initialValues?.startDatePolicy ?? "selected_date",
  );
  const [allowCustomDuration, setAllowCustomDuration] = React.useState(
    initialValues?.allowCustomDuration ?? false,
  );
  const [branchMode, setBranchMode] = React.useState<PlanFormValues["branchAvailabilityMode"]>(
    initialValues?.branchAvailabilityMode ?? "all_branches",
  );

  const [benefitMap, setBenefitMap] = React.useState<
    Record<string, { isEnabled: boolean; configValue: Record<string, unknown> }>
  >(() => {
    const init: Record<string, { isEnabled: boolean; configValue: Record<string, unknown> }> = {};
    for (const b of initialValues?.benefits ?? []) {
      init[b.benefitTypeId] = { isEnabled: b.isEnabled, configValue: b.configValue };
    }
    return init;
  });

  const [selectedBranches, setSelectedBranches] = React.useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const br of initialValues?.branches ?? []) {
      init[br.branchId] = true;
    }
    return init;
  });

  const toggleBenefit = (id: string, enabled: boolean) => {
    setBenefitMap((prev) => ({
      ...prev,
      [id]: { isEnabled: enabled, configValue: prev[id]?.configValue ?? {} },
    }));
  };

  const setBenefitConfig = (id: string, configValue: Record<string, unknown>) => {
    setBenefitMap((prev) => ({
      ...prev,
      [id]: { isEnabled: prev[id]?.isEnabled ?? true, configValue },
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (minAllowedPrice > basePrice) {
      toast.error(t("plans.form.errMinExceedsBase"));
      return;
    }
    const chosenBranches = Object.entries(selectedBranches)
      .filter(([, checked]) => checked)
      .map(([branchId]) => ({ branchId, canSell: true, canAccess: true }));

    if (branchMode === "selected_branches" && chosenBranches.length === 0) {
      toast.error(t("plans.form.errSelectBranch"));
      return;
    }

    onSubmit({
      planCode: planCode.trim().toUpperCase(),
      name: name.trim(),
      description: description.trim(),
      basePrice: Number(basePrice),
      minAllowedPrice: Number(minAllowedPrice),
      defaultDiscountAmount: Number(defaultDiscountAmount),
      currencyCode: effectiveCurrencyCode.trim().toUpperCase(),
      taxRatePercent: Number(taxRatePercent),
      durationValue: Number(durationValue),
      durationUnit,
      startDatePolicy,
      allowCustomDuration,
      branchAvailabilityMode: branchMode,
      benefits: Object.entries(benefitMap).map(([benefitTypeId, cfg]) => ({
        benefitTypeId,
        isEnabled: cfg.isEnabled,
        configValue: cfg.configValue,
      })),
      branches: branchMode === "selected_branches" ? chosenBranches : [],
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("plans.form.identityTitle")}</CardTitle>
          <CardDescription>{t("plans.form.identityDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-code">{t("plans.form.planCodeRequired")}</Label>
            <Input
              id="p-code"
              dir="ltr"
              placeholder={t("plans.builder.basics.planCodePlaceholder")}
              value={planCode}
              onChange={(e) => setPlanCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-name">{t("plans.form.planNameRequired")}</Label>
            <Input
              id="p-name"
              placeholder={t("plans.form.planNamePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="p-desc">{t("plans.form.description")}</Label>
            <Textarea
              id="p-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-price">{t("plans.form.basePriceRequired")}</Label>
            <Input
              id="p-price"
              dir="ltr"
              type="number"
              min={0}
              step="0.01"
              value={basePrice}
              onChange={(e) => setBasePrice(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-min">{t("plans.form.minAllowedPriceRequired")}</Label>
            <Input
              id="p-min"
              dir="ltr"
              type="number"
              min={0}
              step="0.01"
              value={minAllowedPrice}
              onChange={(e) => setMinAllowedPrice(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-disc">{t("plans.form.defaultDiscount")}</Label>
            <Input
              id="p-disc"
              dir="ltr"
              type="number"
              min={0}
              step="0.01"
              value={defaultDiscountAmount}
              onChange={(e) => setDefaultDiscountAmount(Number(e.target.value))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="p-curr">{t("plans.form.currency")}</Label>
              <CurrencySelect
                id="p-curr"
                value={effectiveCurrencyCode}
                onValueChange={setCurrencyCode}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-tax">{t("plans.form.taxPercent")}</Label>
              <Input
                id="p-tax"
                dir="ltr"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={taxRatePercent}
                onChange={(e) => setTaxRatePercent(Number(e.target.value))}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("plans.form.durationTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-dur-val">{t("plans.form.durationValueRequired")}</Label>
            <Input
              id="p-dur-val"
              dir="ltr"
              type="number"
              min={1}
              value={durationValue}
              onChange={(e) => setDurationValue(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("plans.form.durationUnit")}</Label>
            <Select
              value={durationUnit}
              onValueChange={(v) => setDurationUnit(v as PlanFormValues["durationUnit"])}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="days">{t("plans.durationUnit.days")}</SelectItem>
                <SelectItem value="weeks">{t("plans.durationUnit.weeks")}</SelectItem>
                <SelectItem value="months">{t("plans.durationUnit.months")}</SelectItem>
                <SelectItem value="years">{t("plans.durationUnit.years")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("plans.form.startDatePolicy")}</Label>
            <Select
              value={startDatePolicy}
              onValueChange={(v) => setStartDatePolicy(v as PlanFormValues["startDatePolicy"])}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="selected_date">
                  {t("plans.startDatePolicy.selected_date")}
                </SelectItem>
                <SelectItem value="purchase_date">
                  {t("plans.startDatePolicy.purchase_date")}
                </SelectItem>
                <SelectItem value="after_previous">
                  {t("plans.startDatePolicy.after_previous")}
                </SelectItem>
                <SelectItem value="next_billing_cycle">
                  {t("plans.startDatePolicy.next_billing_cycle")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t("plans.form.branchAvailability")}</Label>
            <Select
              value={branchMode}
              onValueChange={(v) => setBranchMode(v as PlanFormValues["branchAvailabilityMode"])}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all_branches">
                  {t("plans.branchMode.all_branches")}
                </SelectItem>
                <SelectItem value="selected_branches">
                  {t("plans.branchMode.selected_branches")}
                </SelectItem>
                <SelectItem value="home_branch_only">
                  {t("plans.branchMode.home_branch_only")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-4 sm:col-span-2">
            <Label htmlFor="p-custom-dur">{t("plans.form.allowCustomDuration")}</Label>
            <Switch
              id="p-custom-dur"
              checked={allowCustomDuration}
              onCheckedChange={setAllowCustomDuration}
            />
          </div>

          {branchMode === "selected_branches" ? (
            <div className="space-y-2 sm:col-span-2">
              <Label>{t("plans.form.allowedBranches")}</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {branches.map((b) => (
                  <label
                    key={b.id}
                    className="flex items-center justify-between rounded-md border p-2.5 text-sm cursor-pointer"
                  >
                    <span>
                      {b.name}{" "}
                      <span dir="ltr" className="inline-block text-xs text-muted-foreground">
                        ({b.branchCode})
                      </span>
                    </span>
                    <Switch
                      checked={Boolean(selectedBranches[b.id])}
                      onCheckedChange={(v) =>
                        setSelectedBranches((prev) => ({ ...prev, [b.id]: v }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("plans.form.benefitsTitle")}</CardTitle>
          <CardDescription>{t("plans.form.benefitsDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {benefitTypes.map((bt) => {
            const entry = benefitMap[bt.id] ?? { isEnabled: false, configValue: {} };
            const currentVal = entry.configValue.value;
            return (
              <div
                key={bt.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
              >
                <div className="min-w-[200px] flex-1">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={entry.isEnabled}
                      onCheckedChange={(v) => toggleBenefit(bt.id, v)}
                    />
                    <span className="text-sm font-medium">{bt.name}</span>
                  </div>
                  {bt.description ? (
                    <p className="mt-1 text-xs text-muted-foreground">{bt.description}</p>
                  ) : null}
                </div>

                {entry.isEnabled && (bt.valueType === "integer" || bt.valueType === "decimal") ? (
                  <div className="flex items-center gap-2">
                    <Input
                      dir="ltr"
                      type="number"
                      className="w-28"
                      min={0}
                      step={bt.valueType === "decimal" ? "0.01" : "1"}
                      value={typeof currentVal === "number" ? currentVal : 0}
                      onChange={(e) =>
                        setBenefitConfig(bt.id, {
                          value:
                            bt.valueType === "integer"
                              ? parseInt(e.target.value || "0", 10)
                              : Number(e.target.value || 0),
                        })
                      }
                    />
                    {bt.unitLabel ? (
                      <span className="text-xs text-muted-foreground">{bt.unitLabel}</span>
                    ) : null}
                  </div>
                ) : null}

                {entry.isEnabled && bt.valueType === "text" ? (
                  <Input
                    className="w-56"
                    value={typeof currentVal === "string" ? currentVal : ""}
                    onChange={(e) => setBenefitConfig(bt.id, { value: e.target.value })}
                  />
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button type="submit" disabled={isPending}>
          {isPending
            ? t("plans.builder.saving")
            : mode === "create"
              ? t("plans.form.submitCreate")
              : t("plans.form.submitEdit")}
        </Button>
      </div>
    </form>
  );
}
