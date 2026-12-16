export interface BreadcrumbItem {
  label: string;
  /** Omit for the current (non-link) page segment. */
  to?: string;
}

/** "member-profiles" → "Member Profiles" (pure helper). */
export function humanizeSegment(segment: string): string {
  return segment
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Derive breadcrumb items from a pathname (pure helper). */
export function breadcrumbsFromPathname(pathname: string): BreadcrumbItem[] {
  const segments = pathname.split("/").filter(Boolean);
  const items: BreadcrumbItem[] = [{ label: "Home", to: "/" }];
  let accumulated = "";
  segments.forEach((segment, index) => {
    accumulated += `/${segment}`;
    const isLast = index === segments.length - 1;
    items.push({
      label: humanizeSegment(decodeURIComponent(segment)),
      to: isLast ? undefined : accumulated,
    });
  });
  return items;
}
