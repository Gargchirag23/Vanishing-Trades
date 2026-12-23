// Entry point when the API runs as a Vercel serverless function (see server/vercel.json and
// scripts/deploy-api-vercel.sh). Everywhere else, src/index.js starts the long-running server.
//
// A serverless function cannot hold WebSocket connections, so live chat (Socket.IO) is not
// attached here; the client is built with VITE_REALTIME=false and asks for new messages instead.
import { connectDb } from './src/config/db.js';
import { createApp } from './src/app.js';

const app = createApp();
let ready = null;

export default async function handler(req, res) {
  // One database connection per warm instance; a failed attempt is retried on the next request.
  ready ??= connectDb().catch((err) => {
    ready = null;
    throw err;
  });
  try {
    await ready;
  } catch {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        success: false,
        message: 'The database is not reachable. Try again in a moment.',
      }),
    );
    return;
  }
  return app(req, res);
}
