"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SOUND_SESSION_KEY = "restaurant-realtime:sound-enabled";

export function useRealtimeSound() {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundUnlocked, setSoundUnlocked] = useState(false);
  const audioContext = useRef<AudioContext | null>(null);
  const playedEventIds = useRef(new Set<string>());

  const unlockSound = useCallback(async () => {
    if (!audioContext.current) {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) return false;
      audioContext.current = new AudioContextConstructor();
    }

    if (audioContext.current.state === "suspended") {
      await audioContext.current.resume();
    }

    const unlocked = audioContext.current.state === "running";
    setSoundUnlocked(unlocked);
    return unlocked;
  }, []);

  useEffect(() => {
    setSoundEnabled(window.sessionStorage.getItem(SOUND_SESSION_KEY) !== "false");

    const unlock = () => {
      void unlockSound();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });

    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      void audioContext.current?.close();
    };
  }, [unlockSound]);

  const playTone = useCallback(async () => {
    if (!soundEnabled || !(await unlockSound()) || !audioContext.current) return false;

    const context = audioContext.current;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.35);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.35);
    return true;
  }, [soundEnabled, unlockSound]);

  const playEventSound = useCallback(
    async (eventId: string) => {
      if (playedEventIds.current.has(eventId)) return false;
      playedEventIds.current.add(eventId);

      if (playedEventIds.current.size > 500) {
        playedEventIds.current = new Set([eventId]);
      }

      return playTone();
    },
    [playTone],
  );

  const toggleSound = useCallback(() => {
    setSoundEnabled((current) => {
      const next = !current;
      window.sessionStorage.setItem(SOUND_SESSION_KEY, String(next));
      if (next) void unlockSound();
      return next;
    });
  }, [unlockSound]);

  return {
    soundEnabled,
    soundUnlocked,
    toggleSound,
    testSound: playTone,
    playEventSound,
  };
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
