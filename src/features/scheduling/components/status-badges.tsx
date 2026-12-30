import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n/index";

export function SessionStatusBadge({ status }: { status: string }) {
  const { locale } = useI18n();
  const variant =
    status === "completed"
      ? "secondary"
      : status === "cancelled"
        ? "destructive"
        : status === "in_progress"
          ? "default"
          : status === "draft"
            ? "outline"
            : "default";

  return (
    <Badge variant={variant}>
      {formatStatusLabel(status, locale, "scheduling.status")}
    </Badge>
  );
}

export function BookingAvailabilityBadge({ availability }: { availability: string }) {
  const { t, locale } = useI18n();
  const variant =
    availability === "open" ? "default" : availability === "closed" ? "secondary" : "outline";
  return (
    <Badge variant={variant}>
      {t("scheduling.badge.bookingAvailability", {
        status: formatStatusLabel(availability, locale, "scheduling.bookingAvailability"),
      })}
    </Badge>
  );
}

export function ConflictSeverityBadge({ severity }: { severity: string }) {
  const { locale } = useI18n();
  const variant =
    severity === "blocking"
      ? "destructive"
      : severity === "warning"
        ? "secondary"
        : "outline";
  return (
    <Badge variant={variant}>
      {formatStatusLabel(severity, locale, "scheduling.severity")}
    </Badge>
  );
}
