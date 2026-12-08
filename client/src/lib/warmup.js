import { API_ORIGIN } from '../api/http.js';

/**
 * The free API host goes to sleep when idle and takes up to a minute to wake. Asking for /health
 * the moment the page opens lets it wake while the intro plays, so the first real request is fast.
 * Fire and forget: a failure here changes nothing.
 */
export function wakeApi() {
  if (__VT_MOCK__ || typeof fetch !== 'function') return false;
  fetch(`${API_ORIGIN}/health`, { mode: 'no-cors', cache: 'no-store', keepalive: true }).catch(
    () => {},
  );
  return true;
}
