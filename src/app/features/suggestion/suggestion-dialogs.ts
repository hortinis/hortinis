import { inject, Service } from '@angular/core';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device, phoneDialogTop } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { LogWorkHandler } from '../activity/log-work/log-work-handler';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type Suggestion } from '../suggestion';
import { type SuggestionDialogData, type SuggestionDialogResult } from './suggestion-dialog';
import { SuggestionService } from './suggestion-service';

/** Opens a suggestion, or Change reminder date, in a dialog loaded on demand. */
@Service()
export class SuggestionDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly logWork = inject(LogWorkHandler);
  private readonly service = inject(SuggestionService);

  /**
   * The suggestion with its responses; resolves with the response written, if any. Yes to a
   * harvest check continues in Log work with Harvest selected.
   */
  async open(gardenId: HortinisUuid, suggestionId: string): Promise<SuggestionDialogResult> {
    const wide = this.device.wide();
    const config = sheetDialogConfig(wide, { gardenId, suggestionId });
    const result = await this.show(wide ? { ...config, width: '860px' } : config);
    if (result === 'harvest') {
      const suggestion = await this.service.get(gardenId, suggestionId);
      if (suggestion) {
        await this.recordHarvest(suggestion);
      }
    }
    return result;
  }

  /** Yes to "Is … ready to harvest?": Log work for the planting, Harvest selected. */
  async recordHarvest(suggestion: Suggestion): Promise<boolean> {
    const { target } = suggestion;
    const space = { id: target.spaceId, gardenId: suggestion.gardenId, name: target.spaceName };
    return this.logWork.logWork(space, { kind: 'planting', plantingId: target.plantingId }, true);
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
