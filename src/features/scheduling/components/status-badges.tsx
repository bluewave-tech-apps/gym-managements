import { Badge } from "@/components/ui/badge";

export function SessionStatusBadge({ status }: { status: string }) {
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
    <Badge variant={variant} className="capitalize">
      {status.replace("_", " ")}
    </Badge>
  );
}

export function BookingAvailabilityBadge({ availability }: { availability: string }) {
  const variant =
    availability === "open" ? "default" : availability === "closed" ? "secondary" : "outline";
  return (
    <Badge variant={variant} className="capitalize">
      Booking: {availability.replace("_", " ")}
    </Badge>
  );
}

export function ConflictSeverityBadge({ severity }: { severity: string }) {
  const variant =
    severity === "blocking"
      ? "destructive"
      : severity === "warning"
        ? "secondary"
        : "outline";
  return (
    <Badge variant={variant} className="capitalize">
      {severity}
    </Badge>
  );
}
