"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { RealtimeEvent } from "@/lib/realtime";
import { useRealtimeSound } from "@/lib/use-realtime-sound";

export function OrderLiveAlert({
  restaurantId,
  restaurantSlug,
}: {
  restaurantId: string;
  restaurantSlug: string;
}) {
  const router = useRouter();
  const refreshTimer = useRef<number | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const {
    soundEnabled,
    soundUnlocked,
    toggleSound,
    testSound,
    playEventSound,
  } = useRealtimeSound();

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => router.refresh(), 250);
  }, [router]);

  const showEvent = useCallback(
    (event: RealtimeEvent) => {
      void playEventSound(event.eventId);
      setMessage(
        event.type === "order.created"
          ? "سفارش جدید دریافت شد."
          : event.type === "order.status_changed"
            ? "وضعیت سفارش به‌روزرسانی شد."
            : "سفارش به‌روزرسانی شد.",
      );
      window.setTimeout(() => setMessage(null), 4500);
      scheduleRefresh();
    },
    [playEventSound, scheduleRefresh],
  );

  useEffect(() => {
    const eventSource = new EventSource(
      `/api/dashboard/${restaurantSlug}/orders/stream`,
    );
    eventSource.onopen = () => {
      setIsLive(true);
      scheduleRefresh();
    };
    eventSource.onerror = () => {
      setIsLive(false);
    };
    const eventNames = [
      "order.created",
      "order.updated",
      "order.status_changed",
    ] as const;
    const handlers = eventNames.map((eventName) => {
      const handler = (event: MessageEvent<string>) => {
        const realtimeEvent = JSON.parse(event.data) as RealtimeEvent<{
          orderId?: string;
        }>;
        if (
          realtimeEvent.restaurantId !== restaurantId ||
          realtimeEvent.payload.orderId !== realtimeEvent.entityId
        ) return;
        showEvent(realtimeEvent);
      };
      eventSource.addEventListener(eventName, handler as EventListener);
      return { eventName, handler };
    });

    return () => {
      handlers.forEach(({ eventName, handler }) => {
        eventSource.removeEventListener(eventName, handler as EventListener);
      });
      eventSource.close();
      setIsLive(false);
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [restaurantId, restaurantSlug, scheduleRefresh, showEvent]);

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border bg-card px-4 py-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span
          className={`size-2.5 rounded-full ${
            isLive ? "animate-pulse bg-emerald-500" : "bg-amber-500"
          }`}
        />
        {isLive ? "اتصال زنده سفارش‌ها فعال است" : "در حال اتصال مجدد به سرویس زنده"}
      </div>
      <div className="flex items-center gap-2">
        <Button onClick={toggleSound} size="sm" type="button" variant="ghost">
          {soundEnabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          {soundEnabled ? "صدا روشن" : "صدا خاموش"}
        </Button>
        <Button
          disabled={!soundEnabled}
          onClick={() => void testSound()}
          size="sm"
          type="button"
          variant="outline"
        >
          تست صدا
        </Button>
        {soundEnabled && !soundUnlocked ? (
          <span className="hidden text-xs text-amber-600 lg:inline">برای صدا یک‌بار کلیک کنید</span>
        ) : null}
      </div>
      {message ? (
        <div className="fixed left-4 top-4 z-[60] rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm text-primary shadow-lg">
          {message}
        </div>
      ) : null}
    </div>
  );
}

export function playOrderAlert() {
  try {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return;

    const audioContext = new AudioContextConstructor();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
    gain.gain.setValueAtTime(0.001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, audioContext.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + 0.35);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.35);
  } catch {
    // Browser audio can be blocked until user interaction.
  }
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
