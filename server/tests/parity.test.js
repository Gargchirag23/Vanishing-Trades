// Contract parity: every scenario runs against the browser mock AND the real server. Each run
// asserts the expected statuses itself, and the two runs must record identical status codes,
// response shapes (types of every field, array lengths) and selected values.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { oid, SEED_CERT_CODE } from '../../shared/seed.js';
import { CERT_RE } from '../../shared/rules.js';
import { ROLES } from '../../shared/constants.js';
import { mockDriver, recorder, serverDriver, startDb, stopDb } from './helpers.js';

const U = (n) => oid('a1', n);
const A = (n) => oid('a2', n);
const C = (n) => oid('a3', n);
const S = (n) => oid('a4', n);
const E = (n) => oid('a5', n);
const P = (n) => oid('a6', n);
const AP = (n) => oid('a7', n);
const F = (n) => oid('a8', n);

const page = (b) => b.data?.pagination;
const titles = (b) => b.data?.items?.map((i) => i.title?.en ?? i.title ?? i.name);
const errKeys = (b) => Object.keys(b.errors || {}).sort();
const msg = (b) => b.message;
const AUDIO = { name: 'story.webm', type: 'audio/webm', buffer: Buffer.alloc(2048, 1) };
const NOT_AUDIO = { name: 'notes.txt', type: 'text/plain', buffer: Buffer.from('hello') };
const future = (days) => new Date(Date.now() + days * 86400000).toISOString();

const scenarios = {
  async 'login for each role, and failures'(api) {
    for (const role of ROLES) {
      const r = await api.call(
        `login ${role}`,
        'POST',
        '/auth/login',
        {
          body: { email: `demo-${role}@vanishingtrades.test`, password: 'demo1234' },
        },
        (b) => {
          const { createdAt: _c, id: _i, ...u } = b.data.user;
          return u;
        },
      );
      expect(r.status).toBe(200);
      const me = await api.call(
        `me ${role}`,
        'GET',
        '/auth/me',
        { token: r.body.data.token },
        (b) => b.data.role,
      );
      expect(me.body.data.role).toBe(role);
    }
    const bad = await api.call(
      'wrong password',
      'POST',
      '/auth/login',
      {
        body: { email: 'demo-buyer@vanishingtrades.test', password: 'nope' },
      },
      msg,
    );
    expect(bad.status).toBe(401);
    const invalid = await api.call(
      'invalid login body',
      'POST',
      '/auth/login',
      { body: { email: 'x' } },
      errKeys,
    );
    expect(invalid.status).toBe(422);
    const inj = await api.call(
      'operator injection',
      'POST',
      '/auth/login',
      {
        body: { email: { $gt: '' }, password: { $gt: '' } },
      },
      errKeys,
    );
    expect(inj.status).toBe(422);
    const reg = await api.call(
      'register as a reviewer is refused',
      'POST',
      '/auth/register',
      {
        body: {
          name: 'Sly',
          email: 'sly@example.com',
          password: 'longenough',
          role: 'gallery-reviewer',
        },
      },
      errKeys,
    );
    expect(reg.status).toBe(422);
    const dup = await api.call(
      'register duplicate',
      'POST',
      '/auth/register',
      {
        body: {
          name: 'Again',
          email: 'DEMO-BUYER@vanishingtrades.test',
          password: 'longenough',
          role: 'buyer',
        },
      },
      errKeys,
    );
    expect(dup.status).toBe(409);
    const ok = await api.call(
      'register artisan',
      'POST',
      '/auth/register',
      {
        body: {
          name: 'New Potter',
          email: 'new.potter@example.com',
          password: 'longenough',
          role: 'artisan',
        },
      },
      (b) => b.data.user.role,
    );
    expect(ok.status).toBe(201);
    const prof = await api.call(
      'new artisan profile exists',
      'GET',
      '/artisans/me',
      { token: ok.body.data.token },
      (b) => b.data.name,
    );
    expect(prof.status).toBe(200);
    const upd = await api.call(
      'update me',
      'PATCH',
      '/auth/me',
      { token: ok.body.data.token, body: { preferredLang: 'kn' } },
      (b) => b.data.preferredLang,
    );
    expect(upd.body.data.preferredLang).toBe('kn');
    const bogus = await api.call(
      'bogus token',
      'GET',
      '/auth/me',
      { token: 'not-a-real-token' },
      msg,
    );
    expect(bogus.status).toBe(401);

    // Logging out revokes the token used and every other token of that account.
    const creds = { email: 'demo-learner@vanishingtrades.test', password: 'demo1234' };
    const t1 = (await api.call('learner login A', 'POST', '/auth/login', { body: creds })).body.data
      .token;
    const t2 = (await api.call('learner login B', 'POST', '/auth/login', { body: creds })).body.data
      .token;
    expect((await api.call('logout A', 'POST', '/auth/logout', { token: t1 })).status).toBe(200);
    expect(
      (await api.call('token A after logout', 'GET', '/auth/me', { token: t1 }, msg)).status,
    ).toBe(401);
    expect(
      (await api.call('token B after logout', 'GET', '/auth/me', { token: t2 }, msg)).status,
    ).toBe(401);
    expect(
      (await api.call('logout again with A', 'POST', '/auth/logout', { token: t1 }, msg)).status,
    ).toBe(401);
    const fresh = (await api.call('learner signs in again', 'POST', '/auth/login', { body: creds }))
      .body.data.token;
    expect((await api.call('new token works', 'GET', '/auth/me', { token: fresh })).status).toBe(
      200,
    );
  },

  async '401 and 403 on every role-locked endpoint'(api) {
    const LOCKED = [
      ['GET', '/auth/me', ROLES],
      ['PATCH', '/auth/me', ROLES],
      ['GET', '/artisans/me', ['artisan']],
      ['PUT', '/artisans/me', ['artisan']],
      ['GET', '/crafts/mine', ['artisan']],
      ['POST', '/crafts', ['artisan']],
      ['PUT', `/crafts/${C(1)}`, ['artisan']],
      ['DELETE', `/crafts/${C(1)}`, ['artisan', 'admin']],
      ['POST', '/enquiries', ['buyer']],
      ['GET', '/enquiries', ['buyer', 'artisan', 'admin']],
      ['GET', '/stories/mine', ['artisan']],
      ['POST', '/stories', ['artisan']],
      ['PUT', `/stories/${S(13)}`, ['artisan']],
      ['POST', `/stories/${S(13)}/audio`, ['artisan']],
      ['POST', `/stories/${S(13)}/submit`, ['artisan']],
      ['DELETE', `/stories/${S(13)}`, ['artisan', 'admin']],
      ['POST', `/ai/stories/${S(13)}/process`, ['artisan']],
      ['GET', '/review/queue', ['story-reviewer', 'admin']],
      ['GET', `/review/${S(6)}`, ['story-reviewer', 'admin']],
      ['POST', `/review/${S(6)}/approve`, ['story-reviewer', 'admin']],
      ['POST', `/review/${S(6)}/reject`, ['story-reviewer', 'admin']],
      ['GET', '/gallery-review/queue', ['gallery-reviewer', 'admin']],
      ['POST', `/gallery-review/${C(1)}/approve`, ['gallery-reviewer', 'admin']],
      ['POST', `/gallery-review/${C(1)}/reject`, ['gallery-reviewer', 'admin']],
      ['GET', '/admin/verifications', ['verification-reviewer', 'admin']],
      ['POST', `/admin/verifications/${A(2)}/decide`, ['verification-reviewer', 'admin']],
      ['GET', '/apprenticeships/mine', ['artisan']],
      ['POST', '/apprenticeships', ['artisan']],
      ['PUT', `/apprenticeships/${P(1)}`, ['artisan']],
      ['DELETE', `/apprenticeships/${P(1)}`, ['artisan', 'admin']],
      ['GET', `/apprenticeships/${P(1)}/applications`, ['artisan', 'admin']],
      ['POST', '/applications', ['learner']],
      ['GET', '/applications/mine', ['learner']],
      ['GET', '/applications/inbox', ['artisan']],
      ['GET', `/applications/${AP(1)}/messages`, ['learner', 'artisan']],
      ['POST', `/applications/${AP(1)}/messages`, ['learner', 'artisan']],
      ['POST', `/applications/${AP(1)}/messages/read`, ['learner', 'artisan']],
      ['POST', `/applications/${AP(1)}/review`, ['learner']],
      ['POST', `/applications/${AP(1)}/score`, ['artisan']],
      ['PATCH', `/enquiries/${E(1)}/sold`, ['artisan']],
      ['POST', `/enquiries/${E(1)}/review`, ['buyer', 'artisan']],
      ['PATCH', `/applications/${AP(3)}/status`, ['artisan']],
      ['POST', `/applications/${AP(2)}/complete`, ['artisan']],
      ['PATCH', `/applications/${AP(2)}/roadmap/s3`, ['learner']],
      ['GET', `/applications/${AP(2)}/progress`, ['learner', 'artisan']],
      ['POST', `/applications/${AP(2)}/progress`, ['learner']],
      ['GET', '/impact/dashboard', ['admin']],
      ['POST', '/flags', ROLES],
      ['GET', '/admin/users', ['admin']],
      ['PATCH', `/admin/users/${U(3)}/role`, ['admin']],
      ['PATCH', `/admin/users/${U(3)}/active`, ['admin']],
      ['GET', '/admin/flags', ['report-reviewer', 'admin']],
      ['POST', `/admin/flags/${F(1)}/resolve`, ['report-reviewer', 'admin']],
      ['GET', '/admin/audit', ['admin']],
      ['GET', '/admin/applications', ['admin']],
      ['POST', '/uploads/image', ROLES],
    ];
    for (const [method, path, allowed] of LOCKED) {
      const anon = await api.call(`${method} ${path} anon`, method, path, { body: {} }, msg);
      expect(anon.status, `${method} ${path} without a token`).toBe(401);
      for (const role of ROLES.filter((r) => !allowed.includes(r))) {
        const res = await api.call(
          `${method} ${path} as ${role}`,
          method,
          path,
          {
            token: await api.login(role),
            body: {},
          },
          msg,
        );
        expect(res.status, `${method} ${path} as ${role}`).toBe(403);
      }
    }
  },

  async 'gallery pagination, filters, sort and search'(api) {
    const cases = [
      {},
      { limit: '5', page: '2' },
      { limit: '500' },
      { page: '99' },
      { craftType: 'ilkal' },
      { district: 'Bidar' },
      { minPrice: '5000', maxPrice: '10000' },
      { sort: 'price-asc', limit: '6' },
      { sort: 'price-desc', limit: '6' },
      { sort: 'title', limit: '6' },
      { sort: 'oldest', limit: '4' },
      { q: 'silver vine' },
      { q: 'KEMPAMMA horse' },
      { q: 'ಗೊಂಬೆ' },
      { q: 'clay', sort: 'price-asc' },
      { q: 'zzz-nothing' },
    ];
    for (const query of cases) {
      const r = await api.call(
        `crafts ${JSON.stringify(query)}`,
        'GET',
        '/crafts',
        { query },
        (b) => ({
          pagination: page(b),
          titles: titles(b),
        }),
      );
      expect(r.status).toBe(200);
    }
    const p2 = await api.call(
      'page 2 of 5',
      'GET',
      '/crafts',
      { query: { limit: '5', page: '2' } },
      page,
    );
    expect(p2.body.data.pagination).toEqual({ page: 2, limit: 5, total: 24, totalPages: 5 });
    for (const query of [
      {},
      { sort: 'experience' },
      { sort: 'newest' },
      { q: 'kinhal' },
      { craftType: 'pottery' },
    ])
      await api.call(`artisans ${JSON.stringify(query)}`, 'GET', '/artisans', { query }, (b) => ({
        p: page(b),
        n: titles(b),
      }));
    await api.call('featured', 'GET', '/artisans/featured', {}, (b) => b.data.map((a) => a.name));
    await api.call('artisan profile', 'GET', `/artisans/${A(3)}`, {}, (b) => ({
      crafts: b.data.crafts.length,
      stories: b.data.stories.length,
      appr: b.data.apprenticeships.length,
      email: 'email' in b.data,
    }));
    await api.call('craft types', 'GET', '/craft-types', {}, (b) =>
      b.data.map((c) => [c.key, c.isSample]),
    );
    for (const query of [
      {},
      { sort: 'most-played' },
      { sort: 'oldest' },
      { language: 'hi' },
      { craftType: 'kinhal' },
      { q: 'ಮಣ್ಣು' },
      { q: 'grandfather lac' },
    ])
      await api.call(`archive ${JSON.stringify(query)}`, 'GET', '/archive', { query }, (b) => ({
        p: page(b),
        t: titles(b),
      }));
    await api.call('facets', 'GET', '/archive/facets', {}, (b) => b.data);
    for (const query of [
      {},
      { status: 'all' },
      { status: 'closed' },
      { sort: 'newest' },
      { q: 'loom' },
    ])
      await api.call(
        `apprenticeships ${JSON.stringify(query)}`,
        'GET',
        '/apprenticeships',
        { query },
        (b) => ({ p: page(b), t: titles(b) }),
      );
    const missing = await api.call('missing craft', 'GET', '/crafts/not-an-id', {}, msg);
    expect(missing.status).toBe(404);
  },

  async 'craft CRUD with ownership'(api) {
    const me = await api.login('artisan');
    const bad = await api.call(
      'invalid craft',
      'POST',
      '/crafts',
      {
        token: me,
        body: {
          title: { en: 'ab' },
          craftType: 'lego',
          description: { en: 'short' },
          priceMin: 9,
          priceMax: 2,
        },
      },
      (b) => b.errors,
    );
    expect(bad.status).toBe(422);
    const made = await api.call(
      'create craft',
      'POST',
      '/crafts',
      {
        token: me,
        body: {
          title: { en: 'Elephant on wheels', kn: 'ಚಕ್ರದ ಆನೆ' },
          craftType: 'channapatna',
          description: { en: 'A pull-along elephant in lac red and indigo.' },
          materials: ['aale wood', 'lac'],
          priceMin: 700,
          priceMax: 900,
        },
      },
      (b) => [b.data.title, b.data.artisan.name, b.data.materials],
    );
    expect(made.status).toBe(201);
    const id = made.body.data.id;
    await api.call(
      'read own new craft',
      'GET',
      `/crafts/${id}`,
      { token: me },
      (b) => b.data.priceMax,
    );
    await api.call('my crafts', 'GET', '/crafts/mine', { token: me }, (b) => b.data.length);
    const upd = await api.call(
      'update own',
      'PUT',
      `/crafts/${id}`,
      { token: me, body: { priceMax: 950 } },
      (b) => b.data.priceMax,
    );
    expect(upd.status).toBe(200);
    const order = await api.call(
      'price order',
      'PUT',
      `/crafts/${id}`,
      { token: me, body: { priceMax: 100 } },
      (b) => b.errors,
    );
    expect(order.status).toBe(422);
    const other = await api.call(
      'update other artisan craft',
      'PUT',
      `/crafts/${C(5)}`,
      { token: me, body: { priceMax: 1 } },
      msg,
    );
    expect(other.status).toBe(403);
    const delOther = await api.call(
      'delete other artisan craft',
      'DELETE',
      `/crafts/${C(5)}`,
      { token: me },
      msg,
    );
    expect(delOther.status).toBe(403);
    const del = await api.call('delete own', 'DELETE', `/crafts/${id}`, { token: me }, (b) =>
      Boolean(b.data.id),
    );
    expect(del.status).toBe(200);
    const gone = await api.call('deleted craft', 'GET', `/crafts/${id}`, {}, msg);
    expect(gone.status).toBe(404);
    const take = await api.call(
      'admin takes down',
      'DELETE',
      `/crafts/${C(6)}`,
      { token: await api.login('admin') },
      (b) => b.data.id,
    );
    expect(take.status).toBe(200);
    await api.call(
      'audit after take-down',
      'GET',
      '/admin/audit',
      { token: await api.login('admin') },
      (b) => b.data.items.map((a) => a.action),
    );
    await api.call(
      'profile update',
      'PUT',
      '/artisans/me',
      { token: me, body: { yearsOfPractice: 35, bio: { en: 'Still turning.' } } },
      (b) => [b.data.yearsOfPractice, b.data.bio.en],
    );
  },

  async 'gallery review: a new piece stays hidden until a gallery reviewer approves it'(api) {
    const me = await api.login('artisan');
    const gal = await api.login('gallery-reviewer');
    const buyer = await api.login('buyer');
    const total = async (label) =>
      (await api.call(label, 'GET', '/crafts', { query: { limit: '50' } }, page)).body.data
        .pagination.total;
    const before = await total('gallery total before');
    const made = await api.call(
      'create piece',
      'POST',
      '/crafts',
      {
        token: me,
        body: {
          title: { en: 'Lac bangle stand' },
          craftType: 'channapatna',
          description: { en: 'A turned stand for glass bangles.' },
          materials: ['aale wood', 'lac'],
          priceMin: 400,
          priceMax: 600,
        },
      },
      (b) => [b.data.reviewStatus, b.data.reviewNote],
    );
    expect(made.status).toBe(201);
    expect(made.body.data.reviewStatus).toBe('pending');
    const id = made.body.data.id;
    expect(await total('gallery total with a pending piece')).toBe(before);
    const anon = await api.call('pending piece, anonymous', 'GET', `/crafts/${id}`, {}, msg);
    expect(anon.status).toBe(404);
    const asBuyer = await api.call(
      'pending piece, buyer',
      'GET',
      `/crafts/${id}`,
      { token: buyer },
      msg,
    );
    expect(asBuyer.status).toBe(404);
    const own = await api.call(
      'pending piece, its artisan',
      'GET',
      `/crafts/${id}`,
      { token: me },
      (b) => b.data.reviewStatus,
    );
    expect(own.status).toBe(200);
    const profile = await api.call(
      'profile hides pending piece',
      'GET',
      `/artisans/${A(1)}`,
      {},
      (b) => [b.data.crafts.length, b.data.worksCount],
    );
    expect(profile.body.data.crafts.map((c) => c.id)).not.toContain(id);
    const ask = await api.call(
      'enquiry about a pending piece',
      'POST',
      '/enquiries',
      {
        token: buyer,
        body: { artisanId: A(1), craftId: id, subject: 'Bangles', message: 'Is this ready?' },
      },
      errKeys,
    );
    expect(ask.status).toBe(422);
    const queue = await api.call(
      'gallery queue',
      'GET',
      '/gallery-review/queue',
      { token: gal },
      (b) => b.data.items.map((c) => [c.title.en, c.reviewStatus, c.artisan.name]),
    );
    expect(queue.body.data.items.map((c) => c.id)).toContain(id);
    const noNote = await api.call(
      'send back without a note',
      'POST',
      `/gallery-review/${id}/reject`,
      { token: gal, body: {} },
      errKeys,
    );
    expect(noNote.status).toBe(422);
    const back = await api.call(
      'send back',
      'POST',
      `/gallery-review/${id}/reject`,
      { token: gal, body: { note: 'Please add a photo of the stand.' } },
      (b) => [b.data.reviewStatus, b.data.reviewNote],
    );
    expect(back.status).toBe(200);
    expect(back.body.data.reviewStatus).toBe('rejected');
    const mine = await api.call(
      'artisan sees the note',
      'GET',
      '/crafts/mine',
      { token: me },
      (b) =>
        b.data
          .filter((c) => c.reviewStatus !== 'approved')
          .map((c) => [c.reviewStatus, c.reviewNote]),
    );
    expect(mine.body.data.find((c) => c.id === id).reviewNote).toBe(
      'Please add a photo of the stand.',
    );
    const fixed = await api.call(
      'artisan edits and resubmits',
      'PUT',
      `/crafts/${id}`,
      { token: me, body: { priceMax: 650 } },
      (b) => [b.data.reviewStatus, b.data.reviewNote],
    );
    expect(fixed.body.data.reviewStatus).toBe('pending');
    expect(fixed.body.data.reviewNote).toBe(null);
    const ok = await api.call(
      'approve',
      'POST',
      `/gallery-review/${id}/approve`,
      { token: gal, body: {} },
      (b) => [b.data.reviewStatus, b.data.reviewNote],
    );
    expect(ok.status).toBe(200);
    expect(ok.body.data.reviewStatus).toBe('approved');
    expect(await total('gallery total after approval')).toBe(before + 1);
    const pub = await api.call(
      'approved piece is public',
      'GET',
      `/crafts/${id}`,
      {},
      (b) => b.data.reviewStatus,
    );
    expect(pub.status).toBe(200);
    const twice = await api.call(
      'approve again',
      'POST',
      `/gallery-review/${id}/approve`,
      { token: gal, body: {} },
      msg,
    );
    expect(twice.status).toBe(409);
    const sent = await api.call(
      'enquiry about the approved piece',
      'POST',
      '/enquiries',
      {
        token: buyer,
        body: { artisanId: A(1), craftId: id, subject: 'Bangles', message: 'Is this ready?' },
      },
      (b) => b.data.subject,
    );
    expect(sent.status).toBe(201);
    const enquiryId = sent.body.data.id;
    const edited = await api.call(
      'edit after an enquiry',
      'PUT',
      `/crafts/${id}`,
      { token: me, body: { priceMin: 450 } },
      (b) => b.data.reviewStatus,
    );
    expect(edited.body.data.reviewStatus).toBe('pending');
    for (const [who, token] of [
      ['buyer', buyer],
      ['artisan', me],
    ]) {
      const still = await api.call(
        `enquiry still readable by ${who}`,
        'GET',
        `/enquiries/${enquiryId}`,
        { token },
        (b) => b.data.subject,
      );
      expect(still.status).toBe(200);
    }
    const audit = await api.call(
      'audit has the decisions',
      'GET',
      '/admin/audit',
      { token: await api.login('admin'), query: { limit: '50' } },
      (b) => b.data.items.map((x) => x.action),
    );
    expect(audit.body.data.items.map((x) => x.action)).toEqual(
      expect.arrayContaining(['craft.approve', 'craft.reject']),
    );
  },

  async 'each reviewer works in its own area'(api) {
    const areas = [
      ['story-reviewer', '/review/queue'],
      ['gallery-reviewer', '/gallery-review/queue'],
      ['verification-reviewer', '/admin/verifications'],
      ['report-reviewer', '/admin/flags'],
    ];
    for (const [role] of areas) {
      for (const [other, otherPath] of areas) {
        const res = await api.call(
          `${role} on ${otherPath}`,
          'GET',
          otherPath,
          { token: await api.login(role) },
          (b) => (b.success ? 'ok' : b.message),
        );
        expect(res.status, `${role} on ${otherPath}`).toBe(other === role ? 200 : 403);
      }
      for (const adminOnly of [
        '/admin/users',
        '/admin/audit',
        '/admin/applications',
        '/impact/dashboard',
      ]) {
        const res = await api.call(`${role} on ${adminOnly}`, 'GET', adminOnly, {
          token: await api.login(role),
        });
        expect(res.status, `${role} on ${adminOnly}`).toBe(403);
      }
    }
    for (const [role, status] of [
      ['story-reviewer', 200],
      ['gallery-reviewer', 404],
    ]) {
      const res = await api.call(
        `${role} opens a story`,
        'GET',
        `/stories/${S(6)}`,
        { token: await api.login(role) },
        (b) => (b.success ? b.data.status : b.message),
      );
      expect(res.status, `${role} opens a story`).toBe(status);
    }
    const rep = await api.login('report-reviewer');
    const flags = await api.call(
      'open reports',
      'GET',
      '/admin/flags',
      { token: rep, query: { status: 'open' } },
      (b) => b.data.items.map((f) => f.targetType),
    );
    const craftFlag = flags.body.data.items.find((f) => f.targetType === 'craft');
    expect(craftFlag).toBeTruthy();
    const removed = await api.call(
      'report reviewer removes a reported piece',
      'POST',
      `/admin/flags/${craftFlag.id}/resolve`,
      { token: rep, body: { action: 'remove' } },
      (b) => b.data.resolution,
    );
    expect(removed.status).toBe(200);
    const gone = await api.call(
      'removed piece is gone',
      'GET',
      `/crafts/${craftFlag.targetId}`,
      {},
      msg,
    );
    expect(gone.status).toBe(404);
    const ver = await api.call(
      'verification reviewer decides',
      'POST',
      `/admin/verifications/${A(2)}/decide`,
      { token: await api.login('verification-reviewer'), body: { action: 'approve' } },
      (b) => b.data.verifyStatus,
    );
    expect(ver.status).toBe(200);
  },

  async 'similar pieces for a piece page'(api) {
    const sim = await api.call(
      'similar to the first piece',
      'GET',
      `/crafts/${C(1)}/similar`,
      {},
      (b) => b.data.map((x) => [x.craft.id, x.score, x.because]),
    );
    expect(sim.status).toBe(200);
    expect(sim.body.data.length).toBeGreaterThan(0);
    expect(sim.body.data.length).toBeLessThanOrEqual(4);
    for (const x of sim.body.data) {
      expect(x.craft.id).not.toBe(C(1));
      expect(x.score).toBeGreaterThan(0);
      expect(x.score).toBeLessThanOrEqual(1);
      expect(x.craft.artisan.name).toBeTruthy();
    }
    const scores = sim.body.data.map((x) => x.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    const missing = await api.call(
      'similar to an unknown piece',
      'GET',
      `/crafts/${C(99)}/similar`,
      {},
      msg,
    );
    expect(missing.status).toBe(404);
    const made = await api.call(
      'a new piece waits for review',
      'POST',
      '/crafts',
      {
        token: await api.login('artisan'),
        body: {
          title: { en: 'Lac top' },
          craftType: 'channapatna',
          description: { en: 'A spinning top turned on the lathe.' },
          materials: ['aale wood', 'lac'],
        },
      },
      (b) => b.data.reviewStatus,
    );
    const hidden = await api.call(
      'similar to a pending piece',
      'GET',
      `/crafts/${made.body.data.id}/similar`,
      {},
      msg,
    );
    expect(hidden.status).toBe(404);
    const again = await api.call(
      'pending pieces are never suggested',
      'GET',
      `/crafts/${C(1)}/similar`,
      {},
      (b) => b.data.map((x) => x.craft.id),
    );
    expect(again.body.data.map((x) => x.craft.id)).not.toContain(made.body.data.id);
  },

  async 'search suggestions forgive spelling mistakes'(api) {
    const ask = (label, q, scope) =>
      api.call(
        label,
        'GET',
        '/search/suggest',
        { query: scope ? { q, scope } : { q } },
        (b) => b.data ?? b.message,
      );
    const roc = await ask('prefix of a piece title', 'roc');
    expect(roc.status).toBe(200);
    expect(roc.body.data[0]).toEqual({ text: 'Small rocking horse', kind: 'piece' });
    expect(roc.body.data.length).toBeLessThanOrEqual(6);
    const typo = await ask('craft name with a missing letter', 'chanapatna');
    expect(typo.body.data).toContainEqual({ text: 'Channapatna toys', kind: 'craft' });
    const short = await ask('one letter', 'c');
    expect(short.body.data).toEqual([]);
    const story = await ask('artisan in the archive', 'kemp', 'archive');
    expect(story.body.data).toContainEqual({ text: 'Kempamma', kind: 'artisan' });
    const bad = await ask('unknown scope', 'roc', 'everything');
    expect(bad.status).toBe(422);
    await api.call(
      'a pending piece',
      'POST',
      '/crafts',
      {
        token: await api.login('artisan'),
        body: {
          title: { en: 'Zebra stool' },
          craftType: 'channapatna',
          description: { en: 'A striped stool.' },
          materials: ['aale wood'],
        },
      },
      (b) => b.data.reviewStatus,
    );
    const zeb = await ask('pending pieces are not suggested', 'zebra');
    expect(zeb.body.data.map((s) => s.text)).not.toContain('Zebra stool');
  },

  async 'artisan map and near me'(api) {
    const map = await api.call('artisans on the map', 'GET', '/artisans/map', {}, (b) =>
      b.data.map((a) => [a.name, a.location]),
    );
    expect(map.status).toBe(200);
    expect(map.body.data.length).toBe(12);
    for (const a of map.body.data) {
      expect(a.location.lat).toBeGreaterThan(11);
      expect(a.location.lng).toBeGreaterThan(74);
    }
    const mysuru = { lat: '12.2958', lng: '76.6394' };
    const near = await api.call(
      'nearest to Mysuru',
      'GET',
      '/artisans/near',
      { query: { ...mysuru, limit: '5' } },
      (b) => b.data.map((a) => [a.name, a.distanceKm]),
    );
    expect(near.status).toBe(200);
    expect(near.body.data).toHaveLength(5);
    expect(near.body.data[0].district).toBe('Mysuru');
    const km = near.body.data.map((a) => a.distanceKm);
    expect([...km].sort((a, b) => a - b)).toEqual(km);
    const missing = await api.call('near without a place', 'GET', '/artisans/near', {}, errKeys);
    expect(missing.status).toBe(422);
    const wrong = await api.call(
      'near with a latitude off the globe',
      'GET',
      '/artisans/near',
      { query: { lat: '200', lng: '76' } },
      errKeys,
    );
    expect(wrong.status).toBe(422);
    const me = await api.login('artisan');
    await api.call(
      'artisan moves to Ilkal',
      'PUT',
      '/artisans/me',
      { token: me, body: { village: 'Ilkal', district: 'Bagalkot' } },
      (b) => [b.data.village, b.data.district],
    );
    const bagalkot = await api.call(
      'nearest to Ilkal',
      'GET',
      '/artisans/near',
      { query: { lat: '15.9592', lng: '76.1135', limit: '1' } },
      (b) => b.data.map((a) => [a.name, a.distanceKm]),
    );
    expect(bagalkot.body.data[0].distanceKm).toBe(0);
  },

  async 'enquiry unread state for each side'(api) {
    const buyer = await api.login('buyer');
    const artisan = await api.login('artisan');
    const unreadIn = async (label, token, id) => {
      const res = await api.call(
        label,
        'GET',
        '/enquiries',
        { token, query: { limit: '50' } },
        (b) => b.data.items.filter((e) => e.unread).length,
      );
      return res.body.data.items.find((e) => e.id === id)?.unread;
    };
    const made = await api.call(
      'buyer writes',
      'POST',
      '/enquiries',
      {
        token: buyer,
        body: { artisanId: A(1), subject: 'Toys for a fair', message: 'Can you make forty tops?' },
      },
      (b) => b.data.unread,
    );
    const id = made.body.data.id;
    expect(made.body.data.unread).toBe(false);
    expect(await unreadIn('buyer list after writing', buyer, id)).toBe(false);
    expect(await unreadIn('artisan list after the new enquiry', artisan, id)).toBe(true);
    const read = await api.call(
      'artisan opens it',
      'POST',
      `/enquiries/${id}/read`,
      { token: artisan, body: {} },
      (b) => b.data.unread,
    );
    expect(read.status).toBe(200);
    expect(read.body.data.unread).toBe(false);
    expect(await unreadIn('artisan list after reading', artisan, id)).toBe(false);
    await api.call(
      'artisan replies',
      'POST',
      `/enquiries/${id}/replies`,
      { token: artisan, body: { message: 'Yes, in three weeks.' } },
      (b) => b.data.unread,
    );
    expect(await unreadIn('buyer list after the reply', buyer, id)).toBe(true);
    expect(await unreadIn('artisan list after replying', artisan, id)).toBe(false);
    const own = await api.call(
      'buyer replies without reading first',
      'POST',
      `/enquiries/${id}/replies`,
      { token: buyer, body: { message: 'Thank you.' } },
      (b) => b.data.unread,
    );
    expect(own.body.data.unread).toBe(false);
    const outsider = await api.call(
      'a learner cannot mark it read',
      'POST',
      `/enquiries/${id}/read`,
      { token: await api.login('learner'), body: {} },
      msg,
    );
    expect(outsider.status).toBe(404);
    const admin = await api.call(
      'admin sees it without unread state',
      'GET',
      `/enquiries/${id}`,
      { token: await api.login('admin') },
      (b) => b.data.unread,
    );
    expect(admin.body.data.unread).toBe(false);
  },

  async 'story pipeline from draft to the public archive'(api) {
    const me = await api.login('artisan');
    const rev = await api.login('story-reviewer');
    const made = await api.call(
      'create story',
      'POST',
      '/stories',
      {
        token: me,
        body: {
          title: 'The night of the kiln',
          language: 'kn',
          text: 'ನಾವು ಕೆರೆಯ ಮಣ್ಣು ತರುತ್ತೇವೆ. ರಾತ್ರಿ ಒಲೆ ಹಚ್ಚುತ್ತೇವೆ.',
        },
      },
      (b) => [b.data.status, b.data.craftType, b.data.ai],
    );
    expect(made.status).toBe(201);
    const id = made.body.data.id;
    const wrongType = await api.call(
      'audio wrong type',
      'POST',
      `/stories/${id}/audio`,
      { token: me, body: { durationSec: 12 }, files: { audio: NOT_AUDIO } },
      errKeys,
    );
    expect(wrongType.status).toBe(422);
    const noDur = await api.call(
      'audio without duration',
      'POST',
      `/stories/${id}/audio`,
      { token: me, body: {}, files: { audio: AUDIO } },
      errKeys,
    );
    expect(noDur.status).toBe(422);
    const audio = await api.call(
      'audio upload',
      'POST',
      `/stories/${id}/audio`,
      { token: me, body: { durationSec: 12 }, files: { audio: AUDIO } },
      (b) => [b.data.durationSec, b.data.audioIsSample, typeof b.data.audioUrl],
    );
    expect(audio.status).toBe(200);
    const ai = await api.call(
      'process with AI',
      'POST',
      `/ai/stories/${id}/process`,
      { token: me },
      (b) => ({
        transcript: b.data.transcript,
        translation: b.data.translation.map((s) => s.text),
        summary: b.data.summary,
        sample: b.data.ai.isSample,
        provider: b.data.ai.provider,
      }),
    );
    expect(ai.status).toBe(200);
    expect(ai.body.data.transcript[1].start).toBe(6);
    const tr = ai.body.data.transcript;
    const badEdit = await api.call(
      'invalid edit',
      'PUT',
      `/stories/${id}`,
      { token: me, body: { title: 'ab', transcript: [{ text: '' }] } },
      (b) => b.errors,
    );
    expect(badEdit.status).toBe(422);
    const edit = await api.call(
      'edit transcript',
      'PUT',
      `/stories/${id}`,
      {
        token: me,
        body: {
          transcript: [{ ...tr[0], text: 'ನಾವು ಕೆರೆಯ ತಳದ ಮಣ್ಣು ತರುತ್ತೇವೆ.' }, tr[1]],
          tags: ['kiln', 'clay'],
        },
      },
      (b) => [b.data.transcript, b.data.tags],
    );
    expect(edit.status).toBe(200);
    const sub = await api.call(
      'submit',
      'POST',
      `/stories/${id}/submit`,
      { token: me },
      (b) => b.data.status,
    );
    expect(sub.body.data.status).toBe('pending');
    expect(
      (await api.call('submit twice', 'POST', `/stories/${id}/submit`, { token: me }, msg)).status,
    ).toBe(409);
    expect(
      (
        await api.call(
          'edit while pending',
          'PUT',
          `/stories/${id}`,
          { token: me, body: { tags: [] } },
          msg,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await api.call(
          'learner cannot read a draft',
          'GET',
          `/stories/${id}`,
          { token: await api.login('learner') },
          msg,
        )
      ).status,
    ).toBe(404);
    await api.call('queue', 'GET', '/review/queue', { token: rev }, (b) => ({
      p: page(b),
      t: titles(b),
    }));
    expect(
      (
        await api.call(
          'reject without note',
          'POST',
          `/review/${id}/reject`,
          { token: rev, body: { note: 'x' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    const rej = await api.call(
      'reject',
      'POST',
      `/review/${id}/reject`,
      { token: rev, body: { note: 'Please say which lake the clay comes from.' } },
      (b) => [b.data.status, b.data.reviewNote],
    );
    expect(rej.body.data.status).toBe('rejected');
    expect(
      (
        await api.call(
          'approve a rejected story',
          'POST',
          `/review/${id}/approve`,
          { token: rev, body: {} },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'artisan sees note',
      'GET',
      `/stories/${id}`,
      { token: me },
      (b) => b.data.reviewNote,
    );
    await api.call(
      'edit after rejection',
      'PUT',
      `/stories/${id}`,
      { token: me, body: { summary: { en: 'Clay from the Kollegal lake, fired at night.' } } },
      (b) => b.data.summary,
    );
    const re = await api.call('resubmit', 'POST', `/stories/${id}/submit`, { token: me }, (b) => [
      b.data.status,
      b.data.reviewNote,
    ]);
    expect(re.body.data.status).toBe('pending');
    const appr = await api.call(
      'approve with edits',
      'POST',
      `/review/${id}/approve`,
      {
        token: rev,
        body: { edits: { title: 'The night of the kiln, Kollegal' }, note: 'Thank you.' },
      },
      (b) => [b.data.status, b.data.title, b.data.reviewNote],
    );
    expect(appr.body.data.status).toBe('approved');
    const found = await api.call(
      'find in archive',
      'GET',
      '/archive',
      { query: { q: 'kollegal kiln' } },
      (b) => ({ p: page(b), t: titles(b), keys: Object.keys(b.data.items[0] || {}).sort() }),
    );
    expect(found.body.data.items.map((i) => i.id)).toContain(id);
    const detail = await api.call('archive detail', 'GET', `/archive/${id}`, {}, (b) => [
      'reviewNote' in b.data,
      b.data.transcript.length,
    ]);
    expect(detail.status).toBe(200);
    await api.call('play', 'POST', `/archive/${id}/play`, {}, (b) => b.data.plays);
    await api.call('play again', 'POST', `/archive/${id}/play`, {}, (b) => b.data.plays);
    expect(
      (await api.call('draft not in archive', 'GET', `/archive/${S(13)}`, {}, msg)).status,
    ).toBe(404);
    expect(
      (await api.call('delete approved story', 'DELETE', `/stories/${id}`, { token: me }, msg))
        .status,
    ).toBe(409);
    expect(
      (
        await api.call('process with nothing', 'POST', '/stories', {
          token: me,
          body: { title: 'Empty one', language: 'en' },
        })
      ).status,
    ).toBe(201);
    const empty = (
      await api.call('mine', 'GET', '/stories/mine', { token: me }, (b) =>
        b.data.map((s) => s.status),
      )
    ).body.data[0];
    expect(
      (
        await api.call(
          'AI needs audio or text',
          'POST',
          `/ai/stories/${empty.id}/process`,
          { token: me },
          (b) => b.errors,
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await api.call(
          'submit needs text',
          'POST',
          `/stories/${empty.id}/submit`,
          { token: me },
          (b) => b.errors,
        )
      ).status,
    ).toBe(422);
    expect(
      (await api.call('delete draft', 'DELETE', `/stories/${empty.id}`, { token: me })).status,
    ).toBe(200);
    expect(
      (
        await api.call(
          'admin takes story down',
          'DELETE',
          `/stories/${S(9)}`,
          { token: await api.login('admin') },
          (b) => b.data.id,
        )
      ).status,
    ).toBe(200);
  },

  async 'enquiries are for participants only'(api) {
    const buyer = await api.login('buyer');
    const artisan = await api.login('artisan');
    const wrongPiece = await api.call(
      'craft of another artisan',
      'POST',
      '/enquiries',
      {
        token: buyer,
        body: {
          artisanId: A(1),
          craftId: C(5),
          subject: 'Mixed up',
          message: 'This is not your piece at all.',
        },
      },
      (b) => b.errors,
    );
    expect(wrongPiece.status).toBe(422);
    expect(
      (
        await api.call(
          'unknown artisan',
          'POST',
          '/enquiries',
          {
            token: buyer,
            body: { artisanId: A(99), subject: 'Hello', message: 'Anybody at this workshop?' },
          },
          msg,
        )
      ).status,
    ).toBe(404);
    const made = await api.call(
      'send enquiry',
      'POST',
      '/enquiries',
      {
        token: buyer,
        body: {
          artisanId: A(1),
          craftId: C(1),
          subject: 'Horses for a library',
          message: 'Could you make ten small rocking horses for us?',
        },
      },
      (b) => [b.data.status, b.data.craft.title, b.data.buyer.name, 'email' in b.data.buyer],
    );
    expect(made.status).toBe(201);
    const id = made.body.data.id;
    await api.call('buyer list', 'GET', '/enquiries', { token: buyer }, (b) => ({
      p: page(b),
      s: b.data.items.map((e) => e.subject),
    }));
    await api.call('artisan inbox', 'GET', '/enquiries', { token: artisan }, (b) => ({
      p: page(b),
      s: b.data.items.map((e) => e.subject),
    }));
    await api.call(
      'admin sees all',
      'GET',
      '/enquiries',
      { token: await api.login('admin'), query: { limit: '50' } },
      page,
    );
    expect(
      (
        await api.call(
          'reviewer cannot read',
          'GET',
          `/enquiries/${id}`,
          { token: await api.login('story-reviewer') },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'learner cannot read',
          'GET',
          `/enquiries/${id}`,
          { token: await api.login('learner') },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call('admin can read', 'GET', `/enquiries/${id}`, {
          token: await api.login('admin'),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await api.call(
          'admin cannot reply',
          'POST',
          `/enquiries/${id}/replies`,
          { token: await api.login('admin'), body: { message: 'Hi' } },
          msg,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(
          'artisan of another enquiry',
          'GET',
          `/enquiries/${E(3)}`,
          { token: artisan },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'non-participant closes',
          'PATCH',
          `/enquiries/${E(3)}/status`,
          { token: artisan, body: { status: 'closed' } },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'non-participant replies',
          'POST',
          `/enquiries/${E(3)}/replies`,
          { token: artisan, body: { message: 'Not my letter' } },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'learner closes',
          'PATCH',
          `/enquiries/${id}/status`,
          { token: await api.login('learner'), body: { status: 'closed' } },
          msg,
        )
      ).status,
    ).toBe(404);
    const rep = await api.call(
      'artisan replies',
      'POST',
      `/enquiries/${id}/replies`,
      { token: artisan, body: { message: 'Yes, in five weeks.' } },
      (b) => [b.data.status, b.data.replies.map((r) => [r.authorRole, r.message])],
    );
    expect(rep.body.data.status).toBe('answered');
    const back = await api.call(
      'buyer replies',
      'POST',
      `/enquiries/${id}/replies`,
      { token: buyer, body: { message: 'Lovely, thank you.' } },
      (b) => b.data.status,
    );
    expect(back.body.data.status).toBe('open');
    await api.call(
      'buyer closes',
      'PATCH',
      `/enquiries/${id}/status`,
      { token: buyer, body: { status: 'closed' } },
      (b) => b.data.status,
    );
    expect(
      (
        await api.call(
          'reply to closed',
          'POST',
          `/enquiries/${id}/replies`,
          { token: artisan, body: { message: 'One more thing' } },
          msg,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await api.call(
          'bad status',
          'PATCH',
          `/enquiries/${id}/status`,
          { token: artisan, body: { status: 'answered' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    await api.call(
      'artisan reopens',
      'PATCH',
      `/enquiries/${id}/status`,
      { token: artisan, body: { status: 'open' } },
      (b) => b.data.status,
    );
    await api.call(
      'seeded thread',
      'GET',
      `/enquiries/${E(1)}`,
      { token: buyer },
      (b) => b.data.replies.length,
    );
  },

  async 'apprenticeship apply, accept, complete and verify'(api) {
    const learner = await api.login('learner');
    const artisan = await api.login('artisan');
    expect(
      (
        await api.call(
          'apply closed',
          'POST',
          '/applications',
          {
            token: learner,
            body: {
              apprenticeshipId: P(6),
              motivation: 'I would love to learn the wheel and kiln.',
            },
          },
          msg,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await api.call(
          'apply unknown',
          'POST',
          '/applications',
          {
            token: learner,
            body: {
              apprenticeshipId: P(99),
              motivation: 'I would love to learn the wheel and kiln.',
            },
          },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'apply short motivation',
          'POST',
          '/applications',
          { token: learner, body: { apprenticeshipId: P(1), motivation: 'pls' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await api.call(
          'apply twice (already completed one)',
          'POST',
          '/applications',
          {
            token: learner,
            body: { apprenticeshipId: P(1), motivation: 'Again, because I enjoyed it so much.' },
          },
          msg,
        )
      ).status,
    ).toBe(409);
    const opening = await api.call(
      'artisan posts opening',
      'POST',
      '/apprenticeships',
      {
        token: artisan,
        body: {
          title: 'Lac colours, four weeks',
          craftType: 'channapatna',
          description: 'Mix lac with turmeric, kumkum and indigo and press it onto turning wood.',
          seats: 1,
          durationWeeks: 4,
          stipend: null,
          location: 'Kalanagara',
          deadline: future(20),
        },
      },
      (b) => [b.data.status, b.data.applicationsCount, b.data.stipend],
    );
    expect(opening.status).toBe(201);
    expect(
      (
        await api.call(
          'deadline in the past',
          'POST',
          '/apprenticeships',
          {
            token: artisan,
            body: { ...opening.body.data, deadline: future(-2), artisan: undefined },
          },
          errKeys,
        )
      ).status,
    ).toBe(422);
    const pid = opening.body.data.id;
    const applied = await api.call(
      'learner applies',
      'POST',
      '/applications',
      {
        token: learner,
        body: {
          apprenticeshipId: pid,
          motivation: 'I paint at home and want to learn lac colours properly.',
        },
      },
      (b) => [b.data.status, b.data.roadmap, b.data.apprenticeship.artisanName],
    );
    expect(applied.status).toBe(201);
    const aid = applied.body.data.id;
    expect(
      (
        await api.call(
          'roadmap before acceptance',
          'PATCH',
          `/applications/${aid}/roadmap/s1`,
          { token: learner, body: { done: true } },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'applicants',
      'GET',
      `/apprenticeships/${pid}/applications`,
      { token: artisan },
      (b) => b.data.map((a) => [a.learner.name, 'email' in a.learner]),
    );
    expect(
      (
        await api.call(
          'complete before acceptance',
          'POST',
          `/applications/${aid}/complete`,
          { token: artisan },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'shortlist',
      'PATCH',
      `/applications/${aid}/status`,
      { token: artisan, body: { status: 'shortlisted' } },
      (b) => b.data.status,
    );
    await api.call(
      'accept',
      'PATCH',
      `/applications/${aid}/status`,
      { token: artisan, body: { status: 'accepted' } },
      (b) => b.data.status,
    );
    expect(
      (
        await api.call(
          'accepted cannot go back',
          'PATCH',
          `/applications/${aid}/status`,
          { token: artisan, body: { status: 'shortlisted' } },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'step done',
      'PATCH',
      `/applications/${aid}/roadmap/s1`,
      { token: learner, body: { done: true } },
      (b) => b.data.roadmap.map((s) => s.done),
    );
    expect(
      (
        await api.call(
          'unknown step',
          'PATCH',
          `/applications/${aid}/roadmap/s9`,
          { token: learner, body: { done: true } },
          msg,
        )
      ).status,
    ).toBe(404);
    await api.call(
      'progress entry',
      'POST',
      `/applications/${aid}/progress`,
      { token: learner, body: { note: 'Mixed my first turmeric lac stick.' } },
      (b) => b.data.note,
    );
    await api.call(
      'progress list (artisan)',
      'GET',
      `/applications/${aid}/progress`,
      { token: artisan },
      (b) => b.data.map((p) => p.note),
    );
    expect(
      (
        await api.call(
          'other artisan cannot see progress',
          'GET',
          `/applications/${AP(2)}/progress`,
          { token: artisan },
          msg,
        )
      ).status,
    ).toBe(404);
    const done = await api.call(
      'complete',
      'POST',
      `/applications/${aid}/complete`,
      { token: artisan },
      (b) => [
        b.data.application.status,
        b.data.certificate.learnerName,
        b.data.certificate.durationWeeks,
      ],
    );
    expect(done.status).toBe(200);
    const code = done.body.data.certificate.code;
    expect(code).toMatch(CERT_RE);
    await api.call(
      'verify new certificate',
      'GET',
      `/certificates/${code.toLowerCase()}`,
      {},
      (b) => [b.data.learnerName, b.data.artisanName, b.data.apprenticeshipTitle],
    );
    await api.call(
      'verify seeded certificate',
      'GET',
      `/certificates/${SEED_CERT_CODE}`,
      {},
      (b) => {
        const { issuedAt: _i, ...c } = b.data;
        return c;
      },
    );
    expect(
      (await api.call('verify unknown', 'GET', '/certificates/VT-AAAA-BBBB', {}, msg)).status,
    ).toBe(404);
    await api.call('my applications', 'GET', '/applications/mine', { token: learner }, (b) =>
      b.data.map((a) => a.status),
    );
    expect(
      (
        await api.call(
          'other artisan application',
          'PATCH',
          `/applications/${AP(5)}/status`,
          { token: artisan, body: { status: 'accepted' } },
          msg,
        )
      ).status,
    ).toBe(404);
    await api.call(
      'edit opening',
      'PUT',
      `/apprenticeships/${pid}`,
      { token: artisan, body: { status: 'closed' } },
      (b) => b.data.status,
    );
    expect(
      (
        await api.call(
          'edit other opening',
          'PUT',
          `/apprenticeships/${P(2)}`,
          { token: artisan, body: { status: 'closed' } },
          msg,
        )
      ).status,
    ).toBe(403);
    expect(
      (await api.call('delete opening', 'DELETE', `/apprenticeships/${pid}`, { token: artisan }))
        .status,
    ).toBe(200);
  },

  async 'admin sees every application, by status and by search'(api) {
    const token = await api.login('admin');
    const list = (name, query) =>
      api.call(
        name,
        'GET',
        '/admin/applications',
        { token, query: { limit: '50', ...query } },
        (b) => b.data.items.map((a) => [a.learner.name, a.apprenticeship?.title, a.status]),
      );
    const all = await list('all applications', {});
    expect(all.status).toBe(200);
    const items = all.body.data.items;
    expect(items.length).toBeGreaterThan(1);
    for (const a of items) {
      expect(a.learner.name).toBeTruthy();
      expect(a.apprenticeship.title).toBeTruthy();
    }
    const dates = items.map((a) => a.createdAt);
    expect(dates, 'newest first').toEqual([...dates].sort().reverse());

    const status = items[0].status;
    const byStatus = await list('applications by status', { status });
    expect(byStatus.body.data.items.length).toBeGreaterThan(0);
    expect(byStatus.body.data.items.every((a) => a.status === status)).toBe(true);

    const word = items[0].learner.name.split(' ')[0];
    const byLearner = await list('applications by learner name', { q: word });
    expect(byLearner.body.data.items.some((a) => a.learner.name === items[0].learner.name)).toBe(
      true,
    );
    const byCourse = await list('applications by course title', {
      q: items[0].apprenticeship.title.split(' ')[0],
    });
    expect(byCourse.body.data.items.some((a) => a.id === items[0].id)).toBe(true);
    const none = await list('applications nobody matches', { q: 'zzzzqqq' });
    expect(none.body.data.items).toEqual([]);
  },

  async 'impact totals and dashboard'(api) {
    await api.call('impact (seed)', 'GET', '/impact', {}, (b) => {
      const { generatedAt: _g, ...rest } = b.data;
      return rest;
    });
    await api.call(
      'dashboard',
      'GET',
      '/impact/dashboard',
      { token: await api.login('admin') },
      (b) => ({
        totals: b.data.totals,
        isSample: b.data.isSample,
        months: b.data.series.sdg8.map((m) => m.month),
        series: b.data.series,
        breakdowns: b.data.breakdowns,
      }),
    );
    await api.call(
      'register a real buyer',
      'POST',
      '/auth/register',
      {
        body: {
          name: 'Real Person',
          email: 'real@example.com',
          password: 'longenough',
          role: 'buyer',
        },
      },
      (b) => b.data.user.role,
    );
    const after = await api.call(
      'impact (real data)',
      'GET',
      '/impact',
      {},
      (b) => b.data.isSample,
    );
    expect(after.body.data.isSample).toBe(false);
  },

  async 'admin user, flag and audit actions'(api) {
    const admin = await api.login('admin');
    await api.call(
      'users',
      'GET',
      '/admin/users',
      { token: admin, query: { limit: '50' } },
      (b) => ({ p: page(b), n: b.data.items.map((u) => u.name) }),
    );
    await api.call(
      'users filtered',
      'GET',
      '/admin/users',
      { token: admin, query: { q: 'demo vanishingtrades', role: 'buyer' } },
      (b) => b.data.items.map((u) => u.email),
    );
    expect(
      (
        await api.call(
          'own role',
          'PATCH',
          `/admin/users/${U(5)}/role`,
          { token: admin, body: { role: 'buyer' } },
          msg,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await api.call(
          'bad role',
          'PATCH',
          `/admin/users/${U(17)}/role`,
          { token: admin, body: { role: 'king' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    const role = await api.call(
      'make Arjun an artisan',
      'PATCH',
      `/admin/users/${U(17)}/role`,
      { token: admin, body: { role: 'artisan' } },
      (b) => b.data.role,
    );
    expect(role.body.data.role).toBe('artisan');
    const buyerToken = await api.login('buyer');
    const paused = await api.call(
      'pause buyer',
      'PATCH',
      `/admin/users/${U(3)}/active`,
      { token: admin, body: { active: false } },
      (b) => b.data.active,
    );
    expect(paused.body.data.active).toBe(false);
    const rejected = await api.call(
      'paused buyer next request',
      'GET',
      '/enquiries',
      { token: buyerToken },
      (b) => [b.code, b.message],
    );
    expect(rejected.status).toBe(403);
    expect(rejected.body.code).toBe('ACCOUNT_PAUSED');
    expect(
      (
        await api.call(
          'paused buyer login',
          'POST',
          '/auth/login',
          { body: { email: 'demo-buyer@vanishingtrades.test', password: 'demo1234' } },
          (b) => b.code,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(
          'pause self',
          'PATCH',
          `/admin/users/${U(5)}/active`,
          { token: admin, body: { active: false } },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'reactivate buyer',
      'PATCH',
      `/admin/users/${U(3)}/active`,
      { token: admin, body: { active: true } },
      (b) => b.data.active,
    );
    expect((await api.call('buyer is back', 'GET', '/auth/me', { token: buyerToken })).status).toBe(
      200,
    );
    await api.call('open flags', 'GET', '/admin/flags', { token: admin }, (b) => ({
      p: page(b),
      f: b.data.items.map((f) => [f.targetType, f.targetLabel, f.reporter.name]),
    }));
    const removed = await api.call(
      'remove flagged craft',
      'POST',
      `/admin/flags/${F(2)}/resolve`,
      { token: admin, body: { action: 'remove' } },
      (b) => [b.data.status, b.data.resolution, b.data.targetLabel],
    );
    expect(removed.status).toBe(200);
    expect(
      (await api.call('flagged craft is gone', 'GET', `/crafts/${C(23)}`, {}, msg)).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'resolve twice',
          'POST',
          `/admin/flags/${F(2)}/resolve`,
          { token: admin, body: { action: 'dismiss' } },
          msg,
        )
      ).status,
    ).toBe(409);
    await api.call(
      'dismiss flag',
      'POST',
      `/admin/flags/${F(1)}/resolve`,
      { token: admin, body: { action: 'dismiss' } },
      (b) => b.data.resolution,
    );
    await api.call(
      'pause flagged artisan',
      'POST',
      `/admin/flags/${F(3)}/resolve`,
      { token: admin, body: { action: 'remove' } },
      (b) => b.data.resolution,
    );
    await api.call(
      'flags resolved',
      'GET',
      '/admin/flags',
      { token: admin, query: { status: 'resolved' } },
      page,
    );
    const report = await api.call(
      'learner reports a story',
      'POST',
      '/flags',
      {
        token: await api.login('learner'),
        body: { targetType: 'story', targetId: S(1), reason: 'The date in the story seems wrong.' },
      },
      (b) => [b.data.status, b.data.targetLabel],
    );
    expect(report.status).toBe(201);
    expect(
      (
        await api.call(
          'report unknown target',
          'POST',
          '/flags',
          {
            token: await api.login('learner'),
            body: { targetType: 'craft', targetId: C(99), reason: 'Does this even exist?' },
          },
          msg,
        )
      ).status,
    ).toBe(404);
    const audit = await api.call('audit log', 'GET', '/admin/audit', { token: admin }, (b) => ({
      p: page(b),
      a: b.data.items.map((x) => x.action).sort(),
    }));
    expect(audit.body.data.items.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        'user.role',
        'user.pause',
        'user.reactivate',
        'flag.remove',
        'flag.dismiss',
      ]),
    );
  },
  async 'artisan verification from request to public badge'(api) {
    const pub = (b) => (b.data.artisan ?? b.data).verified;
    const mine = (b) => {
      const { submittedAt: _s, decidedAt: _d, ...v } = b.data.verification;
      return { verified: b.data.verified, ...v };
    };
    const row = (b) => ({
      name: b.data.artisan.name,
      status: b.data.status,
      reason: b.data.reason,
      by: b.data.decidedBy?.name ?? null,
    });
    const request = {
      idType: 'pehchan',
      idNumber: 'KA-TEST-2026-0042',
      note: 'Card issued in 2019.',
    };
    const nothingPrivate = (res) =>
      expect(JSON.stringify(res.body)).not.toMatch(/idNumber|verifyId|KA-TEST|SAMPLE-/);

    // Public pages only ever say verified: true/false.
    const before = await api.call('public, unverified', 'GET', `/artisans/${A(1)}`, {}, pub);
    expect(pub(before.body)).toBe(false);
    nothingPrivate(before);
    const seeded = await api.call('public, verified', 'GET', `/artisans/${A(3)}`, {}, pub);
    expect(pub(seeded.body)).toBe(true);
    nothingPrivate(seeded);
    const list = await api.call(
      'public list',
      'GET',
      '/artisans',
      { query: { limit: '50' } },
      (b) => b.data.items.filter((a) => a.verified).length,
    );
    expect(list.body.data.items.filter((a) => a.verified)).toHaveLength(9);
    nothingPrivate(list);

    // Who may ask.
    const artisan = await api.login('artisan');
    const buyer = await api.login('buyer');
    const admin = await api.login('admin');
    const post = (label, opts, pick) =>
      api.call(label, 'POST', '/artisans/me/verification', opts, pick);
    expect((await post('ask, signed out', { body: request }, msg)).status).toBe(401);
    expect((await post('ask, as buyer', { token: buyer, body: request }, msg)).status).toBe(403);
    expect((await post('ask, empty', { token: artisan, body: {} }, errKeys)).status).toBe(422);
    expect(
      (
        await post(
          'ask, bad values',
          { token: artisan, body: { idType: 'passport', idNumber: 'x' } },
          errKeys,
        )
      ).status,
    ).toBe(422);

    const start = await api.call(
      'my profile before',
      'GET',
      '/artisans/me',
      { token: artisan },
      mine,
    );
    expect(start.body.data.verification.status).toBe('none');
    const asked = await post('ask', { token: artisan, body: request }, mine);
    expect(asked.status).toBe(200);
    expect(asked.body.data.verification).toMatchObject({ status: 'pending', ...request });
    expect(asked.body.data.verified).toBe(false);
    expect((await post('ask twice', { token: artisan, body: request }, msg)).status).toBe(409);
    // Still not public while it waits.
    expect(pub((await api.call('public, pending', 'GET', `/artisans/${A(1)}`, {}, pub)).body)).toBe(
      false,
    );

    // The admin queue.
    const queue = (label, opts, pick) => api.call(label, 'GET', '/admin/verifications', opts, pick);
    expect((await queue('queue, signed out', {}, msg)).status).toBe(401);
    expect((await queue('queue, as artisan', { token: artisan }, msg)).status).toBe(403);
    const names = (b) => ({ p: page(b), n: b.data.items.map((i) => i.artisan.name) });
    const pending = await queue('queue', { token: admin }, names);
    expect(pending.body.data.items.map((i) => i.artisan.name)).toEqual([
      'Shivalingaiah',
      'Kempamma',
    ]);
    expect(pending.body.data.items[1]).toMatchObject({
      idNumber: request.idNumber,
      status: 'pending',
    });
    await queue('queue, all', { token: admin, query: { status: 'all', limit: '50' } }, (b) => ({
      p: page(b),
      s: b.data.items.map((i) => i.status),
    }));
    await queue('queue, rejected', { token: admin, query: { status: 'rejected' } }, (b) =>
      b.data.items.map((i) => row({ data: i })),
    );
    await queue('queue, unknown status', { token: admin, query: { status: 'nope' } }, names);

    // Deciding.
    const decide = (label, id, opts, pick) =>
      api.call(label, 'POST', `/admin/verifications/${id}/decide`, opts, pick);
    expect(
      (
        await decide(
          'decide, as artisan',
          A(1),
          { token: artisan, body: { action: 'approve' } },
          msg,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await decide(
          'decide, bad action',
          A(1),
          { token: admin, body: { action: 'maybe' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await decide(
          'reject, no reason',
          A(1),
          { token: admin, body: { action: 'reject' } },
          errKeys,
        )
      ).status,
    ).toBe(422);
    expect(
      (await decide('decide, unknown', A(999), { token: admin, body: { action: 'approve' } }, msg))
        .status,
    ).toBe(404);
    expect(
      (
        await decide(
          'decide, not an id',
          'nope',
          { token: admin, body: { action: 'approve' } },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await decide(
          'approve, already verified',
          A(3),
          { token: admin, body: { action: 'approve' } },
          msg,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await decide(
          'approve, never asked',
          A(12),
          { token: admin, body: { action: 'approve' } },
          msg,
        )
      ).status,
    ).toBe(409);

    const ok = await decide('approve', A(1), { token: admin, body: { action: 'approve' } }, row);
    expect(ok.status).toBe(200);
    expect(row(ok.body)).toEqual({
      name: 'Kempamma',
      status: 'verified',
      reason: null,
      by: 'Raghav Kulkarni',
    });

    // The badge is now public, on the profile and on every piece in the gallery.
    const after = await api.call('public, after approval', 'GET', `/artisans/${A(1)}`, {}, pub);
    expect(pub(after.body)).toBe(true);
    nothingPrivate(after);
    const crafts = await api.call('gallery', 'GET', '/crafts', { query: { limit: '50' } }, (b) =>
      b.data.items.map((c) => c.artisan.verified),
    );
    expect(
      crafts.body.data.items.filter((c) => c.artisanId === A(1)).every((c) => c.artisan.verified),
    ).toBe(true);
    nothingPrivate(crafts);
    await api.call('my profile, verified', 'GET', '/artisans/me', { token: artisan }, mine);
    expect((await post('ask when verified', { token: artisan, body: request }, msg)).status).toBe(
      409,
    );
    // Editing the profile keeps the private part in the owner's view.
    await api.call(
      'edit profile',
      'PUT',
      '/artisans/me',
      { token: artisan, body: { village: 'Kalanagara' } },
      mine,
    );

    // An admin can take the badge away again, with a reason the artisan sees.
    const reason = 'The card belongs to someone else.';
    const revoked = await decide(
      'revoke',
      A(1),
      { token: admin, body: { action: 'reject', reason } },
      row,
    );
    expect(row(revoked.body)).toMatchObject({ status: 'rejected', reason });
    expect(pub((await api.call('public, revoked', 'GET', `/artisans/${A(1)}`, {}, pub)).body)).toBe(
      false,
    );
    const told = await api.call(
      'my profile, rejected',
      'GET',
      '/artisans/me',
      { token: artisan },
      mine,
    );
    expect(told.body.data.verification.reason).toBe(reason);
    expect(
      (
        await decide(
          'reject twice',
          A(1),
          { token: admin, body: { action: 'reject', reason } },
          msg,
        )
      ).status,
    ).toBe(409);
    // A rejected artisan may ask again.
    const again = await post(
      'ask again',
      { token: artisan, body: { idType: 'cooperative', idNumber: 'COOP-7781' } },
      mine,
    );
    expect(again.body.data.verification).toMatchObject({
      status: 'pending',
      reason: null,
      note: null,
    });
    await decide(
      'reject a pending request',
      A(2),
      { token: admin, body: { action: 'reject', reason: 'Please send a clearer photo.' } },
      row,
    );

    const audit = await api.call(
      'audit',
      'GET',
      '/admin/audit',
      { token: admin, query: { limit: '50' } },
      (b) => b.data.items.map((x) => [x.action, x.details.name]),
    );
    expect(audit.body.data.items.map((x) => x.action)).toEqual(
      expect.arrayContaining(['artisan.verify', 'artisan.unverify', 'artisan.verify_reject']),
    );
  },

  async 'learner and artisan chat about an application'(api) {
    const learner = await api.login('learner');
    const artisan = await api.login('artisan');
    const buyer = await api.login('buyer');
    const path = `/applications/${AP(1)}/messages`;
    const said = (b) => b.data.messages.map((m) => [m.authorRole, m.author.name, m.message]);
    const unreadOf = async (label, token) => {
      const r = await api.call(label, 'GET', path, { token }, (b) => b.data.unread);
      return r.body.data.unread;
    };

    const empty = await api.call('no messages yet', 'GET', path, { token: learner }, (b) => b.data);
    expect(empty.body.data).toEqual({
      applicationId: AP(1),
      canWrite: true,
      unread: false,
      messages: [],
    });

    const sent = await api.call(
      'learner writes',
      'POST',
      path,
      { token: learner, body: { message: 'May I visit on Saturday?' } },
      said,
    );
    expect(sent.status).toBe(201);
    expect(said(sent.body)).toEqual([['learner', 'Meera Hegde', 'May I visit on Saturday?']]);
    expect(await unreadOf('unread for the artisan', artisan)).toBe(true);
    expect(await unreadOf('not unread for the writer', learner)).toBe(false);

    // The artisan's inbox lists every learner who applied, newest message first.
    const inbox = await api.call(
      'artisan learner inbox',
      'GET',
      '/applications/inbox',
      { token: artisan },
      (b) => b.data.map((a) => [a.learner.name, a.unread, a.messagesCount]),
    );
    expect(inbox.body.data[0]).toMatchObject({ id: AP(1), unread: true, messagesCount: 1 });

    const read = await api.call(
      'artisan reads',
      'POST',
      `${path}/read`,
      { token: artisan },
      (b) => b.data.unread,
    );
    expect(read.body.data.unread).toBe(false);
    await api.call(
      'artisan answers',
      'POST',
      path,
      { token: artisan, body: { message: 'Yes, come by ten.' } },
      said,
    );
    const mine = await api.call(
      'learner sees the new mark on the application',
      'GET',
      '/applications/mine',
      { token: learner },
      (b) => b.data.map((a) => [a.unread, a.messagesCount]),
    );
    expect(mine.body.data.find((a) => a.id === AP(1))).toMatchObject({
      unread: true,
      messagesCount: 2,
    });

    expect(
      (await api.call('empty message', 'POST', path, { token: learner, body: {} }, errKeys)).status,
    ).toBe(422);
    for (const [who, token] of [
      ['buyer', buyer],
      ['admin', await api.login('admin')],
    ]) {
      expect((await api.call(`${who} cannot read`, 'GET', path, { token }, msg)).status).toBe(403);
      expect(
        (await api.call(`${who} cannot write`, 'POST', path, { token, body: {} }, msg)).status,
      ).toBe(403);
    }
    // Someone else's application: the learner did not send it, the artisan does not own the course.
    expect(
      (
        await api.call(
          'another learner',
          'GET',
          `/applications/${AP(3)}/messages`,
          { token: learner },
          msg,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await api.call(
          'another artisan',
          'POST',
          `/applications/${AP(2)}/messages`,
          { token: artisan, body: { message: 'Hello' } },
          msg,
        )
      ).status,
    ).toBe(404);

    // Declining an application closes its chat but keeps what was said.
    await api.call(
      'decline',
      'PATCH',
      `/applications/${AP(3)}/status`,
      { token: artisan, body: { status: 'rejected' } },
      (b) => b.data.status,
    );
    const closed = await api.call(
      'write after declining',
      'POST',
      `/applications/${AP(3)}/messages`,
      { token: artisan, body: { message: 'Sorry' } },
      msg,
    );
    expect(closed.status).toBe(409);
  },

  async 'a sale lets the buyer and the artisan review each other'(api) {
    const buyer = await api.login('buyer');
    const artisan = await api.login('artisan');
    const enquiry = `/enquiries/${E(1)}`;
    const review = (label, token, body, pick) =>
      api.call(label, 'POST', `${enquiry}/review`, { token, body }, pick);
    const publicRating = async (label) =>
      (
        await api.call(label, 'GET', `/artisans/${A(1)}`, {}, (b) => [
          b.data.rating,
          b.data.reviews.map((r) => [r.author.name, r.rating, r.comment, r.about]),
        ])
      ).body.data;

    expect((await review('review before the sale', buyer, { rating: 5 }, msg)).status).toBe(409);
    expect(
      (
        await api.call(
          'the buyer cannot record a sale',
          'PATCH',
          `${enquiry}/sold`,
          { token: buyer, body: { sold: true } },
          msg,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await api.call(
          'an outsider cannot record a sale',
          'PATCH',
          `/enquiries/${E(3)}/sold`,
          { token: artisan, body: { sold: true } },
          msg,
        )
      ).status,
    ).toBe(404);
    const setSold = (label, sold) =>
      api.call(label, 'PATCH', `${enquiry}/sold`, { token: artisan, body: { sold } }, (b) =>
        Boolean(b.data?.soldAt),
      );
    expect((await setSold('sold', true)).body.data.soldAt).not.toBeNull();
    expect((await setSold('sold by mistake', false)).body.data.soldAt).toBeNull();
    await setSold('sold again', true);

    const before = await publicRating('profile before the review');
    for (const rating of [undefined, 0, 6, 3.5])
      expect((await review(`rating ${rating}`, buyer, { rating }, (b) => b.errors)).status).toBe(
        422,
      );
    const made = await review(
      'buyer reviews',
      buyer,
      { rating: 4, comment: 'Well packed and bright.' },
      (b) => b.data.reviews.buyer.rating,
    );
    expect(made.status).toBe(201);
    expect(made.body.data.reviews.artisan).toBeNull();
    expect((await review('buyer reviews twice', buyer, { rating: 1 }, msg)).status).toBe(409);
    const back = await review('artisan reviews the buyer', artisan, { rating: 5 }, (b) => [
      b.data.reviews.artisan.rating,
      b.data.reviews.artisan.comment,
      b.data.buyerRating,
    ]);
    expect(back.body.data.buyerRating).toEqual({ average: 5, count: 1 });
    expect((await setSold('undo after a review', false)).status).toBe(409);

    // Only the review of the artisan is public.
    const after = await publicRating('profile after the review');
    expect(after.rating).toEqual({ average: 4, count: before.rating.count + 1 });
    expect(after.reviews).toHaveLength(before.reviews.length + 1);
    expect(after.reviews[0]).toMatchObject({
      kind: 'purchase',
      rating: 4,
      author: { name: 'Ananya Rao' },
      about: { en: 'Small rocking horse' },
    });

    expect(
      (await review('admin cannot review', await api.login('admin'), { rating: 5 }, msg)).status,
    ).toBe(403);
    expect(
      (
        await api.call(
          'outsider review',
          'POST',
          `/enquiries/${E(3)}/review`,
          { token: buyer, body: { rating: 5 } },
          msg,
        )
      ).status,
    ).toBe(404);

    // Anyone signed in can report a review; a report reviewer can take it down.
    const flag = await api.call(
      'report the review',
      'POST',
      '/flags',
      {
        token: artisan,
        body: { targetType: 'review', targetId: after.reviews[0].id, reason: 'Not a real order.' },
      },
      (b) => b.data.targetLabel,
    );
    expect(flag.status).toBe(201);
    await api.call(
      'remove the review',
      'POST',
      `/admin/flags/${flag.body.data.id}/resolve`,
      { token: await api.login('report-reviewer'), body: { action: 'remove' } },
      (b) => b.data.resolution,
    );
    expect((await publicRating('profile after removal')).rating).toEqual(before.rating);
  },

  async 'after a course the learner reviews it and the artisan scores the learner'(api) {
    const learner = await api.login('learner');
    const artisan = await api.login('artisan');
    const review = (label, id, token, body, pick) =>
      api.call(label, 'POST', `/applications/${id}/review`, { token, body }, pick);
    const score = (label, id, token, body, pick) =>
      api.call(label, 'POST', `/applications/${id}/score`, { token, body }, pick);
    const marks = { technique: 5, effort: 4, reliability: 4, comment: 'Steady hands.' };

    expect(
      (await review('review a running course', AP(2), learner, { rating: 5 }, msg)).status,
    ).toBe(409);
    expect((await score('score an applicant', AP(3), artisan, marks, msg)).status).toBe(409);
    expect((await score('learners cannot score', AP(1), learner, marks, msg)).status).toBe(403);
    expect((await review('artisans use scores', AP(1), artisan, { rating: 5 }, msg)).status).toBe(
      403,
    );
    expect((await score('another artisan’s learner', AP(2), artisan, marks, msg)).status).toBe(404);
    expect(
      (await score('a mark is missing', AP(1), artisan, { technique: 5 }, (b) => b.errors)).status,
    ).toBe(422);

    // Finish a course from application to certificate.
    const applied = await api.call(
      'accept',
      'PATCH',
      `/applications/${AP(4)}/status`,
      { token: artisan, body: { status: 'accepted' } },
      (b) => b.data.status,
    );
    expect(applied.status).toBe(200);
    await api.call('complete', 'POST', `/applications/${AP(4)}/complete`, { token: artisan }, (b) =>
      CERT_RE.test(b.data.certificate.code),
    );
    const scored = await score('score the learner', AP(4), artisan, marks, (b) =>
      [b.data.score, b.data.learnerScore].map((x) => ({
        ...x,
        id: undefined,
        createdAt: undefined,
      })),
    );
    expect(scored.status).toBe(201);
    expect(scored.body.data.score).toMatchObject({
      rating: 4.3,
      scores: { technique: 5, effort: 4, reliability: 4 },
      comment: 'Steady hands.',
    });
    expect(scored.body.data.learnerScore).toEqual({ average: 4.3, count: 1 });
    expect((await score('score twice', AP(4), artisan, marks, msg)).status).toBe(409);

    const reviewed = await review(
      'learner reviews the course',
      AP(1),
      learner,
      { rating: 5, comment: 'Patient teaching.' },
      (b) => b.data.review.rating,
    );
    expect(reviewed.status).toBe(201);
    expect((await review('review twice', AP(1), learner, { rating: 1 }, msg)).status).toBe(409);
    const course = await api.call('the course page', 'GET', `/apprenticeships/${P(1)}`, {}, (b) => [
      b.data.rating,
      b.data.reviews.map((r) => [r.kind, r.author.name, r.rating]),
    ]);
    expect(course.body.data.rating).toEqual({ average: 5, count: 1 });
    // Scores are for the learner and the artisans they apply to, never public.
    expect(JSON.stringify(course.body.data)).not.toContain('reliability');
    const profile = await api.call('the artisan page', 'GET', `/artisans/${A(1)}`, {}, (b) =>
      b.data.reviews.map((r) => [r.kind, r.scores ?? null]),
    );
    expect(profile.body.data.reviews.every((r) => r.scores === null)).toBe(true);
  },
};

describe('contract parity: browser mock vs Express server', () => {
  const mock = mockDriver();
  let server;
  beforeAll(async () => {
    await startDb();
    server = serverDriver();
  });
  afterAll(stopDb);

  for (const [name, scenario] of Object.entries(scenarios)) {
    it(name, async () => {
      await mock.reset();
      await server.reset();
      const m = recorder(mock);
      const s = recorder(server);
      await scenario(m);
      await scenario(s);
      expect(m.log.length).toBeGreaterThan(0);
      // Compare entry by entry so a mismatch names the step.
      for (let i = 0; i < Math.max(m.log.length, s.log.length); i++)
        expect(s.log[i], `step "${m.log[i]?.label}"`).toEqual(m.log[i]);
    });
  }
});
