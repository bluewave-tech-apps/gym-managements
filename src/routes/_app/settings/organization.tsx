import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getOrganizationDetailsFn } from "@/server/functions/organization";

export const Route = createFileRoute("/_app/settings/organization")({
  head: () => ({ meta: [{ title: `Settings · ${APP_NAME}` }] }),
  component: SettingsOrganizationPage,
});

function SettingsOrganizationPage() {
  const query = useQuery({
    queryKey: ["organization", "details"],
    queryFn: () => getOrganizationDetailsFn({ data: {} }),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const s = query.data.organization_settings;
  return (
    <div className="space-y-6">
      <PageHeader title="Organization Settings" description="Review authentication, password, MFA, invitation, session, and retention policies." />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Active Security & Governance Policies</CardTitle>
          <CardDescription>Persisted in typed table public.organization_settings.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Employee self-registration</span><span>{s?.allow_employee_self_registration ? "Enabled" : "Disabled"}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">MFA required (privileged)</span><span>{s?.require_mfa_for_privileged ? "Yes" : "No"}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">MFA required (all staff)</span><span>{s?.require_mfa_for_all_staff ? "Yes" : "No"}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Password minimum length</span><span>{s?.password_min_length ?? 10} chars</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Password complexity</span><span>{s?.password_require_complexity ? "Required" : "Relaxed"}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Invitation TTL</span><span>{s?.invitation_ttl_hours ?? 168} hours</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Session idle timeout</span><span>{s?.session_idle_timeout_minutes ?? 60} min</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Audit retention</span><span>{s?.audit_retention_days ?? 2555} days</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Default locale</span><span className="uppercase">{s?.default_locale ?? "en"}</span></div>
        </CardContent>
      </Card>
    </div>
  );
}
