import { argon2, createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2) as (alg: string, opts: object) => Promise<Buffer>;
const COST = { parallelism: 1, tagLength: 32, memory: 19456, passes: 2 };

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const tag = await argon2Async('argon2id', { ...COST, message: password, nonce });
  return `argon2id$${COST.memory}$${COST.passes}$${nonce.toString('hex')}$${tag.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, memory, passes, nonce, tag] = stored.split('$');
  const actual = await argon2Async('argon2id', {
    ...COST, memory: Number(memory), passes: Number(passes),
    message: password, nonce: Buffer.from(nonce, 'hex'),
  });
  return timingSafeEqual(actual, Buffer.from(tag, 'hex'));
}

/** For long random secrets only (session tokens, device keys); passwords use Argon2. */
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const sameHash = (a: string, b: string) => timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
export const newToken = () => randomBytes(32).toString('base64url');

// No 0/O or 1/I, because people may have to type these.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomText = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const newDeviceId = () => randomText(8);
/** 160 random bits. The ID is part of the key, so the ESP32 needs just one pasted value. */
export const newDeviceKey = (deviceId: string) => `PF-${deviceId}-${randomText(32)}`;
export const parseDeviceId = (key: string) => /^PF-([A-Z2-9]{8})-[A-Z2-9]{32}$/.exec(key)?.[1] ?? null;
