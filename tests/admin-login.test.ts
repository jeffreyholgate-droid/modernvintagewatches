import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import handler from '../api/auth/login.js';
import { verifyAdminToken } from '../api/_lib/auth.js';

const password = '123456';
const secret = 'test-only-admin-secret-for-login-checks';
function configure(t: TestContext) {
  for (const [name, value] of Object.entries({ ADMIN_PASSWORD: password, ADMIN_JWT_SECRET: secret })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

async function submit(body: unknown, status: number) {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 0, body: {} as Record<string, string>,
    setHeader(name: string, value: string) { headers[name] = value; },
    end(value: string) { this.body = JSON.parse(value); },
  };
  await handler({ method: 'POST', body }, res);
  assert.equal(res.statusCode, status);
  assert.equal(headers['Cache-Control'], 'no-store');
  return res.body;
}

test('login rejects malformed input, incorrect passwords and coercible nonstrings', async t => {
  configure(t);
  assert.deepEqual(await submit('{', 400), { error: 'INVALID_JSON' });
  for (const input of [null, '', 123456, [password], { toString: password }, password + ' ']) {
    assert.deepEqual(await submit({ password: input }, 401), { error: 'INVALID_CREDENTIALS' });
  }
});

test('login never reveals missing server configuration', async t => {
  configure(t);
  for (const name of ['ADMIN_PASSWORD', 'ADMIN_JWT_SECRET']) {
    const saved = process.env[name]!;
    delete process.env[name];
    assert.deepEqual(await submit({ password }, 503), { error: 'SIGN_IN_UNAVAILABLE' });
    process.env[name] = saved;
  }
});

test('admin sessions require valid expiring HS256 tokens', async t => {
  configure(t);
  const { token } = await submit(JSON.stringify({ password }), 200);
  assert.equal((await verifyAdminToken(token)).role, 'admin');
  const key = new TextEncoder().encode(secret);
  const fixture = (alg: string) => new SignJWT({ role: 'admin' }).setProtectedHeader({ alg });
  await assert.rejects(verifyAdminToken(await fixture('HS384').setExpirationTime('10m').sign(key)));
  await assert.rejects(verifyAdminToken(await fixture('HS256').sign(key)));
  await assert.rejects(verifyAdminToken(await fixture('HS256').setExpirationTime(1).sign(key)));
});
