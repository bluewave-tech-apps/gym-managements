import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { currenciesQueryOptions } from "@/features/membership-plans/queries";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface CurrencySelectProps {
  id?: string;
  value?: string;
  onValueChange: (currencyCode: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
}

/**
 * Reusable ISO-4217 currency selector backed by `public.currencies`
 * (filtered server-side to active V1-supported currencies with <= 2 decimal places).
 */
export function CurrencySelect({
  id,
  value,
  onValueChange,
  disabled = false,
  placeholder,
  className,
  "aria-label": ariaLabel,
}: CurrencySelectProps) {
  const { t } = useI18n();
  const { data: currencies, isPending } = useQuery(currenciesQueryOptions);

  const currencyList = currencies ?? [];

  if (isPending && currencyList.length === 0) {
    return <Skeleton className={cn("h-9 w-full", className)} />;
  }

  return (
    <Select
      value={value || undefined}
      onValueChange={onValueChange}
      disabled={disabled || currencyList.length === 0}
    >
      <SelectTrigger id={id} className={className} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder ?? t("common.currencySelectPlaceholder", "Select currency")} />
      </SelectTrigger>
      <SelectContent>
        {currencyList.map((c) => (
          <SelectItem key={c.code} value={c.code}>
            <span dir="ltr" className="inline-flex items-center gap-1.5">
              <span className="font-mono font-medium">{c.code}</span>
              <span className="text-muted-foreground">— {c.name}</span>
              <span className="text-muted-foreground">({c.symbol})</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
