import type { MenuMediaKind } from "./menu-media";

function isMp4(file: Buffer) {
  if (file.length < 24 || file.toString("ascii", 4, 8) !== "ftyp") return false;
  let metadata = false;
  let samples = false;
  for (let offset = 0; offset < file.length;) {
    if (offset + 8 > file.length) return false;
    const boxSize = file.readUInt32BE(offset);
    const type = file.toString("ascii", offset + 4, offset + 8);
    const header = boxSize === 1 ? 16 : 8;
    if (offset + header > file.length) return false;
    const size = boxSize === 1 ? Number(file.readBigUInt64BE(offset + 8)) : boxSize || file.length - offset;
    if (!Number.isSafeInteger(size) || size < header || offset + size > file.length) return false;
    metadata ||= type === "moov" && size > header;
    samples ||= type === "mdat" && size > header;
    offset += size;
  }
  return metadata && samples;
}

function isGlb(file: Buffer) {
  if (file.length < 20 || file.toString("ascii", 0, 4) !== "glTF" || file.readUInt32LE(4) !== 2 || file.readUInt32LE(8) !== file.length) return false;
  const jsonLength = file.readUInt32LE(12);
  if (file.toString("ascii", 16, 20) !== "JSON" || jsonLength + 20 > file.length || jsonLength > 1024 * 1024) return false;
  try {
    const model = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
    if (model?.asset?.version !== "2.0" || !Array.isArray(model.scenes) || !model.scenes.length) return false;
    return [model.buffers, model.images].every(entries => {
      if (entries === undefined) return true;
      return Array.isArray(entries) && entries.every(entry => {
        const uri = entry?.uri;
        return entry && (uri === undefined || (typeof uri === "string" && uri.startsWith("data:")));
      });
    });
  } catch {
    return false;
  }
}

function isUsdz(file: Buffer) {
  // USDZ packages store uncompressed files and start with the default USD layer.
  let defaultLayer = false;
  for (let offset = 0; offset + 4 <= file.length;) {
    const signature = file.readUInt32LE(offset);
    if (signature === 0x02014b50) return defaultLayer && file.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) >= offset;
    if (signature !== 0x04034b50 || offset + 30 > file.length) return false;
    const flags = file.readUInt16LE(offset + 6);
    const size = file.readUInt32LE(offset + 18);
    const nameLength = file.readUInt16LE(offset + 26);
    const dataOffset = offset + 30 + nameLength + file.readUInt16LE(offset + 28);
    if ((flags & 9) || file.readUInt16LE(offset + 8) !== 0 || size !== file.readUInt32LE(offset + 22) || !nameLength || dataOffset + size > file.length) return false;
    const name = file.toString("utf8", offset + 30, offset + 30 + nameLength);
    if (/^[\\/]|:|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(name) || name.includes("\0")) return false;
    if (offset === 0) {
      defaultLayer = /\.usd[ac]?$/i.test(name) && size > 0;
      if (!defaultLayer) return false;
    }
    offset = dataOffset + size;
  }
  return false;
}

export function matchesMenuMedia(kind: MenuMediaKind, file: Buffer) {
  if (kind === "VIDEO") return isMp4(file);
  if (kind === "IOS_MODEL") return isUsdz(file);
  return isGlb(file);
}
