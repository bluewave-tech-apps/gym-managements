import type { DriveStep } from "driver.js";
import type { MessageKey } from "@/lib/i18n/index";

export type MembersTourId =
  | "members-directory"
  | "members-dashboard"
  | "members-profile"
  | "members-register"
  | "members-edit"
  | "members-tags"
  | "members-duplicates"
  | "members-import"
  | "members-settings";

export type TourId = MembersTourId;

export type TourGraphicId =
  | "members-hero"
  | "members-search"
  | "members-actions"
  | "members-kpi"
  | "members-wizard"
  | "members-profile"
  | "members-edit"
  | "members-tags"
  | "members-merge"
  | "members-import"
  | "members-settings";

export type PopoverSide = "top" | "right" | "bottom" | "left";
export type PopoverAlign = "start" | "center" | "end";

export interface TourStepConfig {
  id: string;
  /** CSS selector targeting the DOM node. Omit for centered intro cards. */
  element?: string;
  /** When true, skip this step silently if its target element is absent (e.g. permission-gated). */
  optional?: boolean;
  /** Mark step visually as an intro card (wider width + hero styling). */
  isIntro?: boolean;
  /** Optional driver.js v1.14 wait timeout (ms) for dynamically rendered elements. */
  waitForElement?: number;
  side?: PopoverSide;
  align?: PopoverAlign;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  /** Optional HTML-enabled driver.js v1.14 instruction hint row. */
  instructionKey?: MessageKey;
  graphic?: TourGraphicId;
  /** Optional driver.js v1.14 interactive progression trigger. */
  advanceOn?: DriveStep["advanceOn"];
  /** Keep highlighted element interactive during the step. */
  disableActiveInteraction?: boolean | "clicks";
  allowPageInteraction?: boolean;
  allowedElements?: string | string[];
  /** Custom hint shown by driver.nudge() if needed. */
  nudgeKey?: MessageKey;
}

export interface TourFinishCta {
  labelKey: MessageKey;
  to: string;
  permission?: string;
}

export interface TourDefinition {
  id: TourId;
  autoStart?: boolean;
  steps: TourStepConfig[];
  finishCta?: TourFinishCta;
}

export interface TourQuickLink {
  id: TourId;
  labelKey: MessageKey;
  to: string;
  permission?: string;
}
