import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { CalendarOff, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createBranchSchema } from "@/features/organization/schemas";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { schedulingKeys } from "@/lib/query-keys";
import {
  createBranchFn,
  deleteBranchClosureFn,
  listBranchClosuresFn,
  listBranchesFn,
  toggleBranchStatusFn,
  updateBranchFn,
  upsertBranchClosureFn,
  type BranchRow,
} from "@/server/functions/organization";

export const Route = createFileRoute("/_app/branches/")({
  head: () => ({ meta: [{ title: `Branches · ${APP_NAME}` }] }),
  component: BranchesPage,
});

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

type DayHours = { open: string; close: string; closed: boolean };

function parseHoursState(raw: Record<string, unknown>): Record<string, DayHours> {
  const out: Record<string, DayHours> = {};
  for (const key of DAY_KEYS) {
    const val = raw?.[key] as
      | { open?: string; close?: string; closed?: boolean }
      | undefined;
    out[key] = {
      open: val?.open ?? "06:00",
      close: val?.close ?? "22:00",
      closed: Boolean(val?.closed),
    };
  }
  return out;
}

function BranchesPage() {
  useDocumentTitle("branches.title");
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [branchCode, setBranchCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState("");
  const [timezone, setTimezone] = React.useState("UTC");

  // Edit dialog state
  const [editing, setEditing] = React.useState<BranchRow | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editCity, setEditCity] = React.useState("");
  const [editTimezone, setEditTimezone] = React.useState("UTC");
  const [editHours, setEditHours] = React.useState<Record<string, DayHours>>(() =>
    parseHoursState({}),
  );

  // Closures dialog state
  const [closureOpen, setClosureOpen] = React.useState(false);
  const [closureBranchId, setClosureBranchId] = React.useState("");
  const [closureType, setClosureType] = React.useState<
    "holiday" | "closure" | "special_hours"
  >("holiday");
  const [closureTitle, setClosureTitle] = React.useState("");
  const [closureStart, setClosureStart] = React.useState("");
  const [closureEnd, setClosureEnd] = React.useState("");
  const [closureFullDay, setClosureFullDay] = React.useState(true);
  const [closureOpenTime, setClosureOpenTime] = React.useState("09:00");
  const [closureCloseTime, setClosureCloseTime] = React.useState("17:00");
  const [closureRecurring, setClosureRecurring] = React.useState(false);

  const query = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const closuresQuery = useQuery({
    queryKey: schedulingKeys.closures(null),
    queryFn: () => listBranchClosuresFn({ data: {} }),
  });

  const createMutation = useMutation({
    mutationFn: createBranchFn,
    onSuccess: async () => {
      toast.success(t("branches.createdToast"));
      setOpen(false);
      setBranchCode("");
      setName("");
      setCity("");
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const updateMutation = useMutation({
    mutationFn: updateBranchFn,
    onSuccess: async () => {
      toast.success(t("branches.updatedToast"));
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const toggleMutation = useMutation({
    mutationFn: toggleBranchStatusFn,
    onSuccess: async () => {
      toast.success(t("branches.statusUpdatedToast"));
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const closureMutation = useMutation({
    mutationFn: upsertBranchClosureFn,
    onSuccess: async () => {
      toast.success(t("branches.closures.savedToast"));
      setClosureOpen(false);
      setClosureTitle("");
      await queryClient.invalidateQueries({
        queryKey: schedulingKeys.closures(null),
      });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const deleteClosureMutation = useMutation({
    mutationFn: deleteBranchClosureFn,
    onSuccess: async () => {
      toast.success(t("branches.closures.removedToast"));
      await queryClient.invalidateQueries({
        queryKey: schedulingKeys.closures(null),
      });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const openEdit = React.useCallback((b: BranchRow) => {
    setEditing(b);
    setEditName(b.name);
    setEditCity(b.city ?? "");
    setEditTimezone(b.timezone);
    setEditHours(parseHoursState(b.operatingHours ?? {}));
  }, []);

  const columns = React.useMemo<ColumnDef<BranchRow>[]>(
    () => [
      {
        accessorKey: "branchCode",
        header: t("branches.colCode"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.branchCode}
          </span>
        ),
      },
      { accessorKey: "name", header: t("branches.colName") },
      {
        accessorKey: "city",
        header: t("branches.colCity"),
        cell: ({ row }) => row.original.city ?? "—",
      },
      {
        accessorKey: "timezone",
        header: t("branches.colTimezone"),
        cell: ({ row }) => <span dir="ltr">{row.original.timezone}</span>,
      },
      {
        id: "hours",
        header: t("branches.colHours"),
        cell: ({ row }) =>
          Object.keys(row.original.operatingHours ?? {}).length > 0 ? (
            <Badge variant="outline">{t("branches.hoursConfigured")}</Badge>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t("branches.hoursNotSet")}
            </span>
          ),
      },
      {
        accessorKey: "status",
        header: t("branches.colStatus"),
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === "active" ? "default" : "secondary"}
          >
            {formatStatusLabel(row.original.status, locale, "branches.status")}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: t("branches.colActions"),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <PermissionGuard permission="branches.update">
              <Button
                size="sm"
                variant="outline"
                onClick={() => openEdit(row.original)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                {t("branches.editHours")}
              </Button>
            </PermissionGuard>
            <PermissionGuard permission="branches.manage">
              <Button
                size="sm"
                variant="outline"
                disabled={toggleMutation.isPending}
                onClick={() =>
                  toggleMutation.mutate({
                    data: {
                      branchId: row.original.id,
                      status:
                        row.original.status === "active" ? "inactive" : "active",
                    },
                  })
                }
              >
                {row.original.status === "active"
                  ? t("branches.deactivate")
                  : t("branches.activate")}
              </Button>
            </PermissionGuard>
          </div>
        ),
      },
    ],
    [locale, openEdit, t, toggleMutation],
  );

  const closureColumns = React.useMemo(
    () => [
      { accessorKey: "branchName", header: t("branches.closures.colBranch") },
      { accessorKey: "title", header: t("branches.closures.colTitle") },
      {
        accessorKey: "closureType",
        header: t("branches.closures.colType"),
        cell: ({
          row,
        }: {
          row: { original: { closureType: string } };
        }) => (
          <Badge variant="outline">
            {formatStatusLabel(
              row.original.closureType,
              locale,
              "branches.closureType",
            )}
          </Badge>
        ),
      },
      {
        id: "dates",
        header: t("branches.closures.colDates"),
        cell: ({
          row,
        }: {
          row: { original: { startDate: string; endDate: string } };
        }) => (
          <span className="whitespace-nowrap">
            {formatLocaleDate(row.original.startDate, locale)}
            {row.original.endDate !== row.original.startDate ? (
              <>
                {" — "}
                {formatLocaleDate(row.original.endDate, locale)}
              </>
            ) : null}
          </span>
        ),
      },
      {
        id: "window",
        header: t("branches.closures.colHours"),
        cell: ({
          row,
        }: {
          row: {
            original: {
              isFullDay: boolean;
              specialOpenTime: string | null;
              specialCloseTime: string | null;
            };
          };
        }) =>
          row.original.isFullDay ? (
            t("branches.closures.fullDayValue")
          ) : (
            <span dir="ltr">
              {row.original.specialOpenTime ?? ""}–
              {row.original.specialCloseTime ?? ""}
            </span>
          ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }: { row: { original: { id: string } } }) => (
          <PermissionGuard permission="branches.update">
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("branches.closures.deleteAria")}
              onClick={() =>
                deleteClosureMutation.mutate({ data: { id: row.original.id } })
              }
            >
              <Trash2 className="size-4 text-destructive" aria-hidden="true" />
            </Button>
          </PermissionGuard>
        ),
      },
    ],
    [deleteClosureMutation, locale, t],
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = createBranchSchema.safeParse({
      branchCode,
      name,
      city: city || undefined,
      timezone,
    });
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("branches.invalidFields"),
      );
      return;
    }
    createMutation.mutate({ data: parsed.data });
  };

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const branches = query.data?.items ?? [];

  return (
    <ProtectedRoute permission="branches.view" screenCode="SCR-BR-01">
      <div className="space-y-6">
        <PageHeader
          title={t("branches.title")}
          description={t("branches.subtitle")}
          actions={
            <PermissionGuard permission="branches.create">
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("branches.newBranch")}
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>{t("branches.createTitle")}</DialogTitle>
                    <DialogDescription>
                      {t("branches.createDescription")}
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreate} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="br-code">{t("branches.codeLabel")}</Label>
                      <Input
                        id="br-code"
                        dir="ltr"
                        placeholder={t("branches.codePlaceholder")}
                        value={branchCode}
                        onChange={(e) =>
                          setBranchCode(e.target.value.toUpperCase())
                        }
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="br-name">{t("branches.nameLabel")}</Label>
                      <Input
                        id="br-name"
                        placeholder={t("branches.namePlaceholder")}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="br-city">{t("branches.cityLabel")}</Label>
                      <Input
                        id="br-city"
                        placeholder={t("branches.cityPlaceholder")}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="br-tz">
                        {t("branches.timezoneLabel")}
                      </Label>
                      <Input
                        id="br-tz"
                        dir="ltr"
                        placeholder={t("branches.timezonePlaceholder")}
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        required
                      />
                    </div>
                    <DialogFooter>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setOpen(false)}
                      >
                        {t("common.cancel")}
                      </Button>
                      <Button type="submit" disabled={createMutation.isPending}>
                        {createMutation.isPending
                          ? t("common.creating")
                          : t("branches.createButton")}
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </PermissionGuard>
          }
        />

        <Tabs defaultValue="branches" className="space-y-4">
          <TabsList>
            <TabsTrigger value="branches">
              {t("branches.tabBranches", {
                count: formatLocaleNumber(branches.length, locale),
              })}
            </TabsTrigger>
            <TabsTrigger value="closures">
              <CalendarOff className="me-1.5 size-4" aria-hidden="true" />
              {t("branches.tabClosures", {
                count: formatLocaleNumber(
                  closuresQuery.data?.length ?? 0,
                  locale,
                ),
              })}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="branches">
            <DataTable
              columns={columns}
              data={branches}
              isLoading={query.isPending}
              emptyMessage={t("branches.empty")}
            />
          </TabsContent>

          <TabsContent value="closures" className="space-y-4">
            <div className="flex justify-end">
              <PermissionGuard permission="branches.update">
                <Dialog open={closureOpen} onOpenChange={setClosureOpen}>
                  <DialogTrigger asChild>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (!closureBranchId && branches[0]) {
                          setClosureBranchId(branches[0].id);
                        }
                      }}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      {t("branches.closures.addButton")}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>
                        {t("branches.closures.dialogTitle")}
                      </DialogTitle>
                      <DialogDescription>
                        {t("branches.closures.dialogDescription")}
                      </DialogDescription>
                    </DialogHeader>
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        closureMutation.mutate({
                          data: {
                            branchId: closureBranchId,
                            closureType,
                            title: closureTitle,
                            startDate: closureStart,
                            endDate: closureEnd || closureStart,
                            isFullDay: closureFullDay,
                            specialOpenTime: !closureFullDay
                              ? closureOpenTime
                              : null,
                            specialCloseTime: !closureFullDay
                              ? closureCloseTime
                              : null,
                            isRecurringYearly: closureRecurring,
                            status: "active",
                          },
                        });
                      }}
                    >
                      <div className="space-y-1">
                        <Label>{t("branches.closures.branchLabel")}</Label>
                        <Select
                          value={closureBranchId}
                          onValueChange={setClosureBranchId}
                        >
                          <SelectTrigger>
                            <SelectValue
                              placeholder={t("branches.closures.selectBranch")}
                            />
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
                      <div className="space-y-1">
                        <Label>{t("branches.closures.typeLabel")}</Label>
                        <Select
                          value={closureType}
                          onValueChange={(v) =>
                            setClosureType(v as typeof closureType)
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="holiday">
                              {t("branches.closureType.holiday")}
                            </SelectItem>
                            <SelectItem value="closure">
                              {t("branches.closureType.closure")}
                            </SelectItem>
                            <SelectItem value="special_hours">
                              {t("branches.closureType.special_hours")}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>{t("branches.closures.titleLabel")}</Label>
                        <Input
                          value={closureTitle}
                          onChange={(e) => setClosureTitle(e.target.value)}
                          placeholder={t("branches.closures.titlePlaceholder")}
                          required
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label>{t("branches.closures.startDateLabel")}</Label>
                          <Input
                            type="date"
                            dir="ltr"
                            value={closureStart}
                            onChange={(e) => setClosureStart(e.target.value)}
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label>{t("branches.closures.endDateLabel")}</Label>
                          <Input
                            type="date"
                            dir="ltr"
                            value={closureEnd || closureStart}
                            onChange={(e) => setClosureEnd(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="cl-fullday"
                          checked={closureFullDay}
                          onCheckedChange={(c) => setClosureFullDay(Boolean(c))}
                        />
                        <Label htmlFor="cl-fullday">
                          {t("branches.closures.fullDayLabel")}
                        </Label>
                      </div>
                      {!closureFullDay && (
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label>
                              {t("branches.closures.specialOpenLabel")}
                            </Label>
                            <Input
                              type="time"
                              dir="ltr"
                              value={closureOpenTime}
                              onChange={(e) =>
                                setClosureOpenTime(e.target.value)
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>
                              {t("branches.closures.specialCloseLabel")}
                            </Label>
                            <Input
                              type="time"
                              dir="ltr"
                              value={closureCloseTime}
                              onChange={(e) =>
                                setClosureCloseTime(e.target.value)
                              }
                            />
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <Checkbox
                          id="cl-yearly"
                          checked={closureRecurring}
                          onCheckedChange={(c) =>
                            setClosureRecurring(Boolean(c))
                          }
                        />
                        <Label htmlFor="cl-yearly">
                          {t("branches.closures.recurringLabel")}
                        </Label>
                      </div>
                      <DialogFooter>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setClosureOpen(false)}
                        >
                          {t("common.cancel")}
                        </Button>
                        <Button
                          type="submit"
                          disabled={closureMutation.isPending}
                        >
                          {t("branches.closures.saveButton")}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              </PermissionGuard>
            </div>
            <DataTable
              data={closuresQuery.data ?? []}
              isLoading={closuresQuery.isPending}
              emptyMessage={t("branches.closures.empty")}
              columns={closureColumns}
            />
          </TabsContent>
        </Tabs>

        <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>{t("branches.edit.title")}</DialogTitle>
              <DialogDescription>
                {t("branches.edit.description")}
              </DialogDescription>
            </DialogHeader>
            {editing && (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  updateMutation.mutate({
                    data: {
                      branchId: editing.id,
                      name: editName,
                      city: editCity || undefined,
                      timezone: editTimezone,
                      operatingHours: editHours,
                    },
                  });
                }}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label>{t("branches.edit.nameLabel")}</Label>
                    <Input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("branches.edit.cityLabel")}</Label>
                    <Input
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("branches.edit.timezoneLabel")}</Label>
                    <Input
                      dir="ltr"
                      value={editTimezone}
                      onChange={(e) => setEditTimezone(e.target.value)}
                      placeholder={t("branches.timezonePlaceholder")}
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2 rounded-md border p-3">
                  <div className="text-sm font-medium">
                    {t("branches.edit.weeklyHoursTitle")}
                  </div>
                  {DAY_KEYS.map((dayKey) => {
                    const dayLabel = t(`branches.day.${dayKey}`);
                    const row = editHours[dayKey]!;
                    return (
                      <div
                        key={dayKey}
                        className="grid grid-cols-12 items-center gap-2 text-sm"
                      >
                        <div className="col-span-3 font-medium">{dayLabel}</div>
                        <div className="col-span-3 flex items-center gap-2">
                          <Checkbox
                            aria-label={t("branches.edit.closedAria", {
                              day: dayLabel,
                            })}
                            checked={row.closed}
                            onCheckedChange={(c) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [dayKey]: {
                                  ...prev[dayKey]!,
                                  closed: Boolean(c),
                                },
                              }))
                            }
                          />
                          <span className="text-xs text-muted-foreground">
                            {t("branches.edit.closed")}
                          </span>
                        </div>
                        <div className="col-span-3">
                          <Input
                            type="time"
                            dir="ltr"
                            aria-label={t("branches.edit.openTimeAria", {
                              day: dayLabel,
                            })}
                            disabled={row.closed}
                            value={row.open}
                            onChange={(e) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [dayKey]: {
                                  ...prev[dayKey]!,
                                  open: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>
                        <div className="col-span-3">
                          <Input
                            type="time"
                            dir="ltr"
                            aria-label={t("branches.edit.closeTimeAria", {
                              day: dayLabel,
                            })}
                            disabled={row.closed}
                            value={row.close}
                            onChange={(e) =>
                              setEditHours((prev) => ({
                                ...prev,
                                [dayKey]: {
                                  ...prev[dayKey]!,
                                  close: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setEditing(null)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" disabled={updateMutation.isPending}>
                    {t("common.save")}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
