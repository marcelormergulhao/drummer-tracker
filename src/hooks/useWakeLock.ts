import { useCallback, useEffect, useRef, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: 'screen'): Promise<WakeLockSentinelLike>;
  };
}

export interface WakeLockState {
  supported: boolean;
  active: boolean;
  error: string | null;
  toggle: () => Promise<void>;
  clearError: () => void;
}

export function useWakeLock(): WakeLockState {
  const getWakeLockApi = () => (navigator as unknown as NavigatorWithWakeLock).wakeLock;
  const supported = typeof navigator !== 'undefined' && typeof getWakeLockApi()?.request === 'function';

  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const desiredRef = useRef(false);
  const mountedRef = useRef(true);

  const releaseSentinel = useCallback(async (sentinel: WakeLockSentinelLike | null) => {
    if (sentinel && !sentinel.released) {
      await sentinel.release().catch(() => {});
    }
  }, []);

  const acquire = useCallback(async () => {
    const api = getWakeLockApi();
    if (!api?.request) return;

    // Release any prior sentinel before requesting a fresh one.
    const previous = sentinelRef.current;
    sentinelRef.current = null;
    await releaseSentinel(previous);

    if (!desiredRef.current || !mountedRef.current) return;

    try {
      const sentinel = await api.request('screen');
      if (!desiredRef.current || !mountedRef.current) {
        await releaseSentinel(sentinel);
        return;
      }

      sentinelRef.current = sentinel;
      setActive(true);
      setError(null);
      sentinel.addEventListener?.('release', () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          if (mountedRef.current) setActive(false);
        }
      });
    } catch (err) {
      desiredRef.current = false;
      if (!mountedRef.current) return;
      setActive(false);
      setError(err instanceof Error ? err.message : 'Unable to enable Screen Wake Lock');
    }
  }, [releaseSentinel]);

  const release = useCallback(async () => {
    desiredRef.current = false;
    const current = sentinelRef.current;
    sentinelRef.current = null;
    if (mountedRef.current) setActive(false);
    await releaseSentinel(current);
  }, [releaseSentinel]);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (active || desiredRef.current) {
      await release();
    } else {
      setError(null);
      desiredRef.current = true;
      await acquire();
    }
  }, [active, acquire, release, supported]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    mountedRef.current = true;
    if (!supported) {
      return () => {
        mountedRef.current = false;
      };
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && desiredRef.current && !sentinelRef.current) {
        void acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      void release();
    };
  }, [acquire, release, supported]);

  return { supported, active, error, toggle, clearError };
}
