import { unwrap } from 'solid-js/store';
import {
  PortfolioFileError,
  PortfolioPasswordRequiredError,
  type LocalFileHandle,
  type OpenedPortfolioResult,
  type PackedPortfolioPayload,
  type PortfolioContainerFormat,
  type SavedPortfolioResult,
  type UnpackedPortfolioPayload,
  type WorkerRequest,
  type WorkerResponse,
} from '../types/portfolioFile';
import type { PClient } from '../types/portfolioModel';
import type { EncryptionKdfMode } from '../utils/cryptoPortfolio';
import { tr } from '../i18n/core';
import { resolveDeferred } from '../i18n/deferred';
import { MAX_FILE_BYTES } from '../utils/safeUnzip';

interface OpenFilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

interface OpenFilePickerOptions {
  multiple?: boolean;
  excludeAcceptAllOption?: boolean;
  types?: OpenFilePickerAcceptType[];
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  excludeAcceptAllOption?: boolean;
  types?: OpenFilePickerAcceptType[];
}

interface FileSystemAccessWindow {
  showOpenFilePicker?: (
    options?: OpenFilePickerOptions,
  ) => Promise<LocalFileHandle[]>;
  showSaveFilePicker?: (
    options?: SaveFilePickerOptions,
  ) => Promise<LocalFileHandle>;
}

type PendingJob =
  | {
      kind: 'unpack';
      resolve: (value: UnpackedPortfolioPayload) => void;
      reject: (reason: PortfolioFileError) => void;
    }
  | {
      kind: 'pack';
      resolve: (value: PackedPortfolioPayload) => void;
      reject: (reason: PortfolioFileError) => void;
    };

const FORBIDDEN_CLONE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_CLONE_DEPTH = 64;

function toPlainClone<T>(
  value: T,
  depth = 0,
  seen = new WeakMap<object, unknown>(),
): T {
  if (depth > MAX_CLONE_DEPTH) {
    throw new Error('Maximum clone depth exceeded');
  }
  const raw = unwrap(value);
  if (raw === null || typeof raw !== 'object') {
    return raw;
  }
  if (raw instanceof Uint8Array) {
    return raw.slice() as unknown as T;
  }
  if (seen.has(raw)) {
    return seen.get(raw) as T;
  }
  if (Array.isArray(raw)) {
    const len = raw.length;
    const copy = new Array<unknown>(len);
    seen.set(raw, copy);
    for (let i = 0; i < len; i += 1) {
      copy[i] = toPlainClone(raw[i], depth + 1, seen);
    }
    return copy as unknown as T;
  }
  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);
  const copy: Record<string, unknown> = {};
  seen.set(raw, copy);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    if (FORBIDDEN_CLONE_KEYS.has(key)) continue;
    copy[key] = toPlainClone(record[key], depth + 1, seen);
  }
  return copy as T;
}

class PortfolioWorkerBridge {
  private worker: Worker | null = null;
  private readonly pendingJobs = new Map<string, PendingJob>();

  private getOrCreateWorker(): Worker {
    if (this.worker !== null) {
      return this.worker;
    }

    const worker = new Worker(
      new URL('../workers/portfolio.worker.ts', import.meta.url),
      { type: 'module' },
    );

    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
      const response = event.data as unknown;
      if (
        !response ||
        typeof response !== 'object' ||
        !('requestId' in response) ||
        typeof response.requestId !== 'string'
      ) {
        return;
      }
      const typed = response as WorkerResponse;
      const job = this.pendingJobs.get(typed.requestId);
      if (!job) {
        return;
      }
      this.pendingJobs.delete(typed.requestId);

      if (typed.type === 'WORKER_ERROR') {
        job.reject(
          new PortfolioFileError(
            typed.error.code,
            resolveDeferred(typed.error.message, tr) ?? typed.error.message,
            resolveDeferred(typed.error.details, tr),
          ),
        );
        return;
      }

      if (typed.type === 'UNPACK_PORTFOLIO_SUCCESS' && job.kind === 'unpack') {
        job.resolve(typed.payload);
        return;
      }

      if (typed.type === 'PACK_PORTFOLIO_SUCCESS' && job.kind === 'pack') {
        job.resolve(typed.payload);
        return;
      }

      job.reject(
        new PortfolioFileError(
          'WORKER_RUNTIME_ERROR',
          tr('file.workerUnexpected'),
        ),
      );
    });

    worker.addEventListener('error', (event: ErrorEvent) => {
      const error = new PortfolioFileError(
        'WORKER_RUNTIME_ERROR',
        tr('file.workerCrashed'),
        event.message,
      );
      for (const job of this.pendingJobs.values()) {
        job.reject(error);
      }
      this.pendingJobs.clear();
      this.terminate();
    });

    this.worker = worker;
    return worker;
  }

  public unpack(
    fileName: string,
    buffer: ArrayBuffer,
    password?: string,
  ): Promise<UnpackedPortfolioPayload> {
    const worker = this.getOrCreateWorker();
    const requestId = crypto.randomUUID();

    return new Promise((resolve, reject) => {
      this.pendingJobs.set(requestId, { kind: 'unpack', resolve, reject });
      const request: WorkerRequest = {
        type: 'UNPACK_PORTFOLIO',
        requestId,
        fileName,
        buffer,
        password,
      };
      try {
        worker.postMessage(request, [buffer]);
      } catch (err) {
        this.pendingJobs.delete(requestId);
        reject(
          new PortfolioFileError(
            'WORKER_RUNTIME_ERROR',
            tr('file.workerCrashed'),
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    });
  }

  public pack(
    client: PClient,
    extraEntries: Record<string, Uint8Array>,
    containerFormat: PortfolioContainerFormat,
    encryption: { password: string; kdfMode: EncryptionKdfMode } | null,
  ): Promise<PackedPortfolioPayload> {
    const worker = this.getOrCreateWorker();
    const requestId = crypto.randomUUID();

    const plainClient = toPlainClone(client);
    const plainExtraEntries = toPlainClone(extraEntries);
    const transferables = Object.values(plainExtraEntries).map(
      (bytes) => bytes.buffer,
    );

    return new Promise((resolve, reject) => {
      this.pendingJobs.set(requestId, { kind: 'pack', resolve, reject });
      const request: WorkerRequest = {
        type: 'PACK_PORTFOLIO',
        requestId,
        client: plainClient,
        extraEntries: plainExtraEntries,
        containerFormat,
        encryption,
      };
      try {
        worker.postMessage(request, transferables);
      } catch (err) {
        this.pendingJobs.delete(requestId);
        reject(
          new PortfolioFileError(
            'WORKER_RUNTIME_ERROR',
            tr('file.workerCrashed'),
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    });
  }

  public terminate(): void {
    if (this.worker !== null) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}

const workerBridge = new PortfolioWorkerBridge();

export function supportsFileSystemAccess(): boolean {
  const win = window as unknown as FileSystemAccessWindow;
  return typeof win.showOpenFilePicker === 'function';
}

export function supportsSaveFilePicker(): boolean {
  const win = window as unknown as FileSystemAccessWindow;
  return typeof win.showSaveFilePicker === 'function';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function pickViaFileSystemAccess(): Promise<{
  file: File;
  fileHandle: LocalFileHandle;
}> {
  const win = window as unknown as FileSystemAccessWindow;
  if (!win.showOpenFilePicker) {
    throw new PortfolioFileError(
      'FILE_READ_ERROR',
      tr('file.fsaUnsupported'),
    );
  }

  try {
    const handles = await win.showOpenFilePicker({
      multiple: false,
      excludeAcceptAllOption: false,
      types: [
        {
          description: 'Portfolio (.portfolio)',
          accept: {
            'application/octet-stream': ['.portfolio'],
            'application/zip': ['.portfolio'],
          },
        },
      ],
    });

    const handle = handles[0];
    if (!handle) {
      throw new PortfolioFileError(
        'FILE_PICKER_CANCELLED',
        tr('file.noneSelected'),
      );
    }

    const file = await handle.getFile();
    return { file, fileHandle: handle };
  } catch (err) {
    if (isAbortError(err)) {
      throw new PortfolioFileError(
        'FILE_PICKER_CANCELLED',
        tr('file.pickCancelled'),
      );
    }
    if (err instanceof PortfolioFileError) {
      throw err;
    }
    throw new PortfolioFileError(
      'FILE_READ_ERROR',
      tr('file.openFailed'),
      err instanceof Error ? err.message : String(err),
    );
  }
}

function pickViaInputFallback(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.portfolio,application/zip,application/octet-stream';
    input.style.display = 'none';

    let settled = false;

    const cleanup = () => {
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      input.remove();
    };

    const onChange = () => {
      if (settled) return;
      settled = true;
      const selected = input.files?.[0];
      cleanup();
      if (!selected) {
        reject(
          new PortfolioFileError(
            'FILE_PICKER_CANCELLED',
            tr('file.noneSelected'),
          ),
        );
        return;
      }
      resolve(selected);
    };

    const onCancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new PortfolioFileError(
          'FILE_PICKER_CANCELLED',
          tr('file.pickCancelled'),
        ),
      );
    };

    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    document.body.appendChild(input);
    input.click();
  });
}

export async function processPortfolioFile(
  file: File,
  sourceMode: 'fs-access' | 'file-input',
  fileHandle: LocalFileHandle | null,
  password?: string,
): Promise<OpenedPortfolioResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new PortfolioFileError(
      'FILE_TOO_LARGE',
      tr('file.tooLarge', {
        file: file.name,
        limit: MAX_FILE_BYTES / (1024 * 1024),
      }),
    );
  }
  let rawBuffer: ArrayBuffer;
  try {
    rawBuffer = await file.arrayBuffer();
  } catch (err) {
    throw new PortfolioFileError(
      'FILE_READ_ERROR',
      tr('file.readFailed', { file: file.name }),
      err instanceof Error ? err.message : String(err),
    );
  }

  let unpacked: UnpackedPortfolioPayload;
  try {
    unpacked = await workerBridge.unpack(file.name, rawBuffer, password);
  } catch (err) {
    if (
      err instanceof PortfolioFileError &&
      (err.code === 'PASSWORD_REQUIRED' || err.code === 'INVALID_PASSWORD')
    ) {
      throw new PortfolioPasswordRequiredError(err.code, err.message, {
        file,
        sourceMode,
        fileHandle,
      });
    }
    throw err;
  }

  return {
    fileName: unpacked.fileName,
    fileSizeBytes: file.size,
    lastModified: file.lastModified,
    headerSignature: unpacked.headerSignature,
    containerFormat: unpacked.containerFormat,
    archiveEntries: unpacked.archiveEntries,
    extraEntries: unpacked.extraEntries,
    dataEntryBytes: unpacked.dataEntryBytes,
    protobufByteLength: unpacked.protobufByteLength,
    client: unpacked.client,
    stats: unpacked.stats,
    isEncrypted: unpacked.isEncrypted,
    encryptionKdf: unpacked.encryptionKdf,
    sourceMode,
    fileHandle,
  };
}

export async function openPortfolioFile(): Promise<OpenedPortfolioResult> {
  if (supportsFileSystemAccess()) {
    const { file, fileHandle } = await pickViaFileSystemAccess();
    return processPortfolioFile(file, 'fs-access', fileHandle);
  }

  const file = await pickViaInputFallback();
  return processPortfolioFile(file, 'file-input', null);
}

const WINDOWS_RESERVED_NAME = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

export function sanitizeDownloadFileName(name: string): string {
  const stripped = name
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '')
    .replace(/[/\\]+/g, '_')
    .replace(/^\.+/, '')
    .replace(/\.\.+/g, '.')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 200);
  if (stripped.length === 0 || WINDOWS_RESERVED_NAME.test(stripped)) {
    return 'portfolio.portfolio';
  }
  return stripped;
}

export function buildBackupFileName(originalFileName: string): string {
  const safeName = sanitizeDownloadFileName(originalFileName);
  if (safeName.toLowerCase().endsWith('.portfolio')) {
    return `${safeName.slice(0, -'.portfolio'.length)}.backup.portfolio`;
  }
  return `${safeName}.backup.portfolio`;
}

function triggerBlobDownload(buffer: ArrayBuffer, fileName: string): void {
  const safeName = sanitizeDownloadFileName(fileName);
  const blob = new Blob([buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function ensureWritePermission(handle: LocalFileHandle): Promise<void> {
  if (!handle.queryPermission || !handle.requestPermission) {
    return;
  }
  const current = await handle.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') {
    return;
  }
  const requested = await handle.requestPermission({ mode: 'readwrite' });
  if (requested !== 'granted') {
    throw new PortfolioFileError(
      'SAVE_PERMISSION_DENIED',
      tr('file.writeDenied', { file: handle.name }),
    );
  }
}

async function writeToHandle(
  handle: LocalFileHandle,
  archiveBuffer: ArrayBuffer,
): Promise<void> {
  try {
    const writable = await handle.createWritable();
    await writable.write(new Uint8Array(archiveBuffer));
    await writable.close();
  } catch (err) {
    throw new PortfolioFileError(
      'FILE_WRITE_ERROR',
      tr('file.writeFailed', { file: handle.name }),
      err instanceof Error ? err.message : String(err),
    );
  }
}

export interface SavePortfolioOptions {
  client: PClient;
  extraEntries: Record<string, Uint8Array>;
  containerFormat: PortfolioContainerFormat;
  fileName: string;
  fileHandle: LocalFileHandle | null;
  mode: 'save' | 'save-as';
  encryption: {
    password: string;
    kdfMode: EncryptionKdfMode;
  } | null;
}

export async function savePortfolioFile(
  options: SavePortfolioOptions,
): Promise<SavedPortfolioResult> {
  const packed = await workerBridge.pack(
    options.client,
    options.extraEntries,
    options.containerFormat,
    options.encryption,
  );

  if (options.mode === 'save' && options.fileHandle !== null) {
    const handle = options.fileHandle;
    await ensureWritePermission(handle);

    let backupFileName: string | null = null;
    try {
      const existingFile = await handle.getFile();
      if (existingFile.size > 0) {
        const originalBuffer = await existingFile.arrayBuffer();
        backupFileName = buildBackupFileName(handle.name);
        triggerBlobDownload(originalBuffer, backupFileName);
      }
    } catch {
    }

    await writeToHandle(handle, packed.archiveBuffer);

    return {
      fileName: handle.name,
      savedByteLength: packed.archiveByteLength,
      mode: 'overwrite',
      backupFileName,
      fileHandle: handle,
    };
  }

  const win = window as unknown as FileSystemAccessWindow;
  if (win.showSaveFilePicker) {
    let targetHandle: LocalFileHandle;
    try {
      targetHandle = await win.showSaveFilePicker({
        suggestedName: sanitizeDownloadFileName(options.fileName),
        excludeAcceptAllOption: false,
        types: [
          {
            description: 'Portfolio (.portfolio)',
            accept: {
              'application/octet-stream': ['.portfolio'],
            },
          },
        ],
      });
    } catch (err) {
      if (isAbortError(err)) {
        throw new PortfolioFileError(
          'FILE_PICKER_CANCELLED',
          tr('file.saveCancelled'),
        );
      }
      throw new PortfolioFileError(
        'FILE_WRITE_ERROR',
        tr('file.saveDialogFailed'),
        err instanceof Error ? err.message : String(err),
      );
    }

    await writeToHandle(targetHandle, packed.archiveBuffer);

    return {
      fileName: targetHandle.name,
      savedByteLength: packed.archiveByteLength,
      mode: 'save-as',
      backupFileName: null,
      fileHandle: targetHandle,
    };
  }

  triggerBlobDownload(packed.archiveBuffer, options.fileName);

  return {
    fileName: options.fileName,
    savedByteLength: packed.archiveByteLength,
    mode: 'download',
    backupFileName: null,
    fileHandle: options.fileHandle,
  };
}

export function disposePortfolioWorker(): void {
  workerBridge.terminate();
}
