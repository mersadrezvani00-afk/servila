import { z } from "zod";

const printColorSchema = z
  .string()
  .regex(/^#[0-9a-f]{3,8}$/i, "Invalid print color.");
const backgroundValueSchema = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (value) =>
      /^#[0-9a-f]{3,8}$/i.test(value) ||
      /^(linear|radial)-gradient\([#0-9a-z\s,().%+-]+\)$/i.test(value),
    "Invalid print background.",
  );

export const qrPrintTemplateSchema = z.object({
  background: z.object({
    imageUrl: z.string().url().nullable(),
    value: backgroundValueSchema,
  }),
  border: z.object({
    color: printColorSchema,
    radius: z.number().int().min(0).max(48),
    style: z.enum(["none", "solid", "double"]),
    width: z.number().int().min(0).max(8),
  }),
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(100),
  logo: z.object({
    enabled: z.boolean(),
    placement: z.enum(["top", "badge", "none"]),
    size: z.number().int().min(32).max(160),
  }),
  qr: z.object({
    position: z.enum(["center", "lower-center"]),
    size: z.number().int().min(140).max(320),
  }),
  spacing: z.object({
    gap: z.number().int().min(4).max(48),
    padding: z.number().int().min(12).max(64),
  }),
  tableName: z.object({
    color: printColorSchema,
    enabled: z.boolean(),
  }),
  textColor: printColorSchema,
  version: z.literal(1),
});

export type QrPrintTemplate = z.infer<typeof qrPrintTemplateSchema>;

export const QR_PRINT_TEMPLATES: readonly QrPrintTemplate[] = [
  {
    background: { imageUrl: null, value: "#ffffff" },
    border: { color: "#171717", radius: 12, style: "solid", width: 1 },
    id: "classic-minimal",
    label: "کلاسیک مینیمال",
    logo: { enabled: true, placement: "top", size: 64 },
    qr: { position: "center", size: 220 },
    spacing: { gap: 14, padding: 28 },
    tableName: { color: "#171717", enabled: true },
    textColor: "#525252",
    version: 1,
  },
  {
    background: {
      imageUrl: null,
      value: "linear-gradient(145deg,#090909 0%,#1b1b1b 100%)",
    },
    border: { color: "#c8a35d", radius: 18, style: "double", width: 3 },
    id: "dark-luxury",
    label: "لوکس تیره",
    logo: { enabled: true, placement: "badge", size: 70 },
    qr: { position: "lower-center", size: 210 },
    spacing: { gap: 16, padding: 26 },
    tableName: { color: "#e8c77d", enabled: true },
    textColor: "#e7e5e4",
    version: 1,
  },
  {
    background: {
      imageUrl: null,
      value: "linear-gradient(160deg,#f5ead8 0%,#e7d2b5 100%)",
    },
    border: { color: "#8a5f3d", radius: 22, style: "solid", width: 2 },
    id: "cafe-aesthetic",
    label: "استایل کافه",
    logo: { enabled: true, placement: "top", size: 60 },
    qr: { position: "center", size: 215 },
    spacing: { gap: 12, padding: 30 },
    tableName: { color: "#5d3b24", enabled: true },
    textColor: "#79583e",
    version: 1,
  },
  {
    background: {
      imageUrl: null,
      value:
        "linear-gradient(145deg,#fff7f1 0%,#ffffff 48%,#ffe4d2 100%)",
    },
    border: { color: "#e75c00", radius: 28, style: "solid", width: 2 },
    id: "modern-rounded",
    label: "کارت مدرن",
    logo: { enabled: true, placement: "badge", size: 68 },
    qr: { position: "lower-center", size: 220 },
    spacing: { gap: 18, padding: 26 },
    tableName: { color: "#b54800", enabled: true },
    textColor: "#525252",
    version: 1,
  },
] as const;

export const DEFAULT_QR_PRINT_TEMPLATE = QR_PRINT_TEMPLATES[0];

export function parseQrPrintTemplate(value: unknown): QrPrintTemplate {
  const parsed = qrPrintTemplateSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_QR_PRINT_TEMPLATE;
}
