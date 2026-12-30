import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { myRegistrationRequestsQueryOptions } from "@/features/auth/queries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { cancelRegistrationRequestFn } from "@/server/functions/auth";

export const Route = createFileRoute("/register-request/status")({
  head: () => ({
    meta: [{ title: `Registration request status · ${APP_NAME}` }],
  }),
  component: RegistrationRequestStatusPage,
});

function RegistrationRequestStatusPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error } = useQuery(myRegistrationRequestsQueryOptions);

  const cancel = useMutation({
    mutationFn: cancelRegistrationRequestFn,
    onSuccess: async () => {
      toast.success("Request cancelled");
      await queryClient.invalidateQueries({ queryKey: ["my-registration-requests"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <AuthLayout
      title={t("auth.registerReq.statusTitle")}
      description={t("auth.registerReq.statusDescription")}
      footer={
        <div className="flex justify-center gap-4">
          <Link to="/register-request" className="underline underline-offset-4 hover:text-foreground">
            {t("auth.registerReq.submit")}
          </Link>
          <Link to="/" className="underline underline-offset-4 hover:text-foreground">
            {t("nav.dashboard")}
          </Link>
        </div>
      }
    >
      {isPending ? (
        <div className="flex justify-center py-6">
          <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      ) : isError ? (
        <p className="text-center text-sm text-destructive">{getErrorMessage(error)}</p>
      ) : data.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">
          You have not submitted any registration requests yet.
        </p>
      ) : (
        <ul className="space-y-3">
          {data.map((req) => (
            <li key={req.id} className="space-y-2 rounded-md border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{req.organizationName}</p>
                  <p className="text-xs text-muted-foreground">
                    {req.requestedJobTitle}
                    {req.requestedBranchName ? ` · ${req.requestedBranchName}` : ""}
                  </p>
                </div>
                <Badge
                  variant={
                    req.status === "approved"
                      ? "default"
                      : req.status === "rejected"
                        ? "destructive"
                        : "secondary"
                  }
                  className="capitalize"
                >
                  {req.status}
                </Badge>
              </div>
              {req.rejectionReason ? (
                <p className="text-xs text-destructive">Reason: {req.rejectionReason}</p>
              ) : null}
              {req.status === "pending" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => cancel.mutate({ data: { requestId: req.id } })}
                  disabled={cancel.isPending}
                >
                  Cancel request
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </AuthLayout>
  );
}
