"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, Eye, Loader2, Printer, Save } from "lucide-react";

import { saveQrPrintTemplate } from "@/app/dashboard/[restaurantSlug]/tables/actions";
import { ActionModal } from "@/components/ui/action-modal";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import {
  QR_PRINT_TEMPLATES,
  type QrPrintTemplate,
} from "@/lib/qr-print-templates";
import { cn } from "@/lib/utils";

export type QrPrintTable = {
  code: string;
  id: string;
  name: string;
  printQrCodeUrl: string;
  tableUrl: string;
};

export function QrPrintStudio({
  initialTemplate,
  initialTableId,
  restaurant,
  tables,
}: {
  initialTemplate: QrPrintTemplate;
  initialTableId?: string;
  restaurant: {
    logoUrl: string | null;
    name: string;
    slug: string;
  };
  tables: QrPrintTable[];
}) {
  const toast = useToast();
  const [template, setTemplate] = useState(initialTemplate);
  const [selectedIds, setSelectedIds] = useState<string[]>(
    initialTableId && tables.some(table => table.id === initialTableId) ? [initialTableId] : tables[0] ? [tables[0].id] : [],
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, startSaving] = useTransition();
  const selectedTables = useMemo(
    () => tables.filter((table) => selectedIds.includes(table.id)),
    [selectedIds, tables],
  );
  const previewTable = selectedTables[0] ?? tables[0] ?? null;

  function toggleTable(id: string) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }

  function saveTemplate() {
    startSaving(async () => {
      const result = await saveQrPrintTemplate({
        restaurantSlug: restaurant.slug,
        template,
      });
      if (result.success) toast.success(result.message);
      else toast.error(result.message);
    });
  }

  async function printSelected() {
    if (!selectedTables.length) {
      toast.error("حداقل یک میز را برای چاپ انتخاب کنید.");
      return;
    }
    const printWindow = window.open("", "_blank", "width=900,height=900");
    if (!printWindow) {
      toast.error("مرورگر پنجره چاپ را مسدود کرده است.");
      return;
    }
    printWindow.document.write(
      buildQrPrintHtml({
        restaurant,
        tables: selectedTables,
        template,
      }),
    );
    printWindow.document.close();
    printWindow.focus();
    await waitForImages(printWindow);
    printWindow.print();
    printWindow.close();
  }

  return (
    <ActionModal
      description="قالب را انتخاب کنید، میزها را مشخص کنید و پیش از چاپ خروجی A6 را بررسی کنید."
      size="xl"
      title="استودیو چاپ QR میزها"
      trigger={
        <>
          <Printer className="size-4" />
          طراحی و چاپ QR
        </>
      }
      triggerVariant="default"
    >
      {previewMode ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">پیش‌نمایش چاپ A6</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {selectedTables.length} میز · یک صفحه مستقل برای هر میز
              </p>
            </div>
            <Button
              onClick={() => setPreviewMode(false)}
              type="button"
              variant="outline"
            >
              بازگشت به تنظیمات
            </Button>
          </div>
          <div className="grid max-h-[58vh] gap-5 overflow-y-auto rounded-xl bg-[#ece9e5] p-5 md:grid-cols-2">
            {selectedTables.map((table) => (
              <QrPrintCard
                key={table.id}
                restaurant={restaurant}
                table={table}
                template={template}
              />
            ))}
          </div>
          <Button className="w-full" onClick={printSelected} type="button">
            <Printer className="size-4" />
            چاپ {selectedTables.length} صفحه
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold">انتخاب قالب</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  برای بزرگ‌نمایی، نشانگر را روی قالب نگه دارید.
                </p>
              </div>
              <Button
                disabled={saving}
                onClick={saveTemplate}
                size="sm"
                type="button"
                variant="outline"
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                ذخیره قالب پیش‌فرض
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {QR_PRINT_TEMPLATES.map((item) => {
                const selected = template.id === item.id;
                return (
                  <button
                    className={cn(
                      "group relative rounded-xl border p-2 text-right transition-all duration-200 hover:z-10 hover:scale-[1.04] hover:shadow-xl",
                      selected
                        ? "border-[#e75c00] bg-[#fff8f3] ring-2 ring-[#e75c00]/15"
                        : "bg-white hover:border-[#e75c00]/30",
                    )}
                    key={item.id}
                    onClick={() => setTemplate(item)}
                    type="button"
                  >
                    {selected ? (
                      <span className="absolute left-3 top-3 z-10 grid size-6 place-items-center rounded-full bg-[#e75c00] text-white">
                        <Check className="size-3.5" />
                      </span>
                    ) : null}
                    <TemplateThumbnail template={item} />
                    <p className="mt-2 px-1 text-sm font-medium">
                      {item.label}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold">انتخاب میزها</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    چاپ گروهی بدون تغییر لینک یا محتوای QR
                  </p>
                </div>
                <button
                  className="text-xs font-medium text-[#e75c00]"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === tables.length
                        ? []
                        : tables.map((table) => table.id),
                    )
                  }
                  type="button"
                >
                  {selectedIds.length === tables.length
                    ? "لغو انتخاب همه"
                    : "انتخاب همه"}
                </button>
              </div>
              <div className="grid max-h-72 gap-2 overflow-y-auto rounded-xl border p-2">
                {tables.map((table) => (
                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 hover:bg-muted/60"
                    key={table.id}
                  >
                    <span>
                      <span className="block text-sm font-medium">
                        {table.name}
                      </span>
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        /{table.code}
                      </span>
                    </span>
                    <input
                      checked={selectedIds.includes(table.id)}
                      className="size-4 accent-[#e75c00]"
                      onChange={() => toggleTable(table.id)}
                      type="checkbox"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <p className="font-semibold">پیش‌نمایش زنده</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  اندازه نمایش کوچک شده؛ خروجی نهایی A6 و QR برابر ۱۲۰۰px است.
                </p>
              </div>
              <div className="rounded-xl bg-[#ece9e5] p-5">
                {previewTable ? (
                  <QrPrintCard
                    restaurant={restaurant}
                    table={previewTable}
                    template={template}
                  />
                ) : (
                  <div className="grid aspect-[105/148] place-items-center rounded-xl border border-dashed bg-white text-sm text-muted-foreground">
                    یک میز انتخاب کنید
                  </div>
                )}
              </div>
            </div>
          </section>

          <Button
            className="w-full"
            disabled={!selectedTables.length}
            onClick={() => setPreviewMode(true)}
            type="button"
          >
            <Eye className="size-4" />
            پیش‌نمایش چاپ ({selectedTables.length})
          </Button>
        </div>
      )}
    </ActionModal>
  );
}

function TemplateThumbnail({ template }: { template: QrPrintTemplate }) {
  return (
    <div
      className="relative mx-auto aspect-[105/148] w-full overflow-hidden p-3"
      style={{
        background: template.background.value,
        backgroundImage: template.background.imageUrl
          ? `url("${template.background.imageUrl}")`
          : undefined,
        backgroundPosition: "center",
        backgroundSize: "cover",
        borderColor: template.border.color,
        borderRadius: Math.max(8, template.border.radius / 2),
        borderStyle:
          template.border.style === "none" ? "none" : template.border.style,
        borderWidth: Math.max(0, template.border.width / 2),
        color: template.textColor,
      }}
    >
      <div className="flex h-full flex-col items-center justify-between text-center">
        <span className="text-[8px] font-semibold">میزینو</span>
        <div className="grid size-16 place-items-center rounded-md bg-white p-1 shadow-sm">
          <div className="size-full bg-[repeating-linear-gradient(45deg,#111_0_2px,#fff_2px_4px)]" />
        </div>
        <span
          className="text-[8px] font-bold"
          style={{ color: template.tableName.color }}
        >
          میز ۱۲
        </span>
      </div>
    </div>
  );
}

function QrPrintCard({
  restaurant,
  table,
  template,
}: {
  restaurant: { logoUrl: string | null; name: string };
  table: QrPrintTable;
  template: QrPrintTemplate;
}) {
  const lower = template.qr.position === "lower-center";
  return (
    <article
      className="relative mx-auto flex aspect-[105/148] w-full max-w-[310px] flex-col overflow-hidden text-center shadow-lg"
      style={{
        background: template.background.value,
        backgroundImage: template.background.imageUrl
          ? `url("${template.background.imageUrl}")`
          : undefined,
        backgroundPosition: "center",
        backgroundSize: "cover",
        borderColor: template.border.color,
        borderRadius: template.border.radius,
        borderStyle:
          template.border.style === "none" ? "none" : template.border.style,
        borderWidth: template.border.width,
        color: template.textColor,
        gap: template.spacing.gap,
        padding: template.spacing.padding,
      }}
    >
      <Logo
        logoUrl={restaurant.logoUrl}
        name={restaurant.name}
        template={template}
      />
      <div className={cn("space-y-1", lower && "mt-auto")}>
        <p className="text-lg font-bold">{restaurant.name}</p>
        <p className="text-xs opacity-70">برای مشاهده منو اسکن کنید</p>
      </div>
      <div
        className={cn(
          "mx-auto grid place-items-center rounded-2xl bg-white p-2 shadow-sm",
          !lower && "my-auto",
        )}
        style={{
          height: Math.min(190, template.qr.size * 0.72),
          width: Math.min(190, template.qr.size * 0.72),
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          alt={`QR ${table.name}`}
          className="size-full"
          src={table.printQrCodeUrl}
        />
      </div>
      {template.tableName.enabled ? (
        <p
          className="text-xl font-black"
          style={{ color: template.tableName.color }}
        >
          {table.name}
        </p>
      ) : null}
      <p className="text-[10px] opacity-60" dir="ltr">
        /{table.code}
      </p>
    </article>
  );
}

function Logo({
  logoUrl,
  name,
  template,
}: {
  logoUrl: string | null;
  name: string;
  template: QrPrintTemplate;
}) {
  if (!template.logo.enabled || template.logo.placement === "none") return null;
  const className =
    template.logo.placement === "badge"
      ? "rounded-full border border-white/30 bg-white/90 p-1 shadow-sm"
      : "rounded-xl object-contain";
  return logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={name}
      className={cn("mx-auto object-contain", className)}
      src={logoUrl}
      style={{
        height: template.logo.size * 0.72,
        width: template.logo.size * 0.72,
      }}
    />
  ) : (
    <span
      className={cn(
        "mx-auto grid place-items-center bg-white/90 font-black text-[#e75c00]",
        className,
      )}
      style={{
        height: template.logo.size * 0.72,
        width: template.logo.size * 0.72,
      }}
    >
      {name.slice(0, 1)}
    </span>
  );
}

function buildQrPrintHtml({
  restaurant,
  tables,
  template,
}: {
  restaurant: { logoUrl: string | null; name: string };
  tables: QrPrintTable[];
  template: QrPrintTemplate;
}) {
  const pages = tables
    .map((table) => {
      const logo =
        template.logo.enabled && template.logo.placement !== "none"
          ? restaurant.logoUrl
            ? `<img class="logo ${template.logo.placement}" src="${escapeHtml(restaurant.logoUrl)}" alt="" />`
            : `<div class="logo fallback ${template.logo.placement}">${escapeHtml(restaurant.name.slice(0, 1))}</div>`
          : "";
      return `<article class="page ${template.qr.position}">
        ${logo}
        <div class="heading">
          <h1>${escapeHtml(restaurant.name)}</h1>
          <p>برای مشاهده منو اسکن کنید</p>
        </div>
        <div class="qr-shell">
          <img class="qr" src="${escapeHtml(table.printQrCodeUrl)}" alt="QR ${escapeHtml(table.name)}" />
        </div>
        ${template.tableName.enabled ? `<h2>${escapeHtml(table.name)}</h2>` : ""}
        <small dir="ltr">/${escapeHtml(table.code)}</small>
      </article>`;
    })
    .join("");
  const borderStyle =
    template.border.style === "none" ? "none" : template.border.style;

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>QR میزهای ${escapeHtml(restaurant.name)}</title>
  <style>
    @page { size: A6 portrait; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; }
    body { font-family: Tahoma, Arial, sans-serif; }
    .page {
      align-items: center;
      background: ${template.background.value};
      ${template.background.imageUrl ? `background-image: url("${escapeCssUrl(template.background.imageUrl)}");` : ""}
      background-position: center;
      background-size: cover;
      border: ${template.border.width}px ${borderStyle} ${template.border.color};
      border-radius: ${template.border.radius}px;
      color: ${template.textColor};
      display: flex;
      flex-direction: column;
      gap: ${template.spacing.gap}px;
      height: 148mm;
      justify-content: flex-start;
      overflow: hidden;
      padding: ${template.spacing.padding}px;
      page-break-after: always;
      text-align: center;
      width: 105mm;
    }
    .page:last-child { page-break-after: auto; }
    .page.lower-center .heading { margin-top: 4mm; }
    .page.lower-center .qr-shell { margin-top: auto; }
    .logo { height: ${template.logo.size}px; object-fit: contain; width: ${template.logo.size}px; }
    .logo.badge { background: rgba(255,255,255,.92); border-radius: 999px; padding: 5px; }
    .logo.top { border-radius: 12px; }
    .logo.fallback { align-items: center; color: #e75c00; display: flex; font-size: 26px; font-weight: 900; justify-content: center; }
    h1 { font-size: 18px; margin: 0; }
    .heading p { font-size: 10px; margin: 5px 0 0; opacity: .72; }
    .qr-shell { background: #fff; border-radius: 16px; box-shadow: 0 4px 20px rgba(0,0,0,.08); padding: 8px; }
    .qr { display: block; height: ${template.qr.size}px; width: ${template.qr.size}px; }
    h2 { color: ${template.tableName.color}; font-size: 24px; margin: 0; }
    small { font-size: 9px; opacity: .62; }
  </style>
</head>
<body>${pages}</body>
</html>`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeCssUrl(value: string) {
  return value.replace(/["\\\n\r]/g, "");
}

async function waitForImages(printWindow: Window) {
  const images = Array.from(printWindow.document.images);
  await Promise.race([
    Promise.all(
      images.map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener("load", () => resolve(), { once: true });
              image.addEventListener("error", () => resolve(), { once: true });
            }),
      ),
    ),
    new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
  ]);
}
