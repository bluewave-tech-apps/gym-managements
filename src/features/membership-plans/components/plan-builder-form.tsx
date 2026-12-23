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

const ALL_CHANNELS: Array<{
  code: "front_desk" | "online" | "mobile_app" | "corporate_portal" | "partner_api";
  label: string;
}> = [
  { code: "front_desk", label: "Front Desk" },
  { code: "online", label: "Online Portal" },
  { code: "mobile_app", label: "Mobile App" },
  { code: "corporate_portal", label: "Corporate Portal" },
  { code: "partner_api", label: "Partner API" },
];

export function makeDefaultPlanValues(currencies: CurrencyOption[]): PlanBuilderFormValues {
  const egp = currencies.find((c) => c.code === "EGP") ?? currencies[0];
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
    changeSummary: "Initial draft",
    prices: egp
      ? [
          {
            currencyId: egp.id,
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
  customerTypes,
  benefitTypes,
  branches,
  isPending,
  onSubmit,
  onCancel,
}: PlanBuilderFormProps) {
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
          <TabsTrigger value="basics">Basics</TabsTrigger>
          <TabsTrigger value="pricing">Pricing</TabsTrigger>
          <TabsTrigger value="entitlements">
            Entitlements ({values.entitlements.length})
          </TabsTrigger>
          <TabsTrigger value="freeze">Freeze</TabsTrigger>
          <TabsTrigger value="guest">Guest Passes</TabsTrigger>
          <TabsTrigger value="classes">Classes</TabsTrigger>
          <TabsTrigger value="branches">Branches</TabsTrigger>
          <TabsTrigger value="eligibility">Eligibility</TabsTrigger>
          <TabsTrigger value="restrictions">Restrictions &amp; Channels</TabsTrigger>
        </TabsList>

        {/* 1. Basics */}
        <TabsContent value="basics">
          <Card>
            <CardHeader>
              <CardTitle>Plan Identity &amp; Duration</CardTitle>
              <CardDescription>
                Stable plan metadata and version-specific duration/lifecycle settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="planCode">Plan Code</Label>
                <Input
                  id="planCode"
                  required
                  disabled={disabled || mode === "edit"}
                  placeholder="GOLD-1M"
                  value={values.planCode}
                  onChange={(e) => update("planCode", e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="planType">Plan Type</Label>
                <Select
                  disabled={disabled}
                  value={values.planType}
                  onValueChange={(v) => update("planType", v as PlanBuilderFormValues["planType"])}
                >
                  <SelectTrigger id="planType">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["standard", "trial", "student", "corporate", "family", "pt_package", "class_pack", "day_pass"].map(
                      (t) => (
                        <SelectItem key={t} value={t} className="capitalize">
                          {t.replace(/_/g, " ")}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="planName">Plan Name</Label>
                <Input
                  id="planName"
                  required
                  disabled={disabled}
                  value={values.name}
                  onChange={(e) => update("name", e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="planDesc">Description</Label>
                <Textarea
                  id="planDesc"
                  rows={3}
                  disabled={disabled}
                  value={values.description}
                  onChange={(e) => update("description", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="durationValue">Duration Value</Label>
                <Input
                  id="durationValue"
                  type="number"
                  min={1}
                  required
                  disabled={disabled}
                  value={values.durationValue}
                  onChange={(e) => update("durationValue", Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="durationUnit">Duration Unit</Label>
                <Select
                  disabled={disabled}
                  value={values.durationUnit}
                  onValueChange={(v) => update("durationUnit", v as PlanBuilderFormValues["durationUnit"])}
                >
                  <SelectTrigger id="durationUnit">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="days">Days</SelectItem>
                    <SelectItem value="weeks">Weeks</SelectItem>
                    <SelectItem value="months">Months</SelectItem>
                    <SelectItem value="years">Years</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="startDatePolicy">Start Date Policy</Label>
                <Select
                  disabled={disabled}
                  value={values.startDatePolicy}
                  onValueChange={(v) => update("startDatePolicy", v as PlanBuilderFormValues["startDatePolicy"])}
                >
                  <SelectTrigger id="startDatePolicy">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="selected_date">Selected Date</SelectItem>
                    <SelectItem value="purchase_date">Purchase Date</SelectItem>
                    <SelectItem value="after_previous">After Previous Subscription</SelectItem>
                    <SelectItem value="next_billing_cycle">Next Billing Cycle</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label htmlFor="allowCustomDuration">Allow Custom Duration</Label>
                <Switch
                  id="allowCustomDuration"
                  disabled={disabled}
                  checked={values.allowCustomDuration}
                  onCheckedChange={(c) => update("allowCustomDuration", c)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="changeSummary">Version Change Summary</Label>
                <Input
                  id="changeSummary"
                  disabled={disabled}
                  placeholder="Describe what changed in this version"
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
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Version-Specific Pricing</CardTitle>
                <CardDescription>
                  Multi-currency prices with non-overlapping active windows (enforced by database exclusion constraint).
                </CardDescription>
              </div>
              {!readOnly && currencies.length > 0 && currencies[0] && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const defaultCurrency = currencies[0];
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
                  Add Price
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {values.prices.map((price, idx) => (
                <div key={idx} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>Currency</Label>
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
                            {c.code} — {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Amount</Label>
                    <Input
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
                    <Label>Min Allowed Price</Label>
                    <Input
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
                    <Label>Default Discount</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={price.defaultDiscountAmount}
                      onChange={(e) => {
                        const next = [...values.prices];
                        next[idx] = { ...price, defaultDiscountAmount: Number(e.target.value) || 0 };
                        update("prices", next);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Tax Rate (%)</Label>
                    <Input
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
                        disabled={disabled}
                        checked={price.taxInclusive}
                        onCheckedChange={(c) => {
                          const next = [...values.prices];
                          next[idx] = { ...price, taxInclusive: c };
                          update("prices", next);
                        }}
                      />
                      <span className="text-xs">Tax incl.</span>
                    </div>
                    {!readOnly && values.prices.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => update("prices", values.prices.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. Entitlements */}
        <TabsContent value="entitlements">
          <Card>
            <CardHeader>
              <CardTitle>Dynamic Entitlements</CardTitle>
              <CardDescription>
                Enable benefits from the organization catalog and set quantity, reset period, and freeze behavior.
              </CardDescription>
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
                            <Badge variant="outline" className="text-xs">{bt.category}</Badge>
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
                          <Label className="text-xs">Limit Type</Label>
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
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="boolean">Boolean</SelectItem>
                              <SelectItem value="unlimited">Unlimited</SelectItem>
                              <SelectItem value="limited">Limited</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        {entry.limitType === "limited" && (
                          <div className="space-y-1">
                            <Label className="text-xs">Quantity</Label>
                            <Input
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
                          <Label className="text-xs">Reset Policy</Label>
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
                                        resetPolicy: v as PlanBuilderFormValues["entitlements"][number]["resetPolicy"],
                                      }
                                    : x,
                                ),
                              )
                            }
                          >
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="never">Never</SelectItem>
                              <SelectItem value="daily">Daily</SelectItem>
                              <SelectItem value="weekly">Weekly</SelectItem>
                              <SelectItem value="monthly">Monthly</SelectItem>
                              <SelectItem value="subscription_period">Subscription Period</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Freeze Behavior</Label>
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
                                        freezeBehavior: v as PlanBuilderFormValues["entitlements"][number]["freezeBehavior"],
                                      }
                                    : x,
                                ),
                              )
                            }
                          >
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pause_validity">Pause Validity</SelectItem>
                              <SelectItem value="preserve_balance">Preserve Balance</SelectItem>
                              <SelectItem value="continue_validity">Continue Validity</SelectItem>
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
              <CardTitle>Freeze Policy</CardTitle>
              <CardDescription>Control whether and how members can freeze subscriptions on this version.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>Allow Freezing</Label>
                <Switch
                  disabled={disabled}
                  checked={values.freezePolicy.isEnabled}
                  onCheckedChange={(c) => update("freezePolicy", { ...values.freezePolicy, isEnabled: c })}
                />
              </div>
              {values.freezePolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Max Freeze Count</Label>
                    <Input
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.maxFreezeCount}
                      onChange={(e) =>
                        update("freezePolicy", { ...values.freezePolicy, maxFreezeCount: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Total Max Freeze Days</Label>
                    <Input
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.maxFreezeDays}
                      onChange={(e) =>
                        update("freezePolicy", { ...values.freezePolicy, maxFreezeDays: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Min Freeze Days</Label>
                    <Input
                      type="number"
                      min={1}
                      disabled={disabled}
                      value={values.freezePolicy.minFreezeDays}
                      onChange={(e) =>
                        update("freezePolicy", { ...values.freezePolicy, minFreezeDays: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Max Single Freeze Days</Label>
                    <Input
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
                    <Label>Freeze Fee Amount</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      disabled={disabled}
                      value={values.freezePolicy.freezeFeeAmount}
                      onChange={(e) =>
                        update("freezePolicy", { ...values.freezePolicy, freezeFeeAmount: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>Requires Approval</Label>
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
              <CardTitle>Guest Pass Policy</CardTitle>
              <CardDescription>Configure guest pass allowances and restrictions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>Enable Guest Passes</Label>
                <Switch
                  disabled={disabled}
                  checked={values.guestPassPolicy.isEnabled}
                  onCheckedChange={(c) => update("guestPassPolicy", { ...values.guestPassPolicy, isEnabled: c })}
                />
              </div>
              {values.guestPassPolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>Unlimited Guest Passes</Label>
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
                      <Label>Quantity</Label>
                      <Input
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
                    <Label>Reset Policy</Label>
                    <Select
                      disabled={disabled}
                      value={values.guestPassPolicy.resetPolicy}
                      onValueChange={(v) =>
                        update("guestPassPolicy", {
                          ...values.guestPassPolicy,
                          resetPolicy: v as PlanBuilderFormValues["guestPassPolicy"]["resetPolicy"],
                        })
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="subscription_period">Subscription Period</SelectItem>
                        <SelectItem value="monthly">Monthly</SelectItem>
                        <SelectItem value="weekly">Weekly</SelectItem>
                        <SelectItem value="daily">Daily</SelectItem>
                        <SelectItem value="never">Never</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>Same Branch Only</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.guestPassPolicy.sameBranchOnly}
                      onCheckedChange={(c) =>
                        update("guestPassPolicy", { ...values.guestPassPolicy, sameBranchOnly: c })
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
              <CardTitle>Group Classes Policy</CardTitle>
              <CardDescription>
                Choose when class entitlements deduct: booking confirmation, attendance check-in, or both (deduplicated).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-md border p-3">
                <Label>Enable Group Classes</Label>
                <Switch
                  disabled={disabled}
                  checked={values.classPolicy.isEnabled}
                  onCheckedChange={(c) => update("classPolicy", { ...values.classPolicy, isEnabled: c })}
                />
              </div>
              {values.classPolicy.isEnabled && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label>Consumption Mode</Label>
                    <Select
                      disabled={disabled}
                      value={values.classPolicy.consumptionMode}
                      onValueChange={(v) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          consumptionMode: v as PlanBuilderFormValues["classPolicy"]["consumptionMode"],
                        })
                      }
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="booking_based">Booking Based</SelectItem>
                        <SelectItem value="attendance_based">Attendance Based</SelectItem>
                        <SelectItem value="both">Both (Idempotent)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Max Bookings / Day</Label>
                    <Input
                      type="number"
                      min={1}
                      placeholder="Unlimited"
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
                    <Label>Advance Booking Days</Label>
                    <Input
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
                    <Label>Cancellation Deadline (min)</Label>
                    <Input
                      type="number"
                      min={0}
                      disabled={disabled}
                      value={values.classPolicy.cancellationDeadlineMinutes ?? ""}
                      onChange={(e) =>
                        update("classPolicy", {
                          ...values.classPolicy,
                          cancellationDeadlineMinutes: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>No-show Consumes Credit</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.classPolicy.noShowConsumes}
                      onCheckedChange={(c) => update("classPolicy", { ...values.classPolicy, noShowConsumes: c })}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <Label>Late Cancel Consumes Credit</Label>
                    <Switch
                      disabled={disabled}
                      checked={values.classPolicy.lateCancelConsumes}
                      onCheckedChange={(c) => update("classPolicy", { ...values.classPolicy, lateCancelConsumes: c })}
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
              <CardTitle>Branch Access Policy</CardTitle>
              <CardDescription>
                Evaluated together with organization cross-branch settings.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 max-w-sm">
                <Label>Branch Availability Mode</Label>
                <Select
                  disabled={disabled}
                  value={values.branchAvailabilityMode}
                  onValueChange={(v) =>
                    update("branchAvailabilityMode", v as PlanBuilderFormValues["branchAvailabilityMode"])
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all_branches">All Gym Branches</SelectItem>
                    <SelectItem value="selected_branches">Selected Branches Only</SelectItem>
                    <SelectItem value="home_branch_only">Home Branch Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                {branches.map((br) => {
                  const rule = values.branches.find((b) => b.branchId === br.id);
                  return (
                    <div key={br.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                      <div>
                        <div className="font-medium text-sm">{br.name}</div>
                        <div className="text-xs text-muted-foreground font-mono">{br.branchCode}</div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Select
                          disabled={disabled}
                          value={rule ? rule.accessRule : "default"}
                          onValueChange={(v) => {
                            if (v === "default") removeBranchRule(br.id);
                            else setBranchRule(br.id, { accessRule: v as "allow" | "exclude", canSell: v === "allow", canAccess: v === "allow" });
                          }}
                        >
                          <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="default">Default</SelectItem>
                            <SelectItem value="allow">Allow</SelectItem>
                            <SelectItem value="exclude">Exclude</SelectItem>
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
              <CardTitle>Customer Eligibility</CardTitle>
              <CardDescription>
                All customer types are eligible by default; restrict to selected types when needed.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 max-w-sm">
                <Label>Eligibility Mode</Label>
                <Select
                  disabled={disabled}
                  value={values.customerEligibilityMode}
                  onValueChange={(v) =>
                    update("customerEligibilityMode", v as PlanBuilderFormValues["customerEligibilityMode"])
                  }
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Customer Types</SelectItem>
                    <SelectItem value="selected">Selected Customer Types Only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {values.customerEligibilityMode === "selected" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {customerTypes.map((ct) => {
                    const checked = values.customerTypeIds.includes(ct.id);
                    return (
                      <label key={ct.id} className="flex items-start gap-3 rounded-md border p-3 cursor-pointer">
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
              <CardTitle>Restrictions &amp; Sales Channels</CardTitle>
              <CardDescription>Age limits, sales caps, renewal rules, and channel availability.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label>Min Age</Label>
                  <Input
                    type="number"
                    min={0}
                    max={120}
                    placeholder="None"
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
                  <Label>Max Age</Label>
                  <Input
                    type="number"
                    min={0}
                    max={120}
                    placeholder="None"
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
                  <Label>Gender Restriction</Label>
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
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="any">Any</SelectItem>
                      <SelectItem value="male">Male Only</SelectItem>
                      <SelectItem value="female">Female Only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>New Members Only</Label>
                  <Switch
                    disabled={disabled}
                    checked={values.restrictions.newMembersOnly}
                    onCheckedChange={(c) =>
                      update("restrictions", { ...values.restrictions, newMembersOnly: c })
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>Allow Renewal</Label>
                  <Switch
                    disabled={disabled}
                    checked={values.restrictions.allowRenewal}
                    onCheckedChange={(c) =>
                      update("restrictions", { ...values.restrictions, allowRenewal: c })
                    }
                  />
                </div>
                <div className="flex items-center justify-between rounded-md border p-3">
                  <Label>Allow Upgrade</Label>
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
                <Label className="text-sm font-semibold">Sales Channels</Label>
                <div className="grid gap-2 sm:grid-cols-3">
                  {ALL_CHANNELS.map((ch) => (
                    <div key={ch.code} className="flex items-center justify-between rounded-md border p-3">
                      <span className="text-sm">{ch.label}</span>
                      <Switch
                        disabled={disabled}
                        checked={isChannelEnabled(ch.code)}
                        onCheckedChange={(c) => toggleChannel(ch.code, c)}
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
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={isPending}>
            {isPending ? "Saving..." : mode === "create" ? "Create Draft Plan (v1)" : "Save Draft Changes"}
          </Button>
        </div>
      )}
    </form>
  );
}
