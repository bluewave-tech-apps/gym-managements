import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { programKeys } from "@/lib/query-keys";
import {
  compareProgramVersionsFn,
  listProgramVersionsFn,
} from "@/server/functions/training-program-versions";

export const Route = createFileRoute("/_app/training-programs/$programId_/compare")({
  head: () => ({ meta: [{ title: `Compare Versions · ${APP_NAME}` }] }),
  component: CompareVersionsPage,
});

function CompareVersionsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.compare.pageTitle");

  const { programId } = Route.useParams();
  const versionsQ = useQuery({
    queryKey: programKeys.versions(programId),
    queryFn: () => listProgramVersionsFn({ data: { programId } }),
  });

  const versions = versionsQ.data ?? [];
  const [aId, setAId] = useState("");
  const [bId, setBId] = useState("");
  const effA = aId || versions[1]?.id || "";
  const effB = bId || versions[0]?.id || "";

  const cmpQ = useQuery({
    queryKey: ["training_programs", "compare", effA, effB],
    enabled: Boolean(effA && effB),
    queryFn: () => compareProgramVersionsFn({ data: { versionAId: effA, versionBId: effB } }),
  });

  return (
    <ProtectedRoute
      anyOf={["training_programs.programs.view", "training_programs.view"]}
      screenCode="SCR-PRG-06"
    >
      <div className="space-y-6">
        <PageHeader
          title={t("training.compare.title")}
          description={t("training.compare.description")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/training-programs/$programId" params={{ programId }}>
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" /> {t("training.compare.back")}
              </Link>
            </Button>
          }
        />

        <div className="grid gap-4 md:grid-cols-2">
          <Select value={effA} onValueChange={setAId}>
            <SelectTrigger>
              <SelectValue placeholder={t("training.compare.versionAPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {t("training.compare.versionOption", {
                    number: formatLocaleNumber(v.versionNumber, locale),
                    title: v.title,
                    status: formatStatusLabel(v.status, locale, "training.status"),
                  })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={effB} onValueChange={setBId}>
            <SelectTrigger>
              <SelectValue placeholder={t("training.compare.versionBPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {t("training.compare.versionOption", {
                    number: formatLocaleNumber(v.versionNumber, locale),
                    title: v.title,
                    status: formatStatusLabel(v.status, locale, "training.status"),
                  })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {cmpQ.data ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[cmpQ.data.versionA, cmpQ.data.versionB].map((v) => (
              <Card key={v.id}>
                <CardHeader>
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>
                      {t("training.compare.cardTitle", {
                        number: formatLocaleNumber(v.versionNumber, locale),
                        title: v.title,
                      })}
                    </span>
                    <Badge variant="outline">
                      {formatStatusLabel(v.status, locale, "training.status")}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("training.compare.duration")}</span>
                    <span>
                      {t("training.compare.durationWeeks", {
                        count: formatLocaleNumber(v.durationWeeks, locale),
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("training.compare.builtWeeks")}</span>
                    <span>{formatLocaleNumber(v.weekCount, locale)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("training.compare.sessions")}</span>
                    <span>{formatLocaleNumber(v.sessionCount, locale)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("training.compare.prescribedExercises")}</span>
                    <span>{formatLocaleNumber(v.exerciseCount, locale)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t("training.compare.goals")}</span>
                    <span>{v.goals.join(", ") || "—"}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
