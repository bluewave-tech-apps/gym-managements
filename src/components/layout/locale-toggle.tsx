import { Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

/** Toggles English (LTR) <-> Arabic (RTL) and updates document dir/lang. */
export function LocaleToggle() {
  const { locale, setLocale, t } = useI18n();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-9 gap-1.5 px-2 text-xs font-medium"
      aria-label={t("locale.aria")}
      onClick={() => setLocale(locale === "en" ? "ar" : "en")}
    >
      <Languages className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{t("locale.switch")}</span>
    </Button>
  );
}
