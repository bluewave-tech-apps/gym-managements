import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload, FileSpreadsheet, CheckCircle2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { memberImportJobsQueryOptions } from "@/features/members/queries";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatLocaleNumber,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { formatStatusLabel } from "@/lib/i18n/index";
import { membershipKeys } from "@/lib/query-keys";
import {
  executeMemberImportFn,
  previewMemberImportFn,
} from "@/server/functions/member-admin";
import type { BranchOption } from "./registration-wizard";

const TARGET_FIELD_KEYS = [
  "firstName",
  "middleName",
  "lastName",
  "primaryPhone",
  "alternativePhone",
  "email",
  "nationalId",
  "dateOfBirth",
  "address",
  "notes",
] as const;

export function MemberImportWizard({ branches }: { branches: BranchOption[] }) {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const jobsQuery = useQuery(memberImportJobsQueryOptions);

  const [fileName, setFileName] = React.useState("");
  const [fileFormat, setFileFormat] = React.useState<"csv" | "xlsx">("csv");
  const [base64Data, setBase64Data] = React.useState("");
  const [headers, setHeaders] = React.useState<string[]>([]);
  const [sampleRows, setSampleRows] = React.useState<Array<Record<string, string>>>([]);
  const [totalRows, setTotalRows] = React.useState(0);
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [defaultBranchId, setDefaultBranchId] = React.useState(branches[0]?.id ?? "");
  const [skipDuplicates, setSkipDuplicates] = React.useState(true);
  const [loading, setLoading] = React.useState(false);
  const [result, setResult] = React.useState<{
    importedRows: number;
    skippedRows: number;
    failedRows: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const handleFile = async (file: File) => {
    const ext = file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv";
    setFileName(file.name);
    setFileFormat(ext);
    setResult(null);
    setLoading(true);
    try {
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error(t("members.import.errReadFile")));
        reader.readAsDataURL(file);
      });
      setBase64Data(b64);
      const preview = await previewMemberImportFn({
        data: { fileName: file.name, fileFormat: ext, base64Data: b64 },
      });
      setHeaders(preview.headers);
      setSampleRows(preview.sampleRows);
      setTotalRows(preview.totalRows);
      const autoMap: Record<string, string> = {};
      for (const fieldKey of TARGET_FIELD_KEYS) {
        const match = preview.headers.find(
          (h) => h.toLowerCase().replace(/[^a-z]/g, "") === fieldKey.toLowerCase(),
        );
        if (match) autoMap[fieldKey] = match;
      }
      setMapping(autoMap);
    } catch (err) {
      toast.error(getLocalizedErrorMessage(err, locale));
    } finally {
      setLoading(false);
    }
  };

  const handleExecute = async () => {
    if (!defaultBranchId) {
      toast.error(t("members.import.errSelectBranch"));
      return;
    }
    if (!mapping.firstName || !mapping.lastName || !mapping.primaryPhone) {
      toast.error(t("members.import.errMapRequired"));
      return;
    }
    setLoading(true);
    try {
      const res = await executeMemberImportFn({
        data: {
          fileName,
          fileFormat,
          base64Data,
          columnMapping: mapping,
          defaultBranchId,
          skipDuplicates,
        },
      });
      setResult(res);
      toast.success(
        t("members.import.successToast", {
          count: formatLocaleNumber(res.importedRows, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
    } catch (err) {
      toast.error(getLocalizedErrorMessage(err, locale));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card data-tour="members-import-upload">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5" aria-hidden="true" />
            {t("members.import.uploadTitle")}
          </CardTitle>
          <CardDescription>{t("members.import.uploadDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-4 py-3 text-sm hover:bg-muted">
              <Upload className="size-4" aria-hidden="true" />
              <span dir={fileName ? "ltr" : undefined}>
                {fileName || t("members.import.selectFile")}
              </span>
              <input
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />
            </label>
            {totalRows > 0 ? (
              <Badge variant="secondary">
                {t("members.import.rowsDetected", {
                  count: formatLocaleNumber(totalRows, locale),
                })}
              </Badge>
            ) : null}
          </div>

          {headers.length > 0 ? (
            <div className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-semibold">{t("members.import.mapColumns")}</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {TARGET_FIELD_KEYS.map((fieldKey) => (
                  <div key={fieldKey} className="space-y-1">
                    <Label className="text-xs">{t(`members.import.field.${fieldKey}`)}</Label>
                    <Select
                      value={mapping[fieldKey] ?? "__none__"}
                      onValueChange={(v) =>
                        setMapping((prev) => {
                          const next = { ...prev };
                          if (v === "__none__") delete next[fieldKey];
                          else next[fieldKey] = v;
                          return next;
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("members.import.skipColumn")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{t("members.import.skipOption")}</SelectItem>
                        {headers.map((h) => (
                          <SelectItem key={h} value={h}>
                            {h}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>{t("members.import.defaultBranch")}</Label>
                  <Select value={defaultBranchId} onValueChange={setDefaultBranchId}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-end gap-2 pb-2">
                  <Checkbox
                    id="skip-dup"
                    checked={skipDuplicates}
                    onCheckedChange={(v) => setSkipDuplicates(v === true)}
                  />
                  <Label htmlFor="skip-dup">{t("members.import.skipDuplicates")}</Label>
                </div>
              </div>

              {sampleRows.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted">
                      <tr>
                        {headers.slice(0, 6).map((h) => (
                          <th key={h} className="px-2 py-1.5 text-start font-medium">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sampleRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx} className="border-t">
                          {headers.slice(0, 6).map((h) => (
                            <td key={h} className="px-2 py-1">
                              {row[h]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <Button disabled={loading} onClick={() => void handleExecute()}>
                {loading
                  ? t("members.import.importing")
                  : t("members.import.importRows", {
                      count: formatLocaleNumber(totalRows, locale),
                    })}
              </Button>
            </div>
          ) : null}

          {result ? (
            <Alert variant={result.failedRows > 0 ? "warning" : "default"}>
              {result.failedRows > 0 ? (
                <AlertCircle className="size-4" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              <AlertTitle>{t("members.import.completeTitle")}</AlertTitle>
              <AlertDescription className="space-y-2 text-xs">
                <p>
                  {t("members.import.summaryStats", {
                    imported: formatLocaleNumber(result.importedRows, locale),
                    skipped: formatLocaleNumber(result.skippedRows, locale),
                    failed: formatLocaleNumber(result.failedRows, locale),
                  })}
                </p>
                {result.errors.length > 0 ? (
                  <ul className="max-h-40 list-disc overflow-y-auto ps-5">
                    {result.errors.slice(0, 50).map((e, idx) => (
                      <li key={idx}>
                        {t("members.import.rowError", {
                          row: formatLocaleNumber(e.row, locale),
                          message: e.message,
                        })}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card data-tour="members-import-history">
        <CardHeader>
          <CardTitle className="text-base">{t("members.import.recentJobs")}</CardTitle>
        </CardHeader>
        <CardContent>
          {(jobsQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("members.import.noJobs")}</p>
          ) : (
            <div className="space-y-2">
              {(jobsQuery.data ?? []).map((j) => (
                <div
                  key={j.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
                >
                  <div>
                    <p className="font-medium" dir="ltr">
                      {j.fileName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {j.createdByName} · {formatLocaleDateTime(j.createdAt, locale)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline" dir="ltr">
                      {j.fileFormat.toUpperCase()}
                    </Badge>
                    <span dir="ltr">
                      {t("members.import.jobCounts", {
                        imported: formatLocaleNumber(j.importedRows, locale),
                        skipped: formatLocaleNumber(j.skippedRows, locale),
                        failed: formatLocaleNumber(j.failedRows, locale),
                      })}
                    </span>
                    <Badge variant={j.status === "completed" ? "default" : "destructive"}>
                      {formatStatusLabel(j.status, locale, "members.import.jobStatus")}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
