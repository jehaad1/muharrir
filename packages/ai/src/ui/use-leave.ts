import { useEffect, useRef } from "react";

/**
 * Run `leave` (the latest one) when the component is really gone. React's StrictMode takes effects down and up again
 * at the start: that is not leaving, so the decision waits until the current work is over.
 */
export function useLeave(leave: () => void): void {
  const latest = useRef(leave);
  const here = useRef(false);
  useEffect(() => {
    latest.current = leave;
  });
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      queueMicrotask(() => {
        if (!here.current) latest.current();
      });
    };
  }, []);
}
