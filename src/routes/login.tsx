import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Dumbbell, ShieldCheck } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { clientSessionQueryOptions } from "@/features/auth/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Sign-in placeholder (foundation phase).
 *
 * The authentication provider is deliberately deferred. This route exists
 * so the `_app` layout's future redirect target is real, and it honestly
 * reports the current state instead of faking a login form.
 */
export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [{ title: `Sign in · ${APP_NAME}` }],
  }),
  component: LoginPage,
});

function LoginPage() {
  const session = useQuery(clientSessionQueryOptions);
  const isDevMode = session.data?.isDevMode ?? false;

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Dumbbell className="size-6" aria-hidden="true" />
          </span>
          <CardTitle className="text-xl">Sign in to {APP_NAME}</CardTitle>
          <CardDescription>
            Authentication arrives in a dedicated phase. Until then the app runs in an explicit
            development mode.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-center gap-2">
            {isDevMode ? (
              <Badge variant="secondary" className="gap-1.5">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                AUTH_DEV_MODE enabled (local only)
              </Badge>
            ) : (
              <Badge variant="outline">Auth provider not configured yet</Badge>
            )}
          </div>
          <Button asChild className="w-full">
            <Link to="/">Continue to dashboard</Link>
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            In production (<span className="font-mono">AUTH_DEV_MODE=false</span>) this page will
            hand off to the identity provider and return here after sign-in.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
