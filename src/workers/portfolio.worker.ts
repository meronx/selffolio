import { zipSync } from 'fflate';
import { decodePClient, encodePClient } from '../proto/clientCodec';
import {
  PORTFOLIO_DATA_ENTRY_NAME,
  PORTFOLIO_MAGIC_HEADER,
  PortfolioFileError,
  type PackPortfolioRequest,
  type PackedPortfolioPayload,
  type PortfolioContainerFormat,
  type SerializedPortfolioError,
  type UnpackPortfolioRequest,
  type UnpackedPortfolioPayload,
  type WorkerRequest,
  type WorkerResponse,
} from '../types/portfolioFile';
import type { PClient, PortfolioDecodeStats } from '../types/portfolioModel';
import {
  decryptNativePortfolio,
  decryptSaltedPortfolio,
  encryptNativePortfolio,
  encryptSaltedPortfolio,
  isNativeKdfMode,
  isNativePortfolioEncryptedBytes,
  isSaltedEncryptedBytes,
  type EncryptionKdfMode,
} from '../utils/cryptoPortfolio';
import { tr } from '../i18n/deferred';
import {
  ArchiveLimitError,
  isUnsafeArchiveEntryName,
  MAX_FILE_BYTES,
  MAX_UNCOMPRESSED_BYTES,
  unzipWithLimits,
} from '../utils/safeUnzip';

interface DedicatedWorkerContext {
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<WorkerRequest>) => void,
  ): void;
}

const workerScope = self as unknown as DedicatedWorkerContext;

const PP_NATIVE_ENTRY_NAME = 'data';
const HEADER_BYTES = new TextEncoder().encode(PORTFOLIO_MAGIC_HEADER);
const XML_PREFIX_BYTES = new TextEncoder().encode('<?xml');
const CLIENT_XML_PREFIX_BYTES = new TextEncoder().encode('<client');
const PPPBV_PREFIX_BYTES = new TextEncoder().encode('PPPBV');

function startsWithBytes(source: Uint8Array, prefix: Uint8Array): boolean {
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

function toSerializedError(err: unknown): SerializedPortfolioError {
  if (err instanceof PortfolioFileError) {
    return {
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  if (err instanceof Error) {
    return {
      code: 'WORKER_RUNTIME_ERROR',
      message: err.message,
    };
  }
  return {
    code: 'WORKER_RUNTIME_ERROR',
    message: tr('file.workerUnknown'),
  };
}

function buildDecodeStats(client: PClient): PortfolioDecodeStats {
  return {
    version: client.version,
    baseCurrency: client.baseCurrency || 'EUR',
    securityCount: client.securities.length,
    accountCount: client.accounts.length,
    portfolioCount: client.portfolios.length,
    transactionCount: client.transactions.length,
    watchlistCount: client.watchlists.length,
    unknownRootFieldCount: client.unknownFields.length,
  };
}

async function unpackAndDecodePortfolio(
  request: UnpackPortfolioRequest,
): Promise<UnpackedPortfolioPayload> {
  if (!(request.buffer instanceof ArrayBuffer)) {
    throw new PortfolioFileError(
      'INVALID_ZIP',
      tr('file.invalidZip', { file: request.fileName }),
    );
  }
  if (request.buffer.byteLength > MAX_FILE_BYTES) {
    throw new PortfolioFileError(
      'FILE_TOO_LARGE',
      tr('file.tooLarge', {
        file: request.fileName,
        limit: MAX_FILE_BYTES / (1024 * 1024),
      }),
    );
  }

  const rawBytes = new Uint8Array(request.buffer);

  if (rawBytes.byteLength === 0) {
    throw new PortfolioFileError(
      'EMPTY_FILE',
      tr('file.empty', { file: request.fileName }),
    );
  }

  let workingBytes: Uint8Array = rawBytes;
  let isEncrypted = false;
  let encryptionKdf: EncryptionKdfMode | null = null;
  let isNativeEncryptedArchive = false;

  if (isNativePortfolioEncryptedBytes(rawBytes)) {
    isEncrypted = true;
    isNativeEncryptedArchive = true;
    if (!request.password) {
      throw new PortfolioFileError(
        'PASSWORD_REQUIRED',
        tr('file.passwordRequired', { file: request.fileName }),
      );
    }
    const decrypted = await decryptNativePortfolio(rawBytes, request.password);
    if (decrypted.contentType === 1) {
      throw new PortfolioFileError(
        'LEGACY_XML_UNSUPPORTED',
        tr('file.legacyXmlEncrypted'),
      );
    }
    workingBytes = decrypted.zipBytes;
    encryptionKdf = decrypted.kdfMode;
  } else if (isSaltedEncryptedBytes(rawBytes)) {
    isEncrypted = true;
    if (!request.password) {
      throw new PortfolioFileError(
        'PASSWORD_REQUIRED',
        tr('file.passwordRequired', { file: request.fileName }),
      );
    }
    const decrypted = await decryptSaltedPortfolio(rawBytes, request.password);
    workingBytes = decrypted.decryptedBytes;
    encryptionKdf = decrypted.kdfMode;
  }

  if (
    startsWithBytes(workingBytes, XML_PREFIX_BYTES) ||
    startsWithBytes(workingBytes, CLIENT_XML_PREFIX_BYTES)
  ) {
    throw new PortfolioFileError(
      'LEGACY_XML_UNSUPPORTED',
      tr('file.legacyXml'),
    );
  }

  let containerFormat: PortfolioContainerFormat = 'zip';
  let entries: Record<string, Uint8Array> = {};
  let archiveEntries: string[] = [];
  let matchedDataEntryName: string = PORTFOLIO_DATA_ENTRY_NAME;
  let dataEntry: Uint8Array;

  if (startsWithBytes(workingBytes, PPPBV_PREFIX_BYTES)) {
    containerFormat = 'raw-pppbv1';
    dataEntry = workingBytes;
    archiveEntries = [request.fileName];
  } else {
    try {
      entries = unzipWithLimits(workingBytes);
    } catch (err) {
      if (err instanceof ArchiveLimitError) {
        throw new PortfolioFileError(
          'ARCHIVE_TOO_LARGE',
          tr('file.archiveTooLarge', {
            file: request.fileName,
            limit: MAX_UNCOMPRESSED_BYTES / (1024 * 1024),
          }),
          err.message,
        );
      }
      const reason = err instanceof Error ? err.message : String(err);
      throw new PortfolioFileError(
        'INVALID_ZIP',
        tr('file.invalidZip', { file: request.fileName }),
        reason,
      );
    }

    archiveEntries = Object.keys(entries);

    const candidateEntry =
      entries[PORTFOLIO_DATA_ENTRY_NAME] !== undefined
        ? {
            name: PORTFOLIO_DATA_ENTRY_NAME,
            bytes: entries[PORTFOLIO_DATA_ENTRY_NAME]!,
          }
        : isNativeEncryptedArchive && entries[PP_NATIVE_ENTRY_NAME] !== undefined
          ? {
              name: PP_NATIVE_ENTRY_NAME,
              bytes: entries[PP_NATIVE_ENTRY_NAME]!,
            }
          : null;

    if (!candidateEntry) {
      if (entries['data.xml'] !== undefined) {
        throw new PortfolioFileError(
          'LEGACY_XML_UNSUPPORTED',
          tr('file.legacyXmlZip'),
        );
      }

      throw new PortfolioFileError(
        'MISSING_DATA_ENTRY',
        tr('file.missingEntry', {
          file: request.fileName,
          entry: PORTFOLIO_DATA_ENTRY_NAME,
        }),
        tr('file.foundEntries', {
          entries:
            archiveEntries.length > 0 ? archiveEntries.join(', ') : tr('common.none'),
        }),
      );
    }

    matchedDataEntryName = candidateEntry.name;
    dataEntry = candidateEntry.bytes;

    if (
      startsWithBytes(dataEntry, XML_PREFIX_BYTES) ||
      startsWithBytes(dataEntry, CLIENT_XML_PREFIX_BYTES)
    ) {
      throw new PortfolioFileError(
        'LEGACY_XML_UNSUPPORTED',
        tr('file.legacyXmlEntry', { entry: matchedDataEntryName }),
      );
    }

    if (isSaltedEncryptedBytes(dataEntry)) {
      isEncrypted = true;
      if (!request.password) {
        throw new PortfolioFileError(
          'PASSWORD_REQUIRED',
          tr('file.entryPasswordRequired', { entry: matchedDataEntryName }),
        );
      }
      const decryptedEntry = await decryptSaltedPortfolio(
        dataEntry,
        request.password,
      );
      dataEntry = decryptedEntry.decryptedBytes;
      encryptionKdf = decryptedEntry.kdfMode;
    }
  }

  if (dataEntry.byteLength < HEADER_BYTES.byteLength) {
    throw new PortfolioFileError(
      'INVALID_HEADER_LENGTH',
      tr('file.headerShort', {
        entry: matchedDataEntryName,
        bytes: dataEntry.byteLength,
        header: PORTFOLIO_MAGIC_HEADER,
      }),
    );
  }

  if (!startsWithBytes(dataEntry, HEADER_BYTES)) {
    const actualHeader = new TextDecoder('ascii', { fatal: false }).decode(
      dataEntry.subarray(0, HEADER_BYTES.byteLength),
    );

    if (startsWithBytes(dataEntry, PPPBV_PREFIX_BYTES)) {
      throw new PortfolioFileError(
        'UNSUPPORTED_BINARY_VERSION',
        tr('file.unsupportedVersion', {
          actual: actualHeader,
          expected: PORTFOLIO_MAGIC_HEADER,
        }),
      );
    }

    throw new PortfolioFileError(
      'INVALID_SIGNATURE',
      tr('file.badSignature', {
        entry: matchedDataEntryName,
        expected: PORTFOLIO_MAGIC_HEADER,
        actual: actualHeader,
      }),
    );
  }

  const protobufBytes = dataEntry.subarray(HEADER_BYTES.byteLength);

  if (protobufBytes.byteLength === 0) {
    throw new PortfolioFileError(
      'EMPTY_PROTOBUF_PAYLOAD',
      tr('file.emptyPayload', {
        entry: matchedDataEntryName,
        header: PORTFOLIO_MAGIC_HEADER,
      }),
    );
  }

  let client: PClient;
  try {
    client = decodePClient(protobufBytes);
  } catch (err) {
    throw new PortfolioFileError(
      'INVALID_PROTOBUF_PAYLOAD',
      tr('file.decodeFailed', { entry: matchedDataEntryName }),
      err instanceof Error ? err.message : String(err),
    );
  }

  const extraEntries: Record<string, Uint8Array> = {};
  for (const [entryName, content] of Object.entries(entries)) {
    if (entryName !== matchedDataEntryName && !isUnsafeArchiveEntryName(entryName)) {
      Object.defineProperty(extraEntries, entryName, {
        value: content,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }

  return {
    fileName: request.fileName,
    headerSignature: PORTFOLIO_MAGIC_HEADER,
    containerFormat,
    archiveEntries,
    extraEntries,
    totalArchiveBytes: workingBytes.byteLength,
    dataEntryBytes: dataEntry.byteLength,
    protobufByteLength: protobufBytes.byteLength,
    client,
    stats: buildDecodeStats(client),
    isEncrypted,
    encryptionKdf,
  };
}

async function encodeAndPackPortfolio(
  request: PackPortfolioRequest,
): Promise<PackedPortfolioPayload> {
  let protobufBytes: Uint8Array;
  try {
    protobufBytes = encodePClient(request.client);
  } catch (err) {
    throw new PortfolioFileError(
      'ENCODE_ERROR',
      tr('file.encodeFailed'),
      err instanceof Error ? err.message : String(err),
    );
  }

  const dataPortfolioBytes = new Uint8Array(
    HEADER_BYTES.byteLength + protobufBytes.byteLength,
  );
  dataPortfolioBytes.set(HEADER_BYTES, 0);
  dataPortfolioBytes.set(protobufBytes, HEADER_BYTES.byteLength);

  const extraSource =
    request.extraEntries && typeof request.extraEntries === 'object'
      ? request.extraEntries
      : {};

  if (request.encryption !== null && isNativeKdfMode(request.encryption.kdfMode)) {
    const zipInput: Record<string, Uint8Array> = {};
    for (const [entryName, content] of Object.entries(extraSource)) {
      if (
        entryName !== PP_NATIVE_ENTRY_NAME &&
        !isUnsafeArchiveEntryName(entryName) &&
        content instanceof Uint8Array
      ) {
        Object.defineProperty(zipInput, entryName, {
          value: content,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    zipInput[PP_NATIVE_ENTRY_NAME] = dataPortfolioBytes;

    let zipped: Uint8Array;
    try {
      zipped = zipSync(zipInput, { level: 9 });
    } catch (err) {
      throw new PortfolioFileError(
        'ENCODE_ERROR',
        tr('file.zipEncryptedFailed'),
        err instanceof Error ? err.message : String(err),
      );
    }

    const outputBytes = await encryptNativePortfolio(
      zipped,
      request.client.version,
      request.encryption.password,
      request.encryption.kdfMode,
    );

    return {
      archiveBuffer: outputBytes.buffer,
      protobufByteLength: protobufBytes.byteLength,
      archiveByteLength: outputBytes.byteLength,
    };
  }

  const zipInput: Record<string, Uint8Array> = {};
  let safeExtraCount = 0;
  for (const [entryName, content] of Object.entries(extraSource)) {
    if (
      entryName !== PORTFOLIO_DATA_ENTRY_NAME &&
      !isUnsafeArchiveEntryName(entryName) &&
      content instanceof Uint8Array
    ) {
      Object.defineProperty(zipInput, entryName, {
        value: content,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      safeExtraCount += 1;
    }
  }

  let containerBytes: Uint8Array;
  if (request.containerFormat === 'raw-pppbv1' && safeExtraCount === 0) {
    containerBytes = dataPortfolioBytes;
  } else {
    zipInput[PORTFOLIO_DATA_ENTRY_NAME] = dataPortfolioBytes;

    try {
      containerBytes = zipSync(zipInput, { level: 6 });
    } catch (err) {
      throw new PortfolioFileError(
        'ENCODE_ERROR',
        tr('file.zipFailed'),
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  let outputBytes: Uint8Array<ArrayBuffer>;
  if (request.encryption !== null) {
    outputBytes = await encryptSaltedPortfolio(
      containerBytes,
      request.encryption.password,
      request.encryption.kdfMode,
    );
  } else {
    outputBytes = containerBytes.slice();
  }

  return {
    archiveBuffer: outputBytes.buffer,
    protobufByteLength: protobufBytes.byteLength,
    archiveByteLength: outputBytes.byteLength,
  };
}

workerScope.addEventListener(
  'message',
  (event: MessageEvent<WorkerRequest>) => {
    const message = event.data as unknown;
    if (
      !message ||
      typeof message !== 'object' ||
      !('type' in message) ||
      !('requestId' in message) ||
      typeof message.type !== 'string' ||
      typeof message.requestId !== 'string'
    ) {
      return;
    }

    const req = message as WorkerRequest;
    void (async () => {
      try {
        if (req.type === 'UNPACK_PORTFOLIO') {
          const payload = await unpackAndDecodePortfolio(req);
          const response: WorkerResponse = {
            type: 'UNPACK_PORTFOLIO_SUCCESS',
            requestId: req.requestId,
            payload,
          };
          workerScope.postMessage(response);
          return;
        }

        if (req.type === 'PACK_PORTFOLIO') {
          const payload = await encodeAndPackPortfolio(req);
          const response: WorkerResponse = {
            type: 'PACK_PORTFOLIO_SUCCESS',
            requestId: req.requestId,
            payload,
          };
          workerScope.postMessage(response, [response.payload.archiveBuffer]);
        }
      } catch (err) {
        const response: WorkerResponse = {
          type: 'WORKER_ERROR',
          requestId: req.requestId,
          error: toSerializedError(err),
        };
        workerScope.postMessage(response);
      }
    })();
  },
);
