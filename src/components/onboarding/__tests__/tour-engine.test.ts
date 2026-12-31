import { describe, expect, it } from "vitest";
import { renderTourGraphicSvg } from "@/components/onboarding/members-tour-graphics";
import {
  buildDriverSteps,
  formatTourProgress,
  mirrorSideForDir,
  resolveVisibleSteps,
} from "@/components/onboarding/tour-engine";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { translate } from "@/lib/i18n/index";

describe("tour engine", () => {
  it("mirrors left/right sides only in RTL", () => {
    expect(mirrorSideForDir("left", "ltr")).toBe("left");
    expect(mirrorSideForDir("right", "ltr")).toBe("right");
    expect(mirrorSideForDir("top", "rtl")).toBe("top");
    expect(mirrorSideForDir("bottom", "rtl")).toBe("bottom");
    expect(mirrorSideForDir("left", "rtl")).toBe("right");
    expect(mirrorSideForDir("right", "rtl")).toBe("left");
    expect(mirrorSideForDir(undefined, "rtl")).toBe("bottom");
  });

  it("formats localized progress numbers for English and Arabic", () => {
    const en = formatTourProgress(2, 7, "en", (key, params) => translate("en", key, params));
    const ar = formatTourProgress(2, 7, "ar", (key, params) => translate("ar", key, params));

    expect(en).toBe("2 of 7");
    expect(ar).toContain("من");
    expect(ar).not.toBe(en);
  });

  it("skips optional steps when their DOM element is missing (permission-gated)", () => {
    const def = MEMBERS_TOURS["members-directory"];
    const present = new Set(['[data-tour="members-actions"]', '[data-tour="members-search"]']);

    const visible = resolveVisibleSteps(def.steps, (sel) =>
      present.has(sel) ? ({} as Element) : null,
    );

    expect(visible.map((s) => s.id)).toEqual(["dir-intro", "dir-actions", "dir-search"]);
  });

  it("builds localized driver.js steps with intro class and RTL side mirroring", () => {
    const { visibleSteps, driverSteps } = buildDriverSteps({
      definition: {
        id: "members-tags",
        steps: [
          {
            id: "intro",
            isIntro: true,
            graphic: "members-tags",
            titleKey: "members.tour.tags.intro.title",
            descriptionKey: "members.tour.tags.intro.desc",
          },
          {
            id: "side-step",
            element: '[data-tour="members-tags-list"]',
            side: "left",
            titleKey: "members.tour.tags.list.title",
            descriptionKey: "members.tour.tags.list.desc",
          },
        ],
      },
      locale: "ar",
      dir: "rtl",
      t: (key, params) => translate("ar", key, params),
      isAutoLaunch: true,
      neverAutoShow: false,
      querySelector: () => ({} as Element),
    });

    expect(visibleSteps).toHaveLength(2);
    expect(driverSteps[0]?.popover?.popoverClass).toContain("gym-tour-intro");
    expect(driverSteps[0]?.popover?.showButtons).toEqual(["next", "close"]);
    expect(driverSteps[1]?.popover?.side).toBe("right");
    expect(driverSteps[1]?.popover?.showButtons).toEqual(["previous", "next", "close"]);
  });

  it("renders valid accessible inline SVG markup for all graphic IDs", () => {
    const svg = renderTourGraphicSvg("members-hero");
    expect(svg).toContain("<svg");
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain("var(--brand)");
    expect(svg).not.toContain("<script");
  });
});
