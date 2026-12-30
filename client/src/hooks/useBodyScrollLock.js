import { useEffect } from 'react';

let openOverlayCount = 0;

function emitOverlayChange() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('dy-overlay-change', {
      detail: { count: openOverlayCount, hasOpenOverlay: openOverlayCount > 0 }
    })
  );
}

export function hasActiveOverlay() {
  return openOverlayCount > 0;
}

/**
 * Bloquea el scroll de html y body mientras exista al menos un Modal o Drawer abierto.
 * Usa un contador compartido para soportar overlays anidados sin liberar antes de tiempo.
 */
export function useBodyScrollLock(isOpen) {
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    openOverlayCount += 1;
    if (openOverlayCount === 1) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }
    emitOverlayChange();

    return () => {
      openOverlayCount = Math.max(0, openOverlayCount - 1);
      if (openOverlayCount === 0) {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
      emitOverlayChange();
    };
  }, [isOpen]);
}
