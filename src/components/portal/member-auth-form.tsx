import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2, Mail, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { loginFn, requestEmailOtpFn, verifyEmailOtpFn } from "@/server/functions/auth";

interface MemberAuthFormProps {
  returnTo?: string;
  phoneOtpEnabled?: boolean;
  onAuthenticated: (redirectTo: string) => void;
}

export function MemberAuthForm({
  returnTo,
  phoneOtpEnabled = false,
  onAuthenticated,
}: MemberAuthFormProps) {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [otpCode, setOtpCode] = React.useState("");
  const [otpSent, setOtpSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await loginFn({ data: { email, password, returnTo } });
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      onAuthenticated(res.redirectTo);
    } catch (err) {
      setError(getLocalizedErrorMessage(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await requestEmailOtpFn({ data: { email, returnTo } });
      setOtpSent(true);
      setNotice(t("portal.auth.otpSent"));
    } catch (err) {
      setError(getLocalizedErrorMessage(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await verifyEmailOtpFn({ data: { email, token: otpCode, returnTo } });
      await queryClient.invalidateQueries({ queryKey: ["session"] });
      onAuthenticated(res.redirectTo);
    } catch (err) {
      setError(getLocalizedErrorMessage(err, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="password" className="w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="password" className="gap-1.5 text-xs">
            <KeyRound className="size-3.5" aria-hidden="true" />
            {t("portal.auth.tabPassword")}
          </TabsTrigger>
          <TabsTrigger value="email-otp" className="gap-1.5 text-xs">
            <Mail className="size-3.5" aria-hidden="true" />
            {t("portal.auth.tabEmailOtp")}
          </TabsTrigger>
          <TabsTrigger value="phone-otp" className="gap-1.5 text-xs">
            <Smartphone className="size-3.5" aria-hidden="true" />
            {t("portal.auth.tabPhoneOtp")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="password" className="pt-3">
          <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="portal-email">{t("portal.auth.email")}</Label>
              <Input
                id="portal-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-password">{t("portal.auth.password")}</Label>
              <Input
                id="portal-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11"
              />
            </div>
            <Button type="submit" disabled={busy} className="h-11 w-full">
              {busy ? <Loader2 className="me-2 size-4 animate-spin" /> : null}
              {t("portal.auth.signIn")}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="email-otp" className="pt-3">
          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="otp-email">{t("portal.auth.email")}</Label>
                <Input
                  id="otp-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11"
                />
              </div>
              <Button type="submit" disabled={busy} className="h-11 w-full">
                {busy ? <Loader2 className="me-2 size-4 animate-spin" /> : null}
                {t("portal.auth.sendOtp")}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="otp-code">{t("portal.auth.otpCode")}</Label>
                <Input
                  id="otp-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  className="h-11 text-center text-lg tracking-widest"
                />
              </div>
              <Button type="submit" disabled={busy} className="h-11 w-full">
                {busy ? <Loader2 className="me-2 size-4 animate-spin" /> : null}
                {t("portal.auth.verifyOtp")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full"
                onClick={() => {
                  setOtpSent(false);
                  setOtpCode("");
                }}
              >
                {t("portal.auth.resendOtp")}
              </Button>
            </form>
          )}
        </TabsContent>

        <TabsContent value="phone-otp" className="pt-3">
          <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
            {phoneOtpEnabled
              ? "Enter your registered phone number to receive a code."
              : t("portal.auth.phoneUnavailable")}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
