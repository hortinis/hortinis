/**
 * Outcome of a command that can fail in an expected way (ADR-0024). Unexpected failures are
 * thrown and reach the global error handler.
 */
export type CommandResult<Failure extends string> =
  { readonly ok: true } | { readonly ok: false; readonly failure: Failure };
