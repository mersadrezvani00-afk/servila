import type { Metadata, Viewport } from "next";

import { DrawerProvider, ModalProvider } from "@/components/ui/interaction-provider";
import { ToastProvider } from "@/components/ui/toast-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "سرویلا | Servila",
    template: "%s · سرویلا",
  },
  description: "منوی دیجیتال چندمستاجره برای رستوران‌ها.",
  applicationName: "سرویلا",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/app-icons/icon.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: { url: "/app-icons/apple-touch-icon.png", sizes: "180x180" },
  },
};

export const viewport: Viewport = {
  themeColor: "#1f2126",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html dir="rtl" lang="fa-IR">
      <body className="antialiased">
        <ModalProvider>
          <DrawerProvider>
            <ToastProvider>{children}</ToastProvider>
          </DrawerProvider>
        </ModalProvider>
      </body>
    </html>
  );
}
