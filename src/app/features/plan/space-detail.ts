import { Component, inject, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { Today } from '../../utils/today';
import { type GardenSize } from '../garden';
import { type Planting } from '../planting';
import { plantingText } from '../planting/planting-form/planting-model';
import { type PlanSpace } from './garden-plan';
import { sizeText } from './metres.rule';

/**
 * What a space holds now: its plantings not cleared, and the way to put it on the plan or move
 * it. The phone shows it in a sheet, the desktop in the Plan page's side panel.
 */
@Component({
  imports: [MatButton, MatIcon],
  selector: 'hortinis-space-detail',
  styleUrl: './space-detail.scss',
  templateUrl: './space-detail.html',
})
export class SpaceDetail {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  readonly space = input.required<PlanSpace>();
  /** Its plantings not cleared; `undefined` while they load. */
  readonly plantings = input<readonly Planting[] | undefined>();
  /** The garden's size; without one, a space cannot be put on the plan. */
  readonly size = input<GardenSize | undefined>();
  /** The `id` of the heading, for the sheet's label. */
  readonly headingId = input('space-detail-heading');
  /** Desktop: Open in the walk beside the buttons, and the buttons above the plantings. */
  readonly wide = input(false);
  readonly place = output();
  readonly openWalk = output();

  protected subtitle(): string {
    const rectangle = this.space().rectangle;
    return rectangle
      ? this.language.text('onPlanSize', {
          size: sizeText(rectangle.width, rectangle.length, this.language.language()),
        })
      : this.language.text('notOnPlan');
  }

  protected name(planting: Planting): string {
    return plantingText(planting, this.language.language());
  }

  protected started(planting: Planting): string {
    return this.language.text(planting.start === 'sown' ? 'sownOn' : 'plantedOn', {
      date: dayText(planting.date, dateLocale(this.language.language()), this.today()),
    });
  }
}
