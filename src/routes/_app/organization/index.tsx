import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getOrganizationDetailsFn } from "@/server/functions/organization";

export const Route = createFileRoute("/_app/organization/")({
  head: () => ({ meta: [{ title: `Organization · ${APP_NAME}` }] }),
  component: OrganizationPage,
});

function OrganizationPage() {
  const query = useQuery({
    queryKey: ["organization", "details"],
    queryFn: () => getOrganizationDetailsFn({ data: {} }),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const org = query.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title={org.name}
        description={org.legal_name ?? "Organization profile and operational settings."}
        actions={<Badge className="capitalize">{org.status.replace("_", " ")}</Badge>}
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>Tenant identity and defaults.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Slug</span><span className="font-mono">{org.slug}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span>{org.email ?? "—"}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Phone</span><span>{org.phone ?? "—"}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Timezone</span><span>{org.timezone}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Currency</span><span>{org.currency_code}</span></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Security Policies</CardTitle>
            <CardDescription>Authentication, MFA, and retention rules.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Self-registration</span><span>{org.organization_settings?.allow_employee_self_registration ? "Enabled" : "Disabled"}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">MFA (Privileged)</span><span>{org.organization_settings?.require_mfa_for_privileged ? "Required" : "Optional"}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Password min length</span><span>{org.organization_settings?.password_min_length ?? 10}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Invite TTL</span><span>{org.organization_settings?.invitation_ttl_hours ?? 168}h</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Audit retention</span><span>{org.organization_settings?.audit_retention_days ?? 2555} days</span></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
