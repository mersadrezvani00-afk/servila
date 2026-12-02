import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.mizino.staff",
  appName: "میزینو همراه",
  webDir: "dist",
  // No server.url: Android loads its own compiled UI from the APK.
  server: { androidScheme: "https" },
  android: { allowMixedContent: false, backgroundColor: "#f6f7f3" },
};
export default config;
