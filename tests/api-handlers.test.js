const test = require('node:test');
const assert = require('node:assert/strict');
const { EventsRepository, InMemoryAdapter } = require('../api/lib/events-repository');
const eventsHandler = require('../api/events');
const adminEventsHandler = require('../api/admin/events');

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  return res;
}

test('GET /api/events - returns 503 when adapter read fails', async () => {
  const failingAdapter = {
    async read() { throw new Error('Edge Config down'); },
    async write() { return true; },
  };
  const handler = eventsHandler.createHandler(new EventsRepository(failingAdapter));
  const res = createMockRes();
  await handler({ method: 'GET' }, res);
  assert.equal(res.statusCode, 503);
  assert.match(res.body.error, /unavailable/i);
});

test('POST /api/admin/events - fails closed with 503 when ADMIN_PASSWORD is unset', async () => {
  const repo = new EventsRepository(new InMemoryAdapter());
  const handler = adminEventsHandler.createHandler(repo, () => '');
  const res = createMockRes();
  await handler({ method: 'POST', body: { password: '', action: 'verify' } }, res);
  assert.equal(res.statusCode, 503);
});

test('POST /api/admin/events - rejects wrong password with 401 and maps typed errors', async () => {
  const repo = new EventsRepository(new InMemoryAdapter());
  const handler = adminEventsHandler.createHandler(repo, () => 'secret');

  const badAuth = createMockRes();
  await handler({ method: 'POST', body: { password: 'wrong', action: 'verify' } }, badAuth);
  assert.equal(badAuth.statusCode, 401);

  const badPayload = createMockRes();
  await handler({ method: 'POST', body: { password: 'secret', action: 'add', events: [] } }, badPayload);
  assert.equal(badPayload.statusCode, 400);

  const missingTarget = createMockRes();
  await handler({
    method: 'POST',
    body: {
      password: 'secret',
      action: 'edit',
      targetTitle: 'Nope',
      targetDate: '2026-12-05',
      updatedEvent: { title: 'X', date: '2026-12-05' }
    }
  }, missingTarget);
  assert.equal(missingTarget.statusCode, 404);
});
