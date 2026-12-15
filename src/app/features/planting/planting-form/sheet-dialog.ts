import { type MatDialogConfig } from '@angular/material/dialog';

/**
 * A dialog with a form and a footer: full screen on a phone, 600 px wide on a larger screen.
 * Log work, Add a planting and Change planting use it with the `sheet-dialog` styles.
 */
export function sheetDialogConfig<D>(wide: boolean, data: D): MatDialogConfig<D> {
  // The dialog itself takes focus, so a phone keyboard does not open before the gardener asks.
  return wide
    ? {
        data,
        autoFocus: 'dialog',
        panelClass: 'hortinis-dialog',
        width: '600px',
        maxHeight: 'calc(100dvh - 48px)',
      }
    : {
        data,
        autoFocus: 'dialog',
        panelClass: ['hortinis-dialog', 'hortinis-full-dialog'],
        width: '100vw',
        maxWidth: '100vw',
        height: '100%',
        maxHeight: '100%',
      };
}

/**
 * A short dialog: a sheet at the bottom of a phone screen, a small dialog on a larger one.
 * Garden size, Record, Reschedule and Clear use it.
 */
export function shortDialogConfig<D>(wide: boolean, data: D): MatDialogConfig<D> {
  return {
    data,
    autoFocus: 'first-heading',
    panelClass: wide ? 'hortinis-dialog' : ['hortinis-dialog', 'hortinis-bottom-dialog'],
    width: wide ? '480px' : '100vw',
    maxWidth: wide ? undefined : '100vw',
    maxHeight: 'calc(100dvh - 48px)',
    position: wide ? undefined : { bottom: '0' },
  };
}
