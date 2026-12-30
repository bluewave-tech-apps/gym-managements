import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n/index";
import { cn } from "@/lib/utils";

/**
 * Error state with safe message + optional retry.
 * The message comes from `AppError` (user-safe); unexpected errors are
 * collapsed by `getErrorMessage` callers/`toClientError` upstream.
 */
export function ErrorState({
  error,
  onRetry,
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  className?: string;
}) {
  const { t, locale } = useI18n();

  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-8 text-center",
        className,
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-full bg-destructive/10">
        <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-foreground">{t("error.title")}</p>
      <p className="max-w-sm text-xs text-muted-foreground sm:text-sm">
        {getLocalizedErrorMessage(error, locale)}
      </p>
      {onRetry ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-2 min-h-11 px-4 sm:min-h-9"
          onClick={onRetry}
        >
          {t("error.retry")}
        </Button>
      ) : null}
    </div>
  );
}
