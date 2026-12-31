import { ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";

export function EmployeeStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const variant =
    status === "active"
      ? "default"
      : status === "suspended" || status === "terminated"
        ? "destructive"
        : "secondary";
  return <Badge variant={variant}>{t(`emp.status.${status}`, status)}</Badge>;
}

export function ApprovalStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const variant =
    status === "approved"
      ? "outline"
      : status === "rejected"
        ? "destructive"
        : "secondary";
  return <Badge variant={variant}>{t(`emp.approval.${status}`, status)}</Badge>;
}

export function InvitationStatusBadge({ status }: { status: string | null }) {
  const { t } = useI18n();
  if (!status) return <span className="text-muted-foreground">—</span>;
  const variant =
    status === "accepted"
      ? "default"
      : status === "revoked" || status === "expired"
        ? "destructive"
        : "secondary";
  return <Badge variant={variant}>{t(`emp.inv.${status}`, status)}</Badge>;
}

export function EmailDeliveryBadge({ status }: { status: string | null }) {
  const { t } = useI18n();
  if (!status) return <span className="text-muted-foreground">—</span>;
  const variant =
    status === "sent"
      ? "outline"
      : status === "failed"
        ? "destructive"
        : "secondary";
  return <Badge variant={variant}>{t(`emp.delivery.${status}`, status)}</Badge>;
}

export function MfaStatusBadge({
  enrolled,
  hasAccount,
}: {
  enrolled: boolean | null;
  hasAccount: boolean;
}) {
  const { t } = useI18n();
  if (!hasAccount) {
    return (
      <Badge variant="outline" className="gap-1 text-muted-foreground">
        <ShieldOff className="size-3" aria-hidden="true" />
        {t("emp.mfa.pending")}
      </Badge>
    );
  }
  if (enrolled) {
    return (
      <Badge variant="outline" className="gap-1 border-emerald-500/40 text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="size-3" aria-hidden="true" />
        {t("emp.mfa.enrolled")}
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" className="gap-1">
      <ShieldAlert className="size-3" aria-hidden="true" />
      {t("emp.mfa.required")}
    </Badge>
  );
}
