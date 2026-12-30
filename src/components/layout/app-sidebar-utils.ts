/**
 * Pure navigation matching and filtering helpers for AppSidebar.
 * Kept side-effect-free for straightforward unit testing.
 */

export interface FilterableNavItem {
  label: string;
  to: string;
}

export interface FilterableNavSection<T extends FilterableNavItem = FilterableNavItem> {
  key: string;
  label: string;
  items: T[];
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path || "/";
}

/** True when `pathname` equals `itemTo`, or lies under `itemTo/` (except root `/`). */
export function isNavItemActive(pathname: string, itemTo: string): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(itemTo);
  if (target === "/") {
    return current === "/";
  }
  return current === target || current.startsWith(`${target}/`);
}

/**
 * Resolve the single most-specific active route among all sidebar links
 * so nested routes (e.g. `/members/new`) don't double-highlight parent links (`/members`).
 */
export function resolveActiveNavRoute(pathname: string, routes: string[]): string | null {
  let best: string | null = null;
  for (const route of routes) {
    if (!isNavItemActive(pathname, route)) continue;
    const normRoute = normalizePath(route);
    if (best === null || normRoute.length > normalizePath(best).length) {
      best = route;
    }
  }
  return best;
}

/**
 * Filter sidebar sections case-insensitively by item label, route, or section label.
 * Empty/whitespace queries return the original sections untouched.
 */
export function filterNavSections<T extends FilterableNavItem>(
  sections: FilterableNavSection<T>[],
  rawQuery: string,
): FilterableNavSection<T>[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return sections;

  const result: FilterableNavSection<T>[] = [];
  for (const section of sections) {
    if (section.label.toLowerCase().includes(query)) {
      result.push(section);
      continue;
    }
    const matchingItems = section.items.filter(
      (item) =>
        item.label.toLowerCase().includes(query) || item.to.toLowerCase().includes(query),
    );
    if (matchingItems.length > 0) {
      result.push({ ...section, items: matchingItems });
    }
  }
  return result;
}
