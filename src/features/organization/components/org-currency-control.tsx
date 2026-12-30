import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Save } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { sessionQueryOptions } from "@/features/auth/queries";
import { CurrencySelect } from "@/features/finance/components/currency-select";
import { organizationCurrencyImpactQueryOptions } from "@/features/organization/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { financeKeys, organizationKeys } from "@/lib/query-keys";
import type { SessionContext } from "@/server/auth/types";
import {
  type getOrganizationDetailsFn,
  updateOrganizationCurrencyFn,
} from "@/server/functions/organization";
import type { getFinancialSettingsFn } from "@/server/functions/financial-settings";
import { useOrganizationStore } from "@/stores/organization-store";

type OrgDetails = Awaited<ReturnType<typeof getOrganizationDetailsFn>>;
type FinancialSettings = Awaited<ReturnType<typeof getFinancialSettingsFn>>;

export interface OrgCurrencyControlProps {
  currentCurrencyCode: string;
  compact?: boolean;
  id?: string;
}

/**
 * Reusable control to view or update `organizations.currency_code` with:
 * - V1-supported CurrencySelect dropdown
 * - Lazy impact check fetched only when selecting a different currency
 * - Inline blocker alert when cash shifts are open
 * - Synchronous Zustand store + Query cache update on save to prevent stale flashes
 */
export function OrgCurrencyControl({
  currentCurrencyCode,
  compact = false,
  id = "org-default-currency",
}: OrgCurrencyControlProps) {
  const queryClient = useQueryClient();
  const { hasAnyPermission } = useAuthorization();
  const { t, locale } = useI18n();
  const canUpdate = hasAnyPermission(["organization.manage", "financial_settings.update"]);
  const storeOrgId = useOrganizationStore((s) => s.organizationId);
  const { data: session } = useQuery({
    ...sessionQueryOptions,
    enabled: !storeOrgId,
  });
  const activeOrgId = storeOrgId ?? session?.activeOrganizationId ?? null;

  const [selected, setSelected] = React.useState(currentCurrencyCode);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  React.useEffect(() => {
    setSelected(currentCurrencyCode);
  }, [currentCurrencyCode]);

  const isDirty = selected !== currentCurrencyCode;

  const impactQuery = useQuery(
    organizationCurrencyImpactQueryOptions(activeOrgId, canUpdate && isDirty),
  );

  const openShiftsCount = impactQuery.data?.openShiftsCount ?? 0;
  const hasFinancialRecords = impactQuery.data?.hasFinancialRecords ?? false;
  const isBlocked = openShiftsCount > 0 && isDirty;

  const updateMutation = useMutation({
    mutationFn: () => updateOrganizationCurrencyFn({ data: { currencyCode: selected } }),
    onSuccess: async (res) => {
      setConfirmOpen(false);
      // Eagerly synchronize Zustand store and active query caches before background refetch.
      useOrganizationStore.getState().setCurrencyCode(res.currencyCode);
      queryClient.setQueryData<SessionContext | null>(sessionQueryOptions.queryKey, (prev) => {
        if (!prev || !prev.activeOrganizationId) return prev;
        return {
          ...prev,
          memberships: prev.memberships.map((m) =>
            m.organizationId === prev.activeOrganizationId
              ? { ...m, currencyCode: res.currencyCode }
              : m,
          ),
        };
      });
      queryClient.setQueryData<OrgDetails>(organizationKeys.details(activeOrgId), (prev) =>
        prev ? { ...prev, currency_code: res.currencyCode } : prev,
      );
      queryClient.setQueryData<FinancialSettings>(financeKeys.settings(activeOrgId), (prev) =>
        prev ? { ...prev, defaultCurrencyCode: res.currencyCode } : prev,
      );

      toast.success(
        t(
          "organization.currency.savedToast",
          { currency: res.currencyCode },
          "Default currency updated to {currency}.",
        ),
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.all() }),
        queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey }),
        queryClient.invalidateQueries({ queryKey: ["financial_settings"] }),
        queryClient.invalidateQueries({ queryKey: ["finance", "overview"] }),
        queryClient.invalidateQueries({ queryKey: ["financial_reports"] }),
      ]);
    },
    onError: (err) => {
      setConfirmOpen(false);
      toast.error(getLocalizedErrorMessage(err, locale));
    },
  });

  if (!canUpdate) {
    return (
      <span dir="ltr" className="font-mono font-medium">
        {currentCurrencyCode}
      </span>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <div className={compact ? "flex items-center gap-2" : "flex flex-col gap-3 sm:flex-row sm:items-end"}>
        <div className={compact ? "min-w-44 flex-1" : "flex-1 space-y-1.5"}>
          {!compact ? (
            <Label htmlFor={id}>
              {t("organization.currency.label", "Default currency")}
            </Label>
          ) : null}
          <CurrencySelect
            id={id}
            value={selected}
            onValueChange={setSelected}
            disabled={updateMutation.isPending}
            aria-label={t("organization.currency.label", "Default currency")}
          />
        </div>
        <Button
          type="button"
          size={compact ? "sm" : "default"}
          disabled={!isDirty || isBlocked || updateMutation.isPending}
          onClick={() => setConfirmOpen(true)}
        >
          <Save className="size-4" aria-hidden="true" />
          {updateMutation.isPending
            ? t("common.saving", "Saving…")
            : t("organization.currency.save", "Update currency")}
        </Button>
      </div>

      {openShiftsCount > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>
            {t("organization.currency.openShiftsTitle", "Cash shifts are currently open")}
          </AlertTitle>
          <AlertDescription>
            {t(
              "organization.currency.openShiftsDesc",
              { count: openShiftsCount },
              "Close all {count} open cash shift(s) before changing the organization default currency.",
            )}
          </AlertDescription>
        </Alert>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("organization.currency.confirmTitle", "Change default currency?")}
        description={
          hasFinancialRecords
            ? t(
                "organization.currency.confirmDescWithRecords",
                { from: currentCurrencyCode, to: selected },
                "Default currency will change from {from} to {to} for new plans, cash shifts, discounts, and reports. Existing plans, subscriptions, invoices, payments, and closed shifts will keep their original currency and will not be converted.",
              )
            : t(
                "organization.currency.confirmDesc",
                { from: currentCurrencyCode, to: selected },
                "Default currency will change from {from} to {to} for all new plans, cash shifts, discounts, and reports.",
              )
        }
        confirmLabel={t("organization.currency.confirmAction", "Change currency")}
        pending={updateMutation.isPending}
        onConfirm={() => updateMutation.mutate()}
      />
    </div>
  );
}
