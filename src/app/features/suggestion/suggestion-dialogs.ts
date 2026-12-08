import { inject, Service } from '@angular/core';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device, phoneDialogTop } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type SuggestionDialogData, type SuggestionDialogResult } from './suggestion-dialog';

/** Opens a suggestion, or Change reminder date, in a dialog loaded on demand. */
@Service()
export class SuggestionDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /** The suggestion with its responses; resolves with the response written, if any. */
  open(gardenId: HortinisUuid, suggestionId: string): Promise<SuggestionDialogResult> {
    const wide = this.device.wide();
    const config = sheetDialogConfig(wide, { gardenId, suggestionId });
    return this.show(wide ? { ...config, width: '860px' } : config);
  }

  /** Change reminder date: a small dialog with the reminder shortcuts and calendar. */
  changeDate(gardenId: HortinisUuid, suggestionId: string): Promise<SuggestionDialogResult> {
    return this.show({
      data: { gardenId, suggestionId, changeDate: true },
      panelClass: 'hortinis-dialog',
      width: this.device.wide() ? '480px' : undefined,
      position: this.device.wide() ? undefined : { top: phoneDialogTop },
    });
  }

  private async show(config: MatDialogConfig<SuggestionDialogData>) {
    const { SuggestionDialog: component } = await import('./suggestion-dialog');
    const ref = this.dialog.open<
      InstanceType<typeof component>,
      SuggestionDialogData,
      SuggestionDialogResult
    >(component, config);
    return firstValueFrom(ref.afterClosed());
  }
}
