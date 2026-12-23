// Live chat over WebSockets (Socket.IO).
// Rooms: `user:<id>` (every signed-in socket joins its own), `enquiry:<id>` (only the buyer, the
// artisan and the admin may join) and `application:<id>` (only the learner and the artisan).
// Messages are still saved through the REST routes; the services call notifyReply() or
// notifyMessage() afterwards, which push them to whoever is watching.
import { Server } from 'socket.io';
import { config } from './config/env.js';
import { userFromToken } from './middleware/auth.js';
import { Application, Apprenticeship, Artisan, Enquiry } from './models/index.js';
import { isObjectId } from './utils/http.js';

let io = null;

const owns = async (user, artisanId) =>
  Boolean(await Artisan.exists({ _id: artisanId, userId: user._id }));

async function canSeeEnquiry(user, enquiryId) {
  if (!isObjectId(String(enquiryId))) return false;
  const e = await Enquiry.findById(enquiryId, { buyerId: 1, artisanId: 1 }).lean();
  if (!e) return false;
  if (user.role === 'admin' || String(e.buyerId) === String(user._id)) return true;
  return owns(user, e.artisanId);
}

async function canSeeApplication(user, applicationId) {
  if (!isObjectId(String(applicationId))) return false;
  const a = await Application.findById(applicationId, { learnerId: 1, apprenticeshipId: 1 }).lean();
  if (!a) return false;
  if (String(a.learnerId) === String(user._id)) return true;
  const p = await Apprenticeship.findById(a.apprenticeshipId, { artisanId: 1 }).lean();
  return Boolean(p) && owns(user, p.artisanId);
}

// Both chats work the same way: join a room, leave it, and tell the others you are typing.
const CHATS = { enquiry: canSeeEnquiry, application: canSeeApplication };
function chatEvents(socket, user, kind) {
  const room = (id) => `${kind}:${id}`;
  socket.on(`${kind}:join`, async (id, ack) => {
    const ok = await CHATS[kind](user, id).catch(() => false);
    if (ok) socket.join(room(id));
    if (typeof ack === 'function') ack({ ok });
  });
  socket.on(`${kind}:leave`, (id) => socket.leave(room(id)));
  socket.on(`${kind}:typing`, (id) => {
    if (socket.rooms.has(room(id)))
      socket.to(room(id)).emit(`${kind}:typing`, { [`${kind}Id`]: String(id), name: user.name });
  });
}

/** Start the socket server on the API's HTTP server (same CORS allow-list as the REST API). */
export function attachRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)),
    },
  });
  // Sign in with the same JWT as the REST API; a bad or revoked token never connects.
  io.use(async (socket, next) => {
    const user = await userFromToken(socket.handshake.auth?.token).catch(() => null);
    if (!user) return next(new Error('Please sign in.'));
    socket.data.user = user;
    next();
  });
  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user._id}`);
    for (const kind of Object.keys(CHATS)) chatEvents(socket, user, kind);
  });
  return io;
}

export async function closeRealtime() {
  if (io) await io.close();
  io = null;
}

/**
 * After a reply is saved: send the updated thread to everyone watching it, and tell the other
 * person (wherever they are on the site) that something new arrived. No-op without a socket server.
 */
export function notifyReply(view, doc) {
  if (!io) return;
  const id = String(doc.id || doc._id);
  io.to(`enquiry:${id}`).emit('enquiry:reply', { enquiry: { ...view, unread: false } });
  const author = String(doc.replies?.at(-1)?.authorId ?? '');
  const tell = (userId) => io.to(`user:${userId}`).emit('enquiry:new', { enquiryId: id });
  if (author !== String(doc.buyerId)) tell(doc.buyerId);
  else
    Artisan.findById(doc.artisanId, { userId: 1 })
      .lean()
      .then((a) => a && tell(a.userId))
      .catch(() => {});
}

/** A chat message between a learner and an artisan was saved: show it live, and tell the other. */
export function notifyMessage(chat, toUserId) {
  if (!io) return;
  const id = chat.applicationId;
  io.to(`application:${id}`).emit('application:message', { chat: { ...chat, unread: false } });
  if (toUserId) io.to(`user:${toUserId}`).emit('application:new', { applicationId: id });
}

/** A buyer wrote a new enquiry: tell the artisan (wherever they are on the site). */
export function notifyNewEnquiry(enquiryId, artisanUserId) {
  if (!io || !artisanUserId) return;
  io.to(`user:${artisanUserId}`).emit('enquiry:new', { enquiryId: String(enquiryId) });
}
