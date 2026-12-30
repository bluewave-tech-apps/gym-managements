import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { formatLocaleCurrency, formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { calculateSubscriptionPricing } from "@/server/memberships/pricing";

export interface CurrencyOption {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
}

export interface CustomerTypeOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
}

export interface BenefitTypeOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  valueType: "boolean" | "integer" | "decimal" | "text" | "branch_list" | "json";
  unitLabel: string | null;
  category: string;
  defaultLimitType: "unlimited" | "limited" | "boolean";
  defaultResetPolicy: "never" | "daily" | "weekly" | "monthly";
  defaultFreezeBehavior: "pause_validity" | "preserve_balance" | "continue_validity";
  isSystem: boolean;
}

export interface BranchOption {
  id: string;
  name: string;
  branchCode: string;
}

export interface PlanBuilderFormValues {
  planCode: string;
  planType:
    | "standard"
    | "trial"
    | "student"
    | "corporate"
    | "family"
    | "pt_package"
    | "class_pack"
    | "day_pass";
  name: string;
  description: string;
  durationValue: number;
  durationUnit: "days" | "weeks" | "months" | "years";
  startDatePolicy: "purchase_date" | "selected_date" | "next_billing_cycle" | "after_previous";
  allowCustomDuration: boolean;
  branchAvailabilityMode: "all_branches" | "selected_branches" | "home_branch_only";
  customerEligibilityMode: "all" | "selected";
  changeSummary: string;
  prices: Array<{
    currencyId: string;
    amount: number;
    originalAmount: number | null;
    minAllowedPrice: number;
    defaultDiscountAmount: number;
    taxRatePercent: number;
    taxInclusive: boolean;
    isActive: boolean;
  }>;
  entitlements: Array<{
    benefitTypeId: string;
    isEnabled: boolean;
    isOptional: boolean;
    isUnlimited: boolean;
    quantity: number | null;
    limitType: "unlimited" | "limited" | "boolean";
    resetPolicy: "never" | "daily" | "weekly" | "monthly" | "subscription_period";
    resetAnchor: "subscription" | "calendar";
    carryForwardPolicy: "none" | "allowed";
    carryForwardLimit: number | null;
    freezeBehavior: "pause_validity" | "preserve_balance" | "continue_validity";
  }>;
  freezePolicy: {
    isEnabled: boolean;
    maxFreezeCount: number;
    maxFreezeDays: number;
    minFreezeDays: number;
    maxSingleFreezeDays: number;
    requiresApproval: boolean;
    freezeFeeAmount: number;
  };
  guestPassPolicy: {
    isEnabled: boolean;
    isUnlimited: boolean;
    quantity: number | null;
    resetPolicy: "never" | "daily" | "weekly" | "monthly" | "subscription_period";
    maxPerGuestPerMonth: number | null;
    sameBranchOnly: boolean;
    requiresApproval: boolean;
  };
  classPolicy: {
    isEnabled: boolean;
    consumptionMode: "booking_based" | "attendance_based" | "both";
    noShowConsumes: boolean;
    lateCancelConsumes: boolean;
    maxBookingsPerDay: number | null;
    maxBookingsPerWeek: number | null;
    advanceBookingDays: number | null;
    cancellationDeadlineMinutes: number | null;
    allowWaitlist: boolean;
    notes: string;
  };
  branches: Array<{
    branchId: string;
    accessRule: "allow" | "exclude";
    canSell: boolean;
    canAccess: boolean;
  }>;
  customerTypeIds: string[];
  restrictions: {
    minAge: number | null;
    maxAge: number | null;
    genderRestriction: "any" | "male" | "female";
    maxActiveSubscriptionsPerMember: number | null;
    maxTotalSales: number | null;
    newMembersOnly: boolean;
    allowRenewal: boolean;
    allowUpgrade: boolean;
    allowDowngrade: boolean;
  };
  salesChannels: Array<{
    channelCode: "front_desk" | "online" | "mobile_app" | "corporate_portal" | "partner_api";
    isEnabled: boolean;
  }>;
}

const ALL_CHANNEL_CODES: Array<
  "front_desk" | "online" | "mobile_app" | "corporate_portal" | "partner_api"
> = ["front_desk", "online", "mobile_app", "corporate_portal", "partner_api"];

export function makeDefaultPlanValues(
  currencies: CurrencyOption[],
  defaultChangeSummary = "Initial draft",
  defaultCurrencyCode?: string,
): PlanBuilderFormValues {
  const preferred =
    (defaultCurrencyCode
      ? currencies.find((c) => c.code === defaultCurrencyCode)
      : undefined) ?? currencies[0];
  return {
    planCode: "",
    planType: "standard",
    name: "",
    description: "",
    durationValue: 1,
    durationUnit: "months",
    startDatePolicy: "selected_date",
    allowCustomDuration: false,
    branchAvailabilityMode: "all_branches",
    customerEligibilityMode: "all",
    changeSummary: defaultChangeSummary,
    prices: preferred
      ? [
          {
            currencyId: preferred.id,
            amount: 1000,
            originalAmount: null,
            minAllowedPrice: 800,
            defaultDiscountAmount: 0,
            taxRatePercent: 0,
            taxInclusive: false,
            isActive: true,
          },
        ]
      : [],
    entitlements: [],
    freezePolicy: {
      isEnabled: false,
      maxFreezeCount: 2,
      maxFreezeDays: 30,
      minFreezeDays: 5,
      maxSingleFreezeDays: 15,
      requiresApproval: true,
      freezeFeeAmount: 0,
    },
    guestPassPolicy: {
      isEnabled: false,
      isUnlimited: false,
      quantity: 2,
      resetPolicy: "monthly",
      maxPerGuestPerMonth: null,
      sameBranchOnly: false,
      requiresApproval: false,
    },
    classPolicy: {
      isEnabled: true,
      consumptionMode: "attendance_based",
      noShowConsumes: false,
      lateCancelConsumes: false,
      maxBookingsPerDay: null,
      maxBookingsPerWeek: null,
      advanceBookingDays: 7,
      cancellationDeadlineMinutes: 120,
      allowWaitlist: true,
      notes: "",
    },
    branches: [],
    customerTypeIds: [],
    restrictions: {
      minAge: null,
      maxAge: null,
      genderRestriction: "any",
      maxActiveSubscriptionsPerMember: null,
      maxTotalSales: null,
      newMembersOnly: false,
      allowRenewal: true,
      allowUpgrade: true,
      allowDowngrade: true,
    },
    salesChannels: [{ channelCode: "front_desk", isEnabled: true }],
  };
}

interface PlanBuilderFormProps {
  mode: "create" | "edit";
  readOnly?: boolean;
  initialValues: PlanBuilderFormValues;
  currencies: CurrencyOption[];
  defaultCurrencyCode?: string;
  customerTypes: CustomerTypeOption[];
  benefitTypes: BenefitTypeOption[];
  branches: BranchOption[];
  isPending: boolean;
  onSubmit: (values: PlanBuilderFormValues) => void;
  onCancel?: () => void;
}

export function PlanBuilderForm({
  mode,
  readOnly = false,
  initialValues,
  currencies,
  defaultCurrencyCode,
  customerTypes,
  benefitTypes,
  branches,
  isPending,
  onSubmit,
  onCancel,
}: PlanBuilderFormProps) {
  const { t, locale } = useI18n();
  const [values, setValues] = React.useState<PlanBuilderFormValues>(initialValues);

  React.useEffect(() => {
    setValues(initialValues);
  }, [initialValues]);

  const disabled = readOnly || isPending;

  const update = <K extends keyof PlanBuilderFormValues>(key: K, val: PlanBuilderFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: val }));
  };

  const toggleEntitlement = (bt: BenefitTypeOption, checked: boolean) => {
    setValues((prev) => {
      if (!checked) {
        return { ...prev, entitlements: prev.entitlements.filter((e) => e.benefitTypeId !== bt.id) };
      }
      if (prev.entitlements.some((e) => e.benefitTypeId === bt.id)) return prev;
      const limitType = bt.valueType === "boolean" || bt.valueType === "branch_list" ? "boolean" : bt.defaultLimitType;
      return {
        ...prev,
        entitlements: [
          ...prev.entitlements,
          {
            benefitTypeId: bt.id,
            isEnabled: true,
            isOptional: false,
            isUnlimited: limitType === "unlimited",
            quantity: limitType === "limited" ? 10 : null,
            limitType,
            resetPolicy: bt.defaultResetPolicy,
            resetAnchor: "subscription",
            carryForwardPolicy: "none",
            carryForwardLimit: null,
            freezeBehavior: bt.defaultFreezeBehavior,
          },
        ],
      };
    });
  };

  const setBranchRule = (
    branchId: string,
    patch: Partial<{ accessRule: "allow" | "exclude"; canSell: boolean; canAccess: boolean }>,
  ) => {
    setValues((prev) => {
      const idx = prev.branches.findIndex((b) => b.branchId === branchId);
      if (idx === -1) {
        return {
          ...prev,
          branches: [
            ...prev.branches,
            { branchId, accessRule: "allow", canSell: true, canAccess: true, ...patch },
          ],
        };
      }
      const next = [...prev.branches];
      const existing = next[idx];
      if (!existing) return prev;
      next[idx] = { ...existing, ...patch };
      return { ...prev, branches: next };
    });
  };

  const removeBranchRule = (branchId: string) => {
    setValues((prev) => ({ ...prev, branches: prev.branches.filter((b) => b.branchId !== branchId) }));
  };

  const isChannelEnabled = (code: PlanBuilderFormValues["salesChannels"][number]["channelCode"]) =>
    values.salesChannels.some((c) => c.channelCode === code && c.isEnabled);

  const toggleChannel = (
    code: PlanBuilderFormValues["salesChannels"][number]["channelCode"],
    checked: boolean,
  ) => {
    setValues((prev) => {
      const rest = prev.salesChannels.filter((c) => c.channelCode !== code);
      return { ...prev, salesChannels: [...rest, { channelCode: code, isEnabled: checked }] };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    onSubmit(values);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Tabs defaultValue="basics" className="w-full">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="basics">{t("plans.builder.tabBasics")}</TabsTrigger>
          <TabsTrigger value="pricing">{t("plans.builder.tabPricing")}</TabsTrigger>
          <TabsTrigger value="entitlements">
            {t("plans.builder.tabEntitlements", {
              count: formatLocaleNumber(values.entitlements.length, locale),
            })}
          </TabsTrigger>
          <TabsTrigger value="freeze">{t("plans.builder.tabFreeze")}</TabsTrigger>
          <TabsTrigger value="guest">{t("plans.builder.tabGuest")}</TabsTrigger>
          <TabsTrigger value="classes">{t("plans.builder.tabClasses")}</TabsTrigger>
          <TabsTrigger value="branches">{t("plans.builder.tabBranches")}</TabsTrigger>
          <TabsTrigger value="eligibility">{t("plans.builder.tabEligibility")}</TabsTrigger>
          <TabsTrigger value="restrictions">{t("plans.builder.tabRestrictions")}</TabsTrigger>
        </TabsList>

        {/* 1. Basics */}
        <TabsContent value="basics">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.basics.title")}</CardTitle>
              <CardDescription>{t("plans.builder.basics.description")}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="planCode">{t("plans.builder.basics.planCode")}</Label>
                <Input
                  id="planCode"
                  dir="ltr"
                  required
                  disabled={disabled || mode === "edit"}
                  placeholder={t("plans.builder.basics.planCodePlaceholder")}
                  value={values.planCode}
                  onChange={(e) => update("planCode", e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="planType">{t("plans.builder.basics.planType")}</Label>
                <Select
                  disabled={disabled}
                  value={values.planType}
                  onValueChange={(v) => update("planType", v as PlanBuilderFormValues["planType"])}
                >
                  <SelectTrigger id="planType">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[
                      "standard",
                      "trial",
                      "student",
                      "corporate",
                      "family",
                      "pt_package",
                      "class_pack",
                      "day_pass",
                    ].map((type) => (
                      <SelectItem key={type} value={type}>
                        {formatStatusLabel(type, locale, "plans.type")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="planName">{t("plans.builder.basics.planName")}</Label>
                <Input
                  id="planName"
                  required
                  disabled={disabled}
                  value={values.name}
                  onChange={(e) => update("name", e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="planDesc">{t("plans.builder.basics.descriptionLabel")}</Label>
                <Textarea
                  id="planDesc"
                  rows={3}
                  disabled={disabled}
                  value={values.description}
                  onChange={(e) => update("description", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="durationValue">{t("plans.builder.basics.durationValue")}</Label>
                <Input
                  id="durationValue"
                  dir="ltr"
                  type="number"
                  min={1}
                  required
                  disabled={disabled}
                  value={values.durationValue}
                  onChange={(e) =>
                    update("durationValue", Math.max(1, Number(e.target.value) || 1))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="durationUnit">{t("plans.builder.basics.durationUnit")}</Label>
                <Select
                  disabled={disabled}
                  value={values.durationUnit}
                  onValueChange={(v) =>
                    update("durationUnit", v as PlanBuilderFormValues["durationUnit"])
                  }
                >
                  <SelectTrigger id="durationUnit">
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
              <div className="space-y-2">
                <Label htmlFor="startDatePolicy">{t("plans.builder.basics.startDatePolicy")}</Label>
                <Select
                  disabled={disabled}
                  value={values.startDatePolicy}
                  onValueChange={(v) =>
                    update("startDatePolicy", v as PlanBuilderFormValues["startDatePolicy"])
                  }
                >
                  <SelectTrigger id="startDatePolicy">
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
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label htmlFor="allowCustomDuration">
                  {t("plans.builder.basics.allowCustomDuration")}
                </Label>
                <Switch
                  id="allowCustomDuration"
                  disabled={disabled}
                  checked={values.allowCustomDuration}
                  onCheckedChange={(c) => update("allowCustomDuration", c)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="changeSummary">{t("plans.builder.basics.changeSummary")}</Label>
                <Input
                  id="changeSummary"
                  disabled={disabled}
                  placeholder={t("plans.builder.basics.changeSummaryPlaceholder")}
                  value={values.changeSummary}
                  onChange={(e) => update("changeSummary", e.target.value)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. Pricing */}
        <TabsContent value="pricing">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>{t("plans.builder.pricing.title")}</CardTitle>
                <CardDescription>{t("plans.builder.pricing.description")}</CardDescription>
              </div>
              {!readOnly && currencies.length > 0 && currencies[0] && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const defaultCurrency =
                      (defaultCurrencyCode
                        ? currencies.find((c) => c.code === defaultCurrencyCode)
                        : undefined) ?? currencies[0];
                    if (!defaultCurrency) return;
                    update("prices", [
                      ...values.prices,
                      {
                        currencyId: defaultCurrency.id,
                        amount: 0,
                        originalAmount: null,
                        minAllowedPrice: 0,
                        defaultDiscountAmount: 0,
                        taxRatePercent: 0,
                        taxInclusive: false,
                        isActive: true,
                      },
                    ]);
                  }}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t("plans.builder.pricing.addPrice")}
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {values.prices.map((price, idx) => {
                const currencyCode =
                  currencies.find((c) => c.id === price.currencyId)?.code ?? "EGP";
                let taxPreview: ReturnType<typeof calculateSubscriptionPricing> | null = null;
                try {
                  taxPreview = calculateSubscriptionPricing({
                    basePrice: price.amount,
                    minAllowedPrice: price.minAllowedPrice,
                    discountAmount: price.defaultDiscountAmount,
                    taxRatePercent: price.taxRatePercent,
                    taxInclusive: price.taxInclusive,
                  });
                } catch {
                  taxPreview = null;
                }
                const taxInclusiveId = `plan-price-tax-inclusive-${idx}`;
                return (
                <div key={idx} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>{t("plans.builder.pricing.currency")}</Label>
                    <Select
                      disabled={disabled}
                      value={price.currencyId}
                      onValueChange={(v) => {
                        const next = [...values.prices];
                        next[idx] = { ...price, currencyId: v };
                        update("prices", next);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {currencies.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            <span dir="ltr" className="inline-block">
                              {c.code}
                            </span>{" "}
                            — {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.pricing.amount")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={price.amount}
                      onChange={(e) => {
                        const next = [...values.prices];
                        next[idx] = { ...price, amount: Number(e.target.value) || 0 };
                        update("prices", next);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.pricing.minAllowedPrice")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={price.minAllowedPrice}
                      onChange={(e) => {
                        const next = [...values.prices];
                        next[idx] = { ...price, minAllowedPrice: Number(e.target.value) || 0 };
                        update("prices", next);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.pricing.defaultDiscount")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={price.defaultDiscountAmount}
                      onChange={(e) => {
                        const next = [...values.prices];
                        next[idx] = {
                          ...price,
                          defaultDiscountAmount: Number(e.target.value) || 0,
                        };
                        update("prices", next);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.pricing.taxRate")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      disabled={disabled}
                      value={price.taxRatePercent}
                      onChange={(e) => {
                        const next = [...values.prices];
                        next[idx] = { ...price, taxRatePercent: Number(e.target.value) || 0 };
                        update("prices", next);
                      }}
                    />
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div className="flex items-center gap-2 pb-2">
                      <Switch
                        id={taxInclusiveId}
                        disabled={disabled}
                        checked={price.taxInclusive}
                        onCheckedChange={(c) => {
                          const next = [...values.prices];
                          next[idx] = { ...price, taxInclusive: c };
                          update("prices", next);
                        }}
                      />
                      <Label htmlFor={taxInclusiveId} className="text-xs font-normal cursor-pointer">
                        {t("plans.builder.pricing.taxInclusive")}
                      </Label>
                    </div>
                    {!readOnly && values.prices.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("plans.builder.pricing.removePrice")}
                        title={t("plans.builder.pricing.removePrice")}
                        onClick={() => update("prices", values.prices.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  <div className="sm:col-span-3 rounded-md border bg-muted/40 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-muted-foreground">
                        {t("plans.builder.pricing.previewTitle")}
                      </span>
                      <Badge variant={price.taxInclusive ? "secondary" : "outline"}>
                        {price.taxInclusive
                          ? t("plans.builder.pricing.taxModeInclusive")
                          : t("plans.builder.pricing.taxModeExclusive")}
                      </Badge>
                    </div>
                    {taxPreview ? (
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">
                            {t("plans.builder.pricing.previewNet")}
                          </span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            {formatLocaleCurrency(taxPreview.netExclTax, currencyCode, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">
                            {t("plans.builder.pricing.previewTax", {
                              rate: formatLocaleNumber(taxPreview.taxRatePercent, locale),
                              mode: taxPreview.taxInclusive
                                ? t("plans.builder.pricing.previewIncluded")
                                : t("plans.builder.pricing.previewAdded"),
                            })}
                          </span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            {taxPreview.taxInclusive ? "" : "+"}
                            {formatLocaleCurrency(taxPreview.taxAmount, currencyCode, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span>{t("plans.builder.pricing.previewTotal")}</span>
                          <span dir="ltr" className="font-mono tabular-nums">
                            {formatLocaleCurrency(taxPreview.finalPrice, currencyCode, locale)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-muted-foreground">
                        {t("plans.builder.pricing.previewInvalid")}
                      </p>
                    )}
                  </div>
                </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Entitlements */}
        <TabsContent value="entitlements">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.entitlements.title")}</CardTitle>
              <CardDescription>{t("plans.builder.entitlements.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {benefitTypes.map((bt) => {
                const entry = values.entitlements.find((e) => e.benefitTypeId === bt.id);
                return (
                  <div key={bt.id} className="rounded-lg border p-3 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Checkbox
                          disabled={disabled}
                          checked={Boolean(entry)}
                          onCheckedChange={(c) => toggleEntitlement(bt, Boolean(c))}
                        />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">{bt.name}</span>
                            <Badge variant="outline" className="text-xs">
                              {bt.category}
                            </Badge>
                          </div>
                          {bt.description && (
                            <p className="text-xs text-muted-foreground">{bt.description}</p>
                          )}
                        </div>
                      </div>
                    </div>
                    {entry && (
                      <div className="grid gap-3 border-t pt-3 sm:grid-cols-4">
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("plans.builder.entitlements.limitType")}
                          </Label>
                          <Select
                            disabled={disabled}
                            value={entry.limitType}
                            onValueChange={(v) => {
                              const lt = v as "unlimited" | "limited" | "boolean";
                              update(
                                "entitlements",
                                values.entitlements.map((e) =>
                                  e.benefitTypeId === bt.id
                                    ? {
                                        ...e,
                                        limitType: lt,
                                        isUnlimited: lt === "unlimited",
                                        quantity: lt === "limited" ? (e.quantity ?? 1) : null,
                                      }
                                    : e,
                                ),
                              );
                            }}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="boolean">
                                {t("plans.limitType.boolean")}
                              </SelectItem>
                              <SelectItem value="unlimited">
                                {t("plans.limitType.unlimited")}
                              </SelectItem>
                              <SelectItem value="limited">
                                {t("plans.limitType.limited")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {entry.limitType === "limited" && (
                          <div className="space-y-1">
                            <Label className="text-xs">
                              {t("plans.builder.entitlements.quantity")}
                            </Label>
                            <Input
                              dir="ltr"
                              type="number"
                              min={0}
                              disabled={disabled}
                              value={entry.quantity ?? 0}
                              onChange={(e) =>
                                update(
                                  "entitlements",
                                  values.entitlements.map((x) =>
                                    x.benefitTypeId === bt.id
                                      ? { ...x, quantity: Number(e.target.value) || 0 }
                                      : x,
                                  ),
                                )
                              }
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("plans.builder.entitlements.resetPolicy")}
                          </Label>
                          <Select
                            disabled={disabled}
                            value={entry.resetPolicy}
                            onValueChange={(v) =>
                              update(
                                "entitlements",
                                values.entitlements.map((x) =>
                                  x.benefitTypeId === bt.id
                                    ? {
                                        ...x,
                                        resetPolicy:
                                          v as PlanBuilderFormValues["entitlements"][number]["resetPolicy"],
                                      }
                                    : x,
                                ),
                              )
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="never">{t("plans.resetPolicy.never")}</SelectItem>
                              <SelectItem value="daily">{t("plans.resetPolicy.daily")}</SelectItem>
                              <SelectItem value="weekly">
                                {t("plans.resetPolicy.weekly")}
                              </SelectItem>
                              <SelectItem value="monthly">
                                {t("plans.resetPolicy.monthly")}
                              </SelectItem>
                              <SelectItem value="subscription_period">
                                {t("plans.resetPolicy.subscription_period")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">
                            {t("plans.builder.entitlements.freezeBehavior")}
                          </Label>
                          <Select
                            disabled={disabled}
                            value={entry.freezeBehavior}
                            onValueChange={(v) =>
                              update(
                                "entitlements",
                                values.entitlements.map((x) =>
                                  x.benefitTypeId === bt.id
                                    ? {
                                        ...x,
                                        freezeBehavior:
                                          v as PlanBuilderFormValues["entitlements"][number]["freezeBehavior"],
                                      }
                                    : x,
                                ),
                              )
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pause_validity">
                                {t("plans.freezeBehavior.pause_validity")}
                              </SelectItem>
                              <SelectItem value="preserve_balance">
                                {t("plans.freezeBehavior.preserve_balance")}
                              </SelectItem>
                              <SelectItem value="continue_validity">
                                {t("plans.freezeBehavior.continue_validity")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. Freeze Policy */}
        <TabsContent value="freeze">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.freeze.title")}</CardTitle>
              <CardDescription>{t("plans.builder.freeze.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>{t("plans.builder.freeze.allowFreezing")}</Label>
                <Switch
                  disabled={disabled}
                  checked={values.freezePolicy.isEnabled}
                  onCheckedChange={(c) =>
                    update("freezePolicy", { ...values.freezePolicy, isEnabled: c })
                  }
                />
              </div>
              {values.freezePolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>{t("plans.builder.freeze.maxFreezeCount")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.maxFreezeCount}
                      onChange={(e) =>
                        update("freezePolicy", {
                          ...values.freezePolicy,
                          maxFreezeCount: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.freeze.totalMaxFreezeDays")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.maxFreezeDays}
                      onChange={(e) =>
                        update("freezePolicy", {
                          ...values.freezePolicy,
                          maxFreezeDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.freeze.minFreezeDays")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.minFreezeDays}
                      onChange={(e) =>
                        update("freezePolicy", {
                          ...values.freezePolicy,
                          minFreezeDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.freeze.maxSingleFreezeDays")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.maxSingleFreezeDays}
                      onChange={(e) =>
                        update("freezePolicy", {
                          ...values.freezePolicy,
                          maxSingleFreezeDays: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.freeze.freezeFeeAmount")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={values.freezePolicy.freezeFeeAmount}
                      onChange={(e) =>
                        update("freezePolicy", {
                          ...values.freezePolicy,
                          freezeFeeAmount: Number(e.target.value) || 0,
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>{t("plans.builder.freeze.requiresApproval")}</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.freezePolicy.requiresApproval}
                      onCheckedChange={(c) =>
                        update("freezePolicy", { ...values.freezePolicy, requiresApproval: c })
                      }
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. Guest Pass Policy */}
        <TabsContent value="guest">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.guest.title")}</CardTitle>
              <CardDescription>{t("plans.builder.guest.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>{t("plans.builder.guest.enable")}</Label>
                <Switch
                  disabled={disabled}
                  checked={values.guestPassPolicy.isEnabled}
                  onCheckedChange={(c) =>
                    update("guestPassPolicy", { ...values.guestPassPolicy, isEnabled: c })
                  }
                />
              </div>
              {values.guestPassPolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>{t("plans.builder.guest.unlimited")}</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.guestPassPolicy.isUnlimited}
                      onCheckedChange={(c) =>
                        update("guestPassPolicy", {
                          ...values.guestPassPolicy,
                          isUnlimited: c,
                          quantity: c ? null : (values.guestPassPolicy.quantity ?? 2),
                        })
                      }
                    />
                  </div>
                  {!values.guestPassPolicy.isUnlimited && (
                    <div className="space-y-1">
                      <Label>{t("plans.builder.guest.quantity")}</Label>
                      <Input
                        dir="ltr"
                        type="number"
                        min={1}
                        disabled={disabled}
                        value={values.guestPassPolicy.quantity ?? 1}
                        onChange={(e) =>
                          update("guestPassPolicy", {
                            ...values.guestPassPolicy,
                            quantity: Number(e.target.value) || 1,
                          })
                        }
                      />
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label>{t("plans.builder.guest.resetPolicy")}</Label>
                    <Select
                      disabled={disabled}
                      value={values.guestPassPolicy.resetPolicy}
                      onValueChange={(v) =>
                        update("guestPassPolicy", {
                          ...values.guestPassPolicy,
                          resetPolicy:
                            v as PlanBuilderFormValues["guestPassPolicy"]["resetPolicy"],
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="subscription_period">
                          {t("plans.resetPolicy.subscription_period")}
                        </SelectItem>
                        <SelectItem value="monthly">{t("plans.resetPolicy.monthly")}</SelectItem>
                        <SelectItem value="weekly">{t("plans.resetPolicy.weekly")}</SelectItem>
                        <SelectItem value="daily">{t("plans.resetPolicy.daily")}</SelectItem>
                        <SelectItem value="never">{t("plans.resetPolicy.never")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>{t("plans.builder.guest.sameBranchOnly")}</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.guestPassPolicy.sameBranchOnly}
                      onCheckedChange={(c) =>
                        update("guestPassPolicy", {
                          ...values.guestPassPolicy,
                          sameBranchOnly: c,
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. Group Classes Policy */}
        <TabsContent value="classes">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.classes.title")}</CardTitle>
              <CardDescription>{t("plans.builder.classes.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>{t("plans.builder.classes.enable")}</Label>
                <Switch
                  disabled={disabled}
                  checked={values.classPolicy.isEnabled}
                  onCheckedChange={(c) =>
                    update("classPolicy", { ...values.classPolicy, isEnabled: c })
                  }
                />
              </div>
              {values.classPolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>{t("plans.builder.classes.consumptionMode")}</Label>
                    <Select
                      disabled={disabled}
                      value={values.classPolicy.consumptionMode}
                      onValueChange={(v) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          consumptionMode:
                            v as PlanBuilderFormValues["classPolicy"]["consumptionMode"],
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="booking_based">
                          {t("plans.classMode.booking_based")}
                        </SelectItem>
                        <SelectItem value="attendance_based">
                          {t("plans.classMode.attendance_based")}
                        </SelectItem>
                        <SelectItem value="both">{t("plans.classMode.both")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.classes.maxBookingsPerDay")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      placeholder={t("plans.builder.classes.unlimitedPlaceholder")}
                      disabled={disabled}
                      value={values.classPolicy.maxBookingsPerDay ?? ""}
                      onChange={(e) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          maxBookingsPerDay: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.classes.advanceBookingDays")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      disabled={disabled}
                      value={values.classPolicy.advanceBookingDays ?? ""}
                      onChange={(e) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          advanceBookingDays: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("plans.builder.classes.cancellationDeadline")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={0}
                      disabled={disabled}
                      value={values.classPolicy.cancellationDeadlineMinutes ?? ""}
                      onChange={(e) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          cancellationDeadlineMinutes: e.target.value
                            ? Number(e.target.value)
                            : null,
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>{t("plans.builder.classes.noShowConsumes")}</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.classPolicy.noShowConsumes}
                      onCheckedChange={(c) =>
                        update("classPolicy", { ...values.classPolicy, noShowConsumes: c })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>{t("plans.builder.classes.lateCancelConsumes")}</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.classPolicy.lateCancelConsumes}
                      onCheckedChange={(c) =>
                        update("classPolicy", { ...values.classPolicy, lateCancelConsumes: c })
                      }
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 7. Branch Access */}
        <TabsContent value="branches">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.branches.title")}</CardTitle>
              <CardDescription>{t("plans.builder.branches.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 max-w-sm">
                <Label>{t("plans.builder.branches.mode")}</Label>
                <Select
                  disabled={disabled}
                  value={values.branchAvailabilityMode}
                  onValueChange={(v) =>
                    update(
                      "branchAvailabilityMode",
                      v as PlanBuilderFormValues["branchAvailabilityMode"],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all_branches">
                      {t("plans.branchMode.allGymBranches")}
                    </SelectItem>
                    <SelectItem value="selected_branches">
                      {t("plans.branchMode.selectedBranchesOnly")}
                    </SelectItem>
                    <SelectItem value="home_branch_only">
                      {t("plans.branchMode.home_branch_only")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                {branches.map((br) => {
                  const rule = values.branches.find((b) => b.branchId === br.id);
                  return (
                    <div
                      key={br.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                    >
                      <div>
                        <div className="font-medium text-sm">{br.name}</div>
                        <div
                          dir="ltr"
                          className="inline-block text-xs text-muted-foreground font-mono"
                        >
                          {br.branchCode}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Select
                          disabled={disabled}
                          value={rule ? rule.accessRule : "default"}
                          onValueChange={(v) => {
                            if (v === "default") removeBranchRule(br.id);
                            else
                              setBranchRule(br.id, {
                                accessRule: v as "allow" | "exclude",
                                canSell: v === "allow",
                                canAccess: v === "allow",
                              });
                          }}
                        >
                          <SelectTrigger className="w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="default">{t("plans.branchRule.default")}</SelectItem>
                            <SelectItem value="allow">{t("plans.branchRule.allow")}</SelectItem>
                            <SelectItem value="exclude">{t("plans.branchRule.exclude")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 8. Customer Eligibility */}
        <TabsContent value="eligibility">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.eligibility.title")}</CardTitle>
              <CardDescription>{t("plans.builder.eligibility.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 max-w-sm">
                <Label>{t("plans.builder.eligibility.mode")}</Label>
                <Select
                  disabled={disabled}
                  value={values.customerEligibilityMode}
                  onValueChange={(v) =>
                    update(
                      "customerEligibilityMode",
                      v as PlanBuilderFormValues["customerEligibilityMode"],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("plans.eligibility.all")}</SelectItem>
                    <SelectItem value="selected">{t("plans.eligibility.selected")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {values.customerEligibilityMode === "selected" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {customerTypes.map((ct) => {
                    const checked = values.customerTypeIds.includes(ct.id);
                    return (
                      <label
                        key={ct.id}
                        className="flex items-start gap-3 rounded-md border p-3 cursor-pointer"
                      >
                        <Checkbox
                          disabled={disabled}
                          checked={checked}
                          onCheckedChange={(c) =>
                            update(
                              "customerTypeIds",
                              c
                                ? [...values.customerTypeIds, ct.id]
                                : values.customerTypeIds.filter((id) => id !== ct.id),
                            )
                          }
                        />
                        <div>
                          <div className="text-sm font-medium">{ct.name}</div>
                          {ct.description && (
                            <div className="text-xs text-muted-foreground">{ct.description}</div>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 9. Restrictions & Sales Channels */}
        <TabsContent value="restrictions">
          <Card>
            <CardHeader>
              <CardTitle>{t("plans.builder.restrictions.title")}</CardTitle>
              <CardDescription>{t("plans.builder.restrictions.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label>{t("plans.builder.restrictions.minAge")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    max={120}
                    placeholder={t("plans.builder.restrictions.nonePlaceholder")}
                    disabled={disabled}
                    value={values.restrictions.minAge ?? ""}
                    onChange={(e) =>
                      update("restrictions", {
                        ...values.restrictions,
                        minAge: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("plans.builder.restrictions.maxAge")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    max={120}
                    placeholder={t("plans.builder.restrictions.nonePlaceholder")}
                    disabled={disabled}
                    value={values.restrictions.maxAge ?? ""}
                    onChange={(e) =>
                      update("restrictions", {
                        ...values.restrictions,
                        maxAge: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("plans.builder.restrictions.genderRestriction")}</Label>
                  <Select
                    disabled={disabled}
                    value={values.restrictions.genderRestriction}
                    onValueChange={(v) =>
                      update("restrictions", {
                        ...values.restrictions,
                        genderRestriction: v as "any" | "male" | "female",
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">{t("plans.gender.any")}</SelectItem>
                      <SelectItem value="male">{t("plans.gender.male")}</SelectItem>
                      <SelectItem value="female">{t("plans.gender.female")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>{t("plans.builder.restrictions.newMembersOnly")}</Label>
                  <Switch
                    disabled={disabled}
                    checked={values.restrictions.newMembersOnly}
                    onCheckedChange={(c) =>
                      update("restrictions", { ...values.restrictions, newMembersOnly: c })
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>{t("plans.builder.restrictions.allowRenewal")}</Label>
                  <Switch
                    disabled={disabled}
                    checked={values.restrictions.allowRenewal}
                    onCheckedChange={(c) =>
                      update("restrictions", { ...values.restrictions, allowRenewal: c })
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>{t("plans.builder.restrictions.allowUpgrade")}</Label>
                  <Switch
                    disabled={disabled}
                    checked={values.restrictions.allowUpgrade}
                    onCheckedChange={(c) =>
                      update("restrictions", { ...values.restrictions, allowUpgrade: c })
                    }
                  />
                </div>
              </div>

              <div className="space-y-2 border-t pt-4">
                <Label className="text-sm font-semibold">
                  {t("plans.builder.restrictions.salesChannels")}
                </Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {ALL_CHANNEL_CODES.map((code) => (
                    <div
                      key={code}
                      className="flex items-center justify-between rounded-md border p-3"
                    >
                      <span className="text-sm">{t(`plans.channel.${code}`)}</span>
                      <Switch
                        disabled={disabled}
                        checked={isChannelEnabled(code)}
                        onCheckedChange={(c) => toggleChannel(code, c)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {!readOnly && (
        <div className="flex items-center justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
              {t("common.cancel")}
            </Button>
          )}
          <Button type="submit" disabled={isPending}>
            {isPending
              ? t("plans.builder.saving")
              : mode === "create"
                ? t("plans.builder.submitCreate")
                : t("plans.builder.submitEdit")}
          </Button>
        </div>
      )}
    </form>
  );
}
