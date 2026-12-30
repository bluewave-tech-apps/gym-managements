export interface BreadcrumbItem {
  label: string;
  /** Omit for the current (non-link) page segment. */
  to?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "member-profiles" → "Member Profiles" (pure helper). */
export function humanizeSegment(segment: string): string {
  return segment
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Derive breadcrumb items from a pathname (pure helper with optional translator). */
export function breadcrumbsFromPathname(
  pathname: string,
  t?: (key: string, fallback?: string) => string,
): BreadcrumbItem[] {
  const segments = pathname.split("/").filter(Boolean);
  const items: BreadcrumbItem[] = [{ label: t ? t("nav.home", "Home") : "Home", to: "/" }];
  let accumulated = "";
  segments.forEach((segment, index) => {
    accumulated += `/${segment}`;
    const isLast = index === segments.length - 1;
    const decoded = decodeURIComponent(segment);
    const isUuid = UUID_REGEX.test(decoded);
    const fallback = isUuid ? decoded : humanizeSegment(decoded);
    const label = t && !isUuid ? t(`nav.segment.${decoded}`, fallback) : fallback;
    items.push({
      label,
      to: isLast ? undefined : accumulated,
    });
  });
  return items;
}
