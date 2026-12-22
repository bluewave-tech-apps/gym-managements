import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { mfaFactorsQueryOptions } from "@/features/auth/queries";
import { totpCodeSchema } from "@/features/auth/schemas";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getErrorMessage } from "@/lib/errors";
import { enrollMfaTotpFn, unenrollMfaFn, verifyMfaTotpFn } from "@/server/functions/auth";

export const Route = createFileRoute("/_app/account/mfa/setup")({
  head: () => ({
    meta: [{ title: `MFA Security · ${APP_NAME}` }],
  }),
  component: MfaSetupPage,
});

function MfaSetupPage() {
  const queryClient = useQueryClient();
  const factorsQuery = useQuery(mfaFactorsQueryOptions);
  const [enrollment, setEnrollment] = React.useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [code, setCode] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const enroll = useMutation({
    mutationFn: () => enrollMfaTotpFn(),
    onSuccess: (res) => {
      setEnrollment({ factorId: res.factorId, qrCode: res.qrCode, secret: res.secret });
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const verify = useMutation({
    mutationFn: verifyMfaTotpFn,
    onSuccess: async () => {
      toast.success("MFA enabled successfully");
      setEnrollment(null);
      setCode("");
      await queryClient.invalidateQueries({ queryKey: ["mfa-factors"] });
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: (err) => setErrorMsg(getErrorMessage(err)),
  });

  const unenroll = useMutation({
    mutationFn: unenrollMfaFn,
    onSuccess: async () => {
      toast.success("MFA factor removed");
      await queryClient.invalidateQueries({ queryKey: ["mfa-factors"] });
      await queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment) return;
    setErrorMsg(null);
    const parsed = totpCodeSchema.safeParse({ factorId: enrollment.factorId, code });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? "Enter the 6-digit code.");
      return;
    }
    verify.mutate({ data: parsed.data });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Multi-factor authentication"
        description="Protect your account with a TOTP authenticator app."
      />

      <Card className="max-w-xl">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5" aria-hidden="true" />
              Authenticator app (TOTP)
            </CardTitle>
            {factorsQuery.data ? (
              <Badge variant={factorsQuery.data.aal === "aal2" ? "default" : "secondary"}>
                {factorsQuery.data.aal.toUpperCase()}
              </Badge>
            ) : null}
          </div>
          <CardDescription>
            Recommended for all staff and required for organization administrators when enabled by policy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {factorsQuery.isPending ? (
            <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : factorsQuery.data && factorsQuery.data.factors.length > 0 ? (
            <ul className="space-y-2">
              {factorsQuery.data.factors.map((f) => (
                <li
                  key={f.id}
                  className="flex items-center justify-between rounded-md border p-3 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                    <span>{f.friendlyName ?? "Authenticator"}</span>
                    <Badge variant="outline" className="capitalize">
                      {f.status}
                    </Badge>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove MFA factor"
                    onClick={() => unenroll.mutate({ data: { factorId: f.id } })}
                    disabled={unenroll.isPending}
                  >
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}

          {enrollment ? (
            <form onSubmit={handleVerify} className="space-y-4 rounded-md border p-4">
              <p className="text-sm font-medium">1. Scan this QR code in your authenticator app:</p>
              <div className="flex justify-center rounded-md bg-white p-4">
                <img
                  src={enrollment.qrCode}
                  alt="TOTP QR code"
                  className="size-44"
                />
              </div>
              <p className="break-all rounded bg-muted p-2 font-mono text-xs">
                Manual key: {enrollment.secret}
              </p>
              <div className="space-y-1.5">
                <Label htmlFor="mfa-setup-code">2. Enter the 6-digit code to confirm</Label>
                <Input
                  id="mfa-setup-code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={verify.isPending}>
                  {verify.isPending ? "Verifying…" : "Confirm & enable"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setEnrollment(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button onClick={() => enroll.mutate()} disabled={enroll.isPending}>
              {enroll.isPending ? "Starting enrollment…" : "Add authenticator app"}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
