"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

type OverlayContextValue = {
  activeOverlay: string | null;
  previousOverlay: string | null;
  closeOverlay: (id?: string) => void;
  openOverlay: (id: string) => void;
};

const OverlayContext = createContext<OverlayContextValue | null>(null);

export function ModalProvider({ children }: { children: React.ReactNode }) {
  const [overlays, setOverlays] = useState<{
    activeOverlay: string | null;
    previousOverlay: string | null;
  }>({ activeOverlay: null, previousOverlay: null });
  const openOverlay = useCallback((id: string) => {
    setOverlays((current) => ({
      activeOverlay: id,
      previousOverlay:
        current.activeOverlay && current.activeOverlay !== id
          ? current.activeOverlay
          : current.previousOverlay,
    }));
  }, []);
  const closeOverlay = useCallback((id?: string) => {
    setOverlays((current) => {
      if (id && current.activeOverlay !== id) {
        return current.previousOverlay === id
          ? { ...current, previousOverlay: null }
          : current;
      }
      return {
        activeOverlay: current.previousOverlay,
        previousOverlay: null,
      };
    });
  }, []);
  const value = useMemo(
    () => ({ ...overlays, closeOverlay, openOverlay }),
    [closeOverlay, openOverlay, overlays],
  );

  return <OverlayContext.Provider value={value}>{children}</OverlayContext.Provider>;
}

export function DrawerProvider({ children }: { children: React.ReactNode }) {
  return children;
}

export function useOverlay(id: string) {
  const context = useContext(OverlayContext);
  if (!context) throw new Error("Overlay components must be used inside ModalProvider.");

  return {
    close: () => context.closeOverlay(id),
    isOpen: context.activeOverlay === id,
    isMounted: context.activeOverlay === id || context.previousOverlay === id,
    open: () => context.openOverlay(id),
  };
}
