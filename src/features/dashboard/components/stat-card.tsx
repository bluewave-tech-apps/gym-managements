import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { DashboardStat } from "@/server/functions/dashboard";

/** Single KPI tile used across dashboards. */
export function StatCard({ stat }: { stat: DashboardStat }) {
  return (
    <Card className="gap-2 py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm font-medium text-muted-foreground">{stat.label}</CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <p className="text-2xl font-bold tracking-tight">{stat.value}</p>
        <p
          className={cn(
            "mt-1 text-xs",
            stat.deltaTone === "positive" && "text-emerald-600 dark:text-emerald-400",
            stat.deltaTone === "negative" && "text-destructive",
            stat.deltaTone === "neutral" && "text-muted-foreground",
          )}
        >
          {stat.delta}
        </p>
      </CardContent>
    </Card>
  );
}
