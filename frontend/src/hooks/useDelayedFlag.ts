import { useEffect, useRef, useState } from 'react';

/**
 * Returns `true` only when `active` has stayed true for at least `delayMs`.
 *
 * Why: on a browser refresh the session probe (`/me`) resolves in a few
 * milliseconds on a fast network. Rendering a full-screen spinner for that
 * instant produces a "two screen" flash (spinner -> login). This hook keeps the
 * spinner hidden for fast responses and only reveals it when the request is
 * genuinely slow (slow network / cold backend), which is the enterprise UX
 * pattern for "show a loader only if it is actually needed".
 *
 * @param active  Whether the underlying operation is in progress.
 * @param delayMs Grace period before the flag flips to true (default 400ms).
 */
export function useDelayedFlag(active: boolean, delayMs = 400): boolean {
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!active) {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      setVisible(false);
      return;
    }
    // Active: start the grace timer only if not already counting down.
    if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = null;
        setVisible(true);
      }, delayMs);
    }
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [active, delayMs]);

  return visible;
}

export default useDelayedFlag;
