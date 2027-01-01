import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Garden } from '../garden';
import { CurrentGarden } from '../garden/current-garden';
import { StorageProtection } from './storage-protection';

const chrome = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/148.0.0.0 Safari/537.36';
const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0';

describe('StorageProtection', () => {
  const gardens = signal<Garden[] | undefined>(undefined);
  const persist = vi.fn(async () => true);
  let persisted = false;
  const garden = { name: 'Home' } as Garden;

  function start(userAgent: string, storage: unknown): StorageProtection {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    Object.defineProperty(navigator, 'storage', { configurable: true, value: storage });
    TestBed.configureTestingModule({
      providers: [{ provide: CurrentGarden, useValue: { list: gardens } }],
    });
    return TestBed.inject(StorageProtection);
  }

  async function opening(userAgent: string): Promise<void> {
    const protection = start(userAgent, { persist, persisted: async () => persisted });
    TestBed.runInInjectionContext(() => protection.protectOnOpening());
    await TestBed.inject(ApplicationRef).whenStable();
  }

  async function read(list: Garden[]): Promise<void> {
    gardens.set(list);
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }

  beforeEach(() => {
    gardens.set(undefined);
    persisted = false;
    persist.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'storage');
  });

  it('asks again on opening when a garden is not protected', async () => {
    await opening(chrome);
    expect(persist).not.toHaveBeenCalled();
    await read([garden]);
    await read([garden, garden]);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('leaves the first garden of this opening to its own request', async () => {
    await opening(chrome);
    await read([]);
    await read([garden]);
    expect(persist).not.toHaveBeenCalled();
  });

  it('does not ask on opening when storage is protected, or in Firefox', async () => {
    persisted = true;
    await opening(chrome);
    await read([garden]);
    expect(persist).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    gardens.set(undefined);
    persisted = false;
    await opening(firefox);
    await read([garden]);
    expect(persist).not.toHaveBeenCalled();
  });

  it('says that the browser asks the gardener in Firefox only', () => {
    expect(start(firefox, { persist }).asksGardener).toBe(true);
    TestBed.resetTestingModule();
    expect(start(chrome, { persist }).asksGardener).toBe(false);
  });

  it('does nothing in a browser without the request, or when it fails', async () => {
    const protection = start(firefox, undefined);
    expect(protection.asksGardener).toBe(false);
    await expect(protection.protect()).resolves.toBeUndefined();

    TestBed.resetTestingModule();
    persist.mockRejectedValueOnce(new Error('no'));
    await expect(start(chrome, { persist }).protect()).resolves.toBeUndefined();
  });
});
