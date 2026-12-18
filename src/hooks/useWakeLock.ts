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
}

export function useWakeLock(): WakeLockState {
  const getWakeLockApi = () => (navigator as unknown as NavigatorWithWakeLock).wakeLock;
  const supported = typeof navigator !== 'undefined' && typeof getWakeLockApi()?.request === 'function';

  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const desiredRef = useRef(false);

  const acquire = useCallback(async () => {
    const api = getWakeLockApi();
    if (!api?.request) return;

    try {
      const sentinel = await api.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      setError(null);
      sentinel.addEventListener?.('release', () => {
        if (sentinelRef.current === sentinel) {
          sentinelRef.current = null;
          setActive(false);
        }
      });
    } catch (err) {
      desiredRef.current = false;
      setActive(false);
      setError(err instanceof Error ? err.message : 'Unable to enable Screen Wake Lock');
    }
  }, []);

  const release = useCallback(async () => {
    desiredRef.current = false;
    const current = sentinelRef.current;
    sentinelRef.current = null;
    setActive(false);
    if (current && !current.released) {
      await current.release().catch(() => {});
    }
  }, []);

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (active || desiredRef.current) {
      await release();
    } else {
      desiredRef.current = true;
      await acquire();
    }
  }, [active, acquire, release, supported]);

  useEffect(() => {
    if (!supported) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && desiredRef.current && !sentinelRef.current) {
        void acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void release();
    };
  }, [acquire, release, supported]);

  return { supported, active, error, toggle };
}
