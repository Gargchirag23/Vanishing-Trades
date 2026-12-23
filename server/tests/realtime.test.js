// Live enquiry chat over a real HTTP server and real Socket.IO clients.
import http from 'node:http';
import { io as connect } from 'socket.io-client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { attachRealtime, closeRealtime } from '../src/realtime.js';
import { seedWorld } from '../src/seed/seedWorld.js';
import { oid } from '../../shared/seed.js';
import { DEMO, startDb, stopDb } from './helpers.js';

let server;
let url;
const sockets = [];

beforeAll(async () => {
  await startDb();
  server = http.createServer(createApp());
  attachRealtime(server);
  await new Promise((resolve) => server.listen(0, resolve));
  url = `http://localhost:${server.address().port}`;
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await closeRealtime();
  await new Promise((resolve) => server.close(resolve));
  await stopDb();
});
beforeEach(() => seedWorld({ writeAudio: false, demoAccounts: true }));

async function api(method, path, token, body) {
  const res = await fetch(`${url}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}
const login = async (role) => (await api('POST', '/auth/login', null, DEMO(role))).data.token;
const open = (token) =>
  new Promise((resolve, reject) => {
    const s = connect(url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    sockets.push(s);
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
const next = (s, event, ms = 3000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
    s.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
const silent = (s, event, ms = 400) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    s.once(event, () => {
      clearTimeout(timer);
      reject(new Error(`unexpected ${event}`));
    });
  });

async function newEnquiry(buyer) {
  const made = await api('POST', '/enquiries', buyer, {
    artisanId: oid('a2', 1),
    subject: 'Tops for a fair',
    message: 'Can you make forty tops?',
  });
  return made.data.id;
}

describe('live enquiry chat', () => {
  it('refuses a socket without a valid token', async () => {
    await expect(open('not-a-token')).rejects.toThrow();
  });

  it('lets only the buyer, the artisan and the admin join a thread', async () => {
    const buyer = await login('buyer');
    const id = await newEnquiry(buyer);
    const outsider = await open(await login('learner'));
    expect(await outsider.emitWithAck('enquiry:join', id)).toEqual({ ok: false });
    const mine = await open(buyer);
    expect(await mine.emitWithAck('enquiry:join', id)).toEqual({ ok: true });
    const admin = await open(await login('admin'));
    expect(await admin.emitWithAck('enquiry:join', id)).toEqual({ ok: true });
  });

  it('pushes a reply to the other side as soon as it is saved', async () => {
    const buyerToken = await login('buyer');
    const artisanToken = await login('artisan');
    const id = await newEnquiry(buyerToken);
    const buyer = await open(buyerToken);
    const outsider = await open(await login('learner'));
    await buyer.emitWithAck('enquiry:join', id);
    await outsider.emitWithAck('enquiry:join', id);
    const got = next(buyer, 'enquiry:reply');
    const ping = next(buyer, 'enquiry:new');
    const quiet = silent(outsider, 'enquiry:reply');
    await api('POST', `/enquiries/${id}/replies`, artisanToken, {
      message: 'Yes, in three weeks.',
    });
    const { enquiry } = await got;
    expect(enquiry.id).toBe(id);
    expect(enquiry.replies.at(-1).message).toBe('Yes, in three weeks.');
    expect(await ping).toEqual({ enquiryId: id });
    await quiet;
  });

  it('tells the artisan about a brand-new enquiry at once', async () => {
    const artisan = await open(await login('artisan'));
    const ping = next(artisan, 'enquiry:new');
    const id = await newEnquiry(await login('buyer'));
    expect(await ping).toEqual({ enquiryId: id });
  });

  it('shows "typing" to the other side only', async () => {
    const buyerToken = await login('buyer');
    const id = await newEnquiry(buyerToken);
    const buyer = await open(buyerToken);
    const artisan = await open(await login('artisan'));
    await buyer.emitWithAck('enquiry:join', id);
    await artisan.emitWithAck('enquiry:join', id);
    const seen = next(buyer, 'enquiry:typing');
    const echo = silent(artisan, 'enquiry:typing');
    artisan.emit('enquiry:typing', id);
    expect(await seen).toEqual({ enquiryId: id, name: 'Kempamma' });
    await echo;
  });
});

describe('live learner chat', () => {
  const id = oid('a7', 1);

  it('lets only the learner and the artisan join', async () => {
    const join = async (role) =>
      (await open(await login(role))).emitWithAck('application:join', id);
    expect(await join('learner')).toEqual({ ok: true });
    expect(await join('artisan')).toEqual({ ok: true });
    expect(await join('buyer')).toEqual({ ok: false });
    expect(await join('admin')).toEqual({ ok: false });
  });

  it('pushes a message to the other side and tells them it is new', async () => {
    const learnerToken = await login('learner');
    const artisan = await open(await login('artisan'));
    await artisan.emitWithAck('application:join', id);
    const got = next(artisan, 'application:message');
    const ping = next(artisan, 'application:new');
    await api('POST', `/applications/${id}/messages`, learnerToken, { message: 'Is Monday fine?' });
    const { chat } = await got;
    expect(chat.applicationId).toBe(id);
    expect(chat.messages.at(-1).message).toBe('Is Monday fine?');
    expect(await ping).toEqual({ applicationId: id });
  });
});
