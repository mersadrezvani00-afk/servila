import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download } from "lucide-react";
import { Button } from "./ui";

type Prompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
export function PwaInstall() {
  const [prompt, setPrompt] = useState<Prompt | null>(null), [ios, setIos] = useState(false), [installed, setInstalled] = useState(true);
  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    setInstalled(matchMedia("(display-mode: standalone)").matches || !!(navigator as Navigator & { standalone?: boolean }).standalone);
    setIos(/iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const capture = (event: Event) => { event.preventDefault(); setPrompt(event as Prompt); };
    const complete = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", capture); window.addEventListener("appinstalled", complete);
    if ("serviceWorker" in navigator && window.isSecureContext && !import.meta.env.DEV) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => { window.removeEventListener("beforeinstallprompt", capture); window.removeEventListener("appinstalled", complete); };
  }, []);
  if (installed || !ios && !prompt) return null;
  return <aside className="install-banner" aria-label="نصب اپ"><p>{ios ? "برای نصب در آیفون، در Safari گزینه Share و سپس Add to Home Screen را بزنید." : "سرویلا همراه را روی دستگاه خود نصب کنید."}</p>{prompt ? <Button tone="secondary" onClick={async () => { await prompt.prompt(); await prompt.userChoice; setPrompt(null); }}><Download aria-hidden="true" size={18} />نصب اپ</Button> : null}</aside>;
}
