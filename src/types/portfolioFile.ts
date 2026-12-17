import type { WireType } from '@bufbuild/protobuf/wire';
import type { EncryptionKdfMode } from '../utils/cryptoPortfolio';
import type { PClient, PortfolioDecodeStats } from './portfolioModel';

export const PORTFOLIO_MAGIC_HEADER = 'PPPBV1' as const;
export const PORTFOLIO_DATA_ENTRY_NAME = 'data.portfolio' as const;

export type PortfolioFileErrorCode =
  | 'FILE_PICKER_CANCELLED'
  | 'EMPTY_FILE'
  | 'INVALID_ZIP'
  | 'LEGACY_XML_UNSUPPORTED'
  | 'MISSING_DATA_ENTRY'
  | 'INVALID_HEADER_LENGTH'
  | 'UNSUPPORTED_BINARY_VERSION'
  | 'INVALID_SIGNATURE'
  | 'EMPTY_PROTOBUF_PAYLOAD'
  | 'INVALID_PROTOBUF_PAYLOAD'
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PASSWORD'
  | 'ENCODE_ERROR'
  | 'SAVE_PERMISSION_DENIED'
  | 'FILE_WRITE_ERROR'
  | 'WORKER_RUNTIME_ERROR'
  | 'FILE_READ_ERROR'
  | 'FILE_TOO_LARGE'
  | 'ARCHIVE_TOO_LARGE';

export interface SerializedPortfolioError {
  code: PortfolioFileErrorCode;
  message: string;
  details?: string;
}

export class PortfolioFileError extends Error {
  public readonly code: PortfolioFileErrorCode;
  public readonly details?: string;

  constructor(code: PortfolioFileErrorCode, message: string, details?: string) {
    super(message);
    this.name = 'PortfolioFileError';
    this.code = code;
    this.details = details;
  }
}

export interface PendingEncryptedSource {
  file: File;
  sourceMode: 'fs-access' | 'file-input';
  fileHandle: LocalFileHandle | null;
}

export class PortfolioPasswordRequiredError extends PortfolioFileError {
  public readonly pendingSource: PendingEncryptedSource;

  constructor(
    code: 'PASSWORD_REQUIRED' | 'INVALID_PASSWORD',
    message: string,
    pendingSource: PendingEncryptedSource,
  ) {
    super(code, message);
    this.name = 'PortfolioPasswordRequiredError';
    this.pendingSource = pendingSource;
  }
}

export type PortfolioContainerFormat = 'zip' | 'raw-pppbv1';

export interface UnpackPortfolioRequest {
  type: 'UNPACK_PORTFOLIO';
  requestId: string;
  fileName: string;
  buffer: ArrayBuffer;
  password?: string;
}

export interface PackPortfolioRequest {
  type: 'PACK_PORTFOLIO';
  requestId: string;
  client: PClient;
  extraEntries: Record<string, Uint8Array>;
  containerFormat: PortfolioContainerFormat;
  encryption: {
    password: string;
    kdfMode: EncryptionKdfMode;
  } | null;
}

export type WorkerRequest = UnpackPortfolioRequest | PackPortfolioRequest;

export interface UnpackedPortfolioPayload {
  fileName: string;
  headerSignature: string;
  containerFormat: PortfolioContainerFormat;
  archiveEntries: string[];
  extraEntries: Record<string, Uint8Array>;
  totalArchiveBytes: number;
  dataEntryBytes: number;
  protobufByteLength: number;
  client: PClient;
  stats: PortfolioDecodeStats;
  isEncrypted: boolean;
  encryptionKdf: EncryptionKdfMode | null;
}

export interface PackedPortfolioPayload {
  archiveBuffer: ArrayBuffer;
  protobufByteLength: number;
  archiveByteLength: number;
}

export interface UnpackPortfolioSuccessResponse {
  type: 'UNPACK_PORTFOLIO_SUCCESS';
  requestId: string;
  payload: UnpackedPortfolioPayload;
}

export interface PackPortfolioSuccessResponse {
  type: 'PACK_PORTFOLIO_SUCCESS';
  requestId: string;
  payload: PackedPortfolioPayload;
}

export interface WorkerErrorResponse {
  type: 'WORKER_ERROR';
  requestId: string;
  error: SerializedPortfolioError;
}

export type WorkerResponse =
  | UnpackPortfolioSuccessResponse
  | PackPortfolioSuccessResponse
  | WorkerErrorResponse;

export interface LocalFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(options?: {
    keepExistingData?: boolean;
  }): Promise<FileSystemWritableFileStream>;
  queryPermission?(descriptor?: {
    mode?: 'read' | 'readwrite';
  }): Promise<PermissionState>;
  requestPermission?(descriptor?: {
    mode?: 'read' | 'readwrite';
  }): Promise<PermissionState>;
}

export interface OpenedPortfolioResult {
  fileName: string;
  fileSizeBytes: number;
  lastModified: number;
  headerSignature: string;
  containerFormat: PortfolioContainerFormat;
  archiveEntries: string[];
  extraEntries: Record<string, Uint8Array>;
  dataEntryBytes: number;
  protobufByteLength: number;
  client: PClient;
  stats: PortfolioDecodeStats;
  isEncrypted: boolean;
  encryptionKdf: EncryptionKdfMode | null;
  sourceMode: 'fs-access' | 'file-input';
  fileHandle: LocalFileHandle | null;
}

export interface SavedPortfolioResult {
  fileName: string;
  savedByteLength: number;
  mode: 'overwrite' | 'save-as' | 'download';
  backupFileName: string | null;
  fileHandle: LocalFileHandle | null;
}

export type { WireType };
