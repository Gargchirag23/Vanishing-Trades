// Live enquiry chat: one Socket.IO connection per signed-in session (none in mock builds).
import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { API_ORIGIN, tokenStore } from '../api/http.js';

let socket = null;
let socketToken = null;

// An API on serverless hosting cannot keep sockets open; build with VITE_REALTIME=false and
// the chat falls back to refreshing, instead of retrying a connection that never opens.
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

/** Watch one enquiry thread while `active`: new replies and "typing" from the other side. */
export function useEnquiryRoom(id, active, { onReply, onTyping }) {
  const handlers = useRef({ onReply, onTyping });
  handlers.current = { onReply, onTyping };
  useEffect(() => {
    const s = active ? getSocket() : null;
    if (!s) return undefined;
    const join = () => s.emit('enquiry:join', id, () => {});
    const reply = (d) => d.enquiry?.id === id && handlers.current.onReply?.(d.enquiry);
    const typing = (d) => d.enquiryId === id && handlers.current.onTyping?.(d.name);
    join();
    s.on('connect', join); // rejoin after a reconnect
    s.on('enquiry:reply', reply);
    s.on('enquiry:typing', typing);
    return () => {
      s.off('connect', join);
      s.off('enquiry:reply', reply);
      s.off('enquiry:typing', typing);
      s.emit('enquiry:leave', id);
    };
  }, [id, active]);
}

const lastTyping = new Map();
/** Tell the other side you are typing (at most every 2 seconds per thread). */
export function sendTyping(id) {
  const s = getSocket();
  const now = Date.now();
  if (!s || now - (lastTyping.get(id) || 0) < 2000) return;
  lastTyping.set(id, now);
  s.emit('enquiry:typing', id);
}
