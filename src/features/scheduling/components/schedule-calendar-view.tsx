import * as React from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ChevronLeft, ChevronRight, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getIntlLocale, type AppLocale } from "@/lib/i18n/index";
import { cn } from "@/lib/utils";

export interface CalendarSessionItem {
  id: string;
  scheduleId: string | null;
  className: string;
  branchName: string;
  facilityName: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  capacity: number;
  bookedCount: number;
  status: string;
  openConflictCount: number;
  trainers: Array<{ trainerId: string; name: string; role: string }>;
}

type CalendarMode = "day" | "week" | "month";

function startOfDayUtc(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatTime(iso: string, tz: string, locale: AppLocale): string {
  try {
    return new Intl.DateTimeFormat(getIntlLocale(locale), {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz || "UTC",
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

export function ScheduleCalendarView({
  sessions,
  mode,
  anchorDate,
  onModeChange,
  onAnchorDateChange,
  isLoading,
}: {
  sessions: CalendarSessionItem[];
  mode: CalendarMode;
  anchorDate: Date;
  onModeChange: (m: CalendarMode) => void;
  onAnchorDateChange: (d: Date) => void;
  isLoading?: boolean;
}) {
  const { t, locale } = useI18n();
  const intlLocale = getIntlLocale(locale);

  const days = React.useMemo(() => {
    const base = startOfDayUtc(anchorDate);
    if (mode === "day") return [base];
    if (mode === "week") {
      const sun = addDays(base, -base.getUTCDay());
      return Array.from({ length: 7 }, (_, i) => addDays(sun, i));
    }
    const firstOfMonth = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
    const gridStart = addDays(firstOfMonth, -firstOfMonth.getUTCDay());
    return Array.from({ length: 35 }, (_, i) => addDays(gridStart, i));
  }, [anchorDate, mode]);

  const byDate = React.useMemo(() => {
    const map = new Map<string, CalendarSessionItem[]>();
    for (const s of sessions) {
      const key = s.startsAt.slice(0, 10);
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    }
    return map;
  }, [sessions]);

  const step = (dir: -1 | 1) => {
    if (mode === "day") onAnchorDateChange(addDays(anchorDate, dir));
    else if (mode === "week") onAnchorDateChange(addDays(anchorDate, dir * 7));
    else {
      onAnchorDateChange(
        new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth() + dir, 1)),
      );
    }
  };

  const titleLabel =
    mode === "day"
      ? new Intl.DateTimeFormat(intlLocale, {
          year: "numeric",
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }).format(anchorDate)
      : mode === "week"
        ? `${toIsoDate(days[0]!)} — ${toIsoDate(days[6]!)}`
        : anchorDate.toLocaleDateString(intlLocale, {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => step(-1)}
            aria-label={t("scheduling.calendar.previousPeriod")}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => onAnchorDateChange(new Date())}>
            {t("scheduling.calendar.today")}
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => step(1)}
            aria-label={t("scheduling.calendar.nextPeriod")}
          >
            <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <span className="ms-2 text-sm font-semibold" dir={mode === "week" ? "ltr" : undefined}>
            {titleLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-md border p-1">
          {(["day", "week", "month"] as const).map((m) => (
            <Button
              key={m}
              size="sm"
              variant={mode === m ? "default" : "ghost"}
              className="h-7"
              onClick={() => onModeChange(m)}
            >
              {t(`scheduling.calendar.mode.${m}`)}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="flex h-64 items-center justify-center rounded-lg border text-sm text-muted-foreground">
          {t("scheduling.calendar.loading")}
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-2",
            mode === "day" ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-7",
          )}
        >
          {days.map((d) => {
            const key = toIsoDate(d);
            const items = byDate.get(key) ?? [];
            const isCurrentMonth = d.getUTCMonth() === anchorDate.getUTCMonth();
            return (
              <div
                key={key}
                className={cn(
                  "min-h-32 rounded-lg border bg-card p-2",
                  mode === "month" && !isCurrentMonth && "opacity-50",
                )}
              >
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
                  <span>
                    {d.toLocaleDateString(intlLocale, { weekday: "short", day: "numeric", timeZone: "UTC" })}
                  </span>
                  {items.length > 0 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                      {formatLocaleNumber(items.length, locale)}
                    </Badge>
                  )}
                </div>
                <div className="space-y-1.5">
                  {items.map((s) => (
                    <Link
                      key={s.id}
                      to="/scheduling/$sessionId"
                      params={{ sessionId: s.id }}
                      className={cn(
                        "block rounded-md border p-1.5 text-xs transition-colors hover:bg-accent",
                        s.status === "cancelled" && "border-destructive/40 bg-destructive/5 line-through opacity-75",
                        s.status === "draft" && "border-dashed",
                        s.openConflictCount > 0 && "border-amber-500/70",
                      )}
                    >
                      <div className="flex items-center justify-between gap-1 font-medium">
                        <span className="truncate">{s.className}</span>
                        <span className="flex shrink-0 items-center gap-0.5">
                          {s.scheduleId && (
                            <Repeat
                              className="size-3 text-muted-foreground"
                              aria-label={t("scheduling.calendar.recurring")}
                            />
                          )}
                          {s.openConflictCount > 0 && (
                            <AlertTriangle
                              className="size-3 text-amber-500"
                              aria-label={t("scheduling.calendar.hasConflict")}
                            />
                          )}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground" dir="ltr">
                        {formatTime(s.startsAt, s.timezone, locale)}–{formatTime(s.endsAt, s.timezone, locale)}
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground">
                        {s.facilityName ?? t("scheduling.calendar.noRoom")} ·{" "}
                        <span dir="ltr">
                          {formatLocaleNumber(s.bookedCount, locale)}/{formatLocaleNumber(s.capacity, locale)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
