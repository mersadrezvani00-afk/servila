"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Eye,
  Palette,
  Printer,
  QrCode,
  SlidersHorizontal,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { type QrPrintTemplate } from "@/lib/qr-print-templates";

import { cn } from "@/lib/utils";

type MainMenuQrStudioProps = {
  canUseQr: boolean;
  menuUrl: string;
  qrCodeUrl: string;
  restaurant: {
    logoUrl: string | null;
    name: string;
    slug: string;
  };
};

type MainMenuQrDesign = {
  description: string;
  id: string;
  isSimple?: boolean;
  label: string;
  template: QrPrintTemplate;
};

type QrCustomSettings = {
  accentColor: string;
  backgroundColor: string;
  borderColor: string;
  borderRadius: number;
  padding: number;
  qrSize: number;
  showLogo: boolean;
  showRestaurantName: boolean;
  showSubtitle: boolean;
  textColor: string;
};

const PRINT_WIDTH = 1240;
const PRINT_HEIGHT = 1748;
const SIMPLE_PRINT_SIZE = 1200;

const SIMPLE_MENU_TEMPLATE: QrPrintTemplate = {
  background: { imageUrl: null, value: "#ffffff" },
  border: { color: "#ffffff", radius: 0, style: "none", width: 0 },
  id: "main-menu-simple",
  label: "حالت ساده",
  logo: { enabled: false, placement: "none", size: 64 },
  qr: { position: "center", size: 320 },
  spacing: { gap: 0, padding: 0 },
  tableName: { color: "#111827", enabled: false },
  textColor: "#111827",
  version: 1,
};

const ADVANCED_MENU_TEMPLATE: QrPrintTemplate = {
  background: { imageUrl: null, value: "#fff7f1" },
  border: { color: "#e75c00", radius: 28, style: "solid", width: 2 },
  id: "main-menu-custom",
  label: "طراحی سفارشی",
  logo: { enabled: true, placement: "badge", size: 70 },
  qr: { position: "center", size: 230 },
  spacing: { gap: 16, padding: 28 },
  tableName: { color: "#e75c00", enabled: false },
  textColor: "#171717",
  version: 1,
};

const DEFAULT_CUSTOM_SETTINGS: QrCustomSettings = {
  accentColor: "#e75c00",
  backgroundColor: "#fff7f1",
  borderColor: "#e75c00",
  borderRadius: 28,
  padding: 28,
  qrSize: 230,
  showLogo: true,
  showRestaurantName: true,
  showSubtitle: true,
  textColor: "#171717",
};

const MAIN_MENU_QR_DESIGNS: MainMenuQrDesign[] = [
  {
    description: "خروجی فقط شامل خود QR است؛ مناسب وقتی می‌خواهید QR را داخل طراحی جداگانه استفاده کنید.",
    id: SIMPLE_MENU_TEMPLATE.id,
    isSimple: true,
    label: "ساده / QR خالی",
    template: SIMPLE_MENU_TEMPLATE,
  },
  {
    description: "طراحی چاپی با رنگ، لوگو، متن، کادر، فاصله و اندازه قابل تنظیم.",
    id: ADVANCED_MENU_TEMPLATE.id,
    label: "طراحی سفارشی",
    template: ADVANCED_MENU_TEMPLATE,
  },
];
export function MainMenuQrStudio({
  canUseQr,
  menuUrl,
  qrCodeUrl,
  restaurant,
}: MainMenuQrStudioProps) {
  const toast = useToast();
  const [selectedDesignId, setSelectedDesignId] = useState(
    MAIN_MENU_QR_DESIGNS[0].id,
  );
  const [customSettings, setCustomSettings] = useState<QrCustomSettings>(
    DEFAULT_CUSTOM_SETTINGS,
  );
  const selectedBaseDesign = useMemo(
    () =>
      MAIN_MENU_QR_DESIGNS.find((design) => design.id === selectedDesignId) ??
      MAIN_MENU_QR_DESIGNS[0],
    [selectedDesignId],
  );
  const selectedDesign = useMemo(
    () => applyCustomSettings(selectedBaseDesign, customSettings),
    [customSettings, selectedBaseDesign],
  );

  async function copyMenuUrl() {
    try {
      await navigator.clipboard.writeText(menuUrl);
      toast.success("لینک منوی اصلی کپی شد.");
    } catch {
      toast.error("کپی لینک انجام نشد.");
    }
  }

  function downloadPrintSvg() {
    if (!canUseQr) {
      toast.error("QR در پلن فعلی فعال نیست.");
      return;
    }

    const svg = buildMainMenuQrSvg({
      design: selectedDesign,
      qrCodeUrl,
      restaurant: {
        ...restaurant,
        logoUrl: normalizeAssetUrl(restaurant.logoUrl),
      },
      settings: customSettings,
    });
    downloadBlob(
      new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
      `${restaurant.slug}-main-menu-qr-${selectedDesign.id}.svg`,
    );
    toast.success("فایل SVG چاپی آماده دانلود شد.");
  }

  async function downloadPrintPng() {
    if (!canUseQr) {
      toast.error("QR در پلن فعلی فعال نیست.");
      return;
    }

    try {
      const normalizedLogoUrl = normalizeAssetUrl(restaurant.logoUrl);
      const [qrDataUrl, logoDataUrl] = await Promise.all([
        imageUrlToDataUrl(qrCodeUrl),
        normalizedLogoUrl
          ? imageUrlToDataUrl(normalizedLogoUrl).catch(() => null)
          : Promise.resolve(null),
      ]);
      const svg = buildMainMenuQrSvg({
        design: selectedDesign,
        qrCodeUrl: qrDataUrl,
        restaurant: {
          ...restaurant,
          logoUrl: logoDataUrl,
        },
        settings: customSettings,
      });
      const exportSize = getExportSize(selectedDesign);
      const pngBlob = await svgToPngBlob(svg, exportSize);
      downloadBlob(
        pngBlob,
        `${restaurant.slug}-main-menu-qr-${selectedDesign.id}-${exportSize.width}x${exportSize.height}.png`,
      );
      toast.success("PNG چاپی QR با کیفیت بالا دانلود شد.");
    } catch {
      toast.info("دانلود PNG ممکن نبود؛ فایل SVG چاپی جایگزین شد.");
      downloadPrintSvg();
    }
  }

  async function printPreview() {
    if (!canUseQr) {
      toast.error("QR در پلن فعلی فعال نیست.");
      return;
    }

    const printWindow = window.open("", "_blank", "width=900,height=900");
    if (!printWindow) {
      toast.error("مرورگر پنجره چاپ را مسدود کرد.");
      return;
    }
    printWindow.document.write(
      buildMainMenuQrPrintHtml({
        design: selectedDesign,
        qrCodeUrl,
        restaurant: {
          ...restaurant,
          logoUrl: normalizeAssetUrl(restaurant.logoUrl),
        },
        settings: customSettings,
      }),
    );
    printWindow.document.close();
    printWindow.focus();
    await waitForImages(printWindow);
    printWindow.print();
  }

  return (
    <Card>
      <CardHeader className="border-b py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <QrCode className="size-5 text-primary" />
              QR منوی اصلی
            </CardTitle>
            <CardDescription>
              طرح چاپی را انتخاب کنید، تنظیمات دلخواه را اعمال کنید و خروجی باکیفیت بگیرید.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <a href={menuUrl} rel="noreferrer" target="_blank">
                <Eye className="size-4" />
                باز کردن منو
              </a>
            </Button>
            <Button onClick={copyMenuUrl} size="sm" type="button" variant="outline">
              <Copy className="size-4" />
              کپی لینک
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="grid gap-4 p-4 lg:grid-cols-[280px_1fr]">
        <section className="space-y-3">
          <div className="rounded-2xl bg-muted/35 p-3">
            {canUseQr ? (
              <MainMenuQrPreview
                design={selectedDesign}
                qrCodeUrl={qrCodeUrl}
                restaurant={restaurant}
                settings={customSettings}
              />
            ) : (
              <div className="grid aspect-[105/148] place-items-center rounded-2xl border border-orange-200 bg-orange-50 p-6 text-center text-sm text-orange-700">
                QR در پلن فعلی فعال نیست.
              </div>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <Button disabled={!canUseQr} onClick={downloadPrintPng} size="sm" type="button">
              <Download className="size-4" />
              PNG
            </Button>
            <Button
              disabled={!canUseQr}
              onClick={downloadPrintSvg}
              size="sm"
              type="button"
              variant="outline"
            >
              <Download className="size-4" />
              SVG
            </Button>
            <Button
              disabled={!canUseQr}
              onClick={printPreview}
              size="sm"
              type="button"
              variant="outline"
            >
              <Printer className="size-4" />
              چاپ
            </Button>
          </div>
          <p className="text-xs leading-6 text-muted-foreground">
            حالت ساده خروجی مربع 1200×1200 فقط QR می‌دهد. سایر طرح‌ها خروجی A6 با ابعاد 1240×1748 دارند.
          </p>
        </section>

        <section className="space-y-3">
          <div>
            <p className="font-semibold">طرح و تنظیمات خروجی</p>
            <p className="mt-1 text-sm text-muted-foreground">
              خروجی فایل شامل لینک و برچسب «منوی اصلی» نیست؛ فقط QR و در صورت انتخاب، برند رستوران چاپ می‌شود.
            </p>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {MAIN_MENU_QR_DESIGNS.map((design) => {
              const selected = selectedBaseDesign.id === design.id;
              return (
                <button
                  className={cn(
                    "group relative rounded-xl border p-2 text-right transition-all duration-200 hover:border-primary/40 hover:shadow-sm",
                    selected
                      ? "border-primary bg-primary/5 ring-2 ring-primary/15"
                      : "bg-card",
                  )}
                  key={design.id}
                  onClick={() => setSelectedDesignId(design.id)}
                  type="button"
                >
                  {selected ? (
                    <span className="absolute left-2 top-2 z-10 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                      <Check className="size-3" />
                    </span>
                  ) : null}
                  <DesignThumbnail design={design} />
                  <p className="mt-2 truncate text-xs font-semibold">{design.label}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-5 text-muted-foreground">
                    {design.description}
                  </p>
                </button>
              );
            })}
          </div>

          {!selectedBaseDesign.isSimple ? (
          <details className="rounded-2xl border bg-muted/20 p-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold">
              <SlidersHorizontal className="size-4 text-primary" />
              تنظیمات پیشرفته خروجی
            </summary>
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <ColorControl
                label="رنگ پس‌زمینه"
                value={customSettings.backgroundColor}
                onChange={(value) => updateSetting(setCustomSettings, "backgroundColor", value)}
              />
              <ColorControl
                label="رنگ متن"
                value={customSettings.textColor}
                onChange={(value) => updateSetting(setCustomSettings, "textColor", value)}
              />
              <ColorControl
                label="رنگ کادر"
                value={customSettings.borderColor}
                onChange={(value) => updateSetting(setCustomSettings, "borderColor", value)}
              />
              <ColorControl
                label="رنگ تاکید"
                value={customSettings.accentColor}
                onChange={(value) => updateSetting(setCustomSettings, "accentColor", value)}
              />
              <RangeControl
                label="اندازه QR"
                max={320}
                min={180}
                value={customSettings.qrSize}
                onChange={(value) => updateSetting(setCustomSettings, "qrSize", value)}
              />
              <RangeControl
                label="گردی کادر"
                max={48}
                min={0}
                value={customSettings.borderRadius}
                onChange={(value) => updateSetting(setCustomSettings, "borderRadius", value)}
              />
              <RangeControl
                label="فاصله داخلی"
                max={64}
                min={16}
                value={customSettings.padding}
                onChange={(value) => updateSetting(setCustomSettings, "padding", value)}
              />
              <ToggleControl
                checked={customSettings.showLogo}
                label="نمایش لوگو"
                onChange={(checked) => updateSetting(setCustomSettings, "showLogo", checked)}
              />
              <ToggleControl
                checked={customSettings.showRestaurantName}
                label="نمایش نام رستوران"
                onChange={(checked) => updateSetting(setCustomSettings, "showRestaurantName", checked)}
              />
              <ToggleControl
                checked={customSettings.showSubtitle}
                label="نمایش متن راهنما"
                onChange={(checked) => updateSetting(setCustomSettings, "showSubtitle", checked)}
              />
            </div>
          </details>
          ) : (
            <div className="rounded-2xl border border-dashed bg-muted/20 p-4 text-sm leading-7 text-muted-foreground">
              حالت ساده تنظیمات اضافه ندارد؛ خروجی آن فقط خود QR با کیفیت 1200×1200 است.
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

function applyCustomSettings(
  design: MainMenuQrDesign,
  settings: QrCustomSettings,
): MainMenuQrDesign {
  if (design.isSimple) return design;

  return {
    ...design,
    template: {
      ...design.template,
      background: { ...design.template.background, value: settings.backgroundColor },
      border: {
        ...design.template.border,
        color: settings.borderColor,
        radius: settings.borderRadius,
      },
      logo: {
        ...design.template.logo,
        enabled: settings.showLogo,
      },
      qr: {
        ...design.template.qr,
        size: settings.qrSize,
      },
      spacing: {
        ...design.template.spacing,
        padding: settings.padding,
      },
      tableName: {
        ...design.template.tableName,
        color: settings.accentColor,
      },
      textColor: settings.textColor,
    },
  };
}

function MainMenuQrPreview({
  design,
  qrCodeUrl,
  restaurant,
  settings,
}: {
  design: MainMenuQrDesign;
  qrCodeUrl: string;
  restaurant: MainMenuQrStudioProps["restaurant"];
  settings: QrCustomSettings;
}) {
  const template = design.template;
  const lower = template.qr.position === "lower-center";

  if (design.isSimple) {
    return (
      <article className="mx-auto grid aspect-square max-w-[220px] place-items-center rounded-xl bg-white p-2 shadow-sm ring-1 ring-border">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="QR منوی اصلی" className="size-full" src={qrCodeUrl} />
      </article>
    );
  }

  return (
    <article
      className="relative mx-auto flex aspect-[105/148] max-w-[230px] flex-col overflow-hidden text-center shadow-sm"
      style={{
        background: template.background.value,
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
      <PreviewLogo restaurant={restaurant} settings={settings} template={template} />
      {settings.showRestaurantName || settings.showSubtitle ? (
        <div className={cn("space-y-1", lower && "mt-auto")}>
          {settings.showRestaurantName ? (
            <p className="text-base font-black">{restaurant.name}</p>
          ) : null}
          {settings.showSubtitle ? (
            <p className="text-[11px] opacity-75">برای مشاهده منوی آنلاین اسکن کنید</p>
          ) : null}
        </div>
      ) : null}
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
        <img alt="QR منوی اصلی" className="size-full" src={qrCodeUrl} />
      </div>
    </article>
  );
}

function DesignThumbnail({ design }: { design: MainMenuQrDesign }) {
  const template = design.template;
  return (
    <div
      className="relative h-24 overflow-hidden p-2 transition-transform duration-200 group-hover:scale-[1.02]"
      style={{
        background: template.background.value,
        borderColor: template.border.color,
        borderRadius: Math.max(8, template.border.radius / 2),
        borderStyle:
          template.border.style === "none" ? "none" : template.border.style,
        borderWidth: Math.max(0, template.border.width / 2),
        color: template.textColor,
      }}
    >
      <div className="grid h-full place-items-center text-center">
        <div className="grid size-12 place-items-center rounded-lg bg-white p-1 shadow-sm">
          <div className="size-full rounded bg-[repeating-linear-gradient(45deg,#111_0_2px,#fff_2px_4px)]" />
        </div>
      </div>
    </div>
  );
}

function PreviewLogo({
  restaurant,
  settings,
  template,
}: {
  restaurant: MainMenuQrStudioProps["restaurant"];
  settings: QrCustomSettings;
  template: QrPrintTemplate;
}) {
  if (!settings.showLogo || !template.logo.enabled || template.logo.placement === "none") return null;
  const className =
    template.logo.placement === "badge"
      ? "rounded-full border border-white/30 bg-white/90 p-1 shadow-sm"
      : "rounded-xl object-contain";

  return restaurant.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt={restaurant.name}
      className={cn("mx-auto object-contain", className)}
      src={restaurant.logoUrl}
      style={{
        height: template.logo.size * 0.62,
        width: template.logo.size * 0.62,
      }}
    />
  ) : (
    <span
      className={cn(
        "mx-auto grid place-items-center bg-white/90 font-black",
        className,
      )}
      style={{
        color: settings.accentColor,
        height: template.logo.size * 0.62,
        width: template.logo.size * 0.62,
      }}
    >
      {restaurant.name.slice(0, 1)}
    </span>
  );
}

function ColorControl({
  label,
  onChange,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className="space-y-1 text-xs font-medium">
      <span className="flex items-center gap-1.5">
        <Palette className="size-3.5 text-primary" />
        {label}
      </span>
      <input
        className="h-10 w-full rounded-lg border bg-background p-1"
        onChange={(event) => onChange(event.target.value)}
        type="color"
        value={value}
      />
    </label>
  );
}

function RangeControl({
  label,
  max,
  min,
  onChange,
  value,
}: {
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  value: number;
}) {
  return (
    <label className="space-y-1 text-xs font-medium">
      <span className="flex items-center justify-between gap-2">
        {label}
        <span className="text-muted-foreground">{value}</span>
      </span>
      <input
        className="w-full accent-primary"
        max={max}
        min={min}
        onChange={(event) => onChange(Number(event.target.value))}
        type="range"
        value={value}
      />
    </label>
  );
}

function ToggleControl({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex h-10 items-center justify-between gap-3 rounded-lg border bg-background px-3 text-xs font-medium">
      {label}
      <input
        checked={checked}
        className="size-4 accent-primary"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
    </label>
  );
}

function updateSetting<Key extends keyof QrCustomSettings>(
  setCustomSettings: React.Dispatch<React.SetStateAction<QrCustomSettings>>,
  key: Key,
  value: QrCustomSettings[Key],
) {
  setCustomSettings((current) => ({ ...current, [key]: value }));
}

function buildMainMenuQrSvg({
  design,
  qrCodeUrl,
  restaurant,
  settings,
}: {
  design: MainMenuQrDesign;
  qrCodeUrl: string;
  restaurant: MainMenuQrStudioProps["restaurant"];
  settings: QrCustomSettings;
}) {
  const exportSize = getExportSize(design);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${exportSize.width}" height="${exportSize.height}" viewBox="0 0 ${exportSize.width} ${exportSize.height}">
  <foreignObject width="100%" height="100%">
    ${buildMainMenuQrMarkup({ design, qrCodeUrl, restaurant, mode: "svg", settings })}
  </foreignObject>
</svg>`;
}

function buildMainMenuQrPrintHtml({
  design,
  qrCodeUrl,
  restaurant,
  settings,
}: {
  design: MainMenuQrDesign;
  qrCodeUrl: string;
  restaurant: MainMenuQrStudioProps["restaurant"];
  settings: QrCustomSettings;
}) {
  const pageSize = design.isSimple ? "120mm 120mm" : "A6 portrait";
  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>QR ${escapeHtml(restaurant.name)}</title>
  <style>
    @page { size: ${pageSize}; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; }
    body { background: #f4f4f5; font-family: Tahoma, Arial, sans-serif; }
    .print-wrap { align-items: center; display: flex; min-height: 100vh; justify-content: center; }
  </style>
</head>
<body>
  <div class="print-wrap">
    ${buildMainMenuQrMarkup({ design, qrCodeUrl, restaurant, mode: "print", settings })}
  </div>
</body>
</html>`;
}

function buildMainMenuQrMarkup({
  design,
  mode,
  qrCodeUrl,
  restaurant,
  settings,
}: {
  design: MainMenuQrDesign;
  mode: "print" | "svg";
  qrCodeUrl: string;
  restaurant: MainMenuQrStudioProps["restaurant"];
  settings: QrCustomSettings;
}) {
  const template = design.template;
  const exportSize = getExportSize(design);
  const width = mode === "svg" ? `${exportSize.width}px` : design.isSimple ? "120mm" : "105mm";
  const height = mode === "svg" ? `${exportSize.height}px` : design.isSimple ? "120mm" : "148mm";
  const scale = mode === "svg" ? 3.35 : 1;

  if (design.isSimple) {
    return `<div xmlns="http://www.w3.org/1999/xhtml" style="${styleAttr({
      alignItems: "center",
      background: "#ffffff",
      boxSizing: "border-box",
      display: "flex",
      height,
      justifyContent: "center",
      overflow: "hidden",
      padding: "0",
      width,
    })}">
      <img src="${escapeHtml(qrCodeUrl)}" alt="QR" style="${styleAttr({ display: "block", height: "100%", width: "100%" })}" />
    </div>`;
  }

  const padding = Math.min(template.spacing.padding * scale, mode === "svg" ? 96 : template.spacing.padding);
  const gap = Math.min(template.spacing.gap * scale, mode === "svg" ? 44 : template.spacing.gap);
  const qrSize = Math.min(template.qr.size * scale, mode === "svg" ? 650 : template.qr.size);
  const qrShellPadding = Math.min(10 * scale, mode === "svg" ? 34 : 10);
  const logoSize = Math.min(template.logo.size * scale, mode === "svg" ? 150 : template.logo.size);
  const logoPadding = Math.min(6 * scale, mode === "svg" ? 14 : 6);
  const titleFontSize = Math.min(24 * scale, mode === "svg" ? 76 : 24);
  const subtitleFontSize = Math.min(12 * scale, mode === "svg" ? 38 : 12);
  const subtitleMarginTop = Math.min(8 * scale, mode === "svg" ? 22 : 8);
  const borderRadius = Math.min(template.border.radius * scale, mode === "svg" ? 92 : template.border.radius);
  const borderWidth = Math.min(template.border.width * scale, mode === "svg" ? 8 : template.border.width);
  const shellRadius = Math.min(18 * scale, mode === "svg" ? 54 : 18);
  const logoRadius = Math.min(14 * scale, mode === "svg" ? 38 : 14);
  const logoLetterFont = Math.min(28 * scale, mode === "svg" ? 72 : 28);
  const borderStyle =
    template.border.style === "none" ? "none" : template.border.style;
  const lower = template.qr.position === "lower-center";
  const logo =
    settings.showLogo && template.logo.enabled && template.logo.placement !== "none"
      ? restaurant.logoUrl
        ? `<img src="${escapeHtml(restaurant.logoUrl)}" alt="" style="${styleAttr({
            background: template.logo.placement === "badge" ? "rgba(255,255,255,.92)" : "transparent",
            borderRadius: template.logo.placement === "badge" ? "999px" : `${logoRadius}px`,
            boxSizing: "border-box",
            height: `${logoSize}px`,
            objectFit: "contain",
            padding: template.logo.placement === "badge" ? `${logoPadding}px` : "0",
            width: `${logoSize}px`,
          })}" />`
        : `<div style="${styleAttr({
            alignItems: "center",
            background: "rgba(255,255,255,.92)",
            borderRadius: template.logo.placement === "badge" ? "999px" : `${logoRadius}px`,
            boxSizing: "border-box",
            color: settings.accentColor,
            display: "flex",
            fontSize: `${logoLetterFont}px`,
            fontWeight: "900",
            height: `${logoSize}px`,
            justifyContent: "center",
            width: `${logoSize}px`,
          })}">${escapeHtml(restaurant.name.slice(0, 1))}</div>`
      : "";
  const heading =
    settings.showRestaurantName || settings.showSubtitle
      ? `<div style="${styleAttr({ marginTop: lower ? `${Math.min(12 * scale, mode === "svg" ? 34 : 12)}px` : "0" })}">
          ${settings.showRestaurantName ? `<h1 style="${styleAttr({ fontSize: `${titleFontSize}px`, fontWeight: "900", lineHeight: "1.2", margin: "0" })}">${escapeHtml(restaurant.name)}</h1>` : ""}
          ${settings.showSubtitle ? `<p style="${styleAttr({ fontSize: `${subtitleFontSize}px`, lineHeight: "1.4", margin: `${subtitleMarginTop}px 0 0`, opacity: ".75" })}">برای مشاهده منوی آنلاین اسکن کنید</p>` : ""}
        </div>`
      : "";

  return `<div xmlns="http://www.w3.org/1999/xhtml" dir="rtl" style="${styleAttr({
    alignItems: "center",
    background: template.background.value,
    border: `${borderWidth}px ${borderStyle} ${template.border.color}`,
    borderRadius: `${borderRadius}px`,
    boxSizing: "border-box",
    color: template.textColor,
    display: "flex",
    flexDirection: "column",
    fontFamily: "Tahoma, Arial, sans-serif",
    gap: `${gap}px`,
    height,
    justifyContent: "flex-start",
    overflow: "hidden",
    padding: `${padding}px`,
    textAlign: "center",
    width,
  })}">
    ${logo}
    ${heading}
    <div style="${styleAttr({
      background: "#ffffff",
      borderRadius: `${shellRadius}px`,
      boxShadow: "0 10px 42px rgba(0,0,0,.10)",
      boxSizing: "border-box",
      marginTop: lower ? "auto" : "auto",
      padding: `${qrShellPadding}px`,
    })}">
      <img src="${escapeHtml(qrCodeUrl)}" alt="QR" style="${styleAttr({ display: "block", height: `${qrSize}px`, width: `${qrSize}px` })}" />
    </div>
  </div>`;
}
function getExportSize(design: MainMenuQrDesign) {
  return design.isSimple
    ? { height: SIMPLE_PRINT_SIZE, width: SIMPLE_PRINT_SIZE }
    : { height: PRINT_HEIGHT, width: PRINT_WIDTH };
}

function styleAttr(styles: Record<string, string>) {
  return Object.entries(styles)
    .map(([key, value]) => `${toKebabCase(key)}:${value}`)
    .join(";");
}

function toKebabCase(value: string) {
  return value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function normalizeAssetUrl(value: string | null) {
  if (!value) return null;
  try {
    return new URL(value, window.location.origin).toString();
  } catch {
    return value;
  }
}

async function imageUrlToDataUrl(url: string) {
  if (url.startsWith("data:")) return url;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Image download failed.");
  const blob = await response.blob();

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

async function svgToPngBlob(
  svg: string,
  size: { height: number; width: number },
) {
  const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  const canvas = document.createElement("canvas");
  canvas.height = size.height;
  canvas.width = size.width;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas context unavailable.");
  context.drawImage(image, 0, 0, size.width, size.height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG export failed."));
      },
      "image/png",
      1,
    );
  });
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener(
      "error",
      () => reject(new Error("Image load failed.")),
      { once: true },
    );
    image.src = src;
  });
}

function downloadBlob(blob: Blob, fileName: string) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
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
