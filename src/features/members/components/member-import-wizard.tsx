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
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  executeMemberImportFn,
  previewMemberImportFn,
} from "@/server/functions/member-admin";
import type { BranchOption } from "./registration-wizard";

const TARGET_FIELDS = [
  { key: "firstName", label: "First Name *" },
  { key: "middleName", label: "Middle Name" },
  { key: "lastName", label: "Last Name *" },
  { key: "primaryPhone", label: "Primary Phone *" },
  { key: "alternativePhone", label: "Alternative Phone" },
  { key: "email", label: "Email" },
  { key: "nationalId", label: "National ID" },
  { key: "dateOfBirth", label: "Date of Birth (YYYY-MM-DD)" },
  { key: "address", label: "Address" },
  { key: "notes", label: "Notes" },
] as const;

export function MemberImportWizard({ branches }: { branches: BranchOption[] }) {
  const qc = useQueryClient();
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
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      setBase64Data(b64);
      const preview = await previewMemberImportFn({
        data: { fileName: file.name, fileFormat: ext, base64Data: b64 },
      });
      setHeaders(preview.headers);
      setSampleRows(preview.sampleRows);
      setTotalRows(preview.totalRows);
      // Auto-map obvious header names
      const autoMap: Record<string, string> = {};
      for (const f of TARGET_FIELDS) {
        const match = preview.headers.find(
          (h) => h.toLowerCase().replace(/[^a-z]/g, "") === f.key.toLowerCase(),
        );
        if (match) autoMap[f.key] = match;
      }
      setMapping(autoMap);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleExecute = async () => {
    if (!defaultBranchId) {
      toast.error("Select a default registration branch.");
      return;
    }
    if (!mapping.firstName || !mapping.lastName || !mapping.primaryPhone) {
      toast.error("Map First Name, Last Name, and Primary Phone before importing.");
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
      toast.success(`Imported ${res.importedRows} member(s)`);
      await qc.invalidateQueries({ queryKey: membershipKeys.members.all() });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5" aria-hidden="true" />
            Upload CSV or Excel File
          </CardTitle>
          <CardDescription>
            Supports up to 2,000 rows per import with column mapping, duplicate detection, partial import, and row-level error reporting.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-4 py-3 text-sm hover:bg-muted">
              <Upload className="size-4" aria-hidden="true" />
              {fileName || "Select .csv or .xlsx file"}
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
            {totalRows > 0 ? <Badge variant="secondary">{totalRows} row(s) detected</Badge> : null}
          </div>

          {headers.length > 0 ? (
            <div className="space-y-4 border-t pt-4">
              <h3 className="text-sm font-semibold">Map Columns</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {TARGET_FIELDS.map((f) => (
                  <div key={f.key} className="space-y-1">
                    <Label className="text-xs">{f.label}</Label>
                    <Select
                      value={mapping[f.key] ?? "__none__"}
                      onValueChange={(v) =>
                        setMapping((prev) => {
                          const next = { ...prev };
                          if (v === "__none__") delete next[f.key];
                          else next[f.key] = v;
                          return next;
                        })
                      }
                    >
                      <SelectTrigger><SelectValue placeholder="Skip column" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">— Skip —</SelectItem>
                        {headers.map((h) => (
                          <SelectItem key={h} value={h}>{h}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Default Registration Branch *</Label>
                  <Select value={defaultBranchId} onValueChange={setDefaultBranchId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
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
                  <Label htmlFor="skip-dup">Skip duplicate matches automatically</Label>
                </div>
              </div>

              {sampleRows.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted">
                      <tr>
                        {headers.slice(0, 6).map((h) => (
                          <th key={h} className="px-2 py-1.5 text-start font-medium">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sampleRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx} className="border-t">
                          {headers.slice(0, 6).map((h) => (
                            <td key={h} className="px-2 py-1">{row[h]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <Button disabled={loading} onClick={() => void handleExecute()}>
                {loading ? "Importing…" : `Import ${totalRows} Row(s)`}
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
              <AlertTitle>Import Complete</AlertTitle>
              <AlertDescription className="space-y-2 text-xs">
                <p>
                  Imported: <strong>{result.importedRows}</strong> · Skipped:{" "}
                  <strong>{result.skippedRows}</strong> · Failed:{" "}
                  <strong>{result.failedRows}</strong>
                </p>
                {result.errors.length > 0 ? (
                  <ul className="max-h-40 list-disc overflow-y-auto ps-5">
                    {result.errors.slice(0, 50).map((e, idx) => (
                      <li key={idx}>Row {e.row}: {e.message}</li>
                    ))}
                  </ul>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Import Jobs</CardTitle>
        </CardHeader>
        <CardContent>
          {(jobsQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No imports recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {(jobsQuery.data ?? []).map((j) => (
                <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                  <div>
                    <p className="font-medium">{j.fileName}</p>
                    <p className="text-xs text-muted-foreground">
                      {j.createdByName} · {new Date(j.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline">{j.fileFormat.toUpperCase()}</Badge>
                    <span>+{j.importedRows} / ~{j.skippedRows} / !{j.failedRows}</span>
                    <Badge variant={j.status === "completed" ? "default" : "destructive"}>{j.status}</Badge>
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
