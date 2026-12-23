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
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatLocaleDateTime } from "@/lib/i18n-utils";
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
  const q = useQuery(memberContactsQueryOptions(memberId));
  const [type, setType] = React.useState<"phone" | "email" | "whatsapp">("phone");
  const [value, setValue] = React.useState("");
  const [isPrimary, setIsPrimary] = React.useState(false);

  const save = useMutation({
    mutationFn: () => upsertMemberContactFn({ data: { memberId, contactType: type, contactValue: value, isPrimary, isVerified: false } }),
    onSuccess: async () => {
      setValue("");
      toast.success("Contact saved");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.contacts(memberId) });
      await qc.invalidateQueries({ queryKey: membershipKeys.members.detail(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberContactFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success("Contact removed");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.contacts(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Contacts</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          {(q.data ?? []).map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{c.contactType}</Badge>
                <span className="font-mono">{c.contactValue}</span>
                {c.isPrimary ? <Badge>Primary</Badge> : null}
              </div>
              {canManage ? (
                <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(c.id)} aria-label="Delete contact">
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {(q.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No contacts recorded.</p> : null}
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-end gap-2 border-t pt-3">
            <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="phone">Phone</SelectItem>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
                <SelectItem value="email">Email</SelectItem>
              </SelectContent>
            </Select>
            <Input className="max-w-xs" placeholder="Contact value" value={value} onChange={(e) => setValue(e.target.value)} />
            <label className="flex items-center gap-1.5 text-xs">
              <Checkbox checked={isPrimary} onCheckedChange={(v) => setIsPrimary(v === true)} /> Primary
            </label>
            <Button size="sm" disabled={!value.trim() || save.isPending} onClick={() => save.mutate()}>
              <Plus className="size-4" /> Add
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberAddressesPanel({ memberId, canView, canManage }: { memberId: string; canView: boolean; canManage: boolean }) {
  const qc = useQueryClient();
  const { locale } = useI18n();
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
      toast.success("Address added");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.addresses(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberAddressFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success("Address deleted");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.addresses(memberId) });
    },
  });

  if (!canView) return <Alert><Lock className="size-4" /><AlertTitle>Restricted</AlertTitle><AlertDescription>Viewing addresses requires members.view_sensitive.</AlertDescription></Alert>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Addresses</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((a) => (
          <div key={a.id} className="flex items-start justify-between rounded-md border p-3 text-sm">
            <div>
              <div className="flex items-center gap-2">
                <Badge variant="outline">{a.addressType}</Badge>
                {a.isPrimary ? <Badge>Primary</Badge> : null}
              </div>
              <p className="mt-1">
                {[a.street, a.district, locale === "ar" ? a.cityNameAr : a.cityNameEn, locale === "ar" ? a.governorateNameAr : a.governorateNameEn, locale === "ar" ? a.countryNameAr : a.countryNameEn]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </p>
            </div>
            {canManage ? <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(a.id)}><Trash2 className="size-4" /></Button> : null}
          </div>
        ))}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-3">
            <Select value={countryId} onValueChange={(v) => { setCountryId(v); setGovId(""); setCityId(""); }}>
              <SelectTrigger><SelectValue placeholder="Country" /></SelectTrigger>
              <SelectContent>{(countries.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{locale === "ar" ? c.nameAr : c.nameEn}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={govId} onValueChange={(v) => { setGovId(v); setCityId(""); }} disabled={!countryId}>
              <SelectTrigger><SelectValue placeholder="Governorate" /></SelectTrigger>
              <SelectContent>{(govs.data ?? []).map((g) => <SelectItem key={g.id} value={g.id}>{locale === "ar" ? g.nameAr : g.nameEn}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={cityId} onValueChange={setCityId} disabled={!govId}>
              <SelectTrigger><SelectValue placeholder="City" /></SelectTrigger>
              <SelectContent>{(cities.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{locale === "ar" ? c.nameAr : c.nameEn}</SelectItem>)}</SelectContent>
            </Select>
            <Input placeholder="District" value={district} onChange={(e) => setDistrict(e.target.value)} />
            <Input placeholder="Street" value={street} onChange={(e) => setStreet(e.target.value)} />
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}><Plus className="size-4" /> Add Address</Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberEmergencyPanel({ memberId, canView, canManage }: { memberId: string; canView: boolean; canManage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ ...memberEmergencyQueryOptions(memberId), enabled: canView });
  const [name, setName] = React.useState("");
  const [rel, setRel] = React.useState("family");
  const [phone, setPhone] = React.useState("");

  const save = useMutation({
    mutationFn: () => upsertEmergencyContactFn({ data: { memberId, contactName: name, relationship: rel, primaryPhone: phone, isPrimary: (q.data ?? []).length === 0 } }),
    onSuccess: async () => {
      setName(""); setPhone("");
      toast.success("Emergency contact saved");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.emergency(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteEmergencyContactFn({ data: { memberId, id } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: membershipKeys.members.emergency(memberId) }); },
  });

  if (!canView) return <Alert><Lock className="size-4" /><AlertTitle>Restricted</AlertTitle><AlertDescription>Requires members.view_sensitive.</AlertDescription></Alert>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Emergency Contacts</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((e) => (
          <div key={e.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">{e.contactName} <span className="text-muted-foreground">({e.relationship})</span></p>
              <p className="font-mono text-xs">{e.primaryPhone}</p>
            </div>
            {canManage ? <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(e.id)}><Trash2 className="size-4" /></Button> : null}
          </div>
        ))}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input placeholder="Relationship" value={rel} onChange={(e) => setRel(e.target.value)} />
            <Input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Button size="sm" disabled={!name.trim() || phone.trim().length < 6 || save.isPending} onClick={() => save.mutate()}>
              <Plus className="size-4" /> Add
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberGuardiansPanel({ memberId, canManage }: { memberId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(memberGuardiansQueryOptions(memberId));
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [relType, setRelType] = React.useState("parent");
  const [consent, setConsent] = React.useState(false);

  const link = useMutation({
    mutationFn: () => linkMemberGuardianFn({ data: { memberId, fullName, phone, relationshipType: relType, isPrimary: (q.data ?? []).length === 0, consentStatus: consent ? "granted" : "pending", consentDate: consent ? new Date().toISOString().slice(0, 10) : null } }),
    onSuccess: async () => {
      setFullName(""); setPhone(""); setConsent(false);
      toast.success("Guardian linked");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.guardians(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const unlink = useMutation({
    mutationFn: (id: string) => unlinkMemberGuardianFn({ data: { memberId, id } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: membershipKeys.members.guardians(memberId) }); },
  });

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Guardians</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {(q.data ?? []).map((g) => (
          <div key={g.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
            <div>
              <p className="font-medium">{g.fullName} <span className="text-muted-foreground">({g.relationshipType})</span></p>
              <p className="font-mono text-xs">{g.phone}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={g.consentStatus === "granted" ? "default" : "outline"}>{g.consentStatus}</Badge>
              {canManage ? <Button size="icon-sm" variant="ghost" onClick={() => unlink.mutate(g.id)}><Trash2 className="size-4" /></Button> : null}
            </div>
          </div>
        ))}
        {(q.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No guardians linked.</p> : null}
        {canManage ? (
          <div className="grid gap-2 border-t pt-3 sm:grid-cols-4">
            <Input placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            <Input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input placeholder="Relationship" value={relType} onChange={(e) => setRelType(e.target.value)} />
            <div className="flex items-center gap-2">
              <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
              <span className="text-xs">Consent</span>
              <Button size="sm" disabled={!fullName.trim() || phone.trim().length < 6 || link.isPending} onClick={() => link.mutate()}>Link</Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberMedicalPanel({ memberId, canView, canUpdate }: { memberId: string; canView: boolean; canUpdate: boolean }) {
  const qc = useQueryClient();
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
      toast.success("Medical profile updated (logged)");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.medical(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!canView) return <Alert variant="destructive"><Shield className="size-4" /><AlertTitle>Access Denied</AlertTitle><AlertDescription>Medical records require members.view_medical permission.</AlertDescription></Alert>;
  if (q.data && !q.data.enabled) return <Alert><AlertTitle>Disabled</AlertTitle><AlertDescription>Medical profile module is disabled in organization settings.</AlertDescription></Alert>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Shield className="size-4 text-destructive" aria-hidden="true" />
          Restricted Medical Profile
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Checkbox checked={hasConditions} disabled={!canUpdate} onCheckedChange={(v) => setHasConditions(v === true)} id="has-med" />
          <Label htmlFor="has-med">Member reports medical conditions</Label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Allergies</Label>
            <Textarea disabled={!canUpdate} rows={2} value={allergies} onChange={(e) => setAllergies(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Physical Restrictions</Label>
            <Textarea disabled={!canUpdate} rows={2} value={restrictions} onChange={(e) => setRestrictions(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Medical Notes</Label>
            <Textarea disabled={!canUpdate} rows={3} value={medicalNotes} onChange={(e) => setMedicalNotes(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Emergency Medical Notes</Label>
            <Textarea disabled={!canUpdate} rows={3} value={emergencyNotes} onChange={(e) => setEmergencyNotes(e.target.value)} />
          </div>
        </div>
        {canUpdate ? (
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Saving…" : "Save Medical Profile"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MemberDocumentsPanel({ memberId, canView, canUpload }: { memberId: string; canView: boolean; canUpload: boolean }) {
  const qc = useQueryClient();
  const { locale } = useI18n();
  const docsQ = useQuery({ ...memberDocumentsQueryOptions(memberId), enabled: canView });
  const typesQ = useQuery(memberDocumentTypesQueryOptions);
  const [docTypeId, setDocTypeId] = React.useState("");
  const [expiryDate, setExpiryDate] = React.useState("");
  const [uploading, setUploading] = React.useState(false);

  React.useEffect(() => {
    if (!docTypeId && typesQ.data?.[0]?.id) setDocTypeId(typesQ.data[0].id);
  }, [docTypeId, typesQ.data]);

  const handleUpload = async (file: File) => {
    if (!docTypeId) { toast.error("Select a document type."); return; }
    setUploading(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Read error"));
        reader.readAsDataURL(file);
      });
      await uploadMemberDocumentFn({
        data: { memberId, documentTypeId: docTypeId, fileName: file.name, mimeType: file.type || "application/octet-stream", base64Data, expiryDate: expiryDate || null },
      });
      setExpiryDate("");
      toast.success("Document uploaded to private storage");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.documents(memberId) });
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (id: string) => {
    try {
      const res = await getMemberDocumentSignedUrlFn({ data: { memberId, id } });
      window.open(res.signedUrl, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberDocumentFn({ data: { memberId, id } }),
    onSuccess: async () => {
      toast.success("Document archived");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.documents(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (!canView) return <Alert><Lock className="size-4" /><AlertTitle>Restricted</AlertTitle><AlertDescription>Requires members.view_documents.</AlertDescription></Alert>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Private Documents</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {canUpload ? (
          <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed p-3">
            <Select value={docTypeId} onValueChange={setDocTypeId}>
              <SelectTrigger className="w-48"><SelectValue placeholder="Document type" /></SelectTrigger>
              <SelectContent>
                {(typesQ.data ?? []).map((dt) => (
                  <SelectItem key={dt.id} value={dt.id}>{locale === "ar" ? dt.nameAr : dt.nameEn}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input type="date" className="w-40" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground">
              <Upload className="size-4" />
              {uploading ? "Uploading…" : "Upload File"}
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
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
              <div className="flex items-center gap-2">
                <FileText className="size-4 text-muted-foreground" />
                <div>
                  <p className="font-medium">{d.fileName}</p>
                  <p className="text-xs text-muted-foreground">
                    {locale === "ar" ? d.documentTypeNameAr : d.documentTypeNameEn} · {Math.round(d.fileSize / 1024)} KB
                    {d.expiryDate ? ` · Exp: ${formatLocaleDate(d.expiryDate, locale)}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => void handleDownload(d.id)}>
                  <Download className="size-3.5" /> Signed Link
                </Button>
                {canUpload ? <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(d.id)}><Trash2 className="size-4" /></Button> : null}
              </div>
            </div>
          ))}
          {(docsQ.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No documents uploaded.</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function MemberConsentsPanel({ memberId, canManage }: { memberId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { locale } = useI18n();
  const q = useQuery(memberConsentsQueryOptions(memberId));
  const [type, setType] = React.useState<"privacy" | "member_agreement" | "terms" | "marketing" | "guardian" | "other">("privacy");
  const [status, setStatus] = React.useState<"accepted" | "revoked">("accepted");
  const [version, setVersion] = React.useState("1.0");

  const record = useMutation({
    mutationFn: () => recordMemberConsentFn({ data: { memberId, consentType: type, consentVersion: version, status } }),
    onSuccess: async () => {
      toast.success("Consent version recorded");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.consents(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Consents (Versioned History)</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {canManage ? (
          <div className="flex flex-wrap items-end gap-2 border-b pb-3">
            <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="privacy">Privacy</SelectItem>
                <SelectItem value="member_agreement">Member Agreement</SelectItem>
                <SelectItem value="terms">Terms</SelectItem>
                <SelectItem value="marketing">Marketing</SelectItem>
                <SelectItem value="guardian">Guardian</SelectItem>
                <SelectItem value="other">Other</SelectItem>
              </SelectContent>
            </Select>
            <Input className="w-24" placeholder="Version" value={version} onChange={(e) => setVersion(e.target.value)} />
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="accepted">Accept</SelectItem>
                <SelectItem value="revoked">Revoke</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" onClick={() => record.mutate()} disabled={record.isPending}>Record</Button>
          </div>
        ) : null}
        <div className="space-y-2">
          {(q.data ?? []).map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-md border p-3 text-sm">
              <div>
                <p className="font-medium">{c.consentType} <span className="text-xs text-muted-foreground">v{c.consentVersion}</span></p>
                <p className="text-xs text-muted-foreground">{c.recordedByName} · {formatLocaleDateTime(c.createdAt, locale)}</p>
              </div>
              <Badge variant={c.status === "accepted" ? "default" : "destructive"}>{c.status}</Badge>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function MemberNotesPanel({ memberId, canView, canManage }: { memberId: string; canView: boolean; canManage: boolean }) {
  const qc = useQueryClient();
  const { locale } = useI18n();
  const q = useQuery({ ...memberNotesQueryOptions(memberId), enabled: canView });
  const [content, setContent] = React.useState("");
  const [visibility, setVisibility] = React.useState<"internal" | "restricted">("internal");

  const save = useMutation({
    mutationFn: () => upsertMemberNoteFn({ data: { memberId, noteType: "general", content, visibility } }),
    onSuccess: async () => {
      setContent("");
      toast.success("Note saved");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.notes(memberId) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteMemberNoteFn({ data: { memberId, id } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: membershipKeys.members.notes(memberId) }); },
  });

  if (!canView) return <Alert><Lock className="size-4" /><AlertTitle>Restricted</AlertTitle><AlertDescription>Requires members.view_notes.</AlertDescription></Alert>;

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Notes</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {canManage ? (
          <div className="space-y-2 border-b pb-3">
            <Textarea rows={2} placeholder="Write a note…" value={content} onChange={(e) => setContent(e.target.value)} />
            <div className="flex items-center justify-between gap-2">
              <Select value={visibility} onValueChange={(v) => setVisibility(v as typeof visibility)}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="internal">Internal</SelectItem>
                  <SelectItem value="restricted">Restricted</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" disabled={!content.trim() || save.isPending} onClick={() => save.mutate()}>Add Note</Button>
            </div>
          </div>
        ) : null}
        {(q.data ?? []).map((n) => (
          <div key={n.id} className="rounded-md border p-3 text-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge variant={n.visibility === "restricted" ? "destructive" : "outline"}>{n.visibility}</Badge>
                <span className="text-xs text-muted-foreground">{n.createdByName} · {formatLocaleDateTime(n.createdAt, locale)}</span>
              </div>
              {canManage ? <Button size="icon-sm" variant="ghost" onClick={() => del.mutate(n.id)}><Trash2 className="size-4" /></Button> : null}
            </div>
            <p className="mt-2 whitespace-pre-wrap">{n.content}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function MemberTagsControl({ memberId, assignedTagIds, canManage }: { memberId: string; assignedTagIds: string[]; canManage: boolean }) {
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
      toast.error(getErrorMessage(e));
    }
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {(q.data ?? []).map((t) => {
        const assigned = assignedTagIds.includes(t.id);
        if (!assigned && !canManage) return null;
        return (
          <button key={t.id} type="button" disabled={!canManage} onClick={() => void toggle(t.id, assigned)}>
            <Badge
              variant={assigned ? "default" : "outline"}
              style={assigned ? { backgroundColor: t.color, borderColor: t.color } : undefined}
              className={canManage ? "cursor-pointer" : undefined}
            >
              {locale === "ar" ? t.nameAr : t.nameEn}
            </Badge>
          </button>
        );
      })}
    </div>
  );
}

export function MemberStatusHistoryPanel({ memberId, canView }: { memberId: string; canView: boolean }) {
  const { locale } = useI18n();
  const q = useQuery({ ...memberStatusHistoryQueryOptions(memberId), enabled: canView });
  if (!canView) return <Alert><Lock className="size-4" /><AlertTitle>Restricted</AlertTitle><AlertDescription>Requires members.view_history.</AlertDescription></Alert>;
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Status History</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {(q.data ?? []).map((h) => (
          <div key={h.id} className="rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {h.oldStatus ? <Badge variant="outline">{h.oldStatus}</Badge> : null}
                <span>→</span>
                <Badge>{h.newStatus}</Badge>
              </div>
              <span className="text-xs text-muted-foreground">{h.changedByName} · {formatLocaleDateTime(h.createdAt, locale)}</span>
            </div>
            {h.reason ? <p className="mt-1 text-xs text-muted-foreground">{h.reason}</p> : null}
          </div>
        ))}
        {(q.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No status transitions recorded.</p> : null}
      </CardContent>
    </Card>
  );
}
