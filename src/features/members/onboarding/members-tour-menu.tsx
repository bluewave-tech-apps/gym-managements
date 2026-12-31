import { TourGuideMenu } from "@/components/onboarding/tour-guide-menu";
import type { MembersTourId } from "@/components/onboarding/tour-types";
import {
  MEMBERS_QUICK_TOUR_LINKS,
  MEMBERS_TOUR_IDS,
} from "@/features/members/onboarding/members-tours";
import { useI18n } from "@/lib/i18n";

export function MembersTourMenu({
  currentTourId,
  userId,
  onStartCurrent,
}: {
  currentTourId: MembersTourId;
  userId: string;
  onStartCurrent: () => void;
}) {
  const { t } = useI18n();

  return (
    <TourGuideMenu
      currentTourId={currentTourId}
      userId={userId}
      onStartCurrent={onStartCurrent}
      quickLinks={MEMBERS_QUICK_TOUR_LINKS}
      moduleTourIds={MEMBERS_TOUR_IDS}
      labels={{
        guideButton: t("members.tour.guideButton"),
        startCurrent: t("members.tour.startCurrent"),
        quickTours: t("members.tour.quickTours"),
        resetAll: t("members.tour.resetAll"),
        resetToast: t("members.tour.resetToast"),
      }}
    />
  );
}
