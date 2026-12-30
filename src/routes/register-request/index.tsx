import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { AuthLayout } from "@/features/auth/components/auth-layout";
import { submitRegistrationRequestSchema } from "@/features/auth/schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { submitRegistrationRequestFn } from "@/server/functions/auth";

export const Route = createFileRoute("/register-request/")({
  head: () => ({
    meta: [{ title: `Request staff access · ${APP_NAME}` }],
  }),
  component: RegisterRequestPage,
});

function RegisterRequestPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("auth.registerReq.pageTitle");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [organizationSlug, setOrganizationSlug] = React.useState("");
  const [requestedJobTitle, setRequestedJobTitle] = React.useState("");
  const [requestedBranchCode, setRequestedBranchCode] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: submitRegistrationRequestFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["my-registration-requests"] });
      await navigate({ to: "/register-request/status" });
    },
    onError: (err) => setErrorMsg(getLocalizedErrorMessage(err, locale)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = submitRegistrationRequestSchema.safeParse({
      organizationSlug,
      requestedJobTitle,
      requestedBranchCode: requestedBranchCode || undefined,
      notes: notes || undefined,
    });
    if (!parsed.success) {
      setErrorMsg(
        translateValidationError(parsed.error, locale) || t("auth.registerReq.reviewFields"),
      );
      return;
    }
    mutation.mutate({ data: parsed.data });
  };

  return (
    <AuthLayout
      title={t("auth.registerReq.title")}
      description={t("auth.registerReq.description")}
      footer={
        <div className="flex flex-col gap-2">
          <Link to="/register-request/status" className="underline underline-offset-4 hover:text-foreground">
            {t("auth.registerReq.checkStatus")}
          </Link>
          <Link to="/login" className="underline underline-offset-4 hover:text-foreground">
            {t("auth.forgot.backToLogin")}
          </Link>
        </div>
      }
    >
      <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{t("auth.registerReq.infoNotice")}</span>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="req-org-slug">{t("auth.registerReq.orgSlug")}</Label>
          <Input
            id="req-org-slug"
            dir="ltr"
            placeholder="peak-fitness"
            value={organizationSlug}
            onChange={(e) => setOrganizationSlug(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="req-job-title">{t("auth.registerReq.jobTitle")}</Label>
          <Input
            id="req-job-title"
            placeholder={t("auth.registerReq.jobTitlePlaceholder")}
            value={requestedJobTitle}
            onChange={(e) => setRequestedJobTitle(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="req-branch-code">{t("auth.registerReq.branchCode")}</Label>
          <Input
            id="req-branch-code"
            dir="ltr"
            placeholder={t("auth.registerReq.branchCodePlaceholder")}
            value={requestedBranchCode}
            onChange={(e) => setRequestedBranchCode(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="req-notes">{t("auth.registerReq.notes")}</Label>
          <Input
            id="req-notes"
            placeholder={t("auth.registerReq.notesPlaceholder")}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full" disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              {t("auth.registerReq.submitting")}
            </>
          ) : (
            t("auth.registerReq.submit")
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
