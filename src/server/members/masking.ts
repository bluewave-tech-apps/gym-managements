export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return "****";
  return `${"*".repeat(Math.max(3, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const parts = email.trim().split("@");
  if (parts.length !== 2) return "***";
  const local = parts[0] ?? "";
  const domain = parts[1] ?? "";
  const prefix = local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

export function maskNationalId(
  nationalId: string | null | undefined,
): string | null {
  if (!nationalId) return null;
  const trimmed = nationalId.trim();
  if (trimmed.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function formatMemberAge(
  dob: Date | string | null | undefined,
  referenceDate: Date = new Date(),
): number | null {
  if (!dob) return null;
  const d = typeof dob === "string" ? new Date(`${dob}T00:00:00Z`) : dob;
  if (Number.isNaN(d.getTime())) return null;
  let age = referenceDate.getUTCFullYear() - d.getUTCFullYear();
  const monthDiff = referenceDate.getUTCMonth() - d.getUTCMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && referenceDate.getUTCDate() < d.getUTCDate())
  ) {
    age--;
  }
  return age >= 0 ? age : null;
}

export function isMinorMember(
  dob: Date | string | null | undefined,
  minorAgeThreshold = 18,
): boolean {
  const age = formatMemberAge(dob);
  return age !== null && age < minorAgeThreshold;
}
