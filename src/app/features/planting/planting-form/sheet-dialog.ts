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
