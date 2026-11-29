/**
 * Outcome of a command that can fail in an expected way (ADR-0024). A command that produces
 * a result returns it as `value`. Unexpected failures are thrown and reach the global error
 * handler.
 */
export type CommandResult<Failure extends string, Value = void> =
  | ([Value] extends [void] ? { readonly ok: true } : { readonly ok: true; readonly value: Value })
  | { readonly ok: false; readonly failure: Failure };
