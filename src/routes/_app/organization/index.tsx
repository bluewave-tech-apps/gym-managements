import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { OrgCurrencyControl } from "@/features/organization/components/org-currency-control";
import { organizationDetailsQueryOptions } from "@/features/organization/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { useOrganizationStore } from "@/stores/organization-store";

export const Route = createFileRoute("/_app/organization/")({
  head: () => ({ meta: [{ title: `Organization · ${APP_NAME}` }] }),
  component: OrganizationPage,
});

function OrganizationPage() {
  useDocumentTitle("org.pageTitle");
  const { locale, t } = useI18n();
  const activeOrgId = useOrganizationStore((s) => s.organizationId);
  const query = useQuery(organizationDetailsQueryOptions(activeOrgId));

  React.useEffect(() => {
    if (query.data) {
      useOrganizationStore.getState().syncFromDetails(query.data);
    }
  }, [query.data]);

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const org = query.data;
  return (
    <div className="space-y-6">
      <PageHeader
        title={org.name}
        description={org.legal_name ?? t("org.defaultDescription")}
        actions={
          <Badge>
            {formatStatusLabel(org.status, locale, "org.status")}
          </Badge>
        }
      />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("org.profile.title")}</CardTitle>
            <CardDescription>{t("org.profile.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">{t("org.profile.slug")}</span>
              <span className="font-mono" dir="ltr">
                {org.slug}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">{t("org.profile.email")}</span>
              <span dir="ltr">{org.email ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">{t("org.profile.phone")}</span>
              <span dir="ltr">{org.phone ?? "—"}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.profile.timezone")}
              </span>
              <span dir="ltr">{org.timezone}</span>
            </div>
            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">
                  {t("org.profile.currency")}
                </span>
              </div>
              <OrgCurrencyControl
                id="org-profile-currency"
                currentCurrencyCode={org.currency_code}
                compact
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("org.security.title")}</CardTitle>
            <CardDescription>{t("org.security.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.security.selfRegistration")}
              </span>
              <span>
                {org.organization_settings?.allow_employee_self_registration
                  ? t("common.enabled")
                  : t("common.disabled")}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.security.mfaPrivileged")}
              </span>
              <span>
                {org.organization_settings?.require_mfa_for_privileged
                  ? t("org.security.required")
                  : t("org.security.optional")}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.security.passwordMinLength")}
              </span>
              <span>
                {formatLocaleNumber(
                  org.organization_settings?.password_min_length ?? 10,
                  locale,
                )}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.security.inviteTtl")}
              </span>
              <span>
                {t("org.security.inviteTtlValue", {
                  hours: formatLocaleNumber(
                    org.organization_settings?.invitation_ttl_hours ?? 168,
                    locale,
                  ),
                })}
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-muted-foreground">
                {t("org.security.auditRetention")}
              </span>
              <span>
                {t("org.security.auditRetentionValue", {
                  days: formatLocaleNumber(
                    org.organization_settings?.audit_retention_days ?? 2555,
                    locale,
                  ),
                })}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
