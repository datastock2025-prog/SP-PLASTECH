// ============================================================================
// QR KIOSK ENTRY — the operator's door into the control tower (NO LOGIN)
// apps/web/src/modules/production-scheduling/screens/QrKioskEntry.tsx
//
// Scenario (per the shop-floor reality): operators are NOT given a login
// screen. Each machine carries a printed QR code. The operator scans it with
// their phone; the browser opens this kiosk, which resolves the QR token to a
// machine and binds the session to it. From there the operator picks the item
// from a dropdown and enters production input (qty / rejection / downtime).
//
// Design rules honoured:
//   §1 mission  — <=2 taps to reach a machine; zero mandatory typing.
//   §1G Rule #7 — one HTTP client (pscApi → shared `api`).
//   §1G Rule #19 — Web-Standard APIs only (BarcodeDetector / getUserMedia).
//   §1I Rule #22 — the machine binding is persisted so a reload keeps the kiosk.
// ============================================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QrCode, Keyboard, Loader2, AlertTriangle, ArrowRight } from 'lucide-react';
import { pscApi, type MachineRow } from '../api/pscApi';
import { TopBar } from '../components/ui/AppShell';
import { TYPE, TOUCH_TARGET_PX } from '../model/tokens';

// ---------------------------------------------------------------------------
// Kiosk binding — persisted so a reload / phone-lock keeps the machine
// ---------------------------------------------------------------------------
const KIOSK_KEY = 'psc.kiosk.machine';

export interface KioskBinding {
  machineId: string;
  code: string;
  name: string;
  boundAt: string;
}

export function readKioskBinding(): KioskBinding | null {
  try {
    const raw = sessionStorage.getItem(KIOSK_KEY);
    return raw ? (JSON.parse(raw) as KioskBinding) : null;
  } catch {
    return null;
  }
}

export function writeKioskBinding(m: MachineRow): KioskBinding {
  const binding: KioskBinding = {
    machineId: m.id,
    code: m.code,
    name: m.name,
    boundAt: new Date().toISOString(),
  };
  try {
    sessionStorage.setItem(KIOSK_KEY, JSON.stringify(binding));
  } catch {
    /* storage unavailable — in-memory binding still works this session */
  }
  return binding;
}

export function clearKioskBinding(): void {
  try {
    sessionStorage.removeItem(KIOSK_KEY);
  } catch {
    /* noop */
  }
}

// ---------------------------------------------------------------------------
// QR scanning — BarcodeDetector when available, manual entry always
// ---------------------------------------------------------------------------
type ScanState = 'idle' | 'scanning' | 'resolving' | 'error';

export interface QrKioskEntryProps {
  /** Called once a machine is resolved and bound. */
  onBound: (binding: KioskBinding) => void;
  /** Optional: pre-resolve a token from the URL (?qr=…). */
  initialToken?: string;
}

export const QrKioskEntry: React.FC<QrKioskEntryProps> = ({ onBound, initialToken }) => {
  const [state, setState] = useState<ScanState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [showManual, setShowManual] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  // Resolve a token → machine → bind. Shared by scan + manual + deep-link.
  const resolveToken = useCallback(
    async (token: string) => {
      const clean = token.trim();
      if (!clean) return;
      setState('resolving');
      setError(null);
      try {
        const machine = await pscApi.resolveQr(clean);
        if (!machine) {
          setState('error');
          setError(`No machine matches this code (${clean}). Check the QR and try again.`);
          return;
        }
        const binding = writeKioskBinding(machine);
        onBound(binding);
      } catch (e: any) {
        setState('error');
        setError(e?.message || 'Could not reach the server. Try again or enter the code manually.');
      }
    },
    [onBound]
  );

  // Deep-link: ?qr=<token> resolves immediately (the QR encodes this URL).
  useEffect(() => {
    if (initialToken) void resolveToken(initialToken);
  }, [initialToken, resolveToken]);

  // Stop the camera on unmount.
  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  // Start the camera + BarcodeDetector loop.
  const startScan = useCallback(async () => {
    setError(null);
    const Detector: any = (window as any).BarcodeDetector;
    if (!Detector) {
      // No native detector — fall back to manual entry (still zero-friction).
      setShowManual(true);
      setError('This device cannot scan QR codes. Enter the machine code printed under the QR.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setState('scanning');
      const detector = new Detector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes.length > 0) {
            const raw: string = codes[0].rawValue || '';
            // The QR may encode a full URL (?qr=TOKEN) or the bare token.
            const token = extractToken(raw);
            stopCamera();
            await resolveToken(token);
            return;
          }
        } catch {
          /* transient detect error — keep scanning */
        }
        rafRef.current = requestAnimationFrame(() => void tick());
      };
      rafRef.current = requestAnimationFrame(() => void tick());
    } catch (e: any) {
      setState('error');
      setShowManual(true);
      setError(
        e?.name === 'NotAllowedError'
          ? 'Camera permission denied. Enter the machine code manually.'
          : 'Could not open the camera. Enter the machine code manually.'
      );
    }
  }, [resolveToken, stopCamera]);

  const busy = state === 'resolving';

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar title="Machine Kiosk" subtitle="Scan the QR on your machine" />

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4">
        {/* Camera viewport */}
        <div className="relative overflow-hidden rounded-2xl border border-[#E4E0D6] bg-[#14213D]">
          <video
            ref={videoRef}
            className="aspect-square w-full object-cover"
            playsInline
            muted
            aria-label="QR scanner"
          />
          {state !== 'scanning' ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center text-white/90">
              <QrCode size={56} strokeWidth={1.5} />
              <p className="px-6 text-sm">
                Point the camera at the QR code stuck on the machine.
              </p>
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-48 w-48 rounded-2xl border-4 border-[#0F8B8D] shadow-[0_0_0_9999px_rgba(20,33,61,0.45)]" />
            </div>
          )}
          {busy ? (
            <div className="absolute inset-0 flex items-center justify-center bg-[#14213D]/70 text-white">
              <Loader2 className="animate-spin" size={32} />
            </div>
          ) : null}
        </div>

        {/* Primary action */}
        {state !== 'scanning' ? (
          <button
            type="button"
            onClick={() => void startScan()}
            disabled={busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-[#0F8B8D] font-semibold text-white active:scale-[0.99] disabled:opacity-60"
            style={{ height: TOUCH_TARGET_PX }}
          >
            <QrCode size={20} strokeWidth={2.5} />
            Scan machine QR
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setState('idle');
            }}
            className="flex items-center justify-center gap-2 rounded-xl border border-[#E4E0D6] bg-white font-semibold text-[#1C2B4D] active:scale-[0.99]"
            style={{ height: TOUCH_TARGET_PX }}
          >
            Stop camera
          </button>
        )}

        {/* Manual fallback — always available (zero mandatory typing, but a way in) */}
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="flex items-center justify-center gap-2 text-sm font-semibold text-[#0F8B8D]"
        >
          <Keyboard size={16} strokeWidth={2.5} />
          {showManual ? 'Hide manual entry' : 'Enter machine code instead'}
        </button>

        {showManual ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void resolveToken(manual);
            }}
          >
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="e.g. M-047"
              autoCapitalize="characters"
              className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-base text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
              style={{ height: TOUCH_TARGET_PX }}
            />
            <button
              type="submit"
              disabled={busy || !manual.trim()}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#14213D] font-semibold text-white active:scale-[0.99] disabled:opacity-60"
              style={{ height: TOUCH_TARGET_PX }}
            >
              Open kiosk
              <ArrowRight size={18} strokeWidth={2.5} />
            </button>
          </form>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]"
          >
            <AlertTriangle size={18} strokeWidth={2.5} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <p className={`mt-auto text-center ${TYPE.meta}`}>
          No login needed — the machine is identified by its QR code.
        </p>
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
/** Extract the machine token from a scanned value (URL `?qr=` or bare token). */
export function extractToken(raw: string): string {
  const value = (raw || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value, window.location.origin);
    const q = url.searchParams.get('qr') || url.searchParams.get('token');
    if (q) return q;
    // /kiosk/M-047 style path
    const seg = url.pathname.split('/').filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg);
  } catch {
    /* not a URL — treat as a bare token */
  }
  return value;
}

export default QrKioskEntry;
