import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n/index";
import { cn } from "@/lib/utils";
import type { DashboardStat } from "@/server/functions/dashboard";

const DELTA_KEY_MAP: Record<string, string> = {
  Live: "dashboard.delta.live",
  Completed: "dashboard.delta.completed",
  "Needs follow-up": "dashboard.delta.needsFollowUp",
  "All clear": "dashboard.delta.allClear",
};

/** Single KPI tile used across dashboards. Container-aware with aligned tabular numerals. */
export function StatCard({ stat }: { stat: DashboardStat }) {
  const { t, locale } = useI18n();
  const label = t(`dashboard.kpi.${stat.id}`, stat.label);
  const deltaKey = DELTA_KEY_MAP[stat.delta];
  const deltaText = deltaKey ? t(deltaKey, stat.delta) : stat.delta;
  const displayValue =
    stat.rawValue !== undefined
      ? stat.id === "revenue-month"
        ? formatLocaleNumber(stat.rawValue, locale, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : formatLocaleNumber(stat.rawValue, locale)
      : stat.value;

  return (
    <Card className="@container gap-1.5 border-border/80 py-4 shadow-none transition-colors hover:border-border">
      <CardHeader className="px-4 sm:px-5">
        <CardTitle className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 sm:px-5">
        <p className="text-2xl font-semibold tracking-tight text-foreground tabular-nums @[200px]:text-3xl">
          {displayValue}
        </p>
        <p
          className={cn(
            "mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium",
            stat.deltaTone === "positive" && "text-emerald-700 dark:text-emerald-400",
            stat.deltaTone === "negative" && "text-destructive",
            stat.deltaTone === "neutral" && "text-muted-foreground",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              stat.deltaTone === "positive" && "bg-emerald-600 dark:bg-emerald-400",
              stat.deltaTone === "negative" && "bg-destructive",
              stat.deltaTone === "neutral" && "bg-muted-foreground/70",
            )}
          />
          {deltaText}
        </p>
      </CardContent>
    </Card>
  );
}
