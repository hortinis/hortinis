import { inject, Service } from '@angular/core';
import { MatDialog, type MatDialogConfig } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { Device } from '../../utils/device';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { sheetDialogConfig } from '../planting/planting-form/sheet-dialog';
import { type Forecast } from '../forecast';
import { type ForecastFormData, type ForecastFormResult } from './forecast-form';
import { type ForecastViewData } from './forecast-view';

/** The forecast view's width on a larger screen, for the planting tables. */
const viewWidth = '940px';

/**
 * The view first focuses its date heading. It is read live, so the view also focuses it
 * once it is shown.
 */
export const viewFocus = '[data-focus="date"]';

/**
 * Opens the forecast form and view, loaded on demand. The view stacks the form over itself
 * to edit, and the form stacks the example over itself. Each dialog returns focus to what
 * opened it: the forecast line, the view or the form.
 */
@Service()
export class ForecastDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);

  /** From the line with no forecast: the form, then the view once saved. */
  async enter(gardenId: HortinisUuid, gardenName: string): Promise<void> {
    if (await this.form(gardenId, gardenName)) {
      await this.view(gardenId, gardenName);
    }
  }

  /** From the line with a forecast: the forecast view. */
  async view(gardenId: HortinisUuid, gardenName: string): Promise<void> {
    await this.showView({
      gardenId,
      enter: (forecast) => this.form(gardenId, gardenName, forecast),
    });
  }

  /** Enter or Edit forecast; resolves `true` once saved. */
  private async form(
    gardenId: HortinisUuid,
    gardenName: string,
    forecast?: Forecast,
  ): Promise<boolean> {
    const data: ForecastFormData = forecast
      ? { gardenId, gardenName, forecast }
      : { gardenId, gardenName, example: () => this.showView({ gardenId, example: true }) };
    const wide = this.device.wide();
    const config: MatDialogConfig<ForecastFormData> = {
      data,
      autoFocus: 'first-heading',
      panelClass: wide ? 'hortinis-dialog' : ['hortinis-dialog', 'hortinis-bottom-dialog'],
      width: wide ? '600px' : '100vw',
      maxWidth: wide ? undefined : '100vw',
      maxHeight: 'calc(100dvh - 48px)',
      position: wide ? undefined : { bottom: '0' },
    };
    const { ForecastForm: component } = await import('./forecast-form');
    const ref = this.dialog.open<
      InstanceType<typeof component>,
      ForecastFormData,
      ForecastFormResult
    >(component, config);
    return (await firstValueFrom(ref.afterClosed())) === 'saved';
  }

  private async showView(data: ForecastViewData): Promise<void> {
    const wide = this.device.wide();
    const config = { ...sheetDialogConfig(wide, data), autoFocus: viewFocus };
    const { ForecastView: component } = await import('./forecast-view');
    const ref = this.dialog.open(
      component,
      wide ? { ...config, width: viewWidth, maxHeight: 'calc(100dvh - 56px)' } : config,
    );
    await firstValueFrom(ref.afterClosed());
  }
}
