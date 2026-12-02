import "server-only";

import QRCode from "qrcode";

export async function qrCodeDataUrl(targetUrl: string) {
  const svg = await QRCode.toString(targetUrl, { type: "svg", errorCorrectionLevel: "M", margin: 4 });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}
