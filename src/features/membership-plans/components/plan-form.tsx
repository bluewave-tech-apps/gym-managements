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
  initialValues,
  isPending,
  onSubmit,
  onCancel,
}: PlanFormProps) {
  const [planCode, setPlanCode] = React.useState(initialValues?.planCode ?? "");
  const [name, setName] = React.useState(initialValues?.name ?? "");
  const [description, setDescription] = React.useState(initialValues?.description ?? "");
  const [basePrice, setBasePrice] = React.useState(initialValues?.basePrice ?? 1000);
  const [minAllowedPrice, setMinAllowedPrice] = React.useState(initialValues?.minAllowedPrice ?? 800);
  const [defaultDiscountAmount, setDefaultDiscountAmount] = React.useState(
    initialValues?.defaultDiscountAmount ?? 0,
  );
  const [currencyCode, setCurrencyCode] = React.useState(initialValues?.currencyCode ?? "EGP");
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
      toast.error("Minimum allowed price cannot exceed base price.");
      return;
    }
    const chosenBranches = Object.entries(selectedBranches)
      .filter(([, checked]) => checked)
      .map(([branchId]) => ({ branchId, canSell: true, canAccess: true }));

    if (branchMode === "selected_branches" && chosenBranches.length === 0) {
      toast.error("Select at least one branch.");
      return;
    }

    onSubmit({
      planCode: planCode.trim().toUpperCase(),
      name: name.trim(),
      description: description.trim(),
      basePrice: Number(basePrice),
      minAllowedPrice: Number(minAllowedPrice),
      defaultDiscountAmount: Number(defaultDiscountAmount),
      currencyCode: currencyCode.trim().toUpperCase(),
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
          <CardTitle>Plan Identity & Pricing</CardTitle>
          <CardDescription>
            Changes to a plan never retroactively modify existing subscriptions or benefit snapshots.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-code">Plan Code *</Label>
            <Input
              id="p-code"
              placeholder="GOLD-1M"
              value={planCode}
              onChange={(e) => setPlanCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-name">Plan Name *</Label>
            <Input
              id="p-name"
              placeholder="Gold Monthly"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="p-desc">Description</Label>
            <Textarea
              id="p-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-price">Base Price *</Label>
            <Input
              id="p-price"
              type="number"
              min={0}
              step="0.01"
              value={basePrice}
              onChange={(e) => setBasePrice(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-min">Minimum Allowed Price *</Label>
            <Input
              id="p-min"
              type="number"
              min={0}
              step="0.01"
              value={minAllowedPrice}
              onChange={(e) => setMinAllowedPrice(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-disc">Default Discount</Label>
            <Input
              id="p-disc"
              type="number"
              min={0}
              step="0.01"
              value={defaultDiscountAmount}
              onChange={(e) => setDefaultDiscountAmount(Number(e.target.value))}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="p-curr">Currency</Label>
              <Input
                id="p-curr"
                maxLength={3}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="p-tax">Tax (%)</Label>
              <Input
                id="p-tax"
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
          <CardTitle>Duration & Branch Availability</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-dur-val">Duration Value *</Label>
            <Input
              id="p-dur-val"
              type="number"
              min={1}
              value={durationValue}
              onChange={(e) => setDurationValue(Number(e.target.value))}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Duration Unit</Label>
            <Select
              value={durationUnit}
              onValueChange={(v) => setDurationUnit(v as PlanFormValues["durationUnit"])}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="days">Days</SelectItem>
                <SelectItem value="weeks">Weeks</SelectItem>
                <SelectItem value="months">Months</SelectItem>
                <SelectItem value="years">Years</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Start Date Policy</Label>
            <Select
              value={startDatePolicy}
              onValueChange={(v) => setStartDatePolicy(v as PlanFormValues["startDatePolicy"])}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="selected_date">Selected Date</SelectItem>
                <SelectItem value="purchase_date">Purchase Date</SelectItem>
                <SelectItem value="after_previous">After Previous Subscription</SelectItem>
                <SelectItem value="next_billing_cycle">Next Billing Cycle</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Branch Availability</Label>
            <Select
              value={branchMode}
              onValueChange={(v) => setBranchMode(v as PlanFormValues["branchAvailabilityMode"])}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all_branches">All Branches</SelectItem>
                <SelectItem value="selected_branches">Selected Branches</SelectItem>
                <SelectItem value="home_branch_only">Home Branch Only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between gap-4 sm:col-span-2">
            <Label htmlFor="p-custom-dur">Allow custom duration during subscription creation</Label>
            <Switch
              id="p-custom-dur"
              checked={allowCustomDuration}
              onCheckedChange={setAllowCustomDuration}
            />
          </div>

          {branchMode === "selected_branches" ? (
            <div className="space-y-2 sm:col-span-2">
              <Label>Allowed Branches</Label>
              <div className="grid gap-2 sm:grid-cols-2">
                {branches.map((b) => (
                  <label
                    key={b.id}
                    className="flex items-center justify-between rounded-md border p-2.5 text-sm cursor-pointer"
                  >
                    <span>
                      {b.name} <span className="text-xs text-muted-foreground">({b.branchCode})</span>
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
          <CardTitle>Dynamic Benefits & Entitlements</CardTitle>
          <CardDescription>
            Driven dynamically by the extensible benefit types catalog. Add custom benefit types without code changes.
          </CardDescription>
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
                      type="number"
                      className="w-28"
                      min={0}
                      step={bt.valueType === "decimal" ? "0.01" : "1"}
                      value={typeof currentVal === "number" ? currentVal : 0}
                      onChange={(e) =>
                        setBenefitConfig(bt.id, {
                          value: bt.valueType === "integer" ? parseInt(e.target.value || "0", 10) : Number(e.target.value || 0),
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
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={isPending}>
          {isPending ? "Saving…" : mode === "create" ? "Create Plan" : "Save Plan"}
        </Button>
      </div>
    </form>
  );
}
