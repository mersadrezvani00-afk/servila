import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.mizino.staff",
  appName: "سرویلا همراه",
  webDir: "dist",
  // No server.url: Android loads its own compiled UI from the APK.
  server: { androidScheme: "https" },
  android: { allowMixedContent: false, backgroundColor: "#1f2126" },
};
export default config;
