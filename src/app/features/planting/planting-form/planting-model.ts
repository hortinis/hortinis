import { type FieldTree, schema, validate } from '@angular/forms/signals';
import { type Language } from '../../../localization/app-language';
import { type LocalDate } from '../../../utils/local-date.rule';
import { type HortinisUuid } from '../../../utils/uuid-v7';
import {
  type Planting,
  type PlantingInput,
  type PlantingStart,
  type PlantName,
} from '../../planting';
import { plantNameText } from '../crop-search.rule';
import { type PlantingFailure } from '../planting-service';
import { parseAmount } from './amount.rule';

/** What the planting form edits. A typed name without a catalog choice is an own name. */
export interface PlantingModel {
  cropText: string;
  /** The catalog crop chosen for `cropText`, or `null` for an own name. */
  crop: PlantName | null;
  varietyText: string;
  /** The catalog variety chosen for `varietyText`, or `null` for an own name. */
  variety: PlantName | null;
  start: PlantingStart | null;
  /** The number of seeds or plants as typed; empty for none. */
  amount: string;
  date: LocalDate;
  spaceId: HortinisUuid;
}

export function newPlantingModel(spaceId: HortinisUuid, today: LocalDate): PlantingModel {
  return {
    cropText: '',
    crop: null,
    varietyText: '',
    variety: null,
    start: null,
    amount: '',
    date: today,
    spaceId,
  };
}

export function plantingModel(planting: Planting, language: Language): PlantingModel {
  const { crop, variety } = planting;
  return {
    cropText: plantNameText(crop, language).text,
    crop: crop.source === 'catalog' ? crop : null,
    varietyText: variety ? plantNameText(variety, language).text : '',
    variety: variety?.source === 'catalog' ? variety : null,
    start: planting.start,
    amount: planting.amount === undefined ? '' : String(planting.amount),
    date: planting.date,
    spaceId: planting.spaceId,
  };
}

/** The command input of a valid model. */
export function plantingInput(model: PlantingModel, language: Language): PlantingInput {
  const input: PlantingInput = {
    spaceId: model.spaceId,
    crop: model.crop ?? { source: 'own', name: model.cropText },
    start: model.start ?? 'sown',
    date: model.date,
  };
  const variety = model.variety ?? { source: 'own', name: model.varietyText };
  if (variety.source === 'catalog' || variety.name.trim()) {
    input.variety = variety;
  }
  const amount = parseAmount(model.amount, language);
  if (amount) {
    input.amount = amount;
  }
  return input;
}

/** A crop or a crop and its variety as one line: "Tomato · Sun Gold". */
export function plantingText(
  planting: { crop: PlantName; variety?: PlantName },
  language: Language,
): string {
  const crop = plantNameText(planting.crop, language).text;
  return planting.variety ? `${crop} · ${plantNameText(planting.variety, language).text}` : crop;
}

/**
 * A crop is required, Sown or Planted has no default, an amount is a whole number, and the day is not in the future nor,
 * for a cleared planting, after its cleared day.
 */
export function plantingSchema(
  today: () => LocalDate,
  language: () => Language,
  cleared?: LocalDate,
) {
  return schema<PlantingModel>((planting) => {
    validate(planting.cropText, ({ value }) =>
      value().trim() ? undefined : { kind: 'crop-blank' },
    );
    validate(planting.start, ({ value }) => (value() ? undefined : { kind: 'start-required' }));
    validate(planting.amount, ({ value }) =>
      parseAmount(value(), language()) === undefined ? { kind: 'amount-invalid' } : undefined,
    );
    validate(planting.date, ({ value }) =>
      value() > today()
        ? { kind: 'date-in-future' }
        : cleared && value() > cleared
          ? { kind: 'date-after-cleared' }
          : undefined,
    );
  });
}

/** The field error of a refused planting command; other failures are dialog errors. */
export function plantingFieldError(failure: PlantingFailure, fields: FieldTree<PlantingModel>) {
  if (failure === 'crop-blank') {
    return { kind: failure, fieldTree: fields.cropText };
  }
  if (failure === 'amount-invalid') {
    return { kind: failure, fieldTree: fields.amount };
  }
  if (failure === 'date-in-future' || failure === 'date-after-cleared') {
    return { kind: failure, fieldTree: fields.date };
  }
  return undefined;
}
