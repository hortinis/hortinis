import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { fromEvent, map } from 'rxjs';
import { AppUpdate } from './app-update';

describe('AppUpdate', () => {
  const worker = new EventTarget();
  const versionUpdates = fromEvent<CustomEvent<string>>(worker, 'version').pipe(
    map(({ detail }) => ({ type: detail })),
  );
  const unrecoverable = fromEvent(worker, 'unrecoverable');
  const version = (detail: string) => worker.dispatchEvent(new CustomEvent('version', { detail }));
  const checkForUpdate = vi.fn<() => Promise<boolean>>();
  const start = (isEnabled = true) => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: { isEnabled, versionUpdates, unrecoverable, checkForUpdate },
        },
      ],
    });
    return TestBed.inject(AppUpdate);
  };

  beforeEach(() => {
    checkForUpdate.mockReset();
  });

  it('is ready once a version is downloaded, not when it is only found', () => {
    const update = start();
    version('VERSION_DETECTED');
    version('NO_NEW_VERSION_DETECTED');
    version('VERSION_INSTALLATION_FAILED');
    expect(update.ready()).toBe(false);
    version('VERSION_READY');
    expect(update.ready()).toBe(true);
  });

  it('treats a broken version the same way', () => {
    const update = start();
    worker.dispatchEvent(new Event('unrecoverable'));
    expect(update.ready()).toBe(true);
  });

  it('ignores a check that fails without a connection', async () => {
    checkForUpdate.mockRejectedValue(new Error('offline'));
    const update = start();
    await expect(update.check()).resolves.toBeUndefined();
    expect(checkForUpdate).toHaveBeenCalledOnce();
    expect(update.ready()).toBe(false);
  });

  it('does not check without a service worker', async () => {
    await start(false).check();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});
