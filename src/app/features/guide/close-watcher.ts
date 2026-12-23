/** The browser's `CloseWatcher`, not in TypeScript's DOM types yet. */
interface CloseWatcher extends EventTarget {
  destroy(): void;
}

/**
 * Calls `close` when the gardener asks to go back, such as with a phone's Back button, instead
 * of leaving the page. The watcher made last closes first, so a dialog closes before what is
 * under it. Without `CloseWatcher` (Safari), Back leaves the page as it does for any dialog.
 * Returns a function that stops watching; call it once the dialog closes.
 */
export function closeOnBack(close: () => void): () => void {
  const Watcher = (globalThis as { CloseWatcher?: new () => CloseWatcher }).CloseWatcher;
  if (!Watcher) {
    return () => undefined;
  }
  const watcher = new Watcher();
  watcher.addEventListener('close', close);
  return () => watcher.destroy();
}
