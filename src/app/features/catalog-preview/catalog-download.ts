import { computed, DOCUMENT, inject, Injector, Service, signal } from '@angular/core';
import { type MessageKey } from '../../localization/messages.en';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { liveResource } from '../../persistence/live-resource';
import { CLOCK } from '../../utils/clock';
import { AppUpdate } from '../app-shell/app-update';
import { CatalogImportError } from './catalog-record';
import {
  type CatalogOffer,
  catalogOffer,
  type ServerRelease,
  serverRelease,
} from './catalog-server.rule';

/** Why a download failed. `other` is an import error with its own text. */
export type DownloadFailure =
  'server' | 'files' | 'space' | 'version' | 'photos' | 'photos-space' | 'other';

export type DownloadState =
  | { readonly step: 'idle' | 'checking' | 'done' | 'stopped' }
  | { readonly step: 'data' | 'photos'; readonly received: number; readonly total: number }
  | {
      readonly step: 'failed';
      readonly failure: DownloadFailure;
      readonly error?: CatalogImportError;
    };

const closedKey = 'hortinis.catalogOfferClosed';
/** Without any data for this time in ms, the server counts as not reached. */
const stallTimeout = 30_000;
/**
 * The space to ask for a whole release, as a multiple of the download: records are stored unpacked.
 * Release r13 takes about 60 MB for 34 MB downloaded.
 */
const storageFactor = 2;
/** The longest time in ms between the two taps of a double tap. */
const doubleTap = 500;

/** Import errors that say the release needs a newer app, or that a file arrived damaged. */
const importFailures: Partial<Record<MessageKey, DownloadFailure>> = {
  catalogVersionUnsupported: 'version',
  catalogConsumerUnsupported: 'version',
  catalogRecordSchemaUnsupported: 'version',
  catalogSchemaDrift: 'version',
  catalogRequiredFileMissing: 'files',
  catalogSizeMismatch: 'files',
  catalogChecksumMismatch: 'files',
};

/** The server did not answer, or not with what was asked. */
class ServerError extends Error {}

/** Whether a write failed because the device or the browser's share of it is full. */
export function isStorageFull(error: unknown): boolean {
  const { name, inner } = (error ?? {}) as { name?: string; inner?: { name?: string } };
  return name === 'QuotaExceededError' || inner?.name === 'QuotaExceededError';
}

/**
 * Downloads the plant catalog that is served beside the app, and hands it to the import, which
 * checks every file. It lives as long as the app, so a download goes on from page to page. Nothing
 * is downloaded without a tap, and a download that fails or is stopped leaves the catalog in use.
 */
@Service()
export class CatalogDownload {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView!;
  private readonly injector = inject(Injector);
  private readonly persistence = inject(CatalogPersistence);
  private readonly update = inject(AppUpdate);
  private readonly clock = inject(CLOCK);

  private readonly installedRead = liveResource({ query: () => this.persistence.installed() });
  /** The catalogs on this device; `undefined` until they are read. */
  readonly installed = computed(() =>
    this.installedRead.hasValue() ? this.installedRead.value() : undefined,
  );
  /** The catalogs could not be read. The next check reads them again. */
  readonly unreadable = computed(() => !!this.installedRead.error());
  private readonly server = signal<ServerRelease | null>(null);
  /** The release the server had when it last answered. */
  readonly release = this.server.asReadonly();
  readonly offer = computed<CatalogOffer | null>(() => {
    const installed = this.installed();
    return installed ? catalogOffer(this.server(), installed) : null;
  });

  private readonly current = signal<DownloadState>({ step: 'idle' });
  readonly state = this.current.asReadonly();
  readonly step = computed(() => this.current().step);
  readonly running = computed(() => ['data', 'checking', 'photos'].includes(this.step()));

  private readonly closedVersion = signal(this.readClosedVersion());
  private readonly resultSeen = signal(false);
  /** Whether the notice strip offers the release: not once closed, nor after a download. */
  readonly offeredInStrip = computed(
    () =>
      this.step() === 'idle' &&
      (this.offer() === 'first' || this.offer() === 'new') &&
      this.server()?.version !== this.closedVersion(),
  );
  /** Whether the notice strip shows how the last download ended. */
  readonly resultInStrip = computed(
    () => !this.resultSeen() && (this.step() === 'done' || this.step() === 'failed'),
  );

  private checking: Promise<void> | undefined;
  private controller: AbortController | undefined;
  private startedAt = 0;

  /**
   * Looks at which release the server has. Anything but a release means no offer. When the server
   * does not answer, what it had before stays offered. Also reads again what could not be read on
   * this device: a live read ends with its error.
   */
  check(): Promise<void> {
    if (this.unreadable()) {
      this.installedRead.reload();
    }
    if (this.running()) {
      return Promise.resolve();
    }
    this.checking ??= this.readServer(new AbortController().signal)
      .then(
        ({ release }) => this.setRelease(release ?? null),
        (error: unknown) => {
          if (!(error instanceof ServerError)) {
            this.setRelease(null);
          }
        },
      )
      .finally(() => (this.checking = undefined));
    return this.checking;
  }

  /** Downloads what is offered: plant data then photos, or only the photos. */
  async download(): Promise<void> {
    if (this.running()) {
      return;
    }
    this.startedAt = this.clock.now().getTime();
    const offered = this.offer();
    const release = this.server();
    const controller = new AbortController();
    this.controller = controller;
    this.resultSeen.set(false);
    this.current.set(
      offered === 'photos'
        ? { step: 'photos', received: 0, total: release?.photoBytes ?? 0 }
        : { step: 'data', received: 0, total: release?.dataBytes ?? 0 },
    );
    const letScreenSleep = this.keepScreenOn();
    try {
      this.current.set({ step: await this.run(offered, controller.signal) });
    } catch (error) {
      this.current.set(this.failed(error, controller.signal));
      if (this.failure() === 'version') {
        void this.update.check();
      }
    } finally {
      letScreenSleep();
    }
  }

  /**
   * Whether a download was started so recently that a tap is the second one of a double tap. The
   * buttons that start it are replaced at once by others.
   */
  justStarted(): boolean {
    const elapsed = this.clock.now().getTime() - this.startedAt;
    // Negative once the clock of the device was set back.
    return elapsed >= 0 && elapsed < doubleTap;
  }

  stop(): void {
    this.controller?.abort();
  }

  /** Closes the strip: the offer is not shown there again for this release. */
  close(): void {
    const version = this.server()?.version;
    if (this.resultInStrip()) {
      this.markSeen();
    } else if (version) {
      this.closedVersion.set(version);
      try {
        this.window.localStorage.setItem(closedKey, version);
      } catch {
        // The offer stays closed for the current session.
      }
    }
  }

  /** The gardener has seen how the download ended, so the strip does not repeat it. */
  markSeen(): void {
    this.resultSeen.set(true);
  }

  /** Forgets how the last download ended, once another catalog is in use. */
  clearResult(): void {
    if (!this.running()) {
      this.current.set({ step: 'idle' });
    }
  }

  private failure(): DownloadFailure | undefined {
    const state = this.current();
    return state.step === 'failed' ? state.failure : undefined;
  }

  private setRelease(release: ServerRelease | null): void {
    if (this.running()) {
      return;
    }
    if (release && release.version !== this.server()?.version) {
      this.clearResult();
    }
    this.server.set(release);
  }

  private async run(offered: CatalogOffer | null, signal: AbortSignal): Promise<'done' | 'idle'> {
    const { manifestFile, release } = await this.readServer(signal).catch((error: unknown) => {
      signal.throwIfAborted();
      throw error instanceof ServerError ? error : new ServerError();
    });
    if (!release) {
      throw new ServerError();
    }
    this.server.set(release);
    const offer = catalogOffer(release, await this.persistence.installed());
    // The server or another tab has changed since: what the gardener chose is gone.
    if (!offer || (offer === 'photos') !== (offered === 'photos')) {
      return 'idle';
    }
    // The importer and its compiled schemas are large, so they load only now.
    const { CatalogPreviewService } = await import('./catalog-preview-service');
    const catalogs = this.injector.get(CatalogPreviewService);

    if (offer !== 'photos') {
      const { readManifest, verifySchemaBundle } = await import('./catalog-release');
      const manifest = await readManifest(manifestFile);
      const schemas = await this.fetchFile('schemas.json', signal);
      await verifySchemaBundle(manifest, schemas, signal);
      await this.requireSpace((release.dataBytes + release.photoBytes) * storageFactor);
      this.current.set({ step: 'data', received: schemas.size, total: release.dataBytes });
      const files = [manifestFile, schemas];
      for (const { path } of [...manifest.requiredArtifacts, ...manifest.optionalArtifacts]) {
        if (path !== 'schemas.json') {
          files.push(await this.fetchFile(path, signal, this.addReceived));
        }
      }
      this.current.set({ step: 'checking' });
      await catalogs.import(files, signal, true);
      // Another tab may have installed the same release first, or restored the one before since.
      const { active } = await this.persistence.installed();
      if (active?.version !== release.version) {
        return 'idle';
      }
      if (active.photos === 'installed') {
        return 'done';
      }
    } else {
      await this.requireSpace(release.photoBytes);
    }

    this.current.set({ step: 'photos', received: 0, total: release.photoBytes });
    const images = await catalogs.imageFiles();
    if (images) {
      const files = new Map<string, File>();
      for (const [index, { path }] of images.files.entries()) {
        // The first file is the index, which the size of the photos leaves out.
        files.set(path, await this.fetchFile(path, signal, index ? this.addReceived : undefined));
      }
      await catalogs.installImages(images.snapshotId, files, signal);
    }
    return 'done';
  }

  private failed(error: unknown, signal: AbortSignal): DownloadState {
    if (signal.aborted) {
      return { step: 'stopped' };
    }
    if (this.step() === 'photos') {
      return { step: 'failed', failure: isStorageFull(error) ? 'photos-space' : 'photos' };
    }
    if (error instanceof ServerError) {
      return { step: 'failed', failure: 'server' };
    }
    if (error instanceof CatalogImportError) {
      return { step: 'failed', failure: importFailures[error.key] ?? 'other', error };
    }
    return { step: 'failed', failure: isStorageFull(error) ? 'space' : 'other' };
  }

  /** The server's manifest and the release it describes, if it is one. */
  private async readServer(
    signal: AbortSignal,
  ): Promise<{ manifestFile: File; release: ServerRelease | undefined }> {
    const manifestFile = await this.fetchFile('manifest.json', signal);
    const manifest = JSON.parse(await manifestFile.text()) as { catalogVersion?: unknown } | null;
    const known = this.server();
    if (known && known.version === manifest?.catalogVersion) {
      return { manifestFile, release: known };
    }
    const index = await this.fetchFile('image-pack.json', signal);
    return { manifestFile, release: serverRelease(manifest, JSON.parse(await index.text())) };
  }

  private readonly addReceived = (bytes: number): void => {
    this.current.update((state) =>
      'received' in state ? { ...state, received: state.received + bytes } : state,
    );
  };

  /**
   * Reads a file of the server's catalog. It skips the browser's cache, which would keep a second
   * copy and return a damaged photo again. The address of the page, which names the garden, is not
   * sent.
   */
  private async fetchFile(
    path: string,
    signal: AbortSignal,
    received?: (bytes: number) => void,
  ): Promise<File> {
    const stalled = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waitForData = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stalled.abort(), stallTimeout);
    };
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let status: number;
    try {
      waitForData();
      const response = await fetch(`/catalog/${path}`, {
        signal: AbortSignal.any([signal, stalled.signal]),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      status = response.status;
      const reader = response.ok ? response.body?.getReader() : undefined;
      for (let read = await reader?.read(); read && !read.done; read = await reader?.read()) {
        waitForData();
        parts.push(read.value);
        received?.(read.value.byteLength);
      }
    } catch {
      signal.throwIfAborted();
      throw new ServerError();
    } finally {
      clearTimeout(timer);
    }
    if (status === 404) {
      throw new CatalogImportError('catalogRequiredFileMissing', { path });
    }
    if (status !== 200) {
      throw new ServerError();
    }
    return new File(parts, path);
  }

  /** Fails like a full device when the browser can tell that the catalog will not fit. */
  private async requireSpace(bytes: number): Promise<void> {
    const storage = this.window.navigator.storage as Partial<StorageManager> | undefined;
    const { quota, usage = 0 } = (await storage?.estimate?.().catch(() => undefined)) ?? {};
    if (quota !== undefined && quota - usage < bytes) {
      throw new DOMException('Not enough space for the catalog.', 'QuotaExceededError');
    }
  }

  /** Keeps the screen on, where the browser can, until the returned function is called. */
  private keepScreenOn(): () => void {
    const { wakeLock } = this.window.navigator as { wakeLock?: WakeLock };
    let lock: WakeLockSentinel | undefined;
    let ended = false;
    // The browser lets go of the screen whenever the app is left.
    const request = async () => {
      if (!wakeLock || this.document.visibilityState !== 'visible') {
        return;
      }
      try {
        lock = await wakeLock.request('screen');
        if (ended) {
          await lock.release();
        }
      } catch {
        // The download goes on with a screen that can turn off.
      }
    };
    const requestAgain = () => void request();
    this.document.addEventListener('visibilitychange', requestAgain);
    requestAgain();
    return () => {
      ended = true;
      this.document.removeEventListener('visibilitychange', requestAgain);
      void lock?.release().catch(() => undefined);
    };
  }

  private readClosedVersion(): string | null {
    try {
      return this.window.localStorage.getItem(closedKey);
    } catch {
      return null;
    }
  }
}
