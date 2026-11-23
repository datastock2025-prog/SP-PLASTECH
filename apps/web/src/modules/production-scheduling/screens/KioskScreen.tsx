// ============================================================================
// KIOSK SCREEN — the operator entry point (QR scan → production input)
// apps/web/src/modules/production-scheduling/screens/KioskScreen.tsx
//
// This is the single screen an operator ever opens. It:
//   1. reads a `?qr=<token>` deep-link (the QR encodes this URL) OR shows the
//      scanner,
//   2. binds the session to the resolved machine (no login),
//   3. hands off to the production input kiosk.
//
// A reload keeps the binding (sessionStorage) so a phone lock never loses the
// machine. "Exit" clears the binding and returns to the scanner.
// ============================================================================
import React, { useCallback, useEffect, useState } from 'react';
import { QrKioskEntry, readKioskBinding, clearKioskBinding, type KioskBinding } from './QrKioskEntry';
import { ProductionInputKiosk } from './ProductionInputKiosk';

export interface KioskScreenProps {
  /** Optional token from the URL (?qr=…). */
  initialToken?: string;
}

export const KioskScreen: React.FC<KioskScreenProps> = ({ initialToken }) => {
  const [binding, setBinding] = useState<KioskBinding | null>(() => readKioskBinding());

  // A deep-link token always wins over a stale binding.
  useEffect(() => {
    if (initialToken) setBinding(null);
  }, [initialToken]);

  const handleBound = useCallback((b: KioskBinding) => setBinding(b), []);

  const handleExit = useCallback(() => {
    clearKioskBinding();
    setBinding(null);
  }, []);

  if (binding) {
    return <ProductionInputKiosk binding={binding} onExit={handleExit} />;
  }
  return <QrKioskEntry onBound={handleBound} initialToken={initialToken} />;
};

export default KioskScreen;
