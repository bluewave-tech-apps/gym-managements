import { useQuery } from "@tanstack/react-query";
import { Activity, ShieldCheck } from "lucide-react";
import { ProfileForm } from "@/features/settings/components/profile-form";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getHealth } from "@/server/functions/health";

const SECURITY_FOUNDATIONS = [
  "Environment validated with Zod on the server; secrets never reach the browser.",
  "Every server function re-validates input with strict Zod schemas.",
  "RBAC enforced by server middleware — hiding UI is never treated as authorization.",
  "Security headers (CSP, nosniff, framing, HSTS) applied to every request.",
  "Errors returned to clients are sanitized; details stay in server logs.",
] as const;

export function SettingsPage() {
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => getHealth(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Organization settings. This foundation surface demonstrates the shared form + server-validation pattern."
      />

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>
              TanStack Form + shared Zod schema. Submitting calls a permission-checked server
              function; nothing is persisted yet (mock endpoint).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileForm />
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Activity className="size-4" aria-hidden="true" />
                System status
              </CardTitle>
              <CardDescription>Live probe via server function.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {health.isPending ? (
                <>
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-4 w-3/4" />
                </>
              ) : health.isError ? (
                <p className="text-destructive">Status probe failed.</p>
              ) : (
                <>
                  <p>
                    <span className="text-muted-foreground">Status:</span>{" "}
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      {health.data.status}
                    </span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Environment:</span>{" "}
                    <span className="font-medium">{health.data.environment}</span>
                  </p>
                  <p>
                    <span className="text-muted-foreground">Auth dev mode:</span>{" "}
                    <span className="font-medium">{health.data.devMode ? "on" : "off"}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {/* Deterministic UTC slice — locale/timezone formatting
                        would differ between SSR and hydration. */}
                    Checked at {health.data.timestamp.slice(11, 19)} UTC
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Security foundations
              </CardTitle>
              <CardDescription>Already in place (see docs/ARCHITECTURE.md).</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {SECURITY_FOUNDATIONS.map((item) => (
                  <li key={item} className="flex gap-2">
                    <ShieldCheck
                      className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
