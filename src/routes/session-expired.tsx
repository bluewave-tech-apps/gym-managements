import { Link, createFileRoute } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/session-expired")({
  head: () => ({
    meta: [{ title: `Session expired · ${APP_NAME}` }],
  }),
  component: () => (
    <AuthLayout
      title="Session expired"
      description="For your security, your session has timed out. Please sign in again to continue."
    >
      <div className="flex justify-center py-2">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted">
          <Clock className="size-6 text-muted-foreground" aria-hidden="true" />
        </span>
      </div>
      <Button asChild className="w-full">
        <Link to="/login">Sign in again</Link>
      </Button>
    </AuthLayout>
  ),
});
