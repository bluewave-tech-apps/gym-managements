import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";

interface GuardProps {
  permission?: string;
  anyOf?: string[];
  allOf?: string[];
  screenCode?: string;
  branchId?: string | null;
  fallback?: ReactNode;
  children: ReactNode;
}

function checkAllowed(auth: ReturnType<typeof useAuthorization>, props: GuardProps): boolean {
  if (props.screenCode && !auth.canAccessScreen(props.screenCode)) return false;
  if (props.permission && !auth.hasPermission(props.permission)) return false;
  if (props.anyOf && !auth.hasAnyPermission(props.anyOf)) return false;
  if (props.allOf && !auth.hasAllPermissions(props.allOf)) return false;
  return true;
}

export function UnauthorizedView({ message }: { message?: string }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <span className="mb-2 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <ShieldAlert className="size-6" aria-hidden="true" />
          </span>
          <CardTitle>{t("guard.accessDeniedTitle")}</CardTitle>
          <CardDescription>
            {message ?? t("guard.accessDeniedDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to="/">{t("guard.returnToDashboard")}</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

/** Route-level guard: shows skeleton while loading, never flashes protected content. */
export function ProtectedRoute(props: GuardProps & { deniedMessage?: string }) {
  const auth = useAuthorization(props.branchId);
  if (auth.isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!auth.isReady || !checkAllowed(auth, props)) {
    return props.fallback ?? <UnauthorizedView message={props.deniedMessage} />;
  }
  return <>{props.children}</>;
}

/** Action / field-level permission guard. */
export function PermissionGuard(props: GuardProps) {
  const auth = useAuthorization(props.branchId);
  if (!auth.isReady) return null;
  if (!checkAllowed(auth, props)) return <>{props.fallback ?? null}</>;
  return <>{props.children}</>;
}

/** Semantic alias for PermissionGuard. */
export const CanAccess = PermissionGuard;
