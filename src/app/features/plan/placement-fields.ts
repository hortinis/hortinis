import { Component, inject, input, linkedSignal, model, output } from '@angular/core';
import { type FieldTree, FormField, FormRoot, form, readonly } from '@angular/forms/signals';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type Rectangle } from '../space';
import { metresText, parseMetres } from './metres.rule';
import { type RectangleProblem, roundRectangle } from './plan-geometry.rule';

type Field = keyof Rectangle;
type Texts = Record<Field, string>;

const fields: readonly Field[] = ['x', 'y', 'width', 'length'];

/** What is wrong with one typed measurement, or `undefined`. */
function fieldError(field: Field, text: string): MessageKey | undefined {
  const value = parseMetres(text);
  if (value === undefined) {
    return 'placeNotANumber';
  }
  if (field === 'x' || field === 'y') {
    return value === null ? 'placeNegative' : undefined;
  }
  if (value === null || Math.round(value * 100) <= 0) {
    return field === 'width' ? 'placeWidthZero' : 'placeLengthZero';
  }
  return undefined;
}

/** The message for a rectangle that is outside the garden or overlaps another space. */
export function placementProblemText(language: AppLanguage, problem: RectangleProblem): string {
  const lang = language.language();
  switch (problem.kind) {
    case 'overlap':
      return language.text('overlapsSpace', { space: problem.space.name });
    case 'outside-right':
      return language.text('outsideRight', {
        width: language.text('metres', { value: metresText(problem.gardenWidth, lang) }),
      });
    case 'outside-bottom':
      return language.text('outsideBottom', {
        length: language.text('metres', { value: metresText(problem.gardenLength, lang) }),
      });
    default:
      return language.text('placeNotANumber');
  }
}

/**
 * From left, From top, Width and Length of a space on the plan, in metres with a point or a
 * comma. The rectangle is a model: typing a valid set of measurements moves the shape, and
 * moving the shape rewrites the fields. Save in the parent submits this form, through the
 * button's `form` attribute; it emits `save` with the measurements, or shows each field's
 * error and moves focus to the first.
 */
@Component({
  imports: [FormField, FormRoot, MatError, MatFormField, MatInput, MatLabel],
  selector: 'hortinis-placement-fields',
  styleUrl: './placement-fields.scss',
  templateUrl: './placement-fields.html',
})
export class PlacementFields {
  protected readonly language = inject(AppLanguage);

  readonly rectangle = model.required<Rectangle>();
  /** The `id` of the form element, for the Save button's `form` attribute. */
  readonly formId = input.required<string>();
  /** A save is under way: the fields cannot change. */
  readonly disabled = input(false);
  readonly save = output<Rectangle>();

  protected readonly labels: Record<Field, MessageKey> = {
    x: 'fromLeft',
    y: 'fromTop',
    width: 'widthField',
    length: 'lengthField',
  };
  protected readonly fields = fields;

  /**
   * The typed text of each field. A change of the rectangle rewrites a field only when its
   * number changed, so "1." or "1,50" stay as typed.
   */
  private readonly texts = linkedSignal<{ rectangle: Rectangle; language: string }, Texts>({
    source: () => ({ rectangle: this.rectangle(), language: this.language.language() }),
    computation: ({ rectangle, language }, previous) => {
      const keep = previous && previous.source.language === language ? previous.value : undefined;
      const text = (field: Field) => {
        const typed = keep?.[field];
        return typed !== undefined && parseMetres(typed) === rectangle[field]
          ? typed
          : metresText(rectangle[field], language);
      };
      return { x: text('x'), y: text('y'), width: text('width'), length: text('length') };
    },
  });

  /** Read-only during a save, so focus stays in the field the gardener pressed Enter in. */
  protected readonly placementForm = form(
    this.texts,
    (path) => {
      for (const field of fields) {
        readonly(path[field], () => this.disabled());
      }
    },
    { submission: { action: async (tree) => this.submit(tree) } },
  );

  /** Typing a valid set of measurements moves the shape. */
  protected typed(field: Field, event: Event): void {
    const texts = { ...this.texts(), [field]: (event.target as HTMLInputElement).value };
    if (fields.some((name) => fieldError(name, texts[name]))) {
      return;
    }
    const read = (name: Field) => parseMetres(texts[name]) ?? 0;
    this.rectangle.set(
      roundRectangle({ x: read('x'), y: read('y'), width: read('width'), length: read('length') }),
    );
  }

  protected errorText(kind: string): string {
    return this.language.text(kind as MessageKey);
  }

  private submit(tree: FieldTree<Texts>) {
    const texts = this.texts();
    const errors = fields.flatMap((field) => {
      const kind = fieldError(field, texts[field]);
      return kind ? [{ field, kind }] : [];
    });
    const first = errors[0];
    if (first) {
      tree[first.field]().focusBoundControl();
      return errors.map(({ field, kind }) => ({ kind, fieldTree: tree[field] }));
    }
    this.save.emit(this.rectangle());
    return undefined;
  }
}
