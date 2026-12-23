// Live chat: one Socket.IO connection per signed-in session (none in mock builds).
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, tokenStore } from '../api/http.js';

let socket = null;
let socketToken = null;

// An API on serverless hosting cannot keep sockets open; build with VITE_REALTIME=false and
// the chat asks for new messages every few seconds (usePolling) instead of retrying a
// connection that never opens.
const REALTIME_OFF = import.meta.env.VITE_REALTIME === 'false';

/** The shared socket for the current sign-in, or null (mock build, signed out, or no window). */
export function getSocket() {
  if (__VT_MOCK__ || REALTIME_OFF || typeof window === 'undefined') return null;
  const token = tokenStore.get();
  if (!token) return null;
  if (socket && socketToken === token) return socket;
  socket?.close();
  socketToken = token;
  socket = io(API_ORIGIN, { auth: { token }, transports: ['websocket', 'polling'] });
  return socket;
}

export function closeSocket() {
  socket?.close();
  socket = null;
  socketToken = null;
}

/** Run `handler` for a socket event while the component is mounted. */
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const fn = (data) => ref.current(data);
    s.on(event, fn);
    return () => s.off(event, fn);
  }, [event]);
}

/** Without sockets: run `fn` every `ms` while `active` and the page is on screen. */
export function usePolling(fn, active, ms) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (__VT_MOCK__ || !REALTIME_OFF || !active) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') ref.current();
    }, ms);
    return () => clearInterval(timer);
  }, [active, ms]);
}

/** Run `refresh` when a socket event says something is new, or on a slow timer without one. */
export function useQuietRefresh(event, refresh) {
  useSocketEvent(event, refresh);
  usePolling(refresh, true, 45000);
}

// What each kind of chat sends when a message is saved, and how to tell whose it is.
const MESSAGE = {
  enquiry: { event: 'enquiry:reply', idOf: (d) => d.enquiry?.id },
  application: { event: 'application:message', idOf: (d) => d.chat?.applicationId },
};

/**
 * Watch one chat while `active`: new messages and "typing" from the other side.
 * kind: 'enquiry' (buyer and artisan) or 'application' (learner and artisan).
 */
export function useChatRoom(kind, id, active, { onMessage, onTyping }) {
  const handlers = useRef({ onMessage, onTyping });
  handlers.current = { onMessage, onTyping };
  useEffect(() => {
    const s = active ? getSocket() : null;
    if (!s) return undefined;
    const { event, idOf } = MESSAGE[kind];
    const join = () => s.emit(`${kind}:join`, id, () => {});
    const message = (d) => idOf(d) === id && handlers.current.onMessage?.(d);
    const typing = (d) => d[`${kind}Id`] === id && handlers.current.onTyping?.(d.name);
    join();
    s.on('connect', join); // rejoin after a reconnect
    s.on(event, message);
    s.on(`${kind}:typing`, typing);
    return () => {
      s.off('connect', join);
      s.off(event, message);
      s.off(`${kind}:typing`, typing);
      s.emit(`${kind}:leave`, id);
    };
  }, [kind, id, active]);
}

const lastTyping = new Map();
/** Tell the other side you are typing (at most every 2 seconds per chat). */
export function sendTyping(kind, id) {
  const s = getSocket();
  const now = Date.now();
  if (!s || now - (lastTyping.get(id) || 0) < 2000) return;
  lastTyping.set(id, now);
  s.emit(`${kind}:typing`, id);
}

const READ = 'vt:messages-read';
/** Tell the unread counters on this page that a chat was just read. */
export const announceRead = () => window.dispatchEvent(new Event(READ));
export function useMessagesRead(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const run = () => ref.current();
    window.addEventListener(READ, run);
    return () => window.removeEventListener(READ, run);
  }, []);
}
