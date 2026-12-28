import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { FormField, FormRoot, form } from '@angular/forms/signals';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatCheckbox } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { dateLocale } from '../../utils/day-text.rule';
import { Device } from '../../utils/device';
import { isYearlyDay } from '../../utils/local-date.rule';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type LastFrost as Answer } from '../garden';
import { GardenService } from '../garden/garden-service';
import { closeOnBack } from '../guide/close-watcher';
import { FrostLookup, type Town } from './frost-lookup';
import { yearlyDayText } from './last-frost.rule';

export interface LastFrostData {
  readonly gardenId: HortinisUuid;
  readonly lastFrost?: Answer;
}

/** `saved` once the answer is saved or removed. */
export type LastFrostResult = 'saved' | undefined;

type Step = 'hand' | 'town' | 'which' | 'wait' | 'result';

/** Why a lookup gave nothing; it is shown above the town. */
type Problem = 'no-answer' | 'not-found' | 'southern' | 'no-result';

/**
 * The garden's last spring frost: a day and month by hand, "No spring frost here", or a date
 * looked up from a town (ADR-0027). The lookup sends nothing before Search, nothing more before
 * a town is chosen, and saves nothing before the gardener accepts its result. Full screen on a
 * phone, a dialog on a larger screen.
 */
@Component({
  host: {
    '(keydown.escape)': 'escape($event)',
    '(window:online)': 'online.set(true)',
    '(window:offline)': 'online.set(false)',
  },
  imports: [
    FormField,
    FormRoot,
    MatButton,
    MatCheckbox,
    MatDialogModule,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
    MatOption,
    MatSelect,
    MatSuffix,
    NgTemplateOutlet,
  ],
  selector: 'hortinis-last-frost',
  styleUrl: './last-frost.scss',
  templateUrl: './last-frost.html',
})
export class LastFrost {
  protected readonly language = inject(AppLanguage);
  protected readonly device = inject(Device);
  protected readonly data = inject<LastFrostData>(MAT_DIALOG_DATA);
  private readonly dialog = inject<MatDialogRef<LastFrost, LastFrostResult>>(MatDialogRef);
  private readonly gardens = inject(GardenService);
  private readonly lookup = inject(FrostLookup);
  private readonly injector = inject(Injector);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  private readonly lists = viewChildren(MatSelect);
  /** The lists closed with the phone's Back. */
  private readonly listsClosed = signal(0);

  protected readonly step = signal<Step>('hand');
  protected readonly online = signal(inject(DOCUMENT).defaultView?.navigator.onLine !== false);
  protected readonly saving = signal(false);
  protected readonly saveFailed = signal(false);

  // By hand
  private readonly savedDate =
    this.data.lastFrost?.kind === 'date' ? this.data.lastFrost : undefined;
  private readonly hand = signal<{ day: number | null; month: number | null; none: boolean }>({
    day: this.savedDate?.day ?? null,
    month: this.savedDate?.month ?? null,
    none: this.data.lastFrost?.kind === 'none',
  });
  protected readonly handForm = form(this.hand);
  protected readonly months = computed(() => {
    const format = new Intl.DateTimeFormat(dateLocale(this.language.language()), {
      month: 'long',
      timeZone: 'UTC',
    });
    return Array.from({ length: 12 }, (_, month) => format.format(Date.UTC(2001, month, 1)));
  });
  /** The days the chosen month has every year. */
  protected readonly days = computed(() => {
    const month = this.hand().month ?? 1;
    return Array.from({ length: 31 }, (_, index) => index + 1).filter((day) =>
      isYearlyDay(month, day),
    );
  });
  /** What Save saves: an unchanged answer keeps its origin, another one is the gardener's. */
  protected readonly answer = computed<Answer | undefined>(() => {
    const { day, month, none } = this.hand();
    const saved = this.data.lastFrost;
    if (none) {
      return saved?.kind === 'none' ? saved : { kind: 'none', origin: 'gardener' };
    }
    if (saved?.kind === 'date' && saved.day === day && saved.month === month) {
      return saved;
    }
    return day && month ? { kind: 'date', month, day, origin: 'gardener' } : undefined;
  });
  /** Where the saved date comes from, while the fields still show it. */
  protected readonly savedOrigin = computed(() =>
    this.savedDate && this.answer() === this.savedDate ? this.savedDate.origin : undefined,
  );

  // Lookup
  private readonly townModel = signal({ name: '' });
  protected readonly townForm = form(this.townModel, {
    submission: {
      // The form does not wait for the answer, so a cancelled search can be sent again at once.
      action: async () => {
        void this.search();
        return undefined;
      },
    },
  });
  protected readonly townName = computed(() => this.townModel().name.trim());
  /** The name last searched. */
  protected readonly searched = signal('');
  protected readonly towns = signal<Town[]>([]);
  protected readonly chosen = signal<Town | undefined>(undefined);
  /** "Mérignac (Gironde, Nouvelle-Aquitaine, France)": several towns can share a name. */
  protected readonly townText = computed(() => {
    const town = this.chosen();
    return town?.region ? `${town.name} (${town.region})` : town?.name;
  });
  protected readonly problem = signal<Problem | null>(null);
  protected readonly waitingFor = signal<'towns' | 'date'>('towns');
  /** The answer found, not saved yet. */
  protected readonly result = signal<Answer | undefined>(undefined);
  protected readonly resultDate = computed(() => {
    const result = this.result();
    return result?.kind === 'date'
      ? yearlyDayText(result.month, result.day, dateLocale(this.language.language()))
      : '';
  });
  /** The request under way. */
  private request: AbortController | undefined;

  protected readonly problemKeys: Record<Problem, MessageKey> = {
    'no-answer': 'frostNoAnswer',
    'not-found': 'townNotFound',
    southern: 'frostSouthern',
    'no-result': 'frostMissingData',
  };
  protected readonly titleKey = computed<MessageKey>(() => {
    const step = this.step();
    if (step === 'which') {
      return 'whichTown';
    }
    return step === 'hand' || (step === 'result' && this.resultDate()) ? 'lastFrost' : 'lookUpTown';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.abort());
    // The phone's Back closes an open list, or goes one step back. A watcher works once, so each
    // step and each closed list needs a new one.
    effect((cleanup) => {
      this.step();
      this.listsClosed();
      if (!this.device.wide() && !this.saving()) {
        cleanup(closeOnBack(() => this.closeListOrBack()));
      }
    });
  }

  /** Shows a step and moves focus to its title. */
  protected show(step: Step): void {
    this.step.set(step);
    this.saveFailed.set(false);
    // While waiting, Escape cancels the request instead and a click outside does nothing.
    this.dialog.disableClose = step === 'wait';
    if (step === 'hand') {
      this.problem.set(null);
    }
    afterNextRender(() => this.title().nativeElement.focus(), { injector: this.injector });
  }

  /** One step back. While waiting it cancels the request; from the first step it closes. */
  protected back(): void {
    switch (this.step()) {
      case 'hand':
        this.close();
        break;
      case 'town':
        this.show('hand');
        break;
      case 'which':
        this.show('town');
        break;
      case 'wait':
        this.request?.abort();
        this.show(this.waitingFor() === 'towns' ? 'town' : 'which');
        break;
      case 'result':
        this.show('which');
        break;
    }
  }

  private closeListOrBack(): void {
    const open = this.lists().find((list) => list.panelOpen);
    if (open) {
      open.close();
      this.listsClosed.update((count) => count + 1);
    } else {
      this.back();
    }
  }

  protected close(): void {
    this.dialog.close();
  }

  protected escape(event: Event): void {
    if (this.step() === 'wait') {
      event.preventDefault();
      event.stopPropagation();
      this.back();
    }
  }

  // By hand: a date and "No spring frost here" exclude each other.

  protected dayChanged(): void {
    this.hand.update((hand) => ({ ...hand, none: false }));
  }

  /** A day the new month does not have is cleared. */
  protected monthChanged(): void {
    this.hand.update(({ day, month }) => ({
      day: day && month && isYearlyDay(month, day) ? day : null,
      month,
      none: false,
    }));
  }

  protected noneChanged(): void {
    if (this.hand().none) {
      this.hand.set({ day: null, month: null, none: true });
    }
  }

  // Lookup

  private async search(): Promise<void> {
    const name = this.townName();
    if (!name || !this.online() || this.step() !== 'town') {
      return;
    }
    // Try again after the temperatures failed reads them for the same town.
    const readingFailed = this.problem() === 'no-answer' && this.waitingFor() === 'date';
    if (readingFailed && name === this.searched()) {
      await this.readFrost();
      return;
    }
    this.searched.set(name);
    const cancel = this.wait('towns');
    const found = await this.lookup.towns(name, this.language.language(), cancel);
    if (cancel.aborted) {
      return;
    }
    if (!found.ok) {
      this.fail(found.failure);
    } else if (!found.value.length) {
      this.fail('not-found');
    } else {
      this.towns.set(found.value);
      this.chosen.set(found.value[0]);
      this.show('which');
    }
  }

  protected async readFrost(): Promise<void> {
    const town = this.chosen();
    if (!town) {
      return;
    }
    const cancel = this.wait('date');
    const read = await this.lookup.lastFrost(town, cancel);
    if (cancel.aborted) {
      return;
    }
    if (!read.ok) {
      this.fail(read.failure);
    } else if (read.value.kind === 'no-result') {
      this.fail('no-result');
    } else {
      this.result.set({ ...read.value, origin: 'open-meteo' });
      this.show('result');
    }
  }

  private wait(waitingFor: 'towns' | 'date'): AbortSignal {
    this.request = new AbortController();
    this.problem.set(null);
    this.waitingFor.set(waitingFor);
    this.show('wait');
    return this.request.signal;
  }

  /** Back to the town, with what went wrong. */
  private fail(problem: Problem): void {
    this.problem.set(problem);
    this.show('town');
  }

  /** Saves the answer, or removes the saved one with `undefined`, and closes. */
  protected async save(answer: Answer | undefined): Promise<void> {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.saveFailed.set(false);
    // Escape and the backdrop wait while the answer is written.
    this.dialog.disableClose = true;
    let ok: boolean;
    try {
      ok = (await this.gardens.setLastFrost(this.data.gardenId, answer)).ok;
    } catch {
      ok = false;
    }
    this.saving.set(false);
    this.dialog.disableClose = false;
    if (ok) {
      this.dialog.close('saved');
    } else {
      this.saveFailed.set(true);
    }
  }
}
