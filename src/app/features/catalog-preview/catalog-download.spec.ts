import 'fake-indexeddb/auto';
import { createEnvironmentInjector, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type FixtureOptions } from '../../../../test/catalog-preview-fixture';
import { serverFixture } from '../../../../test/catalog-server-fixture';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { AppUpdate } from '../app-shell/app-update';
import { CatalogDownload } from './catalog-download';
import { CatalogPreviewService } from './catalog-preview-service';

type Answer = (path: string, signal: AbortSignal) => Response | Promise<Response> | undefined;

describe('CatalogDownload', () => {
  let database: HortinisDatabase;
  let download: CatalogDownload;
  let files: Map<string, Buffer>;
  /** Answers some requests in place of the server. */
  let answer: Answer;
  let requests: string[];
  const updateCheck = vi.fn(async () => undefined);
  const estimate = vi.fn(async (): Promise<StorageEstimate> => ({ quota: 1e9, usage: 0 }));
  const release = vi.fn(async () => undefined);
  const wakeLock = { request: vi.fn(async () => ({ release })) };

  const serve = (options: FixtureOptions = {}) => (files = serverFixture(options));
  const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 5 });
  const versions = async () => {
    const { active, previous } = await TestBed.inject(CatalogPersistence).installed();
    return [active?.version, previous?.version, active?.photos];
  };

  /** Opens the app: a new service that has read what is on this device and on the server. */
  async function open(): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: AppUpdate, useValue: { ready: signal(false), check: updateCheck } },
      ],
    });
    download = TestBed.inject(CatalogDownload);
    await until(() => expect(download.installed()).toBeDefined());
    await download.check();
  }

  async function install(version = '1.0.0'): Promise<void> {
    serve({ version });
    await open();
    await download.download();
    expect(download.step()).toBe('done');
    requests = [];
  }

  /** Holds the answer for a file until the returned function is called or the download stops. */
  function hold(held: (path: string) => boolean): () => void {
    let free: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => (free = resolve));
    answer = (path, signal) =>
      held(path)
        ? new Promise<Response>((resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason as Error));
            void waiting.then(() => resolve(new Response(Uint8Array.from(files.get(path)!))));
          })
        : undefined;
    return free;
  }
  const requested = (path: string | RegExp) =>
    until(() => expect(requests.some((request) => request.match(path))).toBe(true));
  const damaged = (path: string) => {
    const bytes = Uint8Array.from(files.get(path)!);
    bytes[bytes.length - 1]! ^= 1;
    return new Response(bytes);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    requests = [];
    answer = () => undefined;
    database = new HortinisDatabase(`catalog-download-${crypto.randomUUID()}`);
    Object.defineProperty(navigator, 'storage', { value: { estimate }, configurable: true });
    Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const path = url.replace(/^\/catalog\//, '');
        requests.push(path);
        init.signal?.throwIfAborted();
        const file = files.get(path);
        return (
          (await answer(path, init.signal!)) ??
          (file ? new Response(Uint8Array.from(file)) : new Response('', { status: 404 }))
        );
      }),
    );
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    Reflect.deleteProperty(navigator, 'storage');
    Reflect.deleteProperty(navigator, 'wakeLock');
    database.close();
    await database.delete();
  });

  it('downloads a first catalog: plant data, then photos', async () => {
    serve();
    await open();
    expect(download.offer()).toBe('first');
    expect(download.offeredInStrip()).toBe(true);
    // Only what says which release it is and how large.
    expect(requests).toEqual(['manifest.json', 'image-pack.json']);

    await download.download();
    expect(download.state()).toEqual({ step: 'done' });
    expect(download.resultInStrip()).toBe(true);
    expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
    await until(() => expect(download.offer()).toBeNull());
    expect(await database.catalogImages.count()).toBe(2);
    // The app is checked against the release before the rest is fetched.
    const order = requests.slice(2);
    expect(order.slice(0, 2)).toEqual(['manifest.json', 'schemas.json']);
    expect(order.findIndex((path) => path.startsWith('images/'))).toBe(order.length - 2);

    for (const [url, init] of vi.mocked(fetch).mock.calls) {
      expect(url).toMatch(/^\/catalog\//);
      // The address of the page names the garden. A cached photo could be a damaged one.
      expect(init).toMatchObject({ cache: 'no-store', referrerPolicy: 'no-referrer' });
    }
    expect(wakeLock.request).toHaveBeenCalledWith('screen');
    expect(release).toHaveBeenCalled();
  });

  it('counts what was received, then checks it, then counts the photos', async () => {
    serve();
    await open();
    const { dataBytes, photoBytes } = download.release()!;
    const free = hold((path) => path === 'image-pack.json');
    const done = download.download();
    await until(() => expect(requests.at(-1)).toBe('image-pack.json'));
    expect(download.state()).toEqual({
      step: 'data',
      received: dataBytes - files.get('image-pack.json')!.length,
      total: dataBytes,
    });
    free();
    const last = hold(
      (path) => path === [...files.keys()].filter((name) => /^images/.test(name))[1],
    );
    await until(() => expect(requests.at(-1)).toMatch(/^images/));
    await until(() =>
      expect(download.state()).toMatchObject({ step: 'photos', total: photoBytes }),
    );
    // The catalog can be used from here on.
    expect(await versions()).toEqual(['1.0.0', undefined, 'missing']);
    last();
    await done;
    expect(download.step()).toBe('done');
  });

  it('offers a new release, downloads all of it and keeps the one before', async () => {
    await install();
    serve({ version: '2.0.0' });
    await open();
    expect(download.offer()).toBe('new');
    await download.download();
    expect(await versions()).toEqual(['2.0.0', '1.0.0', 'installed']);
    expect(requests.filter((path) => path.startsWith('images/'))).toHaveLength(2);

    // After a restore, the previous release is not offered again.
    await TestBed.inject(CatalogPersistence).rollback();
    await open();
    expect(await versions()).toEqual(['1.0.0', '2.0.0', 'installed']);
    expect(download.offer()).toBeNull();
  });

  it('does not offer the active release', async () => {
    await install();
    await open();
    expect(download.release()?.version).toBe('1.0.0');
    expect(download.offer()).toBeNull();
    await download.download();
    expect(download.step()).toBe('idle');
    expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
  });

  it('hides a closed offer for that release only', async () => {
    serve();
    await open();
    download.close();
    expect(download.offeredInStrip()).toBe(false);
    await open();
    expect(download.offeredInStrip()).toBe(false);
    expect(download.offer()).toBe('first');
    serve({ version: '2.0.0' });
    await download.check();
    expect(download.offeredInStrip()).toBe(true);
  });

  it.each<[string, Answer]>([
    ['the server is not reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the service worker finds no connection', () => new Response('', { status: 504 })],
    ['the server has no catalog', () => new Response('', { status: 404 })],
    ['a page answers', () => new Response('<!doctype html><title>Hortinis</title>')],
    ['another document answers', () => new Response('{"name":"Hortinis"}')],
  ])('offers nothing when %s', async (_label, other) => {
    serve();
    answer = other;
    await open();
    expect(download.offer()).toBeNull();
    expect(download.state()).toEqual({ step: 'idle' });
  });

  it('keeps an offer while the server is out of reach, and withdraws it when it is gone', async () => {
    serve();
    await open();
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    await download.check();
    expect(download.offer()).toBe('first');

    await download.download();
    expect(download.state()).toEqual({ step: 'failed', failure: 'server' });

    answer = () => new Response('', { status: 404 });
    await download.check();
    expect(download.offer()).toBeNull();
  });

  describe('failures leave the catalog in use', () => {
    beforeEach(async () => {
      await install();
      serve({ version: '2.0.0' });
      await open();
    });

    afterEach(async () => {
      expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
      expect(download.resultInStrip()).toBe(true);
      // Try again starts over.
      answer = () => undefined;
      estimate.mockResolvedValue({ quota: 1e9, usage: 0 });
      vi.restoreAllMocks();
      serve({ version: '2.0.0' });
      await download.download();
      expect(await versions()).toEqual(['2.0.0', '1.0.0', 'installed']);
    });

    it('when a file is damaged', async () => {
      answer = (path) => (path === 'plant-fact.jsonl.gz' ? damaged(path) : undefined);
      await download.download();
      expect(download.state()).toMatchObject({
        failure: 'files',
        error: { key: 'catalogChecksumMismatch' },
      });
    });

    it('when a file is cut short or missing', async () => {
      answer = (path) => (path === 'plant-fact.jsonl.gz' ? new Response('short') : undefined);
      await download.download();
      expect(download.state()).toMatchObject({ failure: 'files' });
      answer = (path) =>
        path === 'image-pack.json' ? new Response('', { status: 404 }) : undefined;
      await download.download();
      expect(download.state()).toMatchObject({ failure: 'files' });
    });

    it('when another release replaces it on the server during the download', async () => {
      const free = hold((path) => path === 'schemas.json');
      const done = download.download();
      await requested('schemas.json');
      files = serverFixture({ version: '3.0.0', bilingual: true });
      free();
      await done;
      expect(download.state()).toMatchObject({ failure: 'files' });
    });

    it('when the server fails on the way', async () => {
      answer = (path) =>
        path === 'plant-fact.jsonl.gz' ? new Response('', { status: 500 }) : undefined;
      await download.download();
      expect(download.state()).toEqual({ step: 'failed', failure: 'server' });
    });

    it('when the server sends nothing for 30 seconds', async () => {
      hold((path) => path === 'plant-fact.jsonl.gz');
      const done = download.download();
      await requested('schemas.json');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        // The timer of the request that hangs can be set just after the others are answered.
        while (download.running()) {
          await vi.advanceTimersByTimeAsync(30_000);
          await new Promise((resolve) => setImmediate(resolve));
        }
      } finally {
        vi.useRealTimers();
      }
      await done;
      expect(download.state()).toEqual({ step: 'failed', failure: 'server' });
    });

    it.each<[string, FixtureOptions]>([
      ['a later minimum version', { minimumConsumerVersion: '1.0.0' }],
      ['other schemas', { schemaDrift: true }],
      ['another schema version', { schemaVersion: '1.1.0' }],
    ])('when the release needs a newer app, from %s', async (_label, options) => {
      serve({ version: '2.0.0', ...options });
      requests = [];
      await download.download();
      expect(download.state()).toMatchObject({ failure: 'version' });
      expect(requests).not.toContain('plant-fact.jsonl.gz');
      expect(updateCheck).toHaveBeenCalled();
    });

    it('when the release holds a new kind of record', async () => {
      const manifest = files.get('manifest.json')!.toString();
      files.set(
        'manifest.json',
        Buffer.from(manifest.replace('schema:v1:cultivar"', 'schema:v1:pest-record"')),
      );
      requests = [];
      await download.download();
      expect(download.state()).toMatchObject({
        failure: 'version',
        error: { key: 'catalogRecordSchemaUnsupported' },
      });
      expect(requests).not.toContain('plant-fact.jsonl.gz');
      expect(updateCheck).toHaveBeenCalled();
    });

    it('when the catalog will not fit', async () => {
      estimate.mockResolvedValue({ quota: 1000, usage: 999 });
      requests = [];
      await download.download();
      expect(download.state()).toMatchObject({ failure: 'space' });
      expect(requests).not.toContain('plant-fact.jsonl.gz');
    });

    it('when the device is full while the catalog is stored', async () => {
      vi.spyOn(database.catalogRecords, 'bulkAdd').mockImplementationOnce(() => {
        throw new DOMException('Simulated browser quota failure', 'QuotaExceededError');
      });
      await download.download();
      expect(download.state()).toMatchObject({ failure: 'space' });
    });

    it('with its own text for another import error', async () => {
      serve({ version: '2.0.0', brokenReference: true });
      await download.download();
      expect(download.state()).toMatchObject({
        failure: 'other',
        error: { key: 'catalogBrokenReference' },
      });
    });
  });

  it('stops during plant data and keeps the catalog in use', async () => {
    await install();
    serve({ version: '2.0.0' });
    await open();
    hold((path) => path === 'plant-fact.jsonl.gz');
    const done = download.download();
    await requested('plant-fact.jsonl.gz');
    download.stop();
    await done;
    expect(download.state()).toEqual({ step: 'stopped' });
    expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
    expect(download.offer()).toBe('new');
    // The gardener stopped it: no strip asks again at once.
    expect(download.offeredInStrip()).toBe(false);
    expect(download.resultInStrip()).toBe(false);
  });

  it('stops during photos, then downloads only the photos', async () => {
    serve();
    await open();
    hold((path) => path.startsWith('images/'));
    const done = download.download();
    await requested(/^images/);
    download.stop();
    await done;
    expect(download.step()).toBe('stopped');
    expect(await versions()).toEqual(['1.0.0', undefined, 'missing']);

    // Also after the app was closed.
    answer = () => undefined;
    await open();
    expect(download.offer()).toBe('photos');
    expect(download.offeredInStrip()).toBe(false);
    requests = [];
    await download.download();
    expect(download.step()).toBe('done');
    expect(requests).toEqual([
      'manifest.json',
      'image-pack.json',
      expect.stringMatching(/^images/),
      expect.stringMatching(/^images/),
    ]);
    expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
  });

  it('keeps the plant data when a photo is damaged, and stores none of the photos', async () => {
    serve();
    await open();
    answer = (path) => (path.startsWith('images/') ? damaged(path) : undefined);
    await download.download();
    expect(download.state()).toEqual({ step: 'failed', failure: 'photos' });
    expect(await versions()).toEqual(['1.0.0', undefined, 'missing']);
    expect(await database.catalogImages.count()).toBe(0);
    await until(() => expect(download.offer()).toBe('photos'));

    answer = () => undefined;
    await download.download();
    expect(download.step()).toBe('done');
    expect(await versions()).toEqual(['1.0.0', undefined, 'installed']);
  });

  it('checks the space for the photos before downloading only them', async () => {
    serve();
    await open();
    answer = (path) => (path.startsWith('images/') ? damaged(path) : undefined);
    await download.download();
    answer = () => undefined;
    await until(() => expect(download.offer()).toBe('photos'));
    requests = [];
    estimate.mockResolvedValueOnce({ quota: 1000, usage: 999 });
    await download.download();
    expect(download.state()).toEqual({ step: 'failed', failure: 'photos-space' });
    expect(requests.some((path) => path.startsWith('images/'))).toBe(false);
    expect(download.offer()).toBe('photos');

    // The photos are stored as they are: no more than their own size is needed.
    estimate.mockResolvedValueOnce({ quota: download.release()!.photoBytes, usage: 0 });
    await download.download();
    expect(download.step()).toBe('done');
  });

  it('tells when the device is full while the photos are stored', async () => {
    serve();
    await open();
    vi.spyOn(database.catalogImages, 'bulkPut').mockImplementationOnce(() => {
      throw new DOMException('Simulated browser quota failure', 'QuotaExceededError');
    });
    await download.download();
    expect(download.state()).toEqual({ step: 'failed', failure: 'photos-space' });
    expect(await versions()).toEqual(['1.0.0', undefined, 'missing']);
  });

  describe('when another tab downloads the same release', () => {
    let other: CatalogDownload;

    /** Starts the download in this tab and holds it once it has asked for the plant facts. */
    async function startHeld(): Promise<{ free: () => void; done: Promise<void> }> {
      await install();
      serve({ version: '2.0.0' });
      await open();
      const injector = createEnvironmentInjector(
        [CatalogDownload, CatalogPersistence, CatalogPreviewService],
        TestBed.inject(EnvironmentInjector),
      );
      other = injector.get(CatalogDownload);
      await until(() => expect(other.installed()).toBeDefined());
      await other.check();
      const free = hold((path) => path === 'plant-fact.jsonl.gz');
      const done = download.download();
      await requested('plant-fact.jsonl.gz');
      // Only this tab waits.
      answer = () => undefined;
      return { free, done };
    }

    const expectNoStage = async () => {
      const state = (await database.catalogState.get('preview'))!;
      expect(state.stagingId).toBeUndefined();
      const snapshots = await database.catalogRecords.orderBy('snapshotId').uniqueKeys();
      expect(snapshots).toHaveLength(2);
    };

    it('keeps the previous catalog and tells that the catalog is ready', async () => {
      const { free, done } = await startHeld();
      await other.download();
      expect(await versions()).toEqual(['2.0.0', '1.0.0', 'installed']);
      requests = [];
      free();
      await done;
      expect(await versions()).toEqual(['2.0.0', '1.0.0', 'installed']);
      expect(download.step()).toBe('done');
      expect(requests.some((path) => path.startsWith('images/'))).toBe(false);
      await expectNoStage();
    });

    it('downloads the photos the other tab has not', async () => {
      const { free, done } = await startHeld();
      answer = (path) => (path.startsWith('images/') ? damaged(path) : undefined);
      await other.download();
      expect(await versions()).toEqual(['2.0.0', '1.0.0', 'missing']);
      answer = () => undefined;
      free();
      await done;
      expect(download.step()).toBe('done');
      expect(await versions()).toEqual(['2.0.0', '1.0.0', 'installed']);
      await expectNoStage();
    });

    it('leaves a catalog restored meanwhile in use', async () => {
      const { free, done } = await startHeld();
      await other.download();
      await TestBed.inject(CatalogPersistence).rollback();
      free();
      await done;
      expect(download.state()).toEqual({ step: 'idle' });
      expect(await versions()).toEqual(['1.0.0', '2.0.0', 'installed']);
      await expectNoStage();
    });
  });

  it('offers a newer release rather than download it in place of the photos', async () => {
    serve();
    await open();
    answer = (path) => (path.startsWith('images/') ? damaged(path) : undefined);
    await download.download();
    answer = () => undefined;
    await until(() => expect(download.offer()).toBe('photos'));
    serve({ version: '2.0.0' });
    await download.download();
    expect(download.state()).toEqual({ step: 'idle' });
    expect(download.offer()).toBe('new');
    expect(await versions()).toEqual(['1.0.0', undefined, 'missing']);
  });

  it('runs one download at a time and looks for no release meanwhile', async () => {
    serve();
    await open();
    requests = [];
    const free = hold((path) => path === 'schemas.json');
    const done = download.download();
    await requested('schemas.json');
    await download.download();
    await download.check();
    expect(requests).toEqual(['manifest.json', 'schemas.json']);
    free();
    await done;
    expect(requests.filter((path) => path === 'schemas.json')).toHaveLength(1);
  });

  it('asks again to keep the screen on when the gardener comes back', async () => {
    serve();
    await open();
    const free = hold((path) => path === 'schemas.json');
    const done = download.download();
    await requested('schemas.json');
    expect(wakeLock.request).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wakeLock.request).toHaveBeenCalledTimes(2);
    free();
    await done;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wakeLock.request).toHaveBeenCalledTimes(2);
  });
});
