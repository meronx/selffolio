import { PortfolioFileError } from '../types/portfolioFile';
import { tr } from '../i18n/deferred';

export type EncryptionKdfMode =
  | 'pp-native-aes256'
  | 'pp-native-aes128'
  | 'pbkdf2-sha256-100k'
  | 'pbkdf2-sha256-10k'
  | 'pbkdf2-sha256-65536'
  | 'evp-md5';

export const DEFAULT_ENCRYPTION_KDF: EncryptionKdfMode = 'pp-native-aes256';

const PP_NATIVE_HEADER_BYTES = new TextEncoder().encode('PORTFOLIO');
const PP_NATIVE_METHOD_OFFSET = PP_NATIVE_HEADER_BYTES.byteLength;
const PP_NATIVE_IV_OFFSET = PP_NATIVE_METHOD_OFFSET + 1;
const PP_NATIVE_IV_LENGTH = 16;
const PP_NATIVE_PREFIX_LENGTH = PP_NATIVE_IV_OFFSET + PP_NATIVE_IV_LENGTH;
const PP_NATIVE_SALT = new Uint8Array([
  112, 67, 103, 107, 164, 131, 144, 161, 159, 142, 117, 200, 203, 187, 231, 228,
]);
const PP_NATIVE_ITERATIONS = 65_536;

const SALTED_HEADER_BYTES = new TextEncoder().encode('Salted__');
const SALTED_SALT_LENGTH = 8;
const SALTED_PREFIX_LENGTH = SALTED_HEADER_BYTES.byteLength + SALTED_SALT_LENGTH;
const AES_256_KEY_BYTES = 32;
const AES_IV_BYTES = 16;

const ZIP_LOCAL_MAGIC = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_MAGIC = new Uint8Array([0x50, 0x4b, 0x05, 0x06]);
const PPPBV1_MAGIC = new TextEncoder().encode('PPPBV1');
const XML_MAGIC = new TextEncoder().encode('<?xml');
const CLIENT_XML_MAGIC = new TextEncoder().encode('<client');

function startsWith(source: Uint8Array, prefix: Uint8Array): boolean {
  if (source.byteLength < prefix.byteLength) {
    return false;
  }
  for (let i = 0; i < prefix.byteLength; i++) {
    if (source[i] !== prefix[i]) {
      return false;
    }
  }
  return true;
}

export function isNativePortfolioEncryptedBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength > PP_NATIVE_PREFIX_LENGTH &&
    startsWith(bytes, PP_NATIVE_HEADER_BYTES)
  );
}

export function isSaltedEncryptedBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength > SALTED_PREFIX_LENGTH &&
    startsWith(bytes, SALTED_HEADER_BYTES)
  );
}

function isPlausiblePortfolioPlaintext(bytes: Uint8Array): boolean {
  return (
    startsWith(bytes, ZIP_LOCAL_MAGIC) ||
    startsWith(bytes, ZIP_EMPTY_MAGIC) ||
    startsWith(bytes, PPPBV1_MAGIC) ||
    startsWith(bytes, XML_MAGIC) ||
    startsWith(bytes, CLIENT_XML_MAGIC)
  );
}

async function deriveNativePortfolioKey(
  password: string,
  keyBits: 128 | 256,
  usage: KeyUsage,
): Promise<CryptoKey> {
  const passwordBytes = new TextEncoder().encode(password);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    passwordBytes,
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: PP_NATIVE_SALT,
      iterations: PP_NATIVE_ITERATIONS,
      hash: 'SHA-1',
    },
    baseKey,
    keyBits,
  );

  return crypto.subtle.importKey(
    'raw',
    derivedBits,
    { name: 'AES-CBC' },
    false,
    [usage],
  );
}

function toArrayBufferView(view: Uint8Array): Uint8Array<ArrayBuffer> {
  if (view.buffer instanceof ArrayBuffer) {
    return view as Uint8Array<ArrayBuffer>;
  }
  return view.slice();
}

export async function decryptNativePortfolio(
  encryptedBytes: Uint8Array,
  password: string,
): Promise<{
  zipBytes: Uint8Array;
  contentType: number;
  clientVersion: number;
  kdfMode: 'pp-native-aes256' | 'pp-native-aes128';
}> {
  if (!isNativePortfolioEncryptedBytes(encryptedBytes)) {
    throw new PortfolioFileError(
      'INVALID_SIGNATURE',
      tr('crypto.badHeader'),
    );
  }

  const methodByte = encryptedBytes[PP_NATIVE_METHOD_OFFSET];
  if (methodByte !== 0 && methodByte !== 1) {
    throw new PortfolioFileError(
      'INVALID_SIGNATURE',
      tr('crypto.wrongFormat'),
    );
  }
  const isAes256 = methodByte === 1;
  const keyBits: 128 | 256 = isAes256 ? 256 : 128;
  const kdfMode: 'pp-native-aes256' | 'pp-native-aes128' = isAes256
    ? 'pp-native-aes256'
    : 'pp-native-aes128';

  const iv = encryptedBytes.slice(
    PP_NATIVE_IV_OFFSET,
    PP_NATIVE_PREFIX_LENGTH,
  );
  const ciphertext = toArrayBufferView(
    encryptedBytes.subarray(PP_NATIVE_PREFIX_LENGTH),
  );

  if (ciphertext.byteLength === 0 || ciphertext.byteLength % 16 !== 0) {
    throw new PortfolioFileError(
      'INVALID_PROTOBUF_PAYLOAD',
      tr('crypto.incomplete'),
    );
  }

  const key = await deriveNativePortfolioKey(password, keyBits, 'decrypt');

  let decrypted: Uint8Array;
  try {
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-CBC', iv },
      key,
      ciphertext,
    );
    decrypted = new Uint8Array(plainBuffer);
  } catch {
    throw new PortfolioFileError(
      'INVALID_PASSWORD',
      tr('crypto.wrongOrCorrupt'),
    );
  }

  if (decrypted.byteLength < 12) {
    throw new PortfolioFileError(
      'INVALID_PASSWORD',
      tr('crypto.wrongShort'),
    );
  }

  const view = new DataView(
    decrypted.buffer,
    decrypted.byteOffset,
    decrypted.byteLength,
  );
  const contentType = view.getInt32(0, false);
  const clientVersion = view.getInt32(4, false);

  if (
    (contentType !== 1 && contentType !== 2) ||
    clientVersion < 1 ||
    clientVersion > 200
  ) {
    throw new PortfolioFileError(
      'INVALID_PASSWORD',
      tr('crypto.wrongOrCorrupt'),
    );
  }

  const zipBytes = decrypted.subarray(8);
  if (!startsWith(zipBytes, ZIP_LOCAL_MAGIC) && !startsWith(zipBytes, ZIP_EMPTY_MAGIC)) {
    throw new PortfolioFileError(
      'INVALID_PASSWORD',
      tr('crypto.wrongZip'),
    );
  }

  return {
    zipBytes,
    contentType,
    clientVersion,
    kdfMode,
  };
}

export async function encryptNativePortfolio(
  zipBytes: Uint8Array,
  clientVersion: number,
  password: string,
  kdfMode: 'pp-native-aes256' | 'pp-native-aes128' = 'pp-native-aes256',
): Promise<Uint8Array<ArrayBuffer>> {
  const isAes256 = kdfMode === 'pp-native-aes256';
  const keyBits: 128 | 256 = isAes256 ? 256 : 128;
  const methodByte = isAes256 ? 1 : 0;

  const key = await deriveNativePortfolioKey(password, keyBits, 'encrypt');
  const iv = new Uint8Array(new ArrayBuffer(PP_NATIVE_IV_LENGTH));
  crypto.getRandomValues(iv);

  const payload = new Uint8Array(new ArrayBuffer(8 + zipBytes.byteLength));
  const view = new DataView(payload.buffer);
  view.setInt32(0, 2, false);
  view.setInt32(4, Math.max(1, clientVersion), false);
  payload.set(zipBytes, 8);

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv },
    key,
    payload,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  const output = new Uint8Array(
    new ArrayBuffer(PP_NATIVE_PREFIX_LENGTH + cipherBytes.byteLength),
  );
  output.set(PP_NATIVE_HEADER_BYTES, 0);
  output[PP_NATIVE_METHOD_OFFSET] = methodByte;
  output.set(iv, PP_NATIVE_IV_OFFSET);
  output.set(cipherBytes, PP_NATIVE_PREFIX_LENGTH);
  return output;
}

async function derivePbkdf2KeyAndIv(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<{ key: CryptoKey; iv: Uint8Array<ArrayBuffer> }> {
  const passwordBytes = new TextEncoder().encode(password);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    passwordBytes,
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    (AES_256_KEY_BYTES + AES_IV_BYTES) * 8,
  );

  const derivedBytes = new Uint8Array(derivedBits);
  const rawKey = derivedBytes.slice(0, AES_256_KEY_BYTES);
  const iv = derivedBytes.slice(
    AES_256_KEY_BYTES,
    AES_256_KEY_BYTES + AES_IV_BYTES,
  );

  const key = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-CBC' },
    false,
    ['encrypt', 'decrypt'],
  );

  return { key, iv };
}

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
] as const;
const MD5_K = Uint32Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0,
);

function md5Bytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const origLen = input.byteLength;
  const bitLen = origLen * 8;
  const padLen = ((56 - ((origLen + 1) % 64)) + 64) % 64;
  const totalLen = origLen + 1 + padLen + 8;
  const padded = new Uint8Array(totalLen);
  padded.set(input, 0);
  padded[origLen] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLen >>> 0, true);
  view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      m[j] = view.getUint32(offset + j * 4, true);
    }

    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i++) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }

      const temp = d;
      d = c;
      c = b;
      const sum = (a + f + MD5_K[i]! + m[g]!) >>> 0;
      const shift = MD5_SHIFTS[i]!;
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      b = (b + rotated) >>> 0;
      a = temp;
    }

    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const out = new Uint8Array(new ArrayBuffer(16));
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

async function deriveEvpMd5KeyAndIv(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<{ key: CryptoKey; iv: Uint8Array<ArrayBuffer> }> {
  const passwordBytes = new TextEncoder().encode(password);
  const needed = AES_256_KEY_BYTES + AES_IV_BYTES;
  const collected = new Uint8Array(new ArrayBuffer(needed));

  let offset = 0;
  let prevDigest: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0));

  while (offset < needed) {
    const chunk = new Uint8Array(
      prevDigest.byteLength + passwordBytes.byteLength + salt.byteLength,
    );
    chunk.set(prevDigest, 0);
    chunk.set(passwordBytes, prevDigest.byteLength);
    chunk.set(salt, prevDigest.byteLength + passwordBytes.byteLength);

    prevDigest = md5Bytes(chunk);
    const take = Math.min(prevDigest.byteLength, needed - offset);
    collected.set(prevDigest.subarray(0, take), offset);
    offset += take;
  }

  const rawKey = collected.slice(0, AES_256_KEY_BYTES);
  const iv = collected.slice(AES_256_KEY_BYTES, needed);

  const key = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'AES-CBC' },
    false,
    ['decrypt'],
  );

  return { key, iv };
}

function iterationsForSaltedMode(
  mode: Exclude<EncryptionKdfMode, 'pp-native-aes256' | 'pp-native-aes128'>,
): number {
  switch (mode) {
    case 'pbkdf2-sha256-100k':
      return 100_000;
    case 'pbkdf2-sha256-10k':
      return 10_000;
    case 'pbkdf2-sha256-65536':
      return 65_536;
    case 'evp-md5':
      return 1;
  }
}

export async function decryptSaltedPortfolio(
  encryptedBytes: Uint8Array,
  password: string,
): Promise<{ decryptedBytes: Uint8Array; kdfMode: EncryptionKdfMode }> {
  if (!isSaltedEncryptedBytes(encryptedBytes)) {
    throw new PortfolioFileError(
      'INVALID_SIGNATURE',
      tr('crypto.badSaltHeader'),
    );
  }

  const salt = encryptedBytes.slice(
    SALTED_HEADER_BYTES.byteLength,
    SALTED_PREFIX_LENGTH,
  );
  const ciphertext = toArrayBufferView(
    encryptedBytes.subarray(SALTED_PREFIX_LENGTH),
  );

  if (ciphertext.byteLength === 0 || ciphertext.byteLength % 16 !== 0) {
    throw new PortfolioFileError(
      'INVALID_PROTOBUF_PAYLOAD',
      tr('crypto.incomplete'),
    );
  }

  const candidateModes: Array<
    Exclude<EncryptionKdfMode, 'pp-native-aes256' | 'pp-native-aes128'>
  > = [
    'pbkdf2-sha256-100k',
    'pbkdf2-sha256-10k',
    'pbkdf2-sha256-65536',
    'evp-md5',
  ];

  for (const mode of candidateModes) {
    try {
      const { key, iv } =
        mode === 'evp-md5'
          ? await deriveEvpMd5KeyAndIv(password, salt)
          : await derivePbkdf2KeyAndIv(
              password,
              salt,
              iterationsForSaltedMode(mode),
            );

      const plainBuffer = await crypto.subtle.decrypt(
        { name: 'AES-CBC', iv },
        key,
        ciphertext,
      );
      const decryptedBytes = new Uint8Array(plainBuffer);

      if (isPlausiblePortfolioPlaintext(decryptedBytes)) {
        return { decryptedBytes, kdfMode: mode };
      }
    } catch {
    }
  }

  throw new PortfolioFileError(
    'INVALID_PASSWORD',
    tr('crypto.wrongFormat'),
  );
}

export async function encryptSaltedPortfolio(
  plainZipBytes: Uint8Array,
  password: string,
  preferredMode: EncryptionKdfMode = 'pbkdf2-sha256-100k',
): Promise<Uint8Array<ArrayBuffer>> {
  const targetMode: Exclude<
    EncryptionKdfMode,
    'pp-native-aes256' | 'pp-native-aes128'
  > =
    preferredMode === 'pbkdf2-sha256-10k' ||
    preferredMode === 'pbkdf2-sha256-65536'
      ? preferredMode
      : 'pbkdf2-sha256-100k';

  const salt = new Uint8Array(new ArrayBuffer(SALTED_SALT_LENGTH));
  crypto.getRandomValues(salt);

  const { key, iv } = await derivePbkdf2KeyAndIv(
    password,
    salt,
    iterationsForSaltedMode(targetMode),
  );

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-CBC', iv },
    key,
    toArrayBufferView(plainZipBytes),
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  const output = new Uint8Array(
    new ArrayBuffer(SALTED_PREFIX_LENGTH + cipherBytes.byteLength),
  );
  output.set(SALTED_HEADER_BYTES, 0);
  output.set(salt, SALTED_HEADER_BYTES.byteLength);
  output.set(cipherBytes, SALTED_PREFIX_LENGTH);
  return output;
}

export function isNativeKdfMode(
  mode: EncryptionKdfMode,
): mode is 'pp-native-aes256' | 'pp-native-aes128' {
  return mode === 'pp-native-aes256' || mode === 'pp-native-aes128';
}

