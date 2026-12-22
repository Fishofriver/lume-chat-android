import { useCallback, useLayoutEffect, useRef } from "react";

// Keep memoized children stable while dispatching to the latest committed state.
export function useStableHandler<A extends unknown[], R>(handler: (...args: A) => R) {
  const latest = useRef(handler);
  useLayoutEffect(() => { latest.current = handler; }, [handler]);
  return useCallback((...args: A) => latest.current(...args), []);
}
