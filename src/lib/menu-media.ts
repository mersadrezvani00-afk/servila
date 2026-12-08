export const itemGallerySlots = 4;
export const maxMenuMediaBytes = 8 * 1024 * 1024;

export const menuMediaFormats = {
  VIDEO: { extension: "mp4", contentType: "video/mp4", label: "ویدیوی MP4" },
  IOS_MODEL: { extension: "usdz", contentType: "model/vnd.usdz+zip", label: "مدل واقعیت افزودهٔ آیفون (USDZ)" },
  ANDROID_MODEL: { extension: "glb", contentType: "model/gltf-binary", label: "مدل واقعیت افزودهٔ اندروید (GLB)" },
} as const;

export type MenuMediaKind = keyof typeof menuMediaFormats;
export type ItemMedia = Partial<Record<MenuMediaKind, string>>;

export function isMenuMediaKind(value: string | null): value is MenuMediaKind {
  return value !== null && Object.hasOwn(menuMediaFormats, value);
}

export function menuMediaUrl(id: string, kind: MenuMediaKind) {
  return `/api/menu-media/${id}.${menuMediaFormats[kind].extension}`;
}

export function menuMediaRange(value: string | null, size: number) {
  if (value === null) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;

  let start = Number(match[1]);
  let end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (!match[1]) {
    if (end === 0) return null;
    start = Math.max(0, size - end);
    end = size - 1;
  }
  if (start >= size || end < start) return null;
  return { start, end: Math.min(end, size - 1), partial: true };
}
