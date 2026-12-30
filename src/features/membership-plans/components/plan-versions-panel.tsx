import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { GitCompare, PlusCircle } from "lucide-react";
import { PermissionGuard } from "@/components/auth/permission-guard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { comparePlanVersionsQueryOptions } from "@/features/membership-plans/queries";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  type AppLocale,
} from "@/lib/i18n-utils";
import type { PlanVersionSummary } from "@/server/functions/membership-plans";

const DIFF_FIELD_KEYS: Record<string, string> = {
  "Plan Name": "plans.compare.field.planName",
  Status: "plans.compare.field.status",
  Duration: "plans.compare.field.duration",
  "Start Date Policy": "plans.compare.field.startDatePolicy",
  Pricing: "plans.compare.field.pricing",
  "Entitlements Count": "plans.compare.field.entitlementsCount",
  "Freeze Policy": "plans.compare.field.freezePolicy",
  "Guest Pass Policy": "plans.compare.field.guestPassPolicy",
  "Class Consumption Mode": "plans.compare.field.classConsumptionMode",
  "Branch Availability": "plans.compare.field.branchAvailability",
  "Customer Eligibility": "plans.compare.field.customerEligibility",
  "New Members Only": "plans.compare.field.newMembersOnly",
  "Sales Channels": "plans.compare.field.salesChannels",
};

function formatDiffValue(
  field: string,
  value: string,
  locale: AppLocale,
  t: ReturnType<typeof useI18n>["t"],
): string {
  if (!value || value === "—") return "—";
  if (field === "Status") return formatStatusLabel(value, locale, "plans.versionStatus");
  if (field === "Start Date Policy") return formatStatusLabel(value, locale, "plans.startDatePolicy");
  if (field === "Branch Availability") return formatStatusLabel(value, locale, "plans.branchMode");
  if (field === "Customer Eligibility") return formatStatusLabel(value, locale, "plans.eligibility");
  if (field === "Class Consumption Mode") return formatStatusLabel(value, locale, "plans.classMode");
  if (field === "New Members Only") {
    if (value === "Yes") return t("common.yes");
    if (value === "No") return t("common.no");
  }
  if (field === "Duration") {
    const m = value.match(/^(\d+)\s+(days|weeks|months|years)$/i);
    if (m && m[1] && m[2]) {
      return `${formatLocaleNumber(Number(m[1]), locale)} ${formatStatusLabel(m[2], locale, "plans.durationUnit")}`;
    }
  }
  if (field === "Freeze Policy") {
    if (value === "Disabled") return t("plans.compare.value.disabled");
    const m = value.match(/^Max\s+(\d+)x\s*\/\s*(\d+)\s*days$/i);
    if (m && m[1] && m[2]) {
      return t("plans.compare.value.maxFreeze", {
        count: formatLocaleNumber(Number(m[1]), locale),
        days: formatLocaleNumber(Number(m[2]), locale),
      });
    }
  }
  if (field === "Guest Pass Policy") {
    if (value === "Disabled") return t("plans.compare.value.disabled");
    if (value === "Unlimited") return t("plans.compare.value.unlimited");
    const m = value.match(/^(\d+)\s*\(([^)]+)\)$/);
    if (m && m[1] && m[2]) {
      return `${formatLocaleNumber(Number(m[1]), locale)} (${formatStatusLabel(m[2], locale, "plans.resetPolicy")})`;
    }
  }
  if (field === "Sales Channels") {
    return value
      .split(",")
      .map((part) => formatStatusLabel(part.trim(), locale, "plans.channel"))
      .join(", ");
  }
  if (field === "Pricing") {
    return value.replace(/\(incl\. tax\)/g, t("plans.compare.value.inclTax"));
  }
  return value;
}

interface PlanVersionsPanelProps {
  planId: string;
  versions: PlanVersionSummary[];
  selectedVersionId: string;
  onSelectVersion: (id: string) => void;
  onCreateDraftVersion: (sourceVersionId: string) => void;
  isCreating: boolean;
}

export function PlanVersionsPanel({
  planId,
  versions,
  selectedVersionId,
  onSelectVersion,
  onCreateDraftVersion,
  isCreating,
}: PlanVersionsPanelProps) {
  const { t, locale } = useI18n();
  const [leftId, setLeftId] = React.useState(versions[1]?.id ?? versions[0]?.id ?? "");
  const [rightId, setRightId] = React.useState(versions[0]?.id ?? "");

  const compareQuery = useQuery(comparePlanVersionsQueryOptions(planId, leftId, rightId));
  const selectedVersionNumber =
    versions.find((v) => v.id === selectedVersionId)?.versionNumber ?? "?";

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>{t("plans.versions.title")}</CardTitle>
            <CardDescription>{t("plans.versions.description")}</CardDescription>
          </div>
          <PermissionGuard permission="membership_plans.create_version">
            <Button
              size="sm"
              disabled={isCreating}
              onClick={() => onCreateDraftVersion(selectedVersionId)}
            >
              <PlusCircle className="size-4" aria-hidden="true" />
              {t("plans.versions.newDraftFrom", { version: selectedVersionNumber })}
            </Button>
          </PermissionGuard>
        </CardHeader>
        <CardContent className="space-y-2">
          {versions.map((v) => (
            <div
              key={v.id}
              onClick={() => onSelectVersion(v.id)}
              className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border p-3 transition-colors hover:bg-muted/50 ${
                v.id === selectedVersionId ? "border-primary bg-muted/40" : ""
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-sm" dir="ltr">
                    {t("plans.version.code", { version: v.versionNumber })}
                  </span>
                  <Badge variant={v.status === "published" ? "default" : "secondary"}>
                    {formatStatusLabel(v.status, locale, "plans.versionStatus")}
                  </Badge>
                  <span className="text-sm font-medium">{v.nameSnapshot}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatLocaleNumber(v.durationValue, locale)}{" "}
                  {formatStatusLabel(v.durationUnit, locale, "plans.durationUnit")}
                  {v.changeSummary ? ` · ${v.changeSummary}` : ""}
                </p>
              </div>
              <div className="text-end text-xs text-muted-foreground">
                {v.publishedAt
                  ? t("plans.versions.publishedOn", {
                      date: formatLocaleDate(v.publishedAt, locale),
                    })
                  : formatLocaleDate(v.createdAt, locale)}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {versions.length >= 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitCompare className="size-4" aria-hidden="true" />
              {t("plans.versions.compareTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select value={leftId} onValueChange={setLeftId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("plans.versions.leftPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {t("plans.versions.versionOption", {
                        version: v.versionNumber,
                        status: formatStatusLabel(v.status, locale, "plans.versionStatus"),
                      })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={rightId} onValueChange={setRightId}>
                <SelectTrigger>
                  <SelectValue placeholder={t("plans.versions.rightPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      {t("plans.versions.versionOption", {
                        version: v.versionNumber,
                        status: formatStatusLabel(v.status, locale, "plans.versionStatus"),
                      })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {compareQuery.data && (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="p-2 text-start font-medium">
                        {t("plans.versions.colField")}
                      </th>
                      <th className="p-2 text-start font-medium" dir="ltr">
                        {t("plans.version.code", {
                          version: compareQuery.data.leftVersionNumber,
                        })}
                      </th>
                      <th className="p-2 text-start font-medium" dir="ltr">
                        {t("plans.version.code", {
                          version: compareQuery.data.rightVersionNumber,
                        })}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareQuery.data.diffs.map((d) => (
                      <tr
                        key={d.field}
                        className={`border-t ${
                          d.changed ? "bg-amber-50/50 dark:bg-amber-950/20" : ""
                        }`}
                      >
                        <td className="p-2 font-medium">
                          {DIFF_FIELD_KEYS[d.field] ? t(DIFF_FIELD_KEYS[d.field]!) : d.field}
                        </td>
                        <td
                          className="p-2 text-muted-foreground"
                          dir={d.field === "Pricing" || d.field === "Entitlements Count" ? "ltr" : undefined}
                        >
                          {formatDiffValue(d.field, d.leftValue, locale, t)}
                        </td>
                        <td
                          className="p-2 font-medium"
                          dir={d.field === "Pricing" || d.field === "Entitlements Count" ? "ltr" : undefined}
                        >
                          {formatDiffValue(d.field, d.rightValue, locale, t)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
