import 'fake-indexeddb/auto';
import { BreakpointObserver } from '@angular/cdk/layout';
import { ApplicationRef, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { of } from 'rxjs';
import { previewFixture } from '../../../../test/catalog-preview-fixture';
import { AppLanguage } from '../../localization/app-language';
import { CatalogPersistence } from '../../persistence/catalog/catalog-persistence';
import { HortinisDatabase } from '../../persistence/hortinis-database';
import { CLOCK, systemClock } from '../../utils/clock';
import { AppUpdate } from '../app-shell/app-update';
import { CatalogDownload, type DownloadState } from './catalog-download';
import { CatalogPreview } from './catalog-preview';
import { CatalogPreviewService } from './catalog-preview-service';
import { CatalogImportError } from './catalog-record';

const release = { version: '3.0.0', dataBytes: 18_180_000, photoBytes: 16_410_000 };

describe('Plant catalog page', () => {
  let database: HortinisDatabase;
  let fixture: ComponentFixture<CatalogPreview>;
  let wide = false;
  let now: number;
  const ready = signal(false);
  const restart = vi.fn();

  const page = () => fixture.nativeElement as HTMLElement;
  /** The text, with a space between elements. */
  const text = (element: Node | null | undefined): string =>
    Array.from(element?.childNodes ?? [], (node) =>
      node.nodeType === Node.TEXT_NODE ? node.textContent : text(node),
    )
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  const download = () => TestBed.inject(CatalogDownload);
  const card = () => page().querySelector<HTMLElement>('.card');
  const device = () =>
    Array.from(page().querySelectorAll<HTMLElement>('.card')).find((element) =>
      element.querySelector('.facts'),
    );
  const button = (name: string) =>
    Array.from(page().querySelectorAll('button')).find((element) => text(element) === name);
  const folds = () => Array.from(page().querySelectorAll<HTMLDetailsElement>('details.fold'));

  async function stable(): Promise<void> {
    for (let index = 0; index < 5; index++) {
      await TestBed.inject(ApplicationRef).whenStable();
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  }

  async function importVersion(version: string): Promise<void> {
    const files = [...previewFixture({ version })].map(([name, bytes]) => ({
      name,
      size: bytes.length,
      arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
    }));
    await TestBed.inject(CatalogPreviewService).import(files, new AbortController().signal);
  }

  /** Opens the page with what the server has and how a download goes. */
  async function open(
    state: DownloadState = { step: 'idle' },
    onServer: typeof release | null = release,
  ): Promise<void> {
    await vi.waitFor(() => expect(download().installed()).toBeDefined());
    download()['server'].set(onServer);
    fixture = TestBed.createComponent(CatalogPreview);
    document.body.append(page());
    fixture.autoDetectChanges();
    await set(state);
  }

  async function set(state: DownloadState): Promise<void> {
    download()['current'].set(state);
    await stable();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    wide = false;
    now = Date.parse('2027-01-01T10:00:00Z');
    ready.set(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    database = new HortinisDatabase(`catalog-page-${crypto.randomUUID()}`);
    TestBed.configureTestingModule({
      imports: [MatIconTestingModule],
      providers: [
        { provide: HortinisDatabase, useValue: database },
        { provide: CLOCK, useValue: { ...systemClock, now: () => new Date(now) } },
        { provide: AppUpdate, useValue: { ready, restart, check: async () => undefined } },
        {
          provide: BreakpointObserver,
          useValue: { observe: () => of({ matches: wide }), isMatched: () => wide },
        },
      ],
    });
  });

  afterEach(async () => {
    TestBed.inject(AppLanguage).select('en');
    fixture.destroy();
    page().remove();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
    database.close();
    await database.delete();
  });

  it('offers a first catalog with its sizes', async () => {
    await open();
    expect(text(page().querySelector('h1'))).toBe('Plant catalog');
    expect(text(card()?.querySelector('h2'))).toBe('No plant catalog on this device');
    expect(text(card())).toContain(
      'Plant data comes first (18 MB), then photos (16 MB). Keep Hortinis open',
    );
    expect(device()).toBeUndefined();
    expect(folds().map((fold) => [text(fold.querySelector('summary')), fold.open])).toEqual([
      ['Import from files', false],
    ]);
    const start = vi.spyOn(download(), 'download').mockResolvedValue();
    button('Download the plant catalog (34 MB)')!.click();
    expect(start).toHaveBeenCalledOnce();
  });

  it('offers no download without a server, and looks again when it opens', async () => {
    const check = vi.spyOn(download(), 'check');
    await open({ step: 'idle' }, null);
    expect(check).toHaveBeenCalledOnce();
    expect(text(card()?.querySelector('h2'))).toBe('No plant catalog on this device');
    expect(card()?.querySelector('button')).toBeNull();
  });

  it('shows the download part by part, and stops it', async () => {
    await open({ step: 'data', received: 6_200_000, total: release.dataBytes });
    const bars = () =>
      Array.from(page().querySelectorAll('[role="progressbar"]'), (bar) => [
        bar.getAttribute('aria-label'),
        bar.getAttribute('aria-valuetext')?.replaceAll(' ', ' '),
      ]);
    expect(text(card()?.querySelector('h2'))).toBe('Downloading the plant catalog');
    expect(bars()).toEqual([
      ['Plant data', '6 MB of 18 MB'],
      ['Photos', 'Waiting'],
    ]);
    await set({ step: 'checking' });
    expect(bars()[0]).toEqual(['Plant data', 'Checking…']);
    await set({ step: 'photos', received: 9_000_000, total: release.photoBytes });
    expect(bars()).toEqual([['Photos', '9 MB of 16 MB']]);
    expect(text(card())).toContain('The plant catalog is ready. Photos are still downloading.');
    expect(text(card()?.querySelector('.part'))).toBe('Plant data Ready to use');

    const stop = vi.spyOn(download(), 'stop');
    button('Stop')!.focus();
    button('Stop')!.click();
    expect(stop).toHaveBeenCalledOnce();
    await set({ step: 'stopped' });
    expect(text(card())).toContain('Download stopped');
    expect(text(card())).toContain('No catalog was installed.');
    expect(button('Download the plant catalog (34 MB)')).toBeDefined();
    // Stop had focus and is gone.
    expect(document.activeElement).toBe(page().querySelector('h1'));
  });

  it('leaves the focus alone when a download ends and its button did not have it', async () => {
    await open({ step: 'photos', received: 0, total: 1 });
    expect(document.activeElement).toBe(document.body);
    await set({ step: 'failed', failure: 'photos' });
    expect(text(card())).toContain('Photos not downloaded');
    expect(document.activeElement).toBe(document.body);
  });

  it('offers a newer catalog beside the ones on this device', async () => {
    await importVersion('1.0.0');
    await importVersion('2.0.0');
    await open();
    expect(text(card())).toContain('New catalog available 3.0.0 Your current catalog stays in use');
    expect(button('Download and replace (34 MB)')).toBeDefined();
    const today = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date());
    expect(text(device())).toContain(
      `On this device In use 2.0.0 Installed ${today} Previous 1.0.0`,
    );
    expect(text(device())).toContain('Internal preview. The rights to some content are still');

    await set({ step: 'stopped' });
    expect(text(card())).toContain('Your current catalog is still in use.');
  });

  it('restores the previous catalog, and not during a download', async () => {
    await importVersion('1.0.0');
    await importVersion('2.0.0');
    await open({ step: 'data', received: 0, total: 1 });
    expect(button('Restore the previous catalog')!.disabled).toBe(true);
    expect(button('Choose files')!.disabled).toBe(true);

    await set({ step: 'done' });
    button('Restore the previous catalog')!.click();
    await vi.waitFor(() => expect(text(device())).toContain('In use 1.0.0'));
    await stable();
    expect(text(page().querySelector('[role="status"]'))).toBe(
      'Previous catalog preview restored.',
    );
    expect(page().textContent).not.toContain('Plant catalog ready');
  });

  it('ignores files chosen while a download runs', async () => {
    const run = vi.spyOn(TestBed.inject(CatalogPreviewService), 'import');
    await open({ step: 'data', received: 0, total: 1 });
    const input = page().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['{}'], 'manifest.json')] });
    input.dispatchEvent(new Event('change'));
    await stable();
    expect(run).not.toHaveBeenCalled();
  });

  it('downloads only missing photos, after a stop or a failure', async () => {
    await importVersion('3.0.0');
    const state = (await database.catalogState.get('preview'))!;
    await database.catalogState.put({
      ...state,
      active: {
        ...state.active!,
        discovery: { categories: [], memberships: [], photoPlacements: [] },
        imageIndex: { path: 'image-pack.json', byteSize: 1, sha256: '' },
      },
    });
    await vi.waitFor(() => expect(download().installed()?.active?.photos).toBe('missing'));
    await open({ step: 'stopped' });
    expect(text(card()?.querySelector('h2'))).toBe('Photos not downloaded');
    expect(card()?.querySelector('.error')).toBeNull();
    expect(button('Download photos')).toBeDefined();
    await set({ step: 'failed', failure: 'photos' });
    expect(text(card()?.querySelector('.error'))).toBe('Photos not downloaded');
    expect(text(card())).toContain('The plant catalog works without them.');
  });

  it.each([
    ['server', undefined, 'Could not reach the server. Check your connection, then try again.'],
    [
      'files',
      undefined,
      'A downloaded file is damaged or incomplete, so Hortinis did not use it. Try again.',
    ],
    [
      'space',
      undefined,
      'There isn’t enough space on this device. Free up some space, then try again.',
    ],
    [
      'version',
      undefined,
      'This catalog needs a newer version of Hortinis, which isn’t ready yet. Try again later.',
    ],
    [
      'other',
      new CatalogImportError('catalogBlankRecord', { path: 'plant-fact.jsonl.gz' }),
      'Blank JSONL record in plant-fact.jsonl.gz.',
    ],
    ['other', undefined, 'The catalog operation could not be completed.'],
  ] as const)('explains a failure: %s', async (failure, error, reason) => {
    await open({ step: 'failed', failure, error });
    expect(text(card()?.querySelector('h2'))).toBe('Catalog not downloaded');
    expect(text(card())).toContain(`${reason} No catalog was installed.`);
    expect(button('Try again')).toBeDefined();
    // Once the page is left, the strip has nothing left to tell.
    fixture.destroy();
    expect(download().resultInStrip()).toBe(false);
  });

  it('leaves a download that still runs for the strip to tell', async () => {
    await open({ step: 'data', received: 0, total: 1 });
    fixture.destroy();
    download()['current'].set({ step: 'done' });
    expect(download().resultInStrip()).toBe(true);
  });

  it('tells that there is no space for the photos, and still offers them', async () => {
    await open({ step: 'failed', failure: 'photos-space' });
    expect(text(card()?.querySelector('.error'))).toBe('Photos not downloaded');
    expect(text(card())).toContain(
      'There isn’t enough space on this device. Free up some space, then try again.',
    );
    expect(button('Download photos')).toBeDefined();
  });

  it('ignores Stop in a double tap on the button it replaces', async () => {
    await importVersion('1.0.0');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    await open();
    button('Download and replace (34 MB)')!.click();
    await stable();
    const stop = vi.spyOn(download(), 'stop');
    button('Stop')!.click();
    expect(stop).not.toHaveBeenCalled();
    now += 500;
    button('Stop')!.click();
    expect(stop).toHaveBeenCalledOnce();
    // The clock of the device is set back.
    now -= 300_000;
    button('Stop')!.click();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('tells that the catalog cannot be read, and reads again when asked', async () => {
    await importVersion('1.0.0');
    const read = vi
      .spyOn(TestBed.inject(CatalogPersistence), 'installed')
      .mockRejectedValue(new Error('Simulated read failure'));
    TestBed.inject(CatalogDownload);
    fixture = TestBed.createComponent(CatalogPreview);
    document.body.append(page());
    fixture.autoDetectChanges();
    await vi.waitFor(() =>
      expect(text(page())).toContain('The browser could not read the catalog preview.'),
    );
    read.mockRestore();
    button('Try again')!.click();
    await vi.waitFor(() => expect(text(device())).toContain('In use 1.0.0'));
    expect(text(page())).not.toContain('could not read');
  });

  it('reads again when the page opens after a failed read', async () => {
    await importVersion('1.0.0');
    vi.spyOn(TestBed.inject(CatalogPersistence), 'installed').mockRejectedValueOnce(
      new Error('Simulated read failure'),
    );
    await vi.waitFor(() => expect(download()['installedRead'].error()).toBeDefined());
    fixture = TestBed.createComponent(CatalogPreview);
    document.body.append(page());
    fixture.autoDetectChanges();
    await vi.waitFor(() => expect(text(device())).toContain('In use 1.0.0'));
  });

  it('restarts for a catalog that needs the version that is ready', async () => {
    await open({ step: 'failed', failure: 'version' });
    ready.set(true);
    await stable();
    expect(text(card())).toContain('Restart to use the new version, then download the catalog.');
    button('Restart')!.click();
    expect(restart).toHaveBeenCalledOnce();
  });

  it('reads the content only once it is opened, and again for another catalog', async () => {
    await importVersion('1.0.0');
    const browse = vi.spyOn(TestBed.inject(CatalogPersistence), 'browse');
    await open();
    expect(browse).not.toHaveBeenCalled();
    const [content] = folds();
    content!.open = true;
    await vi.waitFor(() => expect(text(content)).toContain('Version 1.0.0 · Schema 1.0.0'));
    const subject = () => page().querySelector<HTMLSelectElement>('#catalog-subject')!;
    subject().value = 'plant';
    subject().dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(text(content)).toContain('frost_sensitivity'));

    await importVersion('2.0.0');
    await vi.waitFor(() => expect(text(content)).toContain('Version 2.0.0 · Schema 1.0.0'));
    expect(subject().value).toBe('');
  });

  it('reads the photos again once they are installed again after a failed read', async () => {
    await importVersion('3.0.0');
    const state = (await database.catalogState.get('preview'))!;
    const subject = { type: 'plant-concept', id: 'plant' };
    const photo = { id: 'photo', subject, label: 'Photo', sha256: 'a', path: 'images/a.png' };
    await database.catalogState.put({
      ...state,
      active: {
        ...state.active!,
        discovery: { categories: [], memberships: [], photoPlacements: [photo] } as never,
        imageIndex: { path: 'image-pack.json', byteSize: 1, sha256: '' },
        imagesInstalled: true,
      },
    });
    await vi.waitFor(() => expect(download().installed()?.active?.photos).toBe('installed'));
    const service = TestBed.inject(CatalogPreviewService);
    const read = vi
      .spyOn(service, 'subjectImages')
      .mockRejectedValueOnce(new Error('Simulated read failure'))
      .mockResolvedValue([]);
    vi.spyOn(service, 'installImages').mockResolvedValue();
    await open();
    folds()[0]!.open = true;
    const select = () => page().querySelector<HTMLSelectElement>('#catalog-subject');
    await vi.waitFor(() => expect(select()).not.toBeNull());
    select()!.value = 'plant';
    select()!.dispatchEvent(new Event('change'));
    const failed = 'The browser could not read the installed images for this subject.';
    await vi.waitFor(() => expect(text(page())).toContain(failed));

    const input = page().querySelector<HTMLInputElement>('input[webkitdirectory]')!;
    const file = Object.assign(new File(['{}'], 'image-pack.json'), {
      webkitRelativePath: 'image-pack/image-pack.json',
    });
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await stable();
    expect(text(page())).not.toContain(failed);
  });

  it('puts what is on this device in a second column when there is room', async () => {
    wide = true;
    await importVersion('1.0.0');
    await open();
    const [left, right] = page().querySelectorAll('.columns > div');
    expect(text(left)).toContain('New catalog available');
    expect(text(left)).toContain('Browse the catalog');
    expect(text(right)).toContain('On this device');
    expect(text(right)).toContain('Import from files');
  });

  it('speaks French', async () => {
    TestBed.inject(AppLanguage).select('fr');
    await importVersion('1.0.0');
    await open();
    expect(text(page().querySelector('h1'))).toBe('Catalogue de plantes');
    expect(button('Télécharger et remplacer (34 Mo)')).toBeDefined();
    await set({ step: 'failed', failure: 'server' });
    expect(text(card())).toContain(
      'Impossible de joindre le serveur. Vérifiez votre connexion, puis réessayez. Votre catalogue actuel reste utilisé.',
    );
  });
});
