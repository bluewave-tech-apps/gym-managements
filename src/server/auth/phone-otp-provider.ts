import { AppError } from "@/lib/errors";
import { getServerEnv } from "@/server/env";

/**
 * Env-gated SMS / Phone OTP provider adapter.
 * Ready to plug in Twilio, Vonage, or WhatsApp Cloud API when `ENABLE_PHONE_OTP=true`.
 */
export interface PhoneOtpProvider {
  readonly name: string;
  isEnabled(): boolean;
  sendOtp(phoneE164: string): Promise<{ sent: boolean }>;
  verifyOtp(phoneE164: string, code: string): Promise<{ valid: boolean; externalUserId?: string }>;
}

const disabledProvider: PhoneOtpProvider = {
  name: "disabled",
  isEnabled: () => false,
  async sendOtp() {
    throw AppError.validation(
      "Phone OTP login is not enabled for this gym yet. Please use email OTP or password sign-in.",
    );
  },
  async verifyOtp() {
    throw AppError.validation(
      "Phone OTP login is not enabled for this gym yet. Please use email OTP or password sign-in.",
    );
  },
};

export function isPhoneOtpEnabled(): boolean {
  try {
    const env = getServerEnv();
    return Boolean(env.ENABLE_PHONE_OTP && env.SMS_PROVIDER?.trim());
  } catch {
    return false;
  }
}

export function getPhoneOtpProvider(): PhoneOtpProvider {
  if (!isPhoneOtpEnabled()) return disabledProvider;
  // Concrete providers (Twilio / WhatsApp Cloud API) can be wired here via `env.SMS_PROVIDER`.
  return disabledProvider;
}
