import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { GitCompare, PlusCircle } from "lucide-react";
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
import { PermissionGuard } from "@/components/auth/permission-guard";
import { comparePlanVersionsQueryOptions } from "@/features/membership-plans/queries";
import type { PlanVersionSummary } from "@/server/functions/membership-plans";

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
  const [leftId, setLeftId] = React.useState(versions[1]?.id ?? versions[0]?.id ?? "");
  const [rightId, setRightId] = React.useState(versions[0]?.id ?? "");

  const compareQuery = useQuery(comparePlanVersionsQueryOptions(planId, leftId, rightId));

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Version History</CardTitle>
            <CardDescription>
              Published versions are immutable snapshots. Create a new draft version to modify terms.
            </CardDescription>
          </div>
          <PermissionGuard permission="membership_plans.create_version">
            <Button
              size="sm"
              disabled={isCreating}
              onClick={() => onCreateDraftVersion(selectedVersionId)}
            >
              <PlusCircle className="size-4" aria-hidden="true" />
              New Draft from v
              {versions.find((v) => v.id === selectedVersionId)?.versionNumber ?? "?"}
            </Button>
          </PermissionGuard>
        </CardHeader>
        <CardContent className="space-y-2">
          {versions.map((v) => (
            <div
              key={v.id}
              onClick={() => onSelectVersion(v.id)}
              className={`flex cursor-pointer items-center justify-between rounded-md border p-3 transition-colors hover:bg-muted/50 ${
                v.id === selectedVersionId ? "border-primary bg-muted/40" : ""
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-sm">v{v.versionNumber}</span>
                  <Badge variant={v.status === "published" ? "default" : "secondary"} className="capitalize">
                    {v.status.replace(/_/g, " ")}
                  </Badge>
                  <span className="text-sm font-medium">{v.nameSnapshot}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {v.durationValue} {v.durationUnit}
                  {v.changeSummary ? ` · ${v.changeSummary}` : ""}
                </p>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                {v.publishedAt ? `Published ${new Date(v.publishedAt).toLocaleDateString()}` : new Date(v.createdAt).toLocaleDateString()}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {versions.length >= 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitCompare className="size-4" />
              Compare Versions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select value={leftId} onValueChange={setLeftId}>
                <SelectTrigger><SelectValue placeholder="Left version" /></SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      v{v.versionNumber} ({v.status})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={rightId} onValueChange={setRightId}>
                <SelectTrigger><SelectValue placeholder="Right version" /></SelectTrigger>
                <SelectContent>
                  {versions.map((v) => (
                    <SelectItem key={v.id} value={v.id}>
                      v{v.versionNumber} ({v.status})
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
                      <th className="p-2 text-left font-medium">Field</th>
                      <th className="p-2 text-left font-medium">v{compareQuery.data.leftVersionNumber}</th>
                      <th className="p-2 text-left font-medium">v{compareQuery.data.rightVersionNumber}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareQuery.data.diffs.map((d) => (
                      <tr key={d.field} className={`border-t ${d.changed ? "bg-amber-50/50 dark:bg-amber-950/20" : ""}`}>
                        <td className="p-2 font-medium">{d.field}</td>
                        <td className="p-2 text-muted-foreground">{d.leftValue}</td>
                        <td className="p-2 font-medium">{d.rightValue}</td>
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
