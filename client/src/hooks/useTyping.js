import { useCallback, useEffect, useRef, useState } from 'react';

/** The name of whoever is typing; clears itself after 3 seconds without news. */
export function useTyping() {
  const [typing, set] = useState(null);
  const timer = useRef(null);
  const setTyping = useCallback((name) => {
    clearTimeout(timer.current);
    set(name);
    if (name) timer.current = setTimeout(() => set(null), 3000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { typing, setTyping };
}
