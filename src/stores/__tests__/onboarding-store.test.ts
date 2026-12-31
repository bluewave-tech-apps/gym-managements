import { beforeEach, describe, expect, it } from "vitest";
import { shouldAutoStartTour, useOnboardingStore } from "@/stores/onboarding-store";

describe("onboarding store", () => {
  beforeEach(() => {
    window.localStorage.clear();
    useOnboardingStore.setState({
      completedByUser: {},
      dismissedByUser: {},
      neverAutoShowByUser: {},
    });
  });

  it("isolates completion and dismissal state per userId", () => {
    const store = useOnboardingStore.getState();

    expect(shouldAutoStartTour(store, "user-a", "members-directory")).toBe(true);
    expect(shouldAutoStartTour(store, "user-b", "members-directory")).toBe(true);

    store.markTourCompleted("user-a", "members-directory");
    const afterComplete = useOnboardingStore.getState();

    expect(shouldAutoStartTour(afterComplete, "user-a", "members-directory")).toBe(false);
    expect(shouldAutoStartTour(afterComplete, "user-b", "members-directory")).toBe(true);

    store.markTourDismissed("user-b", "members-directory");
    expect(shouldAutoStartTour(useOnboardingStore.getState(), "user-b", "members-directory")).toBe(
      false,
    );
  });

  it("deduplicates completed and dismissed tour IDs", () => {
    const store = useOnboardingStore.getState();
    store.markTourCompleted("user-a", "members-directory");
    store.markTourCompleted("user-a", "members-directory");
    store.markTourDismissed("user-a", "members-tags");
    store.markTourDismissed("user-a", "members-tags");

    const next = useOnboardingStore.getState();
    expect(next.completedByUser["user-a"]).toEqual(["members-directory"]);
    expect(next.dismissedByUser["user-a"]).toEqual(["members-tags"]);
  });

  it("honors neverAutoShow per user and clears it on resetTours", () => {
    const store = useOnboardingStore.getState();
    store.setNeverAutoShow("user-a", true);
    expect(shouldAutoStartTour(useOnboardingStore.getState(), "user-a", "members-dashboard")).toBe(
      false,
    );
    expect(shouldAutoStartTour(useOnboardingStore.getState(), "user-b", "members-dashboard")).toBe(
      true,
    );

    store.resetTours("user-a", ["members-directory", "members-dashboard"]);
    const afterReset = useOnboardingStore.getState();
    expect(afterReset.neverAutoShowByUser["user-a"]).toBe(false);
    expect(shouldAutoStartTour(afterReset, "user-a", "members-dashboard")).toBe(true);
  });

  it("supports resetting a single tour without clearing others", () => {
    const store = useOnboardingStore.getState();
    store.markTourCompleted("user-a", "members-directory");
    store.markTourCompleted("user-a", "members-dashboard");

    store.resetTour("user-a", "members-directory");
    const next = useOnboardingStore.getState();
    expect(shouldAutoStartTour(next, "user-a", "members-directory")).toBe(true);
    expect(shouldAutoStartTour(next, "user-a", "members-dashboard")).toBe(false);
  });
});
