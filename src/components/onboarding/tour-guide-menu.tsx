import { useNavigate } from "@tanstack/react-router";
import { Compass, HelpCircle, PlayCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TourId, TourQuickLink } from "@/components/onboarding/tour-types";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { useOnboardingStore } from "@/stores/onboarding-store";

export interface TourGuideMenuLabels {
  guideButton: string;
  startCurrent: string;
  quickTours: string;
  resetAll: string;
  resetToast: string;
}

export interface TourGuideMenuProps {
  currentTourId: TourId;
  userId: string;
  onStartCurrent: () => void;
  quickLinks: TourQuickLink[];
  moduleTourIds: TourId[];
  labels?: TourGuideMenuLabels;
}

/**
 * Compact header dropdown to replay the current page tour, jump to related
 * module tours (filtered by user permissions), or reset module onboarding state.
 */
export function TourGuideMenu({
  currentTourId,
  userId,
  onStartCurrent,
  quickLinks,
  moduleTourIds,
  labels,
}: TourGuideMenuProps) {
  const { t } = useI18n();
  const auth = useAuthorization();
  const navigate = useNavigate();
  const resetTours = useOnboardingStore((s) => s.resetTours);

  const text: TourGuideMenuLabels = labels ?? {
    guideButton: t("members.tour.guideButton"),
    startCurrent: t("members.tour.startCurrent"),
    quickTours: t("members.tour.quickTours"),
    resetAll: t("members.tour.resetAll"),
    resetToast: t("members.tour.resetToast"),
  };

  const visibleLinks = quickLinks.filter(
    (item) => item.id !== currentTourId && (!item.permission || auth.hasPermission(item.permission)),
  );

  const handleReset = () => {
    resetTours(userId, moduleTourIds);
    toast.success(text.resetToast);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          aria-label={text.guideButton}
          data-tour="guide-menu-trigger"
        >
          <HelpCircle className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{text.guideButton}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={onStartCurrent}>
          <PlayCircle className="size-4 text-brand" aria-hidden="true" />
          <span>{text.startCurrent}</span>
        </DropdownMenuItem>

        {visibleLinks.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
              {text.quickTours}
            </DropdownMenuLabel>
            {visibleLinks.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => {
                  void navigate({ to: item.to });
                }}
              >
                <Compass className="size-4 text-muted-foreground" aria-hidden="true" />
                <span>{t(item.labelKey)}</span>
              </DropdownMenuItem>
            ))}
          </>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={handleReset}>
          <RotateCcw className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>{text.resetAll}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
