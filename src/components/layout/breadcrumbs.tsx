import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight, Home } from "lucide-react";
import { Fragment } from "react";
import {
  breadcrumbsFromPathname,
  type BreadcrumbItem,
} from "@/components/layout/breadcrumbs-utils";

/**
 * Breadcrumb trail. Defaults to deriving items from the current route;
 * pass `items` to override (e.g. entity names like a member's name —
 * resolved from data, never from raw user input).
 */
export function Breadcrumbs({ items }: { items?: BreadcrumbItem[] }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const crumbs = items ?? breadcrumbsFromPathname(pathname);

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <Fragment key={`${crumb.label}-${index}`}>
              {index > 0 ? <ChevronRight className="size-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" /> : null}
              <li className="flex items-center">
                {crumb.to && !isLast ? (
                  <Link
                    to={crumb.to as "/"}
                    className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                  >
                    {index === 0 ? <Home className="size-3.5" aria-hidden="true" /> : null}
                    <span className="truncate">{crumb.label}</span>
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? "page" : undefined}
                    className={
                      isLast
                        ? "inline-flex items-center gap-1 truncate font-medium text-foreground"
                        : "inline-flex items-center gap-1 truncate"
                    }
                  >
                    {index === 0 ? <Home className="size-3.5" aria-hidden="true" /> : null}
                    <span className="truncate">{crumb.label}</span>
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
