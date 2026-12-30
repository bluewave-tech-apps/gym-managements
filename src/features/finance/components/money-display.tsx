import { useI18n } from "@/lib/i18n";
import { formatLocaleCurrency } from "@/lib/i18n-utils";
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
  const { locale } = useI18n();
  const num = Number(amount);
  const formatted = Number.isFinite(num)
    ? formatLocaleCurrency(num, currencyCode, locale)
    : `${String(amount)} ${currencyCode}`;
  const prefix = signed && Number.isFinite(num) && num > 0 ? "+" : "";
  return (
    <span dir="ltr" className={cn("font-mono tabular-nums whitespace-nowrap inline-block", className)}>
      {prefix}
      {formatted}
    </span>
  );
}
