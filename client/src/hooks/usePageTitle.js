import { useEffect } from 'react';

/** Sets document.title as "<title> · Thread". */
export function usePageTitle(title) {
  useEffect(() => {
    if (title) document.title = `${title} · Thread`;
    else document.title = 'Thread';
  }, [title]);
}
