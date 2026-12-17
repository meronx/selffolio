import { Inflate, strFromU8 } from 'fflate';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_UNCOMPRESSED_BYTES = 300 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 10_000;

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP64_LOCATOR_SIG = 0x07064b50;
const ZIP64_EOCD_SIG = 0x06064b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LOCAL_SIG = 0x04034b50;
const INFLATE_CHUNK_BYTES = 8192;

export class ArchiveLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveLimitError';
  }
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isUnsafeArchiveEntryName(name: string): boolean {
  if (name.length === 0 || name.length > 1024) return true;
  if (/[\x00-\x1f\x7f]/.test(name)) return true;
  if (name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) {
    return true;
  }
  const segments = name.split('/');
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (seg === '.' || seg === '..' || DANGEROUS_KEYS.has(seg)) {
      return true;
    }
    if (seg.length === 0 && i < segments.length - 1) {
      return true;
    }
  }
  return DANGEROUS_KEYS.has(name);
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset]! |
      (bytes[offset + 1]! << 8) |
      (bytes[offset + 2]! << 16) |
      (bytes[offset + 3]! << 24)) >>>
    0
  );
}

function readU64(bytes: Uint8Array, offset: number): number {
  const lo = readU32(bytes, offset);
  const hi = readU32(bytes, offset + 4);
  return hi * 4294967296 + lo;
}

function resolveZip64Fields(
  bytes: Uint8Array,
  extraOffset: number,
  extraLen: number,
  rawCompressed: number,
  rawUncompressed: number,
  rawLocalOffset: number,
): { compressedSize: number; uncompressedSize: number; localOffset: number } {
  const needCompressed = rawCompressed === 0xffffffff;
  const needUncompressed = rawUncompressed === 0xffffffff;
  const needLocalOffset = rawLocalOffset === 0xffffffff;
  if (!needCompressed && !needUncompressed && !needLocalOffset) {
    return {
      compressedSize: rawCompressed,
      uncompressedSize: rawUncompressed,
      localOffset: rawLocalOffset,
    };
  }

  let cursor = extraOffset;
  const extraEnd = extraOffset + extraLen;
  while (cursor + 4 <= extraEnd) {
    const headerId = readU16(bytes, cursor);
    const fieldSize = readU16(bytes, cursor + 2);
    const dataPos = cursor + 4;
    if (dataPos + fieldSize > extraEnd) break;
    if (headerId === 0x0001) {
      let pos = dataPos;
      let uncompressedSize = rawUncompressed;
      let compressedSize = rawCompressed;
      let localOffset = rawLocalOffset;
      if (needUncompressed) {
        if (pos + 8 > dataPos + fieldSize) throw new Error('invalid zip64 data');
        uncompressedSize = readU64(bytes, pos);
        pos += 8;
      }
      if (needCompressed) {
        if (pos + 8 > dataPos + fieldSize) throw new Error('invalid zip64 data');
        compressedSize = readU64(bytes, pos);
        pos += 8;
      }
      if (needLocalOffset) {
        if (pos + 8 > dataPos + fieldSize) throw new Error('invalid zip64 data');
        localOffset = readU64(bytes, pos);
      }
      return { compressedSize, uncompressedSize, localOffset };
    }
    cursor = dataPos + fieldSize;
  }

  throw new Error('invalid zip64 data');
}

function inflateBounded(
  compressed: Uint8Array,
  maxEntryBytes: number,
): Uint8Array {
  if (compressed.byteLength === 0) {
    return new Uint8Array(0);
  }

  const chunks: Uint8Array[] = [];
  let produced = 0;
  let reachedFinal = false;

  const inflater = new Inflate((chunk, final) => {
    if (final) {
      reachedFinal = true;
    }
    if (chunk.byteLength === 0) return;
    produced += chunk.byteLength;
    if (produced > maxEntryBytes) {
      throw new ArchiveLimitError(`uncompressed size exceeds limit`);
    }
    chunks.push(chunk);
  });

  for (let offset = 0; offset < compressed.byteLength; offset += INFLATE_CHUNK_BYTES) {
    const end = Math.min(offset + INFLATE_CHUNK_BYTES, compressed.byteLength);
    inflater.push(compressed.subarray(offset, end), end === compressed.byteLength);
  }

  if (!reachedFinal) {
    throw new Error('invalid zip data');
  }

  const out = new Uint8Array(produced);
  let writeOffset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    out.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }
  return out;
}

export function unzipWithLimits(
  bytes: Uint8Array,
  limits: {
    maxBytes?: number;
    maxEntries?: number;
  } = {},
): Record<string, Uint8Array> {
  const maxBytes = limits.maxBytes ?? MAX_UNCOMPRESSED_BYTES;
  const maxEntries = limits.maxEntries ?? MAX_ARCHIVE_ENTRIES;

  if (bytes.byteLength < 22) {
    throw new Error('invalid zip data');
  }

  const minEocd = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = bytes.byteLength - 22;
  while (eocdOffset >= minEocd && readU32(bytes, eocdOffset) !== ZIP_EOCD_SIG) {
    eocdOffset -= 1;
  }
  if (eocdOffset < minEocd) {
    throw new Error('invalid zip data');
  }

  let entryCount = readU16(bytes, eocdOffset + 8);
  let cdOffset = readU32(bytes, eocdOffset + 16);

  if (eocdOffset >= 20 && readU32(bytes, eocdOffset - 20) === ZIP64_LOCATOR_SIG) {
    const zip64Offset = readU64(bytes, eocdOffset - 12);
    if (
      zip64Offset >= 0 &&
      zip64Offset + 56 <= bytes.byteLength &&
      readU32(bytes, zip64Offset) === ZIP64_EOCD_SIG
    ) {
      entryCount = readU64(bytes, zip64Offset + 32);
      cdOffset = readU64(bytes, zip64Offset + 48);
    }
  }

  if (entryCount > maxEntries) {
    throw new ArchiveLimitError(`more than ${maxEntries} entries`);
  }

  const safeEntries: Record<string, Uint8Array> = {};
  if (entryCount === 0) {
    return safeEntries;
  }

  if (cdOffset < 0 || cdOffset >= bytes.byteLength) {
    throw new Error('invalid zip data');
  }

  let cursor = cdOffset;
  let actualTotal = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > bytes.byteLength || readU32(bytes, cursor) !== ZIP_CD_SIG) {
      throw new Error('invalid zip data');
    }

    const flags = readU16(bytes, cursor + 8);
    if ((flags & 1) !== 0) {
      throw new Error('encrypted zip entries are unsupported');
    }

    const compression = readU16(bytes, cursor + 10);
    const rawCompressed = readU32(bytes, cursor + 20);
    const rawUncompressed = readU32(bytes, cursor + 24);
    const nameLen = readU16(bytes, cursor + 28);
    const extraLen = readU16(bytes, cursor + 30);
    const commentLen = readU16(bytes, cursor + 32);
    const rawLocalOffset = readU32(bytes, cursor + 42);

    const nameStart = cursor + 46;
    const extraStart = nameStart + nameLen;
    const nextCursor = extraStart + extraLen + commentLen;
    if (nextCursor > bytes.byteLength) {
      throw new Error('invalid zip data');
    }

    const name = strFromU8(bytes.subarray(nameStart, extraStart), (flags & 2048) === 0);
    if (isUnsafeArchiveEntryName(name)) {
      throw new ArchiveLimitError('unsafe archive entry name');
    }
    if (Object.hasOwn(safeEntries, name)) {
      throw new ArchiveLimitError('duplicate archive entry');
    }

    const { compressedSize, uncompressedSize, localOffset } = resolveZip64Fields(
      bytes,
      extraStart,
      extraLen,
      rawCompressed,
      rawUncompressed,
      rawLocalOffset,
    );

    if (
      !Number.isSafeInteger(compressedSize) ||
      !Number.isSafeInteger(uncompressedSize) ||
      !Number.isSafeInteger(localOffset) ||
      compressedSize < 0 ||
      uncompressedSize < 0 ||
      localOffset < 0 ||
      (name.endsWith('/') && (uncompressedSize > 0 || compressedSize > 0))
    ) {
      throw new Error('invalid zip data');
    }

    if (
      localOffset + 30 > bytes.byteLength ||
      readU32(bytes, localOffset) !== ZIP_LOCAL_SIG
    ) {
      throw new Error('invalid zip data');
    }

    const localNameLen = readU16(bytes, localOffset + 26);
    const localExtraLen = readU16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataStart > bytes.byteLength || dataEnd > bytes.byteLength) {
      throw new Error('invalid zip data');
    }

    const remainingBudget = maxBytes - actualTotal;
    if (uncompressedSize > maxBytes || uncompressedSize > remainingBudget) {
      throw new ArchiveLimitError(`uncompressed size exceeds ${maxBytes} bytes`);
    }

    let content: Uint8Array;
    if (compression === 0) {
      if (compressedSize !== uncompressedSize) {
        throw new Error('invalid zip data');
      }
      if (compressedSize > remainingBudget) {
        throw new ArchiveLimitError(`uncompressed size exceeds ${maxBytes} bytes`);
      }
      content = bytes.slice(dataStart, dataEnd);
    } else if (compression === 8) {
      content = inflateBounded(bytes.subarray(dataStart, dataEnd), remainingBudget);
    } else {
      throw new Error(`unknown compression type ${compression}`);
    }

    actualTotal += content.byteLength;
    if (actualTotal > maxBytes) {
      throw new ArchiveLimitError(`uncompressed size exceeds ${maxBytes} bytes`);
    }

    Object.defineProperty(safeEntries, name, {
      value: content,
      enumerable: true,
      writable: true,
      configurable: true,
    });

    cursor = nextCursor;
  }

  return safeEntries;
}
