import * as React from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { exportMembersFn } from "@/server/functions/member-admin";

const CSV_HEADER_KEY_MAP: Record<string, string> = {
  "Member Code": "members.col.code",
  "Full Name": "members.col.name",
  Status: "members.col.status",
  "Primary Phone": "members.col.phone",
  Email: "members.col.email",
  "National ID": "members.col.nationalId",
  "Registration Branch": "members.col.branch",
  "Registration Date": "members.col.registrationDate",
};

function localizeCsvHeaderRow(content: string, translateFn: (key: string, fb?: string) => string): string {
  const eolIdx = content.search(/\r?\n/);
  const headerLine = eolIdx === -1 ? content : content.slice(0, eolIdx);
  const rest = eolIdx === -1 ? "" : content.slice(eolIdx);
  const localizedHeader = headerLine
    .split(",")
    .map((cell) => {
      const cleaned = cell.trim().replace(/^"|"$/g, "");
      const key = CSV_HEADER_KEY_MAP[cleaned];
      if (!key) return cell;
      const label = translateFn(key, cleaned);
      return label.includes(",") || label.includes('"')
        ? `"${label.replace(/"/g, '""')}"`
        : label;
    })
    .join(",");
  return `${localizedHeader}${rest}`;
}

export function MemberExportDialog({
  open,
  onOpenChange,
  branchId,
  status,
  canViewSensitive,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId?: string | null;
  status?: "pending" | "active" | "inactive" | "blocked" | "suspended" | "archived";
  canViewSensitive: boolean;
}) {
  const { t, locale } = useI18n();
  const [format, setFormat] = React.useState<"csv" | "xlsx">("csv");
  const [includeSensitive, setIncludeSensitive] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  const handleExport = async () => {
    setPending(true);
    try {
      const res = await exportMembersFn({
        data: {
          format,
          branchId: branchId ?? null,
          status,
          includeSensitive: canViewSensitive && includeSensitive,
        },
      });
      if (res.format === "csv") {
        const csvContent =
          locale === "ar" ? localizeCsvHeaderRow(res.content, t) : res.content;
        const blob = new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = res.fileName;
        a.click();
        URL.revokeObjectURL(url);
      } else {
        const binary = atob(res.content);
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const blob = new Blob([bytes], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = res.fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
      toast.success(t("members.export.success", { fileName: res.fileName }));
      onOpenChange(false);
    } catch (err) {
      toast.error(getLocalizedErrorMessage(err, locale));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("members.export.title")}</DialogTitle>
          <DialogDescription>{t("members.export.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="export-format">{t("members.export.formatLabel")}</Label>
            <Select value={format} onValueChange={(v) => setFormat(v as "csv" | "xlsx")}>
              <SelectTrigger id="export-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="csv">{t("members.export.formatCsv")}</SelectItem>
                <SelectItem value="xlsx">{t("members.export.formatXlsx")}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {canViewSensitive ? (
            <div className="flex items-start gap-2.5 rounded-md border p-3">
              <Checkbox
                id="export-sensitive"
                checked={includeSensitive}
                onCheckedChange={(v) => setIncludeSensitive(v === true)}
              />
              <div className="space-y-0.5">
                <Label htmlFor="export-sensitive">{t("members.export.includeSensitive")}</Label>
                <p className="text-xs text-muted-foreground">
                  {t("members.export.includeSensitiveHint")}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button onClick={handleExport} disabled={pending}>
            <Download className="size-4" aria-hidden="true" />
            {pending ? t("members.export.preparing") : t("members.export.download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
