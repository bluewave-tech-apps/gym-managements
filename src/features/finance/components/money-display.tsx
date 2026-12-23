import { cn } from "@/lib/utils";

export function MoneyDisplay({
  amount,
  currencyCode,
  className,
  signed = false,
}: {
  amount: string | number;
  currencyCode: string;
  className?: string;
  signed?: boolean;
}) {
  const num = Number(amount);
  const formatted = Number.isFinite(num) ? num.toFixed(2) : String(amount);
  const prefix = signed && num > 0 ? "+" : "";
  return (
    <span className={cn("font-mono tabular-nums whitespace-nowrap", className)}>
      {prefix}
      {formatted} {currencyCode}
    </span>
  );
}
