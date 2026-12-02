import { readdir } from "node:fs/promises";
import path from "node:path";

export type PublicFontOption = {
  name: string;
  label: string;
  woff2Url: string | null;
};

const fallbackFonts: PublicFontOption[] = [
  { name: "Inter", label: "Inter", woff2Url: null },
  { name: "Vazirmatn", label: "Vazirmatn", woff2Url: null },
  { name: "Dana", label: "Dana", woff2Url: null },
];

function toFontUrl(fontName: string, fileName: string) {
  return `/fonts/${encodeURIComponent(fontName)}/${encodeURIComponent(fileName)}`;
}

export async function getAvailablePublicFonts(): Promise<PublicFontOption[]> {
  const fontsDir = path.join(process.cwd(), "public", "fonts");

  try {
    const entries = await readdir(fontsDir, { withFileTypes: true });
    const fonts = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const files = await readdir(path.join(fontsDir, entry.name));
          const woff2File = files.find((file) => file.toLowerCase().endsWith(".woff2")) ?? null;

          return {
            name: entry.name,
            label: entry.name.replace(/[-_]+/g, " "),
            woff2Url: woff2File ? toFontUrl(entry.name, woff2File) : null,
          };
        }),
    );

    return fonts.length > 0 ? fonts.sort((a, b) => a.label.localeCompare(b.label)) : fallbackFonts;
  } catch {
    return fallbackFonts;
  }
}

export function findPublicFont(fonts: PublicFontOption[], fontFamily: string) {
  const normalizedFontFamily = fontFamily.trim().replace(/^["']|["']$/g, "");
  return fonts.find((font) => font.name === normalizedFontFamily || font.label === normalizedFontFamily) ?? null;
}
