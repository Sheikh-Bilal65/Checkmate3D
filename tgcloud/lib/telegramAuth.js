import { EndpointError } from 'sdk';

// Server-side Telegram initData verification (Telegram Bot API docs:
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
//
// Deliberately SYNCHRONOUS (pure-JS SHA-256/HMAC below, no WebCrypto) so
// telegramUserId() can stay sync — every existing endpoint calls it
// synchronously. Do not convert this to crypto.subtle without also making
// telegramUserId() async and updating all callers.
//
// Verification, per the docs:
//   secret_key = HMAC_SHA256(key = "WebAppData", message = bot_token)
//   hash       = HMAC_SHA256(key = secret_key, message = data_check_string)
// where data_check_string is the initData parameters (excluding `hash`),
// sorted by key, joined as `key=value` lines. The received `hash` must match
// in constant time, and `auth_date` must be < 24h old.
//
// COMPAT NOTE: an earlier form of the docs described the secret as
// SHA256(bot_token) used directly as the HMAC key. We accept BOTH: the
// current "WebAppData" method first, then the legacy SHA256(token) method.
// Accepting the legacy form only weakens nothing an attacker can exploit —
// either way the attacker still needs the bot token to forge a hash.
//
// Token source: process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN ||
// ctx.botToken. Never invented, never logged.
//
// If tgcloud gives us no raw initData string, we CANNOT verify a signature.
// verifyInitData() then accepts ONLY a platform-verified parsed object
// (ctx.initDataVerified === true). Anything else throws UNAUTHORIZED.
// telegramUserId() in lib/profile.js keeps a documented platform-trusted
// fallback for that no-raw-string case so the app does not break if tgcloud
// strips raw initData; this file itself never takes that fallback.

const MAX_AUTH_AGE_SEC = 24 * 60 * 60;
const CLOCK_SKEW_SEC = 300;

// --- Pure-JS SHA-256 over byte arrays (FIPS 180-4) -------------------------

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(input) {
  const bitLen = input.length * 8;
  const paddedLen = (((input.length + 9 + 63) >> 6) << 6);
  const msg = new Uint8Array(paddedLen);
  msg.set(input);
  msg[input.length] = 0x80;
  const view = new DataView(msg.buffer);
  // Message length is < 2^32 bits for any initData; high word is 0.
  view.setUint32(paddedLen - 8, 0);
  view.setUint32(paddedLen - 4, bitLen >>> 0);

  let h0 = 0x6a09e667; let h1 = 0xbb67ae85; let h2 = 0x3c6ef372; let h3 = 0xa54ff53a;
  let h4 = 0x510e527f; let h5 = 0x9b05688c; let h6 = 0x1f83d9ab; let h7 = 0x5be0cd19;
  const w = new Array(64);

  for (let off = 0; off < paddedLen; off += 64) {
    for (let t = 0; t < 16; t += 1) w[t] = view.getUint32(off + t * 4);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0); outView.setUint32(4, h1); outView.setUint32(8, h2); outView.setUint32(12, h3);
  outView.setUint32(16, h4); outView.setUint32(20, h5); outView.setUint32(24, h6); outView.setUint32(28, h7);
  return out;
}

function bytesToHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim().toLowerCase();
  if (!/^[0-9a-f]*$/.test(clean) || clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function hmacSha256Bytes(keyBytes, msgBytes) {
  let key = keyBytes;
  if (key.length > 64) key = sha256Bytes(key);
  const padded = new Uint8Array(64);
  padded.set(key);
  const oPad = new Uint8Array(64);
  const iPad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    oPad[i] = padded[i] ^ 0x5c;
    iPad[i] = padded[i] ^ 0x36;
  }
  const inner = new Uint8Array(64 + msgBytes.length);
  inner.set(iPad);
  inner.set(msgBytes, 64);
  const innerHash = sha256Bytes(inner);
  const outer = new Uint8Array(64 + 32);
  outer.set(oPad);
  outer.set(innerHash, 64);
  return sha256Bytes(outer);
}

function utf8(str) {
  return new TextEncoder().encode(String(str));
}

// Constant-time hex comparison (avoids leaking the match position).
function timingSafeEqualHex(a, b) {
  const aBytes = hexToBytes(a);
  const bBytes = hexToBytes(b);
  if (!aBytes || !bBytes || aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i += 1) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}

function unauthorized(message) {
  return new EndpointError(message, { code: 'UNAUTHORIZED' });
}

function getBotToken(ctx) {
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const token = env.TELEGRAM_BOT_TOKEN || env.BOT_TOKEN || ctx?.botToken;
  return typeof token === 'string' && token.length > 0 ? token : '';
}

function getRawInitData(ctx) {
  if (typeof ctx?.initDataRaw === 'string' && ctx.initDataRaw) return ctx.initDataRaw;
  if (typeof ctx?.initDataRawString === 'string' && ctx.initDataRawString) return ctx.initDataRawString;
  if (typeof ctx?.initData === 'string' && ctx.initData) return ctx.initData;
  return '';
}

function checkAuthDate(authDate) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    throw unauthorized('Telegram session is missing its auth date.');
  }
  if (authDate > nowSec + CLOCK_SKEW_SEC || nowSec - authDate > MAX_AUTH_AGE_SEC) {
    throw unauthorized('Telegram session expired. Reopen Checkmate3D from Telegram.');
  }
}

/** True when this ctx carries something verifyInitData() can actually check:
 *  a raw initData string (HMAC-verifiable), or an already-parsed initData
 *  object that the platform has marked verified (ctx.initDataVerified === true). */
export function isInitDataVerifiable(ctx) {
  if (getRawInitData(ctx)) return true;
  return Boolean(ctx?.initData && typeof ctx.initData === 'object' && ctx.initDataVerified === true);
}

/**
 * Verify Telegram initData and return { userId, startParam }.
 * Throws EndpointError UNAUTHORIZED on any failure.
 * - Raw string present: full HMAC verification (see header comment).
 * - No raw string, but ctx.initData is a parsed object AND
 *   ctx.initDataVerified === true: accept the platform-verified object
 *   (still rejecting a stale auth_date when present).
 * - Otherwise: throw. Callers that need a degraded path must handle that
 *   themselves (see telegramUserId() in lib/profile.js).
 */
export function verifyInitData(ctx) {
  const raw = getRawInitData(ctx);
  if (raw) {
    const token = getBotToken(ctx);
    if (!token) {
      throw unauthorized('Telegram verification is not configured on the server.');
    }
    let params;
    try {
      params = new URLSearchParams(raw);
    } catch {
      throw unauthorized('Invalid Telegram session data.');
    }
    const receivedHash = params.get('hash') || '';
    if (!receivedHash) throw unauthorized('Invalid Telegram session data.');
    const authDate = Number(params.get('auth_date') || 0);
    checkAuthDate(authDate);

    const pairs = [];
    for (const [key, value] of params.entries()) {
      if (key !== 'hash') pairs.push(`${key}=${value}`);
    }
    pairs.sort();
    const dataCheckString = pairs.join('\n');
    const dataBytes = utf8(dataCheckString);
    const tokenBytes = utf8(token);

    // Current Telegram docs: secret = HMAC_SHA256(key="WebAppData", msg=token).
    const docsSecret = hmacSha256Bytes(utf8('WebAppData'), tokenBytes);
    let ok = timingSafeEqualHex(bytesToHex(hmacSha256Bytes(docsSecret, dataBytes)), receivedHash);
    if (!ok) {
      // Legacy form: secret = SHA256(token) used directly as the HMAC key.
      const legacySecret = sha256Bytes(tokenBytes);
      ok = timingSafeEqualHex(bytesToHex(hmacSha256Bytes(legacySecret, dataBytes)), receivedHash);
    }
    if (!ok) throw unauthorized('Telegram session signature is invalid.');

    let user = null;
    try {
      user = JSON.parse(params.get('user') || 'null');
    } catch {
      user = null;
    }
    const userId = user?.id;
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw unauthorized('Telegram session has no valid user.');
    }
    return { userId, startParam: params.get('start_param') || '' };
  }

  if (ctx?.initData && typeof ctx.initData === 'object' && ctx.initDataVerified === true) {
    const authDate = Number(ctx.initData.auth_date || 0);
    if (authDate) checkAuthDate(authDate);
    const userId = ctx.initData.user?.id;
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw unauthorized('Telegram session has no valid user.');
    }
    return {
      userId,
      startParam: typeof ctx.initData.start_param === 'string' ? ctx.initData.start_param : '',
    };
  }

  throw unauthorized('Open Checkmate3D inside Telegram to sync your profile.');
}
