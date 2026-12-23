import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  geoCitiesQueryOptions,
  geoCountriesQueryOptions,
  geoGovernoratesQueryOptions,
  memberTagsQueryOptions,
  membershipSettingsQueryOptions,
} from "@/features/members/queries";
import { MemberQrCardDialog } from "@/features/members/components/member-qr-card";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { membershipKeys } from "@/lib/query-keys";
import {
  checkMemberDuplicatesFn,
  wizardRegisterMemberFn,
} from "@/server/functions/member-admin";
import type { DuplicateEvaluation } from "@/server/members/duplicates";

export interface BranchOption {
  id: string;
  name: string;
}

function calcAge(dob: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age >= 0 ? age : null;
}

export function MemberRegistrationWizard({ branches }: { branches: BranchOption[] }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { t, locale } = useI18n();

  const settingsQuery = useQuery(membershipSettingsQueryOptions);
  const countriesQuery = useQuery(geoCountriesQueryOptions);
  const tagsQuery = useQuery(memberTagsQueryOptions());

  const settings = settingsQuery.data;
  const countries = countriesQuery.data ?? [];
  const tags = tagsQuery.data ?? [];

  const [step, setStep] = React.useState(1);
  const [submitting, setSubmitting] = React.useState(false);
  const [dupResult, setDupResult] = React.useState<DuplicateEvaluation | null>(null);
  const [confirmOverride, setConfirmOverride] = React.useState(false);
  const [overrideReason, setOverrideReason] = React.useState("");
  const [issuedQr, setIssuedQr] = React.useState<{
    memberId: string;
    memberNumber: string;
    memberName: string;
    rawToken: string;
  } | null>(null);

  // Step 1: Personal
  const [registrationBranchId, setRegistrationBranchId] = React.useState(branches[0]?.id ?? "");
  const [preferredBranchId, setPreferredBranchId] = React.useState(branches[0]?.id ?? "");
  const [firstName, setFirstName] = React.useState("");
  const [middleName, setMiddleName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [dateOfBirth, setDateOfBirth] = React.useState("");
  const [gender, setGender] = React.useState<string>("");
  const [nationalityCountryId, setNationalityCountryId] = React.useState("");
  const [nationalId, setNationalId] = React.useState("");
  const [avatarUpload, setAvatarUpload] = React.useState<{
    fileName: string;
    mimeType: string;
    base64Data: string;
  } | null>(null);

  // Step 2: Contacts
  const [primaryPhone, setPrimaryPhone] = React.useState("");
  const [alternativePhone, setAlternativePhone] = React.useState("");
  const [whatsappPhone, setWhatsappPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [preferredContactMethod, setPreferredContactMethod] = React.useState<
    "phone" | "email" | "whatsapp"
  >("phone");

  // Step 3: Address, Emergency & Guardian
  const [countryId, setCountryId] = React.useState("");
  const [governorateId, setGovernorateId] = React.useState("");
  const [cityId, setCityId] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const [street, setStreet] = React.useState("");
  const [buildingNumber, setBuildingNumber] = React.useState("");
  const [apartmentNumber, setApartmentNumber] = React.useState("");
  const [postalCode, setPostalCode] = React.useState("");

  const [ecName, setEcName] = React.useState("");
  const [ecRelationship, setEcRelationship] = React.useState("family");
  const [ecPhone, setEcPhone] = React.useState("");

  const [gName, setGName] = React.useState("");
  const [gPhone, setGPhone] = React.useState("");
  const [gEmail, setGEmail] = React.useState("");
  const [gRelationship, setGRelationship] = React.useState("parent");
  const [gConsent, setGConsent] = React.useState(false);

  // Step 4: Consents & Tags
  const [privacyAccepted, setPrivacyAccepted] = React.useState(true);
  const [agreementAccepted, setAgreementAccepted] = React.useState(true);
  const [termsAccepted, setTermsAccepted] = React.useState(false);
  const [marketingAccepted, setMarketingAccepted] = React.useState(false);
  const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
  const [notes, setNotes] = React.useState("");
  const [issueQrCredential, setIssueQrCredential] = React.useState(true);

  const govsQuery = useQuery(geoGovernoratesQueryOptions(countryId || undefined));
  const citiesQuery = useQuery(geoCitiesQueryOptions(governorateId || undefined));

  const age = calcAge(dateOfBirth);
  const minorThreshold = settings?.minorAgeThreshold ?? 18;
  const isMinor = age !== null && age < minorThreshold;
  const guardianRequired = Boolean(settings?.guardianRequiredForMinors && isMinor);

  React.useEffect(() => {
    if (!registrationBranchId && branches[0]?.id) {
      setRegistrationBranchId(branches[0].id);
      setPreferredBranchId(branches[0].id);
    }
  }, [branches, registrationBranchId]);

  const handleAvatarChange = async (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Only JPG, PNG, or WebP images are allowed.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Profile photo must be 5 MB or smaller.");
      return;
    }
    const base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read image."));
      reader.readAsDataURL(file);
    });
    setAvatarUpload({ fileName: file.name, mimeType: file.type, base64Data });
  };

  const validateStep = (s: number): string | null => {
    if (s === 1) {
      if (!registrationBranchId) return "Please select a registration branch.";
      if (!firstName.trim()) return "First name is required.";
      if (!lastName.trim()) return "Last name is required.";
      if (settings?.requireDateOfBirth && !dateOfBirth)
        return "Date of birth is required by organization policy.";
      if (dateOfBirth && dateOfBirth > new Date().toISOString().slice(0, 10))
        return "Date of birth cannot be in the future.";
      if (settings?.requireNationalId && !nationalId.trim())
        return "National ID is required by organization policy.";
      if (settings?.requireProfilePhoto && !avatarUpload)
        return "Profile photo is required by organization policy.";
    }
    if (s === 2) {
      if (primaryPhone.trim().length < 6) return "Valid primary phone is required.";
      if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
        return "Invalid email address.";
    }
    if (s === 3) {
      if (guardianRequired && (!gName.trim() || gPhone.trim().length < 6)) {
        return `Guardian name and phone are required for members under age ${minorThreshold}.`;
      }
    }
    if (s === 4) {
      if (settings?.privacyConsentRequired && !privacyAccepted)
        return "Privacy consent is required.";
      if (settings?.memberAgreementRequired && !agreementAccepted)
        return "Member agreement acceptance is required.";
    }
    return null;
  };

  const goNext = async () => {
    const err = validateStep(step);
    if (err) {
      toast.error(err);
      return;
    }
    if (step === 4) {
      try {
        const res = await checkMemberDuplicatesFn({
          data: {
            firstName,
            lastName,
            dateOfBirth: dateOfBirth || null,
            primaryPhone,
            email: email || null,
            nationalId: nationalId || null,
          },
        });
        setDupResult(res);
      } catch {
        // Non-blocking preview check; server re-validates on create
      }
    }
    setStep((prev) => Math.min(5, prev + 1));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const selectedGov = govsQuery.data?.find((g) => g.id === governorateId);
      const selectedCity = citiesQuery.data?.find((c) => c.id === cityId);

      const res = await wizardRegisterMemberFn({
        data: {
          registrationBranchId,
          preferredBranchId: preferredBranchId || registrationBranchId,
          firstName: firstName.trim(),
          middleName: middleName.trim() || null,
          lastName: lastName.trim(),
          dateOfBirth: dateOfBirth || null,
          gender: (gender || null) as "male" | "female" | "other" | "prefer_not_to_say" | null,
          nationalityCountryId: nationalityCountryId || null,
          nationalId: nationalId.trim() || null,
          primaryPhone: primaryPhone.trim(),
          alternativePhone: alternativePhone.trim() || null,
          whatsappPhone: whatsappPhone.trim() || null,
          email: email.trim() || null,
          preferredContactMethod,
          address:
            countryId || street.trim() || cityId
              ? {
                  countryId: countryId || null,
                  governorateId: governorateId || null,
                  cityId: cityId || null,
                  governorateText: selectedGov?.nameEn ?? null,
                  cityText: selectedCity?.nameEn ?? null,
                  district: district.trim() || null,
                  street: street.trim() || null,
                  buildingNumber: buildingNumber.trim() || null,
                  apartmentNumber: apartmentNumber.trim() || null,
                  postalCode: postalCode.trim() || null,
                  addressType: "home",
                }
              : null,
          emergencyContact:
            ecName.trim() && ecPhone.trim()
              ? {
                  contactName: ecName.trim(),
                  relationship: ecRelationship.trim() || "other",
                  primaryPhone: ecPhone.trim(),
                }
              : null,
          guardian:
            gName.trim() && gPhone.trim()
              ? {
                  fullName: gName.trim(),
                  phone: gPhone.trim(),
                  email: gEmail.trim() || null,
                  relationshipType: gRelationship,
                  consentGranted: gConsent,
                }
              : null,
          consents: {
            privacyAccepted,
            memberAgreementAccepted: agreementAccepted,
            termsAccepted,
            marketingAccepted,
            consentVersion: "1.0",
          },
          tagIds: selectedTags,
          notes: notes.trim() || null,
          issueQrCredential,
          confirmDuplicateOverride: confirmOverride,
          duplicateOverrideReason: overrideReason.trim() || null,
          avatarUpload,
        },
      });

      if (!res.created) {
        setDupResult(res.duplicateResult);
        toast.warning("Duplicate check requires review before creating this member.");
        return;
      }

      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
      toast.success(`Member ${res.memberNumber} registered successfully`);

      if (res.issuedQrToken && res.memberId && res.memberNumber) {
        setIssuedQr({
          memberId: res.memberId,
          memberNumber: res.memberNumber,
          memberName: `${firstName} ${lastName}`.trim(),
          rawToken: res.issuedQrToken,
        });
      } else if (res.memberId) {
        void navigate({ to: "/members/$memberId", params: { memberId: res.memberId } });
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const steps = [
    { num: 1, label: t("members.wizard.step1", "Personal Info") },
    { num: 2, label: t("members.wizard.step2", "Contacts") },
    { num: 3, label: t("members.wizard.step3", "Address & Emergency") },
    { num: 4, label: t("members.wizard.step4", "Documents & Consents") },
    { num: 5, label: t("members.wizard.step5", "Review & Create") },
  ];

  const regBranchName = branches.find((b) => b.id === registrationBranchId)?.name ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {steps.map((s) => (
          <button
            key={s.num}
            type="button"
            onClick={() => (s.num < step ? setStep(s.num) : undefined)}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              s.num === step
                ? "border-primary bg-primary text-primary-foreground"
                : s.num < step
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border text-muted-foreground"
            }`}
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-background/20">
              {s.num < step ? <Check className="size-3" /> : s.num}
            </span>
            {s.label}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{steps[step - 1]?.label}</CardTitle>
          <CardDescription>
            Registering a member creates their profile independently — no subscription or payment is automatically generated.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {step === 1 ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Registration Branch *</Label>
                <Select value={registrationBranchId} onValueChange={setRegistrationBranchId}>
                  <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Preferred Branch</Label>
                <Select value={preferredBranchId} onValueChange={setPreferredBranchId}>
                  <SelectTrigger><SelectValue placeholder="Same as registration" /></SelectTrigger>
                  <SelectContent>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Nationality</Label>
                <Select value={nationalityCountryId} onValueChange={setNationalityCountryId}>
                  <SelectTrigger><SelectValue placeholder="Select country" /></SelectTrigger>
                  <SelectContent>
                    {countries.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {locale === "ar" ? c.nameAr : c.nameEn}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>First Name *</Label>
                <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Middle Name</Label>
                <Input value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Last Name *</Label>
                <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Date of Birth {settings?.requireDateOfBirth ? "*" : ""}</Label>
                <Input type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} />
                {isMinor ? (
                  <p className="text-xs text-amber-600">Minor detected (age {age}). Guardian details appear in Step 3.</p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label>Gender</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                    <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>National ID {settings?.requireNationalId ? "*" : ""}</Label>
                <Input value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label>Profile Photo {settings?.requireProfilePhoto ? "*" : "(optional)"}</Label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                    <Upload className="size-4" aria-hidden="true" />
                    {avatarUpload ? avatarUpload.fileName : "Choose image (JPG/PNG/WebP)"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAvatarChange(f);
                      }}
                    />
                  </label>
                  {avatarUpload ? (
                    <Button variant="ghost" size="sm" onClick={() => setAvatarUpload(null)}>
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {step === 2 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Primary Phone *</Label>
                <Input placeholder="+2010..." value={primaryPhone} onChange={(e) => setPrimaryPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Secondary Phone</Label>
                <Input value={alternativePhone} onChange={(e) => setAlternativePhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>WhatsApp</Label>
                <Input value={whatsappPhone} onChange={(e) => setWhatsappPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Email</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Preferred Contact Method</Label>
                <Select
                  value={preferredContactMethod}
                  onValueChange={(v) => setPreferredContactMethod(v as typeof preferredContactMethod)}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="phone">Phone</SelectItem>
                    <SelectItem value="whatsapp">WhatsApp</SelectItem>
                    <SelectItem value="email">Email</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="space-y-6">
              <div>
                <h3 className="mb-3 text-sm font-semibold">Primary Address</h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Country</Label>
                    <Select
                      value={countryId}
                      onValueChange={(v) => {
                        setCountryId(v);
                        setGovernorateId("");
                        setCityId("");
                      }}
                    >
                      <SelectTrigger><SelectValue placeholder="Select country" /></SelectTrigger>
                      <SelectContent>
                        {countries.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {locale === "ar" ? c.nameAr : c.nameEn}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Governorate / Region</Label>
                    <Select
                      value={governorateId}
                      onValueChange={(v) => {
                        setGovernorateId(v);
                        setCityId("");
                      }}
                      disabled={!countryId}
                    >
                      <SelectTrigger><SelectValue placeholder="Select region" /></SelectTrigger>
                      <SelectContent>
                        {(govsQuery.data ?? []).map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {locale === "ar" ? g.nameAr : g.nameEn}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>City</Label>
                    <Select value={cityId} onValueChange={setCityId} disabled={!governorateId}>
                      <SelectTrigger><SelectValue placeholder="Select city" /></SelectTrigger>
                      <SelectContent>
                        {(citiesQuery.data ?? []).map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {locale === "ar" ? c.nameAr : c.nameEn}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>District</Label>
                    <Input value={district} onChange={(e) => setDistrict(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Street</Label>
                    <Input value={street} onChange={(e) => setStreet(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Building #</Label>
                    <Input value={buildingNumber} onChange={(e) => setBuildingNumber(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Apartment #</Label>
                    <Input value={apartmentNumber} onChange={(e) => setApartmentNumber(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Postal Code</Label>
                    <Input value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
                  </div>
                </div>
              </div>

              <div className="border-t pt-4">
                <h3 className="mb-3 text-sm font-semibold">Emergency Contact</h3>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Contact Name</Label>
                    <Input value={ecName} onChange={(e) => setEcName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Relationship</Label>
                    <Input value={ecRelationship} onChange={(e) => setEcRelationship(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Phone</Label>
                    <Input value={ecPhone} onChange={(e) => setEcPhone(e.target.value)} />
                  </div>
                </div>
              </div>

              <div className="border-t pt-4">
                <h3 className="mb-3 text-sm font-semibold">
                  Guardian Information {guardianRequired ? "(Required for Minor)" : "(Optional)"}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Guardian Full Name {guardianRequired ? "*" : ""}</Label>
                    <Input value={gName} onChange={(e) => setGName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Guardian Phone {guardianRequired ? "*" : ""}</Label>
                    <Input value={gPhone} onChange={(e) => setGPhone(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Guardian Email</Label>
                    <Input type="email" value={gEmail} onChange={(e) => setGEmail(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Relationship</Label>
                    <Select value={gRelationship} onValueChange={setGRelationship}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="parent">Parent</SelectItem>
                        <SelectItem value="legal_guardian">Legal Guardian</SelectItem>
                        <SelectItem value="sibling">Sibling</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Checkbox checked={gConsent} onCheckedChange={(v) => setGConsent(v === true)} id="g-consent" />
                    <Label htmlFor="g-consent">Guardian consent granted for registration</Label>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {step === 4 ? (
            <div className="space-y-5">
              <div className="space-y-3 rounded-lg border p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  Consents & Agreements
                </h3>
                <div className="flex items-center gap-2">
                  <Checkbox id="c-privacy" checked={privacyAccepted} onCheckedChange={(v) => setPrivacyAccepted(v === true)} />
                  <Label htmlFor="c-privacy">Privacy policy accepted {settings?.privacyConsentRequired ? "*" : ""}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="c-agreement" checked={agreementAccepted} onCheckedChange={(v) => setAgreementAccepted(v === true)} />
                  <Label htmlFor="c-agreement">Member agreement accepted {settings?.memberAgreementRequired ? "*" : ""}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="c-terms" checked={termsAccepted} onCheckedChange={(v) => setTermsAccepted(v === true)} />
                  <Label htmlFor="c-terms">Terms & conditions accepted</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="c-marketing" checked={marketingAccepted} onCheckedChange={(v) => setMarketingAccepted(v === true)} />
                  <Label htmlFor="c-marketing">Marketing communications consent (optional)</Label>
                </div>
              </div>

              {tags.length > 0 ? (
                <div className="space-y-2">
                  <Label>Tags</Label>
                  <div className="flex flex-wrap gap-2">
                    {tags.map((tag) => {
                      const active = selectedTags.includes(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() =>
                            setSelectedTags((prev) =>
                              active ? prev.filter((id) => id !== tag.id) : [...prev, tag.id],
                            )
                          }
                        >
                          <Badge
                            variant={active ? "default" : "outline"}
                            style={active ? { backgroundColor: tag.color, borderColor: tag.color } : undefined}
                          >
                            {locale === "ar" ? tag.nameAr : tag.nameEn}
                          </Badge>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label>Internal Notes</Label>
                <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">Issue QR access credential</p>
                  <p className="text-xs text-muted-foreground">Generates an opaque zero-PII QR token displayed once after creation.</p>
                </div>
                <Switch checked={issueQrCredential} onCheckedChange={setIssueQrCredential} />
              </div>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="space-y-4">
              {dupResult && dupResult.matches.length > 0 ? (
                <Alert variant={dupResult.hasBlockingMatch ? "destructive" : "warning"}>
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  <AlertTitle>
                    {dupResult.hasBlockingMatch
                      ? "Exact duplicate detected"
                      : "Possible duplicate member(s) found"}
                  </AlertTitle>
                  <AlertDescription className="space-y-2">
                    <ul className="list-disc ps-5 text-xs">
                      {dupResult.matches.map((m) => (
                        <li key={m.memberId}>
                          <strong>{m.fullName}</strong> ({m.memberNumber}) — {m.matchedFields.join(", ")}
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center gap-2 pt-1">
                      <Checkbox
                        id="dup-override"
                        checked={confirmOverride}
                        onCheckedChange={(v) => setConfirmOverride(v === true)}
                      />
                      <Label htmlFor="dup-override" className="text-xs">
                        I have verified this is a distinct person and wish to proceed
                      </Label>
                    </div>
                    {confirmOverride && dupResult.hasBlockingMatch ? (
                      <Input
                        placeholder="Override reason (required, min 5 chars)"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                      />
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert>
                  <Check className="size-4" aria-hidden="true" />
                  <AlertTitle>No duplicate matches found</AlertTitle>
                  <AlertDescription>Ready to register this member profile.</AlertDescription>
                </Alert>
              )}

              <dl className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Full Name</dt>
                  <dd className="font-medium">{`${firstName} ${middleName} ${lastName}`.replace(/\s+/g, " ").trim()}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Primary Phone</dt>
                  <dd className="font-medium">{primaryPhone || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Email</dt>
                  <dd className="font-medium">{email || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Registration Branch</dt>
                  <dd className="font-medium">{regBranchName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Consents</dt>
                  <dd className="font-medium">
                    {[
                      privacyAccepted ? "Privacy" : null,
                      agreementAccepted ? "Agreement" : null,
                      termsAccepted ? "Terms" : null,
                      marketingAccepted ? "Marketing" : null,
                    ]
                      .filter(Boolean)
                      .join(", ") || "None"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">QR Credential</dt>
                  <dd className="font-medium">{issueQrCredential ? "Issue on create" : "Skip"}</dd>
                </div>
              </dl>
            </div>
          ) : null}

          <div className="flex items-center justify-between border-t pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={step === 1 || submitting}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
            >
              <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
              {t("common.previous", "Previous")}
            </Button>

            {step < 5 ? (
              <Button type="button" onClick={() => void goNext()}>
                {t("common.next", "Next")}
                <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                disabled={
                  submitting ||
                  (Boolean(dupResult?.matches.length) && !confirmOverride)
                }
                onClick={() => void handleSubmit()}
              >
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                {submitting ? "Creating…" : "Create Member"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {issuedQr ? (
        <MemberQrCardDialog
          open={Boolean(issuedQr)}
          onOpenChange={(open) => {
            if (!open) {
              const id = issuedQr.memberId;
              setIssuedQr(null);
              void navigate({ to: "/members/$memberId", params: { memberId: id } });
            }
          }}
          memberName={issuedQr.memberName}
          memberNumber={issuedQr.memberNumber}
          branchName={regBranchName}
          rawToken={issuedQr.rawToken}
        />
      ) : null}
    </div>
  );
}
