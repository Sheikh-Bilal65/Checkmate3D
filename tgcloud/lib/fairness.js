// Cryptographic Commit-Reveal Provably Fair Utilities (Pure JS + Web Crypto)
// Uses crypto.getRandomValues + SHA-256 with pure-JS fallback for isolate compatibility.

const HEX_CHARS = '0123456789abcdef';

export function randomHex(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += HEX_CHARS[(bytes[i] >> 4) & 15] + HEX_CHARS[bytes[i] & 15];
  }
  return out;
}

// Pure-JS SHA-256 fallback in case subtle crypto is unavailable in a restricted runtime
function sha256Fallback(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words = [];
  const asciiBitLength = ascii.length * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};

  for (let candidate = 2; primeCounter < 64; candidate += 1) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      primeCounter += 1;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i += 1) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }
    for (let i = 0; i < 8; i += 1) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i += 1) {
    for (let j = 3; j + 1; j -= 1) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export async function sha256Hex(message) {
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const encoded = new TextEncoder().encode(message);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += HEX_CHARS[(bytes[i] >> 4) & 15] + HEX_CHARS[bytes[i] & 15];
    }
    return hex;
  }
  const utf8 = unescape(encodeURIComponent(message));
  return sha256Fallback(utf8);
}

// Deterministic Orbit Crash multiplier from SHA-256(serverSeed:clientSeed:nonce)
// Standard provably-fair crash curve with ~3% instant 1.00x edge and 100.00x cap.
export async function deriveCrashMultiplier(serverSeed, clientSeed, nonce) {
  const hash = await sha256Hex(`${serverSeed}:${clientSeed}:${nonce}`);
  const h = parseInt(hash.slice(0, 13), 16); // 52 bits
  const e = 4503599627370496; // 2^52
  // 3% instant crash at 1.00x for arcade house balance
  if (h % 33 === 0) return 1.0;
  const raw = Math.floor((100 * e - h) / (e - h)) / 100;
  return Math.max(1.01, Math.min(100, Number(raw.toFixed(2))));
}

// Deterministic Fisher-Yates mine positions (0..24) from SHA-256 chunks
export async function deriveMinePositions(serverSeed, clientSeed, mineCount) {
  const deck = Array.from({ length: 25 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const hash = await sha256Hex(`${serverSeed}:${clientSeed}:mine:${i}`);
    const val = parseInt(hash.slice(0, 8), 16);
    const j = val % (i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck.slice(0, mineCount).sort((a, b) => a - b);
}

// Mines payout multiplier formula: exact combinatorial inverse * 0.97 fairness factor
export function computeMinesMultiplier(revealedSafeCount, mineCount) {
  if (revealedSafeCount <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < revealedSafeCount; i += 1) {
    prob *= (25 - mineCount - i) / (25 - i);
  }
  const mult = (0.97 / Math.max(prob, 1e-9));
  return Math.max(1.01, Number(mult.toFixed(2)));
}

// Deterministic 4-pad sequence (values 0..3) of length `len`
export async function deriveSequence(seed, len = 24) {
  const seq = [];
  for (let i = 0; i < len; i += 1) {
    const h = await sha256Hex(`${seed}:step:${i}`);
    seq.push(parseInt(h.slice(0, 8), 16) % 4);
  }
  return seq;
}
