import { driver, type DriveStep, type Driver, type PopoverDOM } from "driver.js";
import { renderTourGraphicSvg } from "@/components/onboarding/members-tour-graphics";
import type {
  PopoverSide,
  TourDefinition,
  TourStepConfig,
} from "@/components/onboarding/tour-types";
import { formatLocaleNumber } from "@/lib/i18n-utils";
import type { AppLocale, LocaleDir, MessageKey } from "@/lib/i18n/index";

export type TranslateFn = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Mirror horizontal popover placement when rendering in Arabic RTL. */
export function mirrorSideForDir(side: PopoverSide | undefined, dir: LocaleDir): PopoverSide {
  const base = side ?? "bottom";
  if (dir !== "rtl") return base;
  if (base === "left") return "right";
  if (base === "right") return "left";
  return base;
}

/** Format step progress using locale-aware digits (e.g. "1 of 7" / "١ من ٧"). */
export function formatTourProgress(
  current: number,
  total: number,
  locale: AppLocale,
  t: TranslateFn,
): string {
  return t("members.tour.progress", {
    current: formatLocaleNumber(current, locale),
    total: formatLocaleNumber(total, locale),
  });
}

/** Filter out optional steps whose selector is currently missing from the DOM. */
export function resolveVisibleSteps(
  steps: TourStepConfig[],
  querySelector: (selector: string) => Element | null = (sel) => document.querySelector(sel),
): TourStepConfig[] {
  return steps.filter((step) => {
    if (!step.element || step.waitForElement) return true;
    if (!step.optional) return true;
    return querySelector(step.element) !== null;
  });
}

function attachStepGraphic(popover: PopoverDOM, step: TourStepConfig): void {
  const existing = popover.wrapper.querySelector(".gym-tour-graphic");
  existing?.remove();

  if (!step.graphic) return;

  const container = document.createElement("div");
  container.className = "gym-tour-graphic";
  container.setAttribute("aria-hidden", "true");
  container.innerHTML = renderTourGraphicSvg(step.graphic);

  popover.wrapper.insertBefore(container, popover.wrapper.firstChild);
}

function attachDontShowAgain(
  popover: PopoverDOM,
  labelText: string,
  checked: boolean,
  onChange: (value: boolean) => void,
): void {
  popover.wrapper.querySelector(".gym-tour-dont-show")?.remove();

  const label = document.createElement("label");
  label.className = "gym-tour-dont-show";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = checked;
  checkbox.addEventListener("change", () => onChange(checkbox.checked));

  const span = document.createElement("span");
  span.textContent = labelText;

  label.appendChild(checkbox);
  label.appendChild(span);

  popover.wrapper.insertBefore(label, popover.footer);
}

export interface BuildDriverStepsOptions {
  definition: TourDefinition;
  locale: AppLocale;
  dir: LocaleDir;
  t: TranslateFn;
  isAutoLaunch: boolean;
  neverAutoShow: boolean;
  onNeverAutoShowChange?: (value: boolean) => void;
  canAccessFinishCta?: boolean;
  onNavigateCta?: (to: string) => void;
  querySelector?: (selector: string) => Element | null;
}

export function buildDriverSteps(opts: BuildDriverStepsOptions): {
  visibleSteps: TourStepConfig[];
  driverSteps: DriveStep[];
} {
  const {
    definition,
    locale,
    dir,
    t,
    isAutoLaunch,
    neverAutoShow,
    onNeverAutoShowChange,
    canAccessFinishCta,
    onNavigateCta,
    querySelector,
  } = opts;

  const visibleSteps = resolveVisibleSteps(definition.steps, querySelector);
  const total = visibleSteps.length;

  const driverSteps: DriveStep[] = visibleSteps.map((step, index) => {
    const isFirst = index === 0;
    const isLast = index === total - 1;
    const popoverClasses = ["gym-tour-popover"];
    if (step.isIntro) popoverClasses.push("gym-tour-intro");

    return {
      ...(step.element ? { element: step.element } : {}),
      ...(step.waitForElement ? { waitForElement: step.waitForElement } : {}),
      ...(step.disableActiveInteraction !== undefined
        ? { disableActiveInteraction: step.disableActiveInteraction }
        : {}),
      ...(step.allowPageInteraction !== undefined
        ? { allowPageInteraction: step.allowPageInteraction }
        : {}),
      ...(step.allowedElements ? { allowedElements: step.allowedElements } : {}),
      ...(step.advanceOn ? { advanceOn: step.advanceOn } : {}),
      popover: {
        title: t(step.titleKey),
        description: t(step.descriptionKey),
        ...(step.instructionKey ? { instruction: t(step.instructionKey) } : {}),
        side: mirrorSideForDir(step.side, dir),
        align: step.align ?? "center",
        popoverClass: popoverClasses.join(" "),
        showProgress: total > 1,
        progressText: formatTourProgress(index + 1, total, locale, t),
        nextBtnText: t("members.tour.next"),
        prevBtnText: t("members.tour.prev"),
        doneBtnText: t("members.tour.done"),
        closeBtnLabel: t("members.tour.close"),
        showButtons: isFirst ? ["next", "close"] : ["previous", "next", "close"],
        onPopoverRender: (popover, { driver: instance }) => {
          attachStepGraphic(popover, step);

          // Keep interactive hint steps freely skippable via Next button
          if (step.instructionKey && step.advanceOn) {
            popover.nextButton.disabled = false;
            popover.nextButton.removeAttribute("aria-disabled");
            popover.nextButton.classList.remove("driver-popover-btn-disabled");
          }

          if (isFirst && isAutoLaunch && onNeverAutoShowChange) {
            attachDontShowAgain(
              popover,
              t("members.tour.dontShowAgain"),
              neverAutoShow,
              onNeverAutoShowChange,
            );
          }

          // Clean previous dynamic buttons on re-render
          popover.footerButtons
            .querySelectorAll(".gym-tour-skip-btn, .gym-tour-cta-btn")
            .forEach((el) => el.remove());

          if (!isLast) {
            const skipBtn = document.createElement("button");
            skipBtn.type = "button";
            skipBtn.className = "driver-popover-footer-btn gym-tour-skip-btn";
            skipBtn.textContent = t("members.tour.skip");
            skipBtn.addEventListener("click", () => instance.destroy());
            popover.footerButtons.prepend(skipBtn);
          } else if (definition.finishCta && canAccessFinishCta && onNavigateCta) {
            const cta = definition.finishCta;
            const ctaBtn = document.createElement("button");
            ctaBtn.type = "button";
            ctaBtn.className = "driver-popover-footer-btn gym-tour-cta-btn";
            ctaBtn.textContent = t(cta.labelKey);
            ctaBtn.addEventListener("click", () => {
              instance.destroy();
              onNavigateCta(cta.to);
            });
            popover.footerButtons.prepend(ctaBtn);
          }
        },
      },
    };
  });

  return { visibleSteps, driverSteps };
}

export interface CreateTourRunnerOptions extends BuildDriverStepsOptions {
  startIndex?: number;
  onComplete?: () => void;
  onDismiss?: () => void;
  onStepChange?: (index: number) => void;
  onEnd?: () => void;
}

export function createTourRunner(opts: CreateTourRunnerOptions): Driver | null {
  const { driverSteps } = buildDriverSteps(opts);
  if (driverSteps.length === 0) return null;

  let suppressedReason = false;

  const instance = driver({
    animate: true,
    smoothScroll: true,
    allowClose: true,
    allowKeyboardControl: true,
    overlayOpacity: 0.56,
    stagePadding: 6,
    stageRadius: 10,
    popoverOffset: 12,
    onElementMissing: "stay",
    steps: driverSteps,
    onHighlighted: (_el, _step, hookOpts) => {
      if (typeof hookOpts.index === "number") {
        opts.onStepChange?.(hookOpts.index);
      }
    },
    onDestroyed: (_el, _step, hookOpts) => {
      if (!suppressedReason) {
        if (hookOpts.reason === "done") {
          opts.onComplete?.();
        } else if (
          hookOpts.reason === "close" ||
          hookOpts.reason === "escape" ||
          hookOpts.reason === "overlay"
        ) {
          opts.onDismiss?.();
        }
      }
      opts.onEnd?.();
    },
  });

  const originalDestroy = instance.destroy.bind(instance);
  // Allow programmatic cleanup (unmount / locale switch) without triggering dismissal persistence
  (instance as Driver & { destroySilently?: () => void }).destroySilently = () => {
    suppressedReason = true;
    originalDestroy();
  };

  const safeStart = Math.min(Math.max(opts.startIndex ?? 0, 0), driverSteps.length - 1);
  instance.drive(safeStart);
  return instance;
}
