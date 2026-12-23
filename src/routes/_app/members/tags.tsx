import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { memberTagsQueryOptions } from "@/features/members/queries";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { membershipKeys } from "@/lib/query-keys";
import { upsertMemberTagFn } from "@/server/functions/member-relations";

export const Route = createFileRoute("/_app/members/tags")({
  head: () => ({ meta: [{ title: `Member Tags · ${APP_NAME}` }] }),
  component: MemberTagsPage,
});

function MemberTagsPage() {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  const q = useQuery(memberTagsQueryOptions(true));

  const [code, setCode] = React.useState("");
  const [nameEn, setNameEn] = React.useState("");
  const [nameAr, setNameAr] = React.useState("");
  const [color, setColor] = React.useState("#2563eb");

  const save = useMutation({
    mutationFn: () =>
      upsertMemberTagFn({
        data: { code, nameEn, nameAr, color, isActive: true },
      }),
    onSuccess: async () => {
      setCode("");
      setNameEn("");
      setNameAr("");
      toast.success("Tag created");
      await qc.invalidateQueries({ queryKey: membershipKeys.members.tags() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <ProtectedRoute permission="members.manage_tags" screenCode="SCR-MEM-08">
      <div className="space-y-6">
        <PageHeader
          title={t("members.tags", "Member Tags")}
          description="Configure reusable classification tags (VIP, Corporate, Follow Up, etc.) for filtering and organizing members."
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/members">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                {t("common.back", "Back")}
              </Link>
            </Button>
          }
        />

        <Card>
          <CardHeader><CardTitle className="text-base">Add Tag</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-5">
            <div className="space-y-1">
              <Label className="text-xs">Code</Label>
              <Input placeholder="student" value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Name (EN)</Label>
              <Input placeholder="Student" value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Name (AR)</Label>
              <Input placeholder="طالب" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Color</Label>
              <Input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 p-1" />
            </div>
            <div className="flex items-end">
              <Button disabled={!code || !nameEn || !nameAr || save.isPending} onClick={() => save.mutate()}>
                <Plus className="size-4" /> Create
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Configured Tags</CardTitle></CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(q.data ?? []).map((tag) => (
              <div key={tag.id} className="flex items-center justify-between rounded-md border p-3">
                <div className="space-y-1">
                  <Badge style={{ backgroundColor: tag.color, borderColor: tag.color }}>
                    {locale === "ar" ? tag.nameAr : tag.nameEn}
                  </Badge>
                  <p className="font-mono text-xs text-muted-foreground">{tag.code}</p>
                </div>
                <span className="text-xs text-muted-foreground">{tag.memberCount} member(s)</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
