import { SignJWT, jwtVerify } from 'jose';
import { json } from './respond.js';

const textEncoder = new TextEncoder();

function getSecret() {
  const secret = process.env.ADMIN_JWT_SECRET;
  if (!secret) {
    throw new Error('Missing ADMIN_JWT_SECRET');
  }
  return textEncoder.encode(secret);
}

export async function signAdminToken(payload: { role: 'admin' }) {
  const secret = getSecret();
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(secret);
}

export async function verifyAdminToken(token: string) {
  const secret = getSecret();
  const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'], requiredClaims: ['exp'] });
  if (payload.role !== 'admin') throw new Error('Invalid role');
  return payload;
}

type StudioProof = { itemId: string; url: string; sourceSha256: string; outputSha256: string;
  stylePreset?: 'espresso-leather'; operatorStaged?: true; qualityHold?: true;
  model?: string; width?: number; height?: number };

export async function signStudioProof(payload: StudioProof) {
  return await new SignJWT(payload).setProtectedHeader({ alg: 'HS256' })
    .setAudience('mvw-oak-photo-review').setExpirationTime('12h').sign(getSecret());
}

export async function signEspressoApproval(payload: StudioProof & { webSha256: string; previousWebSha256: string | null }) {
  return new SignJWT(payload).setProtectedHeader({ alg: 'HS256' })
    .setAudience('mvw-espresso-preview-release').setExpirationTime('12h').sign(getSecret());
}

export async function verifyEspressoApproval(token: string) {
  try {
    return (await jwtVerify(token, getSecret(), {
      audience: 'mvw-espresso-preview-release', algorithms: ['HS256'],
    })).payload;
  } catch {
    throw new Error('STUDIO_REVIEW_EXPIRED');
  }
}

export async function verifyStudioProof(token: string) {
  try {
    return (await jwtVerify(token, getSecret(), {
      audience: 'mvw-oak-photo-review', algorithms: ['HS256'],
    })).payload;
  } catch {
    throw new Error('STUDIO_REVIEW_EXPIRED');
  }
}

export async function requireAdmin(req: any, res: any): Promise<boolean> {
  const header = req.headers?.authorization || req.headers?.Authorization;
  const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    json(res, 401, { error: 'UNAUTHORIZED' });
    return false;
  }
  try {
    await verifyAdminToken(token);
    return true;
  } catch {
    json(res, 401, { error: 'UNAUTHORIZED' });
    return false;
  }
}

