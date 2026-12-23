import { Badge } from "@/components/ui/badge";

const VARIANT_MAP: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  completed: "default",
  issued: "default",
  processed: "default",
  approved: "default",
  accepted: "default",
  open: "default",
  active: "default",
  delivered: "default",
  closed: "secondary",
  refunded: "secondary",
  partially_refunded: "outline",
  awaiting_verification: "outline",
  pending: "outline",
  pending_approval: "outline",
  pending_reconciliation: "outline",
  submitted: "outline",
  requested: "outline",
  not_submitted: "outline",
  failed: "destructive",
  rejected: "destructive",
  voided: "destructive",
  discrepancy_rejected: "destructive",
  dead_letter: "destructive",
  cancelled: "secondary",
  inactive: "secondary",
};

export function FinanceStatusBadge({ status }: { status: string }) {
  const variant = VARIANT_MAP[status] ?? "secondary";
  return (
    <Badge variant={variant} className="capitalize whitespace-nowrap">
      {status.replace(/_/g, " ")}
    </Badge>
  );
}
