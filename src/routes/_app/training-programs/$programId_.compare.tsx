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
          title="Version Comparison"
          description="Compare goals, duration, weeks, sessions, and exercises between two program versions."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/training-programs/$programId" params={{ programId }}>
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back
              </Link>
            </Button>
          }
        />

        <div className="grid gap-4 md:grid-cols-2">
          <Select value={effA} onValueChange={setAId}>
            <SelectTrigger>
              <SelectValue placeholder="Version A" />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  V{v.versionNumber} — {v.title} ({v.status})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={effB} onValueChange={setBId}>
            <SelectTrigger>
              <SelectValue placeholder="Version B" />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  V{v.versionNumber} — {v.title} ({v.status})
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
                      V{v.versionNumber} — {v.title}
                    </span>
                    <Badge variant="outline" className="capitalize">
                      {v.status}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Duration</span>
                    <span>{v.durationWeeks} weeks</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Built Weeks</span>
                    <span>{v.weekCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sessions</span>
                    <span>{v.sessionCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Prescribed Exercises</span>
                    <span>{v.exerciseCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Goals</span>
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
