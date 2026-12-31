import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Activity,
  Calendar,
  CheckCircle2,
  CreditCard,
  Dumbbell,
  Flame,
  History,
  LogOut,
  MapPin,
  QrCode,
  Sparkles,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { confirmSelfCheckOutFn, getMemberPortalHomeFn } from "@/server/functions/member-portal";

export const Route = createFileRoute("/_portal/portal/")({
  head: () => ({ meta: [{ title: `Member Portal · ${APP_NAME}` }] }),
  component: MemberPortalHomePage,
});

function MemberPortalHomePage() {
  const { locale, t } = useI18n();
  const qc = useQueryClient();

  const homeQuery = useQuery({
    queryKey: ["portal", "home"],
    queryFn: () => getMemberPortalHomeFn(),
  });

  const checkoutMutation = useMutation({
    mutationFn: (attendanceId: string) => confirmSelfCheckOutFn({ data: { attendanceId } }),
    onSuccess: (res) => {
      toast.success(t("checkin.state.checkedOutDesc", { branch: res.branchName }));
      void qc.invalidateQueries({ queryKey: ["portal", "home"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (homeQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  if (homeQuery.isError || !homeQuery.data) {
    return (
      <ErrorState
        error={homeQuery.error}
        onRetry={() => void homeQuery.refetch()}
      />
    );
  }

  const data = homeQuery.data;
  const sub = data.subscription;
  const initials = data.member.fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const fmtTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));

  const fmtDate = (iso: string) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(new Date(iso));

  return (
    <div className="space-y-5">
      {/* 1. Welcome Header */}
      <section className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Avatar className="size-14 border-2 border-brand/20 shadow-sm">
            {data.member.avatarUrl ? (
              <AvatarImage src={data.member.avatarUrl} alt={data.member.fullName} />
            ) : null}
            <AvatarFallback className="bg-brand/10 text-base font-semibold text-brand">
              {initials || "GM"}
            </AvatarFallback>
          </Avatar>
          <div>
            <h1 className="text-xl font-bold tracking-tight">
              {t("portal.home.welcome", { name: data.member.firstName })}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>{t("portal.home.memberNumber", { number: data.member.memberNumber })}</span>
              {data.member.currentBranchName ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3" aria-hidden="true" />
                  {data.member.currentBranchName}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <Button asChild size="sm" className="hidden gap-1.5 sm:inline-flex">
          <Link to="/portal/check-in">
            <QrCode className="size-4" aria-hidden="true" />
            {t("portal.home.quick.checkIn")}
          </Link>
        </Button>
      </section>

      {/* Active Open Session Banner */}
      {data.openSession ? (
        <Card className="border-emerald-500/40 bg-emerald-500/8">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
              <span>
                {t("portal.home.checkedInNow", { branch: data.openSession.branchName })} ·{" "}
                {fmtTime(data.openSession.checkInAt)}
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={checkoutMutation.isPending}
              onClick={() => checkoutMutation.mutate(data.openSession!.id)}
              className="gap-1.5"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              {t("portal.home.checkOutNow")}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {/* 2. Subscription Overview Card */}
      <Card className="overflow-hidden border-0 bg-gradient-to-br from-brand via-brand/90 to-brand/75 text-brand-foreground shadow-md">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <CardDescription className="text-brand-foreground/80">
                {t("portal.home.sub.title")}
              </CardDescription>
              <CardTitle className="mt-1 text-xl">
                {sub ? sub.planName : t("portal.home.sub.noneTitle")}
              </CardTitle>
            </div>
            {sub ? (
              <Badge
                variant="secondary"
                className="bg-background/20 text-brand-foreground backdrop-blur-sm"
              >
                {sub.status.toUpperCase()}
              </Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {sub ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-brand-foreground/90">
                  <span>{t("portal.home.sub.validUntil", { date: fmtDate(sub.endDate) })}</span>
                  <span>{t("portal.home.sub.daysLeft", { days: sub.remainingDays })}</span>
                </div>
                <Progress
                  value={sub.progressPercent}
                  className="h-2 bg-brand-foreground/25 [&>div]:bg-brand-foreground"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="rounded-xl bg-brand-foreground/12 px-3 py-2.5">
                  <p className="text-[11px] text-brand-foreground/80">
                    {t("portal.home.sub.freezes")}
                  </p>
                  <p className="text-sm font-semibold">
                    {sub.freezesAllowed !== null
                      ? `${sub.freezesUsed} / ${sub.freezesAllowed}`
                      : sub.freezesUsed}
                  </p>
                </div>
                <div className="rounded-xl bg-brand-foreground/12 px-3 py-2.5">
                  <p className="text-[11px] text-brand-foreground/80">
                    {t("portal.home.sub.guestPasses")}
                  </p>
                  <p className="text-sm font-semibold">
                    {sub.guestPassesAllowed !== null
                      ? `${sub.guestPassesUsed} / ${sub.guestPassesAllowed}`
                      : sub.guestPassesUsed}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-brand-foreground/85">{t("portal.home.sub.noneDesc")}</p>
          )}
        </CardContent>
      </Card>

      {/* 3. Quick Actions */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("portal.home.quick.title")}
        </h2>
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5">
          {[
            { to: "/portal/check-in", label: t("portal.home.quick.checkIn"), icon: QrCode },
            { to: "/my-training", label: t("portal.home.quick.training"), icon: Dumbbell },
            { to: "#classes", label: t("portal.home.quick.classes"), icon: Calendar },
            { to: "#membership", label: t("portal.home.quick.membership"), icon: CreditCard },
            { to: "#history", label: t("portal.home.quick.history"), icon: History },
          ].map((action) => {
            const Icon = action.icon;
            const cls =
              "flex flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-3 text-center transition-colors hover:border-brand/50 hover:bg-brand/5";
            return action.to.startsWith("#") ? (
              <a key={action.label} href={action.to} className={cls}>
                <Icon className="size-5 text-brand" aria-hidden="true" />
                <span className="text-xs font-medium">{action.label}</span>
              </a>
            ) : (
              <Link key={action.label} to={action.to as "/portal/check-in"} className={cls}>
                <Icon className="size-5 text-brand" aria-hidden="true" />
                <span className="text-xs font-medium">{action.label}</span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 4. Fitness Progress KPIs */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("portal.home.progress.title")}
        </h2>
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-3.5 text-center">
              <Flame className="mx-auto mb-1 size-4 text-orange-500" aria-hidden="true" />
              <p className="text-2xl font-bold">{data.stats.monthVisits}</p>
              <p className="text-[11px] text-muted-foreground">
                {t("portal.home.progress.monthVisits")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3.5 text-center">
              <Activity className="mx-auto mb-1 size-4 text-emerald-500" aria-hidden="true" />
              <p className="text-2xl font-bold">{data.stats.totalVisits}</p>
              <p className="text-[11px] text-muted-foreground">
                {t("portal.home.progress.totalVisits")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3.5 text-center">
              <Sparkles className="mx-auto mb-1 size-4 text-brand" aria-hidden="true" />
              <p className="text-2xl font-bold">{data.stats.workoutsCompleted}</p>
              <p className="text-[11px] text-muted-foreground">
                {t("portal.home.progress.workouts")}
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            {data.activeProgram ? (
              <>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    {t("portal.home.progress.program")}
                  </p>
                  <p className="truncate text-sm font-semibold">{data.activeProgram.title}</p>
                  <Progress value={data.activeProgram.progressPercent} className="h-2" />
                </div>
                <Button asChild size="sm" variant="secondary">
                  <Link
                    to="/my-training/programs/$assignmentId"
                    params={{ assignmentId: data.activeProgram.assignmentId }}
                  >
                    {t("portal.home.progress.openProgram")}
                  </Link>
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("portal.home.progress.noProgram")}
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 5. Today at the Gym */}
      <section id="classes" className="space-y-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("portal.home.today.title")}
        </h2>
        <Card>
          <CardContent className="divide-y p-0">
            {data.todayClasses.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">
                {t("portal.home.today.noClasses")}
              </p>
            ) : (
              data.todayClasses.map((c) => (
                <div key={c.sessionId} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{c.className}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtTime(c.startsAt)} – {fmtTime(c.endsAt)}
                      {c.trainerName ? ` · ${c.trainerName}` : ""}
                    </p>
                  </div>
                  <Badge variant="outline" className="shrink-0 gap-1 text-xs">
                    <Users className="size-3" aria-hidden="true" />
                    {t("portal.home.today.seats", {
                      booked: c.bookedCount,
                      capacity: c.capacity,
                    })}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      {/* 6. Recent Check-ins */}
      <section id="history" className="space-y-2.5">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {t("portal.home.recent.title")}
        </h2>
        <Card>
          <CardContent className="divide-y p-0">
            {data.recentCheckins.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">
                {t("portal.home.recent.empty")}
              </p>
            ) : (
              data.recentCheckins.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 p-3.5 text-sm">
                  <div>
                    <p className="font-medium">{r.branchName}</p>
                    <p className="text-xs text-muted-foreground">
                      {fmtDate(r.checkInAt)} · {fmtTime(r.checkInAt)}
                    </p>
                  </div>
                  <Badge variant={r.status === "open" ? "default" : "secondary"} className="text-[11px]">
                    {r.status}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
