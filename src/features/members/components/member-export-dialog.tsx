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
import { getErrorMessage } from "@/lib/errors";
import { exportMembersFn } from "@/server/functions/member-admin";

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
        const blob = new Blob(["\uFEFF", res.content], { type: "text/csv;charset=utf-8;" });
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
      toast.success(`Exported ${res.fileName}`);
      onOpenChange(false);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Export Members</DialogTitle>
          <DialogDescription>
            Exports obey your current organization and branch scope. Every export is recorded in the security log.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="export-format">File format</Label>
            <Select value={format} onValueChange={(v) => setFormat(v as "csv" | "xlsx")}>
              <SelectTrigger id="export-format">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="csv">CSV (.csv)</SelectItem>
                <SelectItem value="xlsx">Excel Workbook (.xlsx)</SelectItem>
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
                <Label htmlFor="export-sensitive">Include unmasked sensitive fields</Label>
                <p className="text-xs text-muted-foreground">
                  Unmasked phone, email, and national ID (requires members.view_sensitive).
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleExport} disabled={pending}>
            <Download className="size-4" aria-hidden="true" />
            {pending ? "Preparing…" : "Download"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
