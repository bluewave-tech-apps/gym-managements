import { Link, createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/unauthorized")({
  head: () => ({
    meta: [{ title: `Access denied · ${APP_NAME}` }],
  }),
  component: () => (
    <AuthLayout
      title="Access denied"
      description="You do not have permission to view this page or perform this action."
    >
      <div className="flex justify-center py-2">
        <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ShieldAlert className="size-6" aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <Button asChild className="w-full">
          <Link to="/">Back to dashboard</Link>
        </Button>
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">Switch account</Link>
        </Button>
      </div>
    </AuthLayout>
  ),
});
