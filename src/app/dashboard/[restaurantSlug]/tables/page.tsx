import { selectedForPlan } from "@/lib/free-plan";
import { planEntitlementWhere } from "@/lib/subscriptions";
import Link from "next/link";
import { headers } from "next/headers";
import { Clock3, Eye, Plus, RotateCcw, Save, Trash2 } from "lucide-react";

import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { ExportCsvButton } from "@/components/dashboard/export-csv-button";
import { UpgradeCard } from "@/components/dashboard/upgrade-card";
import { QrPrintStudio } from "@/components/qr-print/qr-print-studio";
import { ActionModal } from "@/components/ui/action-modal";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel, formatLocalizedDateTime } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderUrl } from "@/lib/public-order";
import { qrCodeDataUrl } from "@/lib/qr-code-image";
import { parseQrPrintTemplate } from "@/lib/qr-print-templates";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { EmptyState, SectionHeading } from "../_components/restaurant-ui";
import { deleteTable, resetTableSession, saveTable, toggleTableStatus } from "./actions";
import { CopyTableLinkButton } from "./table-card-actions";

export default async function RestaurantTablesPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams?: Promise<{ printTable?: string }>;
}) {
  const { restaurantSlug } = await params;
  const requestedPrintTable = (await searchParams)?.printTable;
  const access = await requireStaffFeatureAccess(restaurantSlug, "tables");
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "127.0.0.1:3101";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  const baseUrl = `${protocol}://${host}`;

  const now = new Date();
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: access.restaurant.id },
    select: {
      id: true,
      logoUrl: true,
      name: true,
      slug: true,
      locale: true,
      timezone: true,
      tables: {
        orderBy: { code: "asc" },
        include: {
          sessions: {
            orderBy: { startedAt: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
              startedAt: true,
              endedAt: true,
              lastActivityAt: true,
            },
          },
        },
      },
      subscriptions: {
        where: {
          ...planEntitlementWhere(),
        },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          selection:true,
          plan: {
            select: {
              allowTableManagement: true,
              allowQRCode: true,
              maxTables: true,
            },
          },
        },
      },
      themeSetting: {
        select: { qrPrintTemplate: true },
      },
    },
  });

  const currentPlan = restaurant.subscriptions[0]?.plan ?? null;
  const maxTables = currentPlan?.maxTables;
  const canManageTables = currentPlan?.allowTableManagement === true;
  const canUseQr = currentPlan?.allowQRCode === true;
  const canCreateTable = canManageTables && (maxTables === null || maxTables === undefined || restaurant.tables.length < maxTables);

  if (!canManageTables) {
    return (
      <UpgradeCard
        feature="tableManagement"
        href={`/dashboard/${restaurant.slug}/billing`}
      />
    );
  }

  const tableLinks = await Promise.all(selectedForPlan(restaurant.tables,restaurant.subscriptions[0]?.selection,"tables",maxTables??null).map(async (table) => {
    const tableUrl = buildPublicOrderUrl(baseUrl, restaurant.slug, table.publicToken);
    return { ...table, tableUrl, qrCodeUrl: canUseQr ? await qrCodeDataUrl(tableUrl) : null };
  }));
  const printTables = tableLinks.flatMap(({ code, id, name, tableUrl, qrCodeUrl }) =>
    qrCodeUrl ? [{ code, id, name, tableUrl, printQrCodeUrl: qrCodeUrl }] : []);
  const initialPrintTableId = tableLinks.find(table => table.id === requestedPrintTable && table.status === "ACTIVE")?.id;

  return (
    <div className="space-y-8">
      <SectionHeading
        title="میزها"
        description="میزها، QR، لینک عمومی و وضعیت session هر میز را مدیریت کنید."
        action={
          <div className="flex scroll-mt-20 flex-wrap gap-2" id="table-qr-print">
            <ExportCsvButton href={`/api/dashboard/${restaurant.slug}/exports/tables`} />
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/reservations`}>رزرو میز و رویداد</Link></Button>
            {canUseQr ? (
              <QrPrintStudio
                key={initialPrintTableId ?? "table-print"}
                initialTableId={initialPrintTableId}
                initialTemplate={parseQrPrintTemplate(
                  restaurant.themeSetting?.qrPrintTemplate,
                )}
                restaurant={{
                  logoUrl: restaurant.logoUrl,
                  name: restaurant.name,
                  slug: restaurant.slug,
                }}
                tables={printTables}
              />
            ) : null}
            <ActionModal
            title="ایجاد میز"
            description="برای هر میز یک کد یکتا تعریف کنید. این کد در لینک QR استفاده می‌شود."
            trigger={
              <>
                <Plus className="size-4" />
                میز جدید
              </>
            }
            triggerVariant="default"
            triggerClassName={!canCreateTable ? "pointer-events-none opacity-50" : undefined}
          >
            {canCreateTable ? (
              <TableForm restaurantSlug={restaurant.slug} />
            ) : (
              <p className="text-sm text-muted-foreground">
                ایجاد میز در پلن فعلی فعال نیست یا سقف تعداد میزها پر شده است. برای استفاده، پلن را ارتقا دهید.
              </p>
            )}
            </ActionModal>
          </div>
        }
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {tableLinks.length > 0 ? (
          tableLinks.map((table) => {
            const activeSession = table.sessions.find((session) => session.status === "ACTIVE") ?? null;
            const latestSession = table.sessions[0] ?? null;
            const derivedStatus = table.status === "DISABLED" ? "DISABLED" : activeSession ? "ACTIVE" : "IDLE";
            const { tableUrl, qrCodeUrl } = table;
            const sessionMinutes = activeSession
              ? Math.max(0, Math.floor((now.getTime() - activeSession.startedAt.getTime()) / 60000))
              : null;

            return (
              <Card key={table.id}>
                <CardHeader className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>{table.name}</CardTitle>
                      <CardDescription>کد /{table.code}</CardDescription>
                    </div>
                    <StatusBadge status={derivedStatus} />
                  </div>
                  {qrCodeUrl ? (
                    <div className="flex items-center justify-center rounded-2xl border bg-white p-4">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img alt={`${table.name} QR code`} className="size-40" src={qrCodeUrl} />
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="rounded-2xl border bg-muted/20 p-3 text-sm">
                    {activeSession ? (
                      <div className="space-y-1">
                        <p className="font-medium">نشست فعال</p>
                        <p className="text-muted-foreground">
                          شروع: {formatLocalizedDateTime(activeSession.startedAt, { locale: restaurant.locale, timeZone: restaurant.timezone })}
                        </p>
                        <p className="text-muted-foreground">مدت: {sessionMinutes} دقیقه</p>
                      </div>
                    ) : latestSession ? (
                      <div className="space-y-1">
                        <p className="font-medium">آخرین session</p>
                        <p className="text-muted-foreground">
                          {formatLocalizedDateTime(latestSession.lastActivityAt, { locale: restaurant.locale, timeZone: restaurant.timezone })}
                        </p>
                      </div>
                    ) : (
                      <p className="text-muted-foreground">هنوز session برای این میز ثبت نشده است.</p>
                    )}
                  </div>

                  {canUseQr ? (
                    <p className="break-all text-sm text-muted-foreground">{tableUrl}</p>
                  ) : (
                    <p className="rounded-2xl border border-primary/35 bg-accent p-3 text-sm text-accent-foreground">
                      QR در پلن فعلی فعال نیست. برای استفاده، پلن را ارتقا دهید.
                    </p>
                  )}

                  {canUseQr ? (
                    <div className="flex flex-wrap gap-2">

                      <Button asChild size="sm" variant="outline">
                        <a href={tableUrl} rel="noreferrer" target="_blank">
                          <Eye className="size-4" /> باز کردن
                        </a>
                      </Button>
                      <CopyTableLinkButton url={tableUrl} />
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2 border-t pt-4">
                    {canManageTables ? (
                      <ActionModal title="ویرایش میز" trigger="ویرایش" triggerSize="sm">
                        <TableForm restaurantSlug={restaurant.slug} table={table} />
                      </ActionModal>
                    ) : null}
                    <ActionForm action={toggleTableStatus}>
                      <input name="restaurantSlug" type="hidden" value={restaurant.slug} />
                      <input name="tableId" type="hidden" value={table.id} />
                      <Button disabled={!canManageTables} size="sm" type="submit" variant="secondary">
                        {table.status === "ACTIVE" ? "غیرفعال کردن" : "فعال کردن"}
                      </Button>
                    </ActionForm>
                    <ActionForm action={resetTableSession}>
                      <input name="restaurantSlug" type="hidden" value={restaurant.slug} />
                      <input name="tableId" type="hidden" value={table.id} />
                      <Button disabled={!canManageTables || !activeSession} size="sm" type="submit" variant="outline">
                        <RotateCcw className="size-4" />
                        بازنشانی
                      </Button>
                    </ActionForm>
                    <ActionForm action={deleteTable}>
                      <input name="restaurantSlug" type="hidden" value={restaurant.slug} />
                      <input name="tableId" type="hidden" value={table.id} />
                      <ConfirmSubmitButton confirmMessage="این میز و sessionهای آن حذف می‌شوند. سفارش‌های قبلی بدون میز باقی می‌مانند." disabled={!canManageTables} size="sm" variant="destructive">
                        <Trash2 className="size-4" />
                        حذف
                      </ConfirmSubmitButton>
                    </ActionForm>
                  </div>
                </CardContent>
              </Card>
            );
          })
        ) : (
          <div className="md:col-span-2 xl:col-span-3">
            <EmptyState title="میزی ثبت نشده" description="بعد از ایجاد میزها، QR و وضعیت session اینجا نمایش داده می‌شود." />
          </div>
        )}
      </div>
    </div>
  );
}

function TableForm({
  restaurantSlug,
  table,
}: {
  restaurantSlug: string;
  table?: {
    id: string;
    name: string;
    code: string;
  };
}) {
  return (
    <ActionForm action={saveTable} className="space-y-5">
      <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
      <input name="tableId" type="hidden" value={table?.id ?? ""} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="table-name">نام میز</Label>
          <Input id="table-name" name="name" defaultValue={table?.name ?? ""} placeholder="مثلاً میز ۱" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="table-code">کد میز</Label>
          <Input id="table-code" name="code" defaultValue={table?.code ?? ""} placeholder="table-1" required />
        </div>
      </div>
      <Button type="submit">
        <Save className="size-4" />
        ذخیره میز
      </Button>
    </ActionForm>
  );
}

function StatusBadge({ status }: { status: "ACTIVE" | "IDLE" | "DISABLED" }) {
  if (status === "ACTIVE") {
    return (
      <Badge>
        <Clock3 className="me-1 size-3" />
        فعال
      </Badge>
    );
  }

  if (status === "DISABLED") {
    return <Badge variant="outline">{formatDisplayLabel("DISABLED")}</Badge>;
  }

  return <Badge variant="outline">آزاد</Badge>;
}
