import {
  type Injector,
  type ResourceParamsContext,
  type ResourceRef,
  type ResourceStreamItem,
  type WritableSignal,
  resource,
  signal,
} from '@angular/core';
import { liveQuery } from 'dexie';

export interface LiveResourceOptions<T, P> {
  /**
   * Reactive query parameters. Returning `undefined` leaves the resource idle, as with
   * `resource()`. Omit it for a query without parameters.
   */
  readonly params?: (context: ResourceParamsContext) => P | undefined;
  /**
   * Reads IndexedDB through Dexie only. Dexie records the tables and key ranges read here
   * and runs the query again after any committed write that overlaps them.
   */
  readonly query: (params: P) => T | Promise<T>;
  /** Required outside an injection context. The resource stops with this injector. */
  readonly injector?: Injector;
}

/**
 * Exposes a Dexie live query as an Angular resource (ADR-0024).
 *
 * Use it for garden-owned data that a view shows and that other views, dialogs or tabs can
 * change. Commands, guards and immutable catalog content use plain reads instead.
 */
export function liveResource<T, P = true>(
  options: LiveResourceOptions<T, P>,
): ResourceRef<T | undefined> {
  return resource<T, P | undefined>({
    params: options.params ?? (() => true as P),
    injector: options.injector,
    stream: ({ params, abortSignal }) =>
      new Promise<WritableSignal<ResourceStreamItem<T>>>((resolve) => {
        let state: WritableSignal<ResourceStreamItem<T>> | undefined;
        const emit = (item: ResourceStreamItem<T>) => {
          if (state) {
            state.set(item);
          } else {
            state = signal(item);
            resolve(state);
          }
        };
        const subscription = liveQuery(() => options.query(params)).subscribe({
          next: (value) => emit({ value }),
          error: (error: unknown) =>
            emit({ error: error instanceof Error ? error : new Error(String(error)) }),
        });
        abortSignal.addEventListener('abort', () => subscription.unsubscribe(), { once: true });
      }),
  });
}
