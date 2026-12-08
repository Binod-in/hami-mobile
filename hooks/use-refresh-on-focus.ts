import { useCallback, useRef } from "react";
import { useFocusEffect } from "expo-router";

/**
 * Re-runs query refetches whenever the owning screen gains focus. Tab screens
 * stay mounted, so without this a partner's changes would never appear until
 * the app restarts.
 */
export function useRefreshOnFocus(refetch: () => void): void {
  const latest = useRef(refetch);
  latest.current = refetch;
  useFocusEffect(
    useCallback(() => {
      latest.current();
    }, []),
  );
}
