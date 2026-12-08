import type { NextConfig } from "next";

const privateLinkHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];
const managementHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  experimental: {
    cpus: 1,
  },
  outputFileTracingIncludes: {
    "/api/menu-ocr/\\[asset\\]": [
      "node_modules/tesseract.js/dist/worker.min.js",
      "node_modules/tesseract.js-core/tesseract-core*-lstm.wasm*",
      "node_modules/@tesseract.js-data/*/4.0.0_best_int/*.traineddata.gz",
    ],
  },
  async rewrites() {
    return { fallback: [{ source: "/uploads/images/:scope/:file", destination: "/api/uploads/image/:scope/:file" }] };
  },
  async headers() {
    const https = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)?.startsWith("https://");
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ...(https ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
      ] },
      ...["/admin/:path*", "/dashboard/:path*", "/kitchen/:path*", "/menu-print/:path*", "/sign-in", "/register"].map((source) => ({ source, headers: managementHeaders })),
      ...["/payments/result", "/api/payments/webhook"].map((source) => ({ source, headers: privateLinkHeaders })),
      { source: "/m/:restaurantSlug/reservations/:id", headers: privateLinkHeaders },
      { source: "/m/:restaurantSlug/orders/:id/courier", headers: privateLinkHeaders },
      { source: "/m/:restaurantSlug/wallet", headers: privateLinkHeaders },
      { source: "/staff-sw.js", headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ] },
    ];
  },
};

export default nextConfig;
