import { useEffect, useRef, useState } from "react";

export const MIN_LOADING_TIME = 250;
export const MAX_LOADING_TIME = 5000;

export function useMinLoadingGate(isWaiting: boolean) {
  const [minReady, setMinReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const startRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (isWaiting) {
      if (startRef.current === undefined) {
        startRef.current = Date.now();
        setTimedOut(false);
      }
      setMinReady(false);
      // Every waiting transition owns a timer, including a restart before
      // the minimum display time and React StrictMode's effect replay.
      const remaining = Math.max(0, MAX_LOADING_TIME - (Date.now() - startRef.current));
      timer = setTimeout(() => {
        setTimedOut(true);
        startRef.current = undefined;
      }, remaining);
    } else if (startRef.current !== undefined) {
      const remaining = Math.max(0, MIN_LOADING_TIME - (Date.now() - startRef.current));
      if (remaining > 0) {
        timer = setTimeout(() => {
          setMinReady(true);
          startRef.current = undefined;
        }, remaining);
      } else {
        setMinReady(true);
        startRef.current = undefined;
      }
    } else {
      setMinReady(true);
    }

    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [isWaiting]);

  return { minReady, timedOut };
}
