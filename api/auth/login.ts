import { json, methodNotAllowed, readJson } from '../_lib/respond.js';
import { signAdminToken } from '../_lib/auth.js';
import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
  let body;
  try { body = await readJson(req); }
  catch { return json(res, 400, { error: 'INVALID_JSON' }); }
  const password = body?.password;

  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || !process.env.ADMIN_JWT_SECRET) {
    return json(res, 503, { error: 'SIGN_IN_UNAVAILABLE' });
  }

  if (typeof password !== 'string' || !password || !timingSafeEqual(digest(password), digest(expected))) {
    return json(res, 401, { error: 'INVALID_CREDENTIALS' });
  }

  try {
    const token = await signAdminToken({ role: 'admin' });
    return json(res, 200, { token });
  } catch {
    return json(res, 503, { error: 'SIGN_IN_UNAVAILABLE' });
  }
}

