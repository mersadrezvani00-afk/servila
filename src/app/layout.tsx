import type { Metadata } from "next";

import { DrawerProvider, ModalProvider } from "@/components/ui/interaction-provider";
import { ToastProvider } from "@/components/ui/toast-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "میزینو",
    template: "%s · میزینو",
  },
  description: "منوی دیجیتال چندمستاجره برای رستوران‌ها.",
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
