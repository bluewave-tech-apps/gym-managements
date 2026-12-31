import crypto from "node:crypto";

export interface PasswordPolicy {
  minLength: number;
  requireComplexity: boolean;
}

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 10,
  requireComplexity: true,
};

export const TEMP_PASSWORD_TTL_HOURS = 24;

const LOWER = "abcdefghijkmnopqrstuvwxyz"; // omits ambiguous l
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // omits ambiguous I, O
const DIGITS = "23456789"; // omits ambiguous 0, 1
const SYMBOLS = "!@#$%^&*-_=+?";
const ALL_CHARS = LOWER + UPPER + DIGITS + SYMBOLS;

function pickRandomChar(alphabet: string): string {
  return alphabet[crypto.randomInt(0, alphabet.length)]!;
}

/**
 * Generate a cryptographically secure one-time temporary password compliant
 * with the organization's password policy. Never log or persist the result.
 */
export function generateTemporaryPassword(policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY): string {
  const length = Math.max(policy.minLength, 14);
  const chars: string[] = [
    pickRandomChar(LOWER),
    pickRandomChar(UPPER),
    pickRandomChar(DIGITS),
    pickRandomChar(SYMBOLS),
  ];

  while (chars.length < length) {
    chars.push(pickRandomChar(ALL_CHARS));
  }

  // Fisher-Yates shuffle using CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join("");
}

export interface PasswordValidationResult {
  valid: boolean;
  errors: string[];
}

export function validatePasswordAgainstPolicy(
  password: string,
  policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY,
): PasswordValidationResult {
  const errors: string[] = [];
  const minLength = Math.max(8, policy.minLength);

  if (password.length < minLength) {
    errors.push(`Password must be at least ${minLength} characters long.`);
  }
  if (password.length > 128) {
    errors.push("Password must be at most 128 characters long.");
  }
  if (policy.requireComplexity) {
    if (!/[a-z]/.test(password)) {
      errors.push("Password must include at least one lowercase letter.");
    }
    if (!/[A-Z]/.test(password)) {
      errors.push("Password must include at least one uppercase letter.");
    }
    if (!/[0-9]/.test(password)) {
      errors.push("Password must include at least one number.");
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
      errors.push("Password must include at least one special character.");
    }
  }

  return { valid: errors.length === 0, errors };
}
