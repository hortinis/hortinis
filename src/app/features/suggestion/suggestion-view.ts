import {
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialogActions, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale, dayText } from '../../utils/day-text.rule';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { targetText } from '../activity/target-text.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { type CatalogEvidence, type Observation, type Suggestion } from '../suggestion';
import { EvidenceBlocks } from './evidence-blocks';
import {
  type SuggestionAlert,
  type SuggestionResponse,
  suggestionTitle,
} from './suggestion-responses';

/**
 * A suggestion with its explanation and the four responses. `sheet` fills a dialog: full
 * screen on a phone with the two main responses in the footer, or two columns on a larger
 * screen. `panel` fits the Tasks side panel, its responses first.
 */
@Component({
  imports: [
    EvidenceBlocks,
    MatButton,
    MatDialogActions,
    MatDialogContent,
    MatDialogTitle,
    MatIcon,
    MatIconButton,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-suggestion-view',
  styleUrl: './suggestion-view.scss',
  templateUrl: './suggestion-view.html',
})
export class SuggestionView {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;

  /** The suggestion, or `undefined` once it is gone. */
  readonly suggestion = input<Suggestion>();
  readonly evidence = input<CatalogEvidence>();
  readonly evidenceFailed = input(false);
  /** The day of the check just saved, for the "Saved" line. */
  readonly saved = input<LocalDate | null>(null);
  readonly busy = input<SuggestionResponse | null>(null);
  readonly failed = input<SuggestionResponse | null>(null);
  readonly alert = input<SuggestionAlert | null>(null);
  readonly layout = input<'phone' | 'wide' | 'panel'>('phone');
  /** The suggestion could not be read: an error with Try again replaces it. */
  readonly readFailed = input(false);
  /** Whether the header offers Back (to Log work) instead of Close. */
  readonly canGoBack = input(false);

  readonly respond = output<SuggestionResponse>();
  readonly closed = output();
  readonly back = output();
  readonly retry = output();

  private readonly title = viewChild<ElementRef<HTMLElement>>('title');

  protected readonly titleText = computed(() => {
    const suggestion = this.suggestion();
    return suggestion
      ? suggestionTitle(suggestion, this.language)
      : this.language.text('suggestion');
  });

  /** The Dry check the suggestion rests on: its latest one. */
  protected readonly observation = computed<Observation | undefined>(() => {
    const suggestion = this.suggestion();
    return (
      suggestion && { check: suggestion.check, observation: 'dry', date: suggestion.observedOn }
    );
  });

  protected readonly context = computed(() => {
    const target = this.suggestion()?.target;
    return target ? targetText(target, this.language.language()) : '';
  });

  protected readonly savedLine = computed(() => {
    const saved = this.saved();
    if (!saved) {
      return '';
    }
    const today = this.today();
    return saved === today
      ? this.language.text('savedDryToday')
      : this.language.text('savedDryOn', {
          date: dayText(saved, dateLocale(this.language.language()), today),
        });
  });

  protected readonly dismissHint = computed(() => {
    const target = this.suggestion()?.target;
    return target
      ? this.language.text('dismissHint', {
          name: plantingText(target, this.language.language()),
          space: target.spaceName,
        })
      : '';
  });

  /** The responses in the order the wide layouts show them, with their consequence. */
  protected readonly responses: readonly {
    response: SuggestionResponse;
    label: MessageKey;
    hint?: MessageKey;
    icon: string;
  }[] = [
    { response: 'record', label: 'recordWatering', hint: 'recordWateringHint', icon: 'water' },
    { response: 'accept', label: 'addToTasks', hint: 'addToTasksHint', icon: 'tasks' },
    { response: 'remind', label: 'remindLater', hint: 'remindHint', icon: 'bell' },
    { response: 'dismiss', label: 'doesNotApply', icon: 'close' },
  ];

  /** Moves focus to the title, when the view replaces another step. */
  focusTitle(): void {
    this.title()?.nativeElement.focus();
  }

  /** A tap while a response is written does nothing: the buttons stay focusable meanwhile. */
  protected choose(response: SuggestionResponse): void {
    if (!this.busy()) {
      this.respond.emit(response);
    }
  }

  protected label(response: SuggestionResponse, label: MessageKey): string {
    if (this.busy() === response) {
      return this.language.text(response === 'accept' ? 'adding' : 'saving');
    }
    return this.language.text(label);
  }

  protected hint(hint: MessageKey | undefined): string {
    return hint ? this.language.text(hint) : this.dismissHint();
  }
}
