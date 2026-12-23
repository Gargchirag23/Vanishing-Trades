import { useCallback, useEffect, useRef, useState } from 'react';
import { applications, enquiries } from '../api/index.js';
import { useMessagesRead, useQuietRefresh, useSocketEvent } from '../lib/realtime.js';

const unreadIn = (list) => list.filter((x) => x.unread).length;

/**
 * How many of my chats have something I have not read (keeps itself up to date).
 * withLearners: also count an artisan's chats with learners.
 */
export function useUnreadMessages({ withLearners = false } = {}) {
  const [count, setCount] = useState(0);
  const run = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++run.current;
    try {
      const [page, learners] = await Promise.all([
        enquiries.list({ limit: 50 }),
        withLearners ? applications.inbox() : [],
      ]);
      if (id === run.current) setCount(unreadIn(page.items) + unreadIn(learners));
    } catch {
      // The count is only a hint; the chats themselves report errors.
    }
  }, [withLearners]);
  useEffect(() => {
    const latest = run;
    refresh();
    return () => {
      latest.current++; // ignore an answer that comes after leaving the page
    };
  }, [refresh]);
  useQuietRefresh('enquiry:new', refresh);
  useSocketEvent('application:new', refresh);
  useMessagesRead(refresh);
  return count;
}
