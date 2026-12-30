import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Lock, Plus, Shield, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import {
  geoCitiesQueryOptions,
  geoCountriesQueryOptions,
  geoGovernoratesQueryOptions,
  memberAddressesQueryOptions,
  memberConsentsQueryOptions,
  memberContactsQueryOptions,
  memberDocumentsQueryOptions,
  memberDocumentTypesQueryOptions,
  memberEmergencyQueryOptions,
  memberGuardiansQueryOptions,
  memberMedicalQueryOptions,
  memberNotesQueryOptions,
  memberStatusHistoryQueryOptions,
  memberTagsQueryOptions,
} from "@/features/members/queries";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { formatStatusLabel } from "@/lib/i18n/index";
import { membershipKeys } from "@/lib/query-keys";
import {
  deleteMemberDocumentFn,
  getMemberDocumentSignedUrlFn,
  uploadMemberDocumentFn,
} from "@/server/functions/member-documents";
import { upsertMemberMedicalProfileFn } from "@/server/functions/member-medical";
import {
  assignMemberTagFn,
  deleteEmergencyContactFn,
  deleteMemberAddressFn,
  deleteMemberContactFn,
  deleteMemberNoteFn,
  linkMemberGuardianFn,
  recordMemberConsentFn,
  removeMemberTagFn,
  unlinkMemberGuardianFn,
  upsertEmergencyContactFn,
  upsertMemberAddressFn,
  upsertMemberContactFn,
  upsertMemberNoteFn,
} from "@/server/functions/member-relations";

export function MemberContactsPanel({ memberId, canManage }: { memberId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery(memberContactsQueryOptions(memberId));
  const [type, setType] = React.useState<"phone" | "email" | "whatsapp">("phone");
  const [value, setValue] = React.useState("");
  const [isPrimary, setIsPrimary] = React.useState(false);

  const save = useMutation({
    mutationFn: () =>
      upsertMemberContactFn({
        data: { memberId, contactType: type, contactValue: value, isPrimary, isVerified: false },
      }),
    onSuccess: async () => {
      setValue("");
      toast.success(t("members.panels.contactSaved"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.contacts(memberId) });
      await qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberContactFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success(t("members.panels.contactRemoved"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.contacts(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.contactsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          {(q.data ?? []).map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline">
                  {formatStatusLabel(c.contactType, locale, "members.contactMethod")}
                </Badge>
                <span className="font-mono" dir="ltr">
                  {c.contactValue}
                </span>
                {c.isPrimary ? <Badge>{t("members.panels.primary")}</Badge> : null}
              </div>
              {canManage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => del.mutate(c.id)}
                  aria-label={t("members.panels.deleteContactAria")}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {(q.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("members.panels.noContacts")}</p>
          ) : null}
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-end gap-2 border-t pt-3">
            <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="phone">{t("members.contactMethod.phone")}</SelectItem>
                <SelectItem value="whatsapp">{t("members.contactMethod.whatsapp")}</SelectItem>
                <SelectItem value="email">{t("members.contactMethod.email")}</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className="max-w-xs"
              dir="ltr"
              placeholder={t("members.panels.contactValuePlaceholder")}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <label className="flex items-center gap-1.5 text-xs">
              <Checkbox checked={isPrimary} onCheckedChange={(v) => setIsPrimary(v === true)} />{" "}
              {t("members.panels.primary")}
            </label>
            <Button size="sm" disabled={!value.trim() || save.isPending} onClick={() => save.mutate()}>
              <Plus className="size-4" /> {t("common.add")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberAddressesPanel({
  memberId,
  canView,
  canManage,
}: {
  memberId: string;
  canView: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery({ ...memberAddressesQueryOptions(memberId), enabled: canView });
  const countries = useQuery(geoCountriesQueryOptions);
  const [countryId, setCountryId] = React.useState("");
  const [govId, setGovId] = React.useState("");
  const [cityId, setCityId] = React.useState("");
  const [street, setStreet] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const govs = useQuery(geoGovernoratesQueryOptions(countryId || undefined));
  const cities = useQuery(geoCitiesQueryOptions(govId || undefined));

  const save = useMutation({
    mutationFn: () =>
      upsertMemberAddressFn({
        data: {
          memberId,
          countryId: countryId || null,
          governorateId: govId || null,
          cityId: cityId || null,
          governorateText: govs.data?.find((g) => g.id === govId)?.nameEn ?? null,
          cityText: cities.data?.find((c) => c.id === cityId)?.nameEn ?? null,
          street: street.trim() || null,
          district: district.trim() || null,
          addressType: "home",
          isPrimary: (q.data ?? []).length === 0,
        },
      }),
    onSuccess: async () => {
      setStreet("");
      setDistrict("");
      toast.success(t("members.panels.addressAdded"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.addresses(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberAddressFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success(t("members.panels.addressDeleted"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.addresses(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (!canView) {
    return (
      <Alert>
        <Lock className="size-4" />
        <AlertTitle>{t("members.panels.restrictedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.addressesRestricted")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.addressesTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((a) => (
          <div key={a.id} className="flex items-start justify-between rounded-md border p-3 text-sm">
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">
                  {formatStatusLabel(a.addressType, locale, "members.addressType")}
                </Badge>
                {a.isPrimary ? <Badge>{t("members.panels.primary")}</Badge> : null}
              </div>
              <p className="mt-1">
                {[
                  a.street,
                  a.district,
                  locale === "ar" ? a.cityNameAr : a.cityNameEn,
                  locale === "ar" ? a.governorateNameAr : a.governorateNameEn,
                  locale === "ar" ? a.countryNameAr : a.countryNameEn,
                ]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </p>
            </div>
            {canManage ? (
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => del.mutate(a.id)}
                aria-label={t("members.panels.deleteAddressAria")}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}
          </div>
        ))}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-3">
            <Select
              value={countryId}
              onValueChange={(v) => {
                setCountryId(v);
                setGovId("");
                setCityId("");
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("members.panels.countryPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {(countries.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.nameEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={govId}
              onValueChange={(v) => {
                setGovId(v);
                setCityId("");
              }}
              disabled={!countryId}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("members.panels.governoratePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {(govs.data ?? []).map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    {locale === "ar" ? g.nameAr : g.nameEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={cityId} onValueChange={setCityId} disabled={!govId}>
              <SelectTrigger>
                <SelectValue placeholder={t("members.panels.cityPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {(cities.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "ar" ? c.nameAr : c.nameEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              placeholder={t("members.panels.districtPlaceholder")}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
            <Input
              placeholder={t("members.panels.streetPlaceholder")}
              value={street}
              onChange={(e) => setStreet(e.target.value)}
            />
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
              <Plus className="size-4" /> {t("members.panels.addAddress")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberEmergencyPanel({
  memberId,
  canView,
  canManage,
}: {
  memberId: string;
  canView: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery({ ...memberEmergencyQueryOptions(memberId), enabled: canView });
  const [name, setName] = React.useState("");
  const [rel, setRel] = React.useState("family");
  const [phone, setPhone] = React.useState("");

  const save = useMutation({
    mutationFn: () =>
      upsertEmergencyContactFn({
        data: {
          memberId,
          contactName: name,
          relationship: rel,
          primaryPhone: phone,
          isPrimary: (q.data ?? []).length === 0,
        },
      }),
    onSuccess: async () => {
      setName("");
      setPhone("");
      toast.success(t("members.panels.emergencySaved"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.emergency(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteEmergencyContactFn({ data: { memberId, id } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: membershipKeys.members.emergency(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (!canView) {
    return (
      <Alert>
        <Lock className="size-4" />
        <AlertTitle>{t("members.panels.restrictedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.emergencyRestricted")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.emergencyTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((e) => (
          <div key={e.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">
                {e.contactName}{" "}
                <span className="text-muted-foreground">
                  ({formatStatusLabel(e.relationship, locale, "members.relationship")})
                </span>
              </p>
              <p className="font-mono text-xs" dir="ltr">
                {e.primaryPhone}
              </p>
            </div>
            {canManage ? (
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => del.mutate(e.id)}
                aria-label={t("members.panels.deleteEmergencyAria")}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}
          </div>
        ))}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <Input
              placeholder={t("members.panels.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Input
              placeholder={t("members.panels.relationshipPlaceholder")}
              value={rel}
              onChange={(e) => setRel(e.target.value)}
            />
            <Input
              dir="ltr"
              placeholder={t("members.panels.phonePlaceholder")}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!name.trim() || phone.trim().length < 6 || save.isPending}
              onClick={() => save.mutate()}
            >
              <Plus className="size-4" /> {t("common.add")}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberGuardiansPanel({ memberId, canManage }: { memberId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery(memberGuardiansQueryOptions(memberId));
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [relType, setRelType] = React.useState("parent");
  const [consent, setConsent] = React.useState(false);

  const link = useMutation({
    mutationFn: () =>
      linkMemberGuardianFn({
        data: {
          memberId,
          fullName,
          phone,
          relationshipType: relType,
          isPrimary: (q.data ?? []).length === 0,
          consentStatus: consent ? "granted" : "pending",
          consentDate: consent ? new Date().toISOString().slice(0, 10) : null,
        },
      }),
    onSuccess: async () => {
      setFullName("");
      setPhone("");
      setConsent(false);
      toast.success(t("members.panels.guardianLinked"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.guardians(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const unlink = useMutation({
    mutationFn: (id: string) => unlinkMemberGuardianFn({ data: { memberId, id } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: membershipKeys.members.guardians(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.guardiansTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((g) => (
          <div key={g.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">
                {g.fullName}{" "}
                <span className="text-muted-foreground">
                  ({formatStatusLabel(g.relationshipType, locale, "members.relationship")})
                </span>
              </p>
              <p className="font-mono text-xs" dir="ltr">
                {g.phone}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={g.consentStatus === "granted" ? "default" : "outline"}>
                {formatStatusLabel(g.consentStatus, locale, "members.consentStatus")}
              </Badge>
              {canManage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => unlink.mutate(g.id)}
                  aria-label={t("members.panels.deleteGuardianAria")}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          </div>
        ))}
        {(q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("members.panels.noGuardians")}</p>
        ) : null}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <Input
              placeholder={t("members.panels.fullNamePlaceholder")}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              dir="ltr"
              placeholder={t("members.panels.phonePlaceholder")}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <Input
              placeholder={t("members.panels.relationshipPlaceholder")}
              value={relType}
              onChange={(e) => setRelType(e.target.value)}
            />
            <div className="flex items-center gap-2">
              <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
              <span className="text-xs">{t("members.panels.consentLabel")}</span>
              <Button
                size="sm"
                disabled={!fullName.trim() || phone.trim().length < 6 || link.isPending}
                onClick={() => link.mutate()}
              >
                {t("members.panels.linkAction")}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberMedicalPanel({
  memberId,
  canView,
  canUpdate,
}: {
  memberId: string;
  canView: boolean;
  canUpdate: boolean;
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery(memberMedicalQueryOptions(memberId, canView));
  const [hasConditions, setHasConditions] = React.useState(false);
  const [medicalNotes, setMedicalNotes] = React.useState("");
  const [allergies, setAllergies] = React.useState("");
  const [restrictions, setRestrictions] = React.useState("");
  const [emergencyNotes, setEmergencyNotes] = React.useState("");

  React.useEffect(() => {
    if (q.data?.profile) {
      setHasConditions(q.data.profile.hasMedicalConditions);
      setMedicalNotes(q.data.profile.medicalNotes ?? "");
      setAllergies(q.data.profile.allergies ?? "");
      setRestrictions(q.data.profile.physicalRestrictions ?? "");
      setEmergencyNotes(q.data.profile.emergencyMedicalNotes ?? "");
    }
  }, [q.data]);

  const save = useMutation({
    mutationFn: () =>
      upsertMemberMedicalProfileFn({
        data: {
          memberId,
          hasMedicalConditions: hasConditions,
          medicalNotes: medicalNotes || null,
          allergies: allergies || null,
          physicalRestrictions: restrictions || null,
          emergencyMedicalNotes: emergencyNotes || null,
        },
      }),
    onSuccess: async () => {
      toast.success(t("members.panels.medicalUpdated"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.medical(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (!canView) {
    return (
      <Alert variant="destructive">
        <Shield className="size-4" />
        <AlertTitle>{t("members.panels.accessDeniedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.medicalDenied")}</AlertDescription>
      </Alert>
    );
  }
  if (q.data && !q.data.enabled) {
    return (
      <Alert>
        <AlertTitle>{t("members.panels.disabledTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.medicalDisabled")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="size-4 text-destructive" aria-hidden="true" />
          {t("members.panels.medicalTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Checkbox
            checked={hasConditions}
            disabled={!canUpdate}
            onCheckedChange={(v) => setHasConditions(v === true)}
            id="has-med"
          />
          <Label htmlFor="has-med">{t("members.panels.hasMedicalConditions")}</Label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t("members.panels.allergies")}</Label>
            <Textarea
              disabled={!canUpdate}
              rows={2}
              value={allergies}
              onChange={(e) => setAllergies(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("members.panels.physicalRestrictions")}</Label>
            <Textarea
              disabled={!canUpdate}
              rows={2}
              value={restrictions}
              onChange={(e) => setRestrictions(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("members.panels.medicalNotes")}</Label>
            <Textarea
              disabled={!canUpdate}
              rows={3}
              value={medicalNotes}
              onChange={(e) => setMedicalNotes(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("members.panels.emergencyMedicalNotes")}</Label>
            <Textarea
              disabled={!canUpdate}
              rows={3}
              value={emergencyNotes}
              onChange={(e) => setEmergencyNotes(e.target.value)}
            />
          </div>
        </div>
        {canUpdate ? (
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? t("common.saving") : t("members.panels.saveMedical")}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberDocumentsPanel({
  memberId,
  canView,
  canUpload,
}: {
  memberId: string;
  canView: boolean;
  canUpload: boolean;
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const docsQ = useQuery({ ...memberDocumentsQueryOptions(memberId), enabled: canView });
  const typesQ = useQuery(memberDocumentTypesQueryOptions);
  const [docTypeId, setDocTypeId] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [uploading, setUploading] = React.useState(false);

  React.useEffect(() => {
    if (!docTypeId && typesQ.data?.[0]?.id) setDocTypeId(typesQ.data[0].id);
  }, [docTypeId, typesQ.data]);

  const handleUpload = async (file: File) => {
    if (!docTypeId) {
      toast.error(t("members.panels.selectDocType"));
      return;
    }
    setUploading(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error(t("members.panels.docReadError")));
        reader.readAsDataURL(file);
      });
      await uploadMemberDocumentFn({
        data: {
          memberId,
          documentTypeId: docTypeId,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          base64Data,
          expiryDate: expiryDate || null,
        },
      });
      setExpiryDate("");
      toast.success(t("members.panels.docUploaded"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.documents(memberId) });
    } catch (e) {
      toast.error(getLocalizedErrorMessage(e, locale));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (id: string) => {
    try {
      const res = await getMemberDocumentSignedUrlFn({ data: { memberId, id } });
      window.open(res.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(getLocalizedErrorMessage(e, locale));
    }
  };

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberDocumentFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success(t("members.panels.docArchived"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.documents(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (!canView) {
    return (
      <Alert>
        <Lock className="size-4" />
        <AlertTitle>{t("members.panels.restrictedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.documentsRestricted")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.documentsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {canUpload ? (
          <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-3">
            <Select value={docTypeId} onValueChange={setDocTypeId}>
              <SelectTrigger className="w-48">
                <SelectValue placeholder={t("members.panels.docTypePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {(typesQ.data ?? []).map((dt) => (
                  <SelectItem key={dt.id} value={dt.id}>
                    {locale === "ar" ? dt.nameAr : dt.nameEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              type="date"
              dir="ltr"
              className="w-40"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
              <Upload className="size-4" />
              {uploading ? t("members.panels.uploading") : t("members.panels.uploadFile")}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf,.docx"
                className="hidden"
                disabled={uploading}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUpload(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        ) : null}

        <div className="space-y-2">
          {(docsQ.data ?? []).map((d) => (
            <div
              key={d.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
            >
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-muted-foreground" />
                <div>
                  <p className="font-medium" dir="ltr">
                    {d.fileName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {locale === "ar" ? d.documentTypeNameAr : d.documentTypeNameEn} ·{" "}
                    {t("members.panels.fileSizeKb", {
                      size: formatLocaleNumber(Math.round(d.fileSize / 1024), locale),
                    })}
                    {d.expiryDate
                      ? ` · ${t("members.panels.expDate", { date: formatLocaleDate(d.expiryDate, locale) })}`
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => void handleDownload(d.id)}>
                  <Download className="size-3.5" /> {t("members.panels.signedLink")}
                </Button>
                {canUpload ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => del.mutate(d.id)}
                    aria-label={t("members.panels.deleteDocAria")}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
          {(docsQ.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("members.panels.noDocuments")}</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function MemberConsentsPanel({ memberId, canManage }: { memberId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery(memberConsentsQueryOptions(memberId));
  const [type, setType] = React.useState<
    "privacy" | "member_agreement" | "terms" | "marketing" | "guardian" | "other"
  >("privacy");
  const [status, setStatus] = React.useState<"accepted" | "revoked">("accepted");
  const [version, setVersion] = React.useState("1.0");

  const record = useMutation({
    mutationFn: () =>
      recordMemberConsentFn({ data: { memberId, consentType: type, consentVersion: version, status } }),
    onSuccess: async () => {
      toast.success(t("members.panels.consentRecorded"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.consents(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.consentsTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage ? (
          <div className="flex flex-wrap items-end gap-2 border-b pb-3">
            <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="privacy">{t("members.consentType.privacy")}</SelectItem>
                <SelectItem value="member_agreement">
                  {t("members.consentType.member_agreement")}
                </SelectItem>
                <SelectItem value="terms">{t("members.consentType.terms")}</SelectItem>
                <SelectItem value="marketing">{t("members.consentType.marketing")}</SelectItem>
                <SelectItem value="guardian">{t("members.consentType.guardian")}</SelectItem>
                <SelectItem value="other">{t("members.consentType.other")}</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className="w-24"
              dir="ltr"
              placeholder={t("members.panels.versionPlaceholder")}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="accepted">{t("members.consentAction.accept")}</SelectItem>
                <SelectItem value="revoked">{t("members.consentAction.revoke")}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" onClick={() => record.mutate()} disabled={record.isPending}>
              {t("members.panels.recordAction")}
            </Button>
          </div>
        ) : null}
        <div className="space-y-2">
          {(q.data ?? []).map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div>
                <p className="font-medium">
                  {formatStatusLabel(c.consentType, locale, "members.consentType")}{" "}
                  <span className="text-xs text-muted-foreground" dir="ltr">
                    {t("members.panels.versionPrefix", { version: c.consentVersion })}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {c.recordedByName} · {formatLocaleDateTime(c.createdAt, locale)}
                </p>
              </div>
              <Badge variant={c.status === "accepted" ? "default" : "destructive"}>
                {formatStatusLabel(c.status, locale, "members.consentStatus")}
              </Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function MemberNotesPanel({
  memberId,
  canView,
  canManage,
}: {
  memberId: string;
  canView: boolean;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery({ ...memberNotesQueryOptions(memberId), enabled: canView });
  const [content, setContent] = React.useState("");
  const [visibility, setVisibility] = React.useState<"internal" | "restricted">("internal");

  const save = useMutation({
    mutationFn: () =>
      upsertMemberNoteFn({ data: { memberId, noteType: "general", content, visibility } }),
    onSuccess: async () => {
      setContent("");
      toast.success(t("members.panels.noteSaved"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.notes(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberNoteFn({ data: { memberId, id } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: membershipKeys.members.notes(memberId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (!canView) {
    return (
      <Alert>
        <Lock className="size-4" />
        <AlertTitle>{t("members.panels.restrictedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.notesRestricted")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.notesTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage ? (
          <div className="space-y-2 border-b pb-3">
            <Textarea
              rows={2}
              placeholder={t("members.panels.notePlaceholder")}
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <Select value={visibility} onValueChange={(v) => setVisibility(v as typeof visibility)}>
                <SelectTrigger className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="internal">{t("members.visibility.internal")}</SelectItem>
                  <SelectItem value="restricted">{t("members.visibility.restricted")}</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" disabled={!content.trim() || save.isPending} onClick={() => save.mutate()}>
                {t("members.panels.addNote")}
              </Button>
            </div>
          </div>
        ) : null}
        {(q.data ?? []).map((n) => (
          <div key={n.id} className="rounded-md border p-3 text-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge variant={n.visibility === "restricted" ? "destructive" : "outline"}>
                  {formatStatusLabel(n.visibility, locale, "members.visibility")}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {n.createdByName} · {formatLocaleDateTime(n.createdAt, locale)}
                </span>
              </div>
              {canManage ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => del.mutate(n.id)}
                  aria-label={t("members.panels.deleteNoteAria")}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
            <p className="mt-2 whitespace-pre-wrap">{n.content}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function MemberTagsControl({
  memberId,
  assignedTagIds,
  canManage,
}: {
  memberId: string;
  assignedTagIds: string[];
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const { locale } = useI18n();
  const q = useQuery(memberTagsQueryOptions());

  const toggle = async (tagId: string, assigned: boolean) => {
    try {
      if (assigned) await removeMemberTagFn({ data: { memberId, tagId } });
      else await assignMemberTagFn({ data: { memberId, tagId } });
      await qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
    } catch (e) {
      toast.error(getLocalizedErrorMessage(e, locale));
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {(q.data ?? []).map((tag) => {
        const assigned = assignedTagIds.includes(tag.id);
        if (!assigned && !canManage) return null;
        return (
          <button key={tag.id} type="button" disabled={!canManage} onClick={() => void toggle(tag.id, assigned)}>
            <Badge
              variant={assigned ? "default" : "outline"}
              style={assigned ? { backgroundColor: tag.color, borderColor: tag.color } : undefined}
              className={canManage ? "cursor-pointer" : undefined}
            >
              {locale === "ar" ? tag.nameAr : tag.nameEn}
            </Badge>
          </button>
        );
      })}
    </div>
  );
}

export function MemberStatusHistoryPanel({ memberId, canView }: { memberId: string; canView: boolean }) {
  const { t, locale } = useI18n();
  const q = useQuery({ ...memberStatusHistoryQueryOptions(memberId), enabled: canView });
  if (!canView) {
    return (
      <Alert>
        <Lock className="size-4" />
        <AlertTitle>{t("members.panels.restrictedTitle")}</AlertTitle>
        <AlertDescription>{t("members.panels.historyRestricted")}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("members.panels.statusHistoryTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {(q.data ?? []).map((h) => (
          <div key={h.id} className="rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {h.oldStatus ? (
                  <Badge variant="outline">
                    {formatStatusLabel(h.oldStatus, locale, "members.status")}
                  </Badge>
                ) : null}
                <span className="inline-block rtl:rotate-180" aria-hidden="true">
                  →
                </span>
                <Badge>{formatStatusLabel(h.newStatus, locale, "members.status")}</Badge>
              </div>
              <span className="text-xs text-muted-foreground">
                {h.changedByName} · {formatLocaleDateTime(h.createdAt, locale)}
              </span>
            </div>
            {h.reason ? <p className="mt-1 text-xs text-muted-foreground">{h.reason}</p> : null}
          </div>
        ))}
        {(q.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("members.panels.noStatusHistory")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
