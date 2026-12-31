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
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { upsertMemberTagFn } from "@/server/functions/member-relations";

export const Route = createFileRoute("/_app/members/tags")({
  head: () => ({ meta: [{ title: `Member Tags · ${APP_NAME}` }] }),
  component: MemberTagsPage,
});

function MemberTagsPage() {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  useDocumentTitle("members.tags");
  const q = useQuery(memberTagsQueryOptions(true));
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-tags"],
    ready: !q.isLoading,
  });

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
      toast.success(t("members.tags.createdToast"));
      await qc.invalidateQueries({ queryKey: membershipKeys.members.tags() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <ProtectedRoute permission="members.manage_tags" screenCode="SCR-MEM-08">
      <div className="space-y-6">
        <PageHeader
          title={t("members.tags")}
          description={t("members.tags.description")}
          actions={
            <div className="flex items-center gap-2">
              <MembersTourMenu
                currentTourId="members-tags"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back")}
                </Link>
              </Button>
            </div>
          }
        />

        <Card data-tour="members-tags-create">
          <CardHeader>
            <CardTitle className="text-base">{t("members.tags.addTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-5">
            <div className="space-y-1">
              <Label className="text-xs">{t("members.tags.codeLabel")}</Label>
              <Input
                dir="ltr"
                placeholder={t("members.tags.codePlaceholder")}
                value={code}
                onChange={(e) => setCode(e.target.value.toLowerCase())}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("members.tags.nameEnLabel")}</Label>
              <Input
                dir="ltr"
                placeholder={t("members.tags.nameEnPlaceholder")}
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("members.tags.nameArLabel")}</Label>
              <Input
                dir="rtl"
                placeholder={t("members.tags.nameArPlaceholder")}
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">{t("members.tags.colorLabel")}</Label>
              <Input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-9 p-1"
              />
            </div>
            <div className="flex items-end">
              <Button
                disabled={!code || !nameEn || !nameAr || save.isPending}
                onClick={() => save.mutate()}
              >
                <Plus className="size-4" />
                {t("common.create")}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card data-tour="members-tags-list">
          <CardHeader>
            <CardTitle className="text-base">{t("members.tags.configuredTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(q.data ?? []).map((tag) => (
              <div key={tag.id} className="flex items-center justify-between rounded-md border p-3">
                <div className="space-y-1">
                  <Badge style={{ backgroundColor: tag.color, borderColor: tag.color }}>
                    {locale === "ar" ? tag.nameAr : tag.nameEn}
                  </Badge>
                  <p className="font-mono text-xs text-muted-foreground" dir="ltr">
                    {tag.code}
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {t("members.tags.memberCount", {
                    count: formatLocaleNumber(tag.memberCount, locale),
                  })}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
