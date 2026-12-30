import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, type AppLocale } from "@/lib/i18n/index";

export interface WeeklyCheckInPoint {
  day: string;
  checkIns: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ value?: number }>;
  label?: string;
  seriesLabel: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  seriesLabel,
  locale,
}: CustomTooltipProps & { locale: AppLocale }) {
  if (!active || !payload || payload.length === 0) return null;
  const value = payload[0]?.value ?? 0;

  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      <p className="font-medium">{label}</p>
      <p className="mt-0.5 tabular-nums text-muted-foreground">
        {seriesLabel}:{" "}
        <span className="font-semibold text-foreground">{formatLocaleNumber(value, locale)}</span>
      </p>
    </div>
  );
}

/**
 * Responsive 7-day check-ins chart built on Recharts with semantic tokens,
 * clean hairline horizontal gridlines, empty state, and sr-only data table.
 */
export function WeeklyCheckInsChart({ data }: { data: WeeklyCheckInPoint[] }) {
  const { t, locale } = useI18n();
  const hasActivity = data.length > 0 && data.some((d) => d.checkIns > 0);

  const chartData = data.map((point) => ({
    ...point,
    displayDay: t(`dashboard.chart.day.${point.day}`, point.day),
  }));

  const totalCheckIns = data.reduce((sum, point) => sum + point.checkIns, 0);

  return (
    <Card className="@container border-border/80 shadow-none xl:col-span-2">
      <CardHeader className="flex flex-row items-start justify-between gap-4 pb-2">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-base font-semibold">{t("dashboard.chart.title")}</CardTitle>
          <CardDescription>{t("dashboard.chart.description")}</CardDescription>
        </div>
        {hasActivity ? (
          <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground tabular-nums">
            {formatLocaleNumber(totalCheckIns, locale)}
          </span>
        ) : null}
      </CardHeader>
      <CardContent>
        {!hasActivity ? (
          <EmptyState
            icon={BarChart3}
            title={t("dashboard.chart.emptyTitle")}
            description={t("dashboard.chart.emptyDescription")}
            className="min-h-56"
          />
        ) : (
          <>
            <div className="h-60 w-full min-w-0" dir="ltr">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid
                    vertical={false}
                    strokeDasharray="3 3"
                    stroke="var(--border)"
                  />
                  <XAxis
                    dataKey="displayDay"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    dy={6}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                    content={
                      <ChartTooltip seriesLabel={t("dashboard.chart.seriesLabel")} locale={locale} />
                    }
                  />
                  <Bar
                    dataKey="checkIns"
                    name={t("dashboard.chart.seriesLabel")}
                    fill="var(--chart-1)"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={44}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <table className="sr-only">
              <caption>{t("dashboard.chart.title")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("dashboard.chart.dayHeader")}</th>
                  <th scope="col">{t("dashboard.chart.countHeader")}</th>
                </tr>
              </thead>
              <tbody>
                {chartData.map((point) => (
                  <tr key={point.day}>
                    <td>{point.displayDay}</td>
                    <td>{point.checkIns}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
