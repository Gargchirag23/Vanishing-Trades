import { useEffect } from 'react';

/** Sets document.title as "<title> · KalaKathe". */
export function usePageTitle(title) {
  useEffect(() => {
    if (title) document.title = `${title} · KalaKathe`;
    else document.title = 'KalaKathe';
  }, [title]);
}
