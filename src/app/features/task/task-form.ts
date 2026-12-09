import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { form, FormField, FormRoot, validate } from '@angular/forms/signals';
import { MatButton } from '@angular/material/button';
import { MatOptgroup, MatOption } from '@angular/material/core';
import { MatError, MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { MatSelect, MatSelectTrigger } from '@angular/material/select';
import { AppLanguage, type Language } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { type CommandResult } from '../../utils/command-result';
import { type LocalDate } from '../../utils/local-date.rule';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type WorkTarget } from '../activity';
import { targetText } from '../activity/target-text.rule';
import { type GardenPlanting, type PlantName } from '../planting';
import { plantNameText } from '../planting/crop-search.rule';
import { type Space } from '../space';
import { type Task, type TaskInput } from '../task';
import { type TaskWhy, WhyTask } from '../suggestion/why-task';
import { dueDateAllowed } from './due-date.rule';
import { DueDateField } from './due-date-field';
import { type TaskFailure } from './task-service';

/** Saves the form's task; the page that shows the form runs the command. */
export type SaveTask = (input: TaskInput) => Promise<CommandResult<TaskFailure>>;

interface TaskModel {
  title: string;
  due: LocalDate | null;
  /** `''` for no target, `space:<id>` or `planting:<id>`. */
  target: string;
}

/** A name part of a planting option, with the language of a catalog name shown in the other one. */
interface NamePart {
  text: string;
  language?: Language;
}

function targetKey(target: Task['target']): string {
  if (!target) {
    return '';
  }
  return target.kind === 'space' ? `space:${target.spaceId}` : `planting:${target.plantingId}`;
}

function workTarget(key: string): WorkTarget | undefined {
  const [kind, id] = key.split(':') as [string, HortinisUuid | undefined];
  if (!id) {
    return undefined;
  }
  return kind === 'space' ? { kind: 'space', spaceId: id } : { kind: 'planting', plantingId: id };
}

/**
 * The fields and buttons of Add a task and Change task, in the phone dialog and the desktop
 * panel. Task is required; the due date is today or later, or the task's stored date; For is
 * nothing, a whole space or one of its plantings.
 */
@Component({
  imports: [
    DueDateField,
    FormField,
    FormRoot,
    MatButton,
    MatError,
    MatFormField,
    MatHint,
    MatIcon,
    MatInput,
    MatLabel,
    MatOptgroup,
    MatOption,
    MatSelect,
    MatSelectTrigger,
    MatExpansionModule,
    WhyTask,
  ],
  selector: 'hortinis-task-form',
  styleUrl: './task-form.scss',
  templateUrl: './task-form.html',
})
export class TaskForm implements OnInit {
  protected readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly injector = inject(Injector);

  /** The task to change, or `undefined` to add one. */
  readonly task = input<Task>();
  readonly spaces = input<readonly Space[]>([]);
  readonly plantings = input<readonly GardenPlanting[]>([]);
  readonly save = input.required<SaveTask>();
  /** Whether the form offers Cancel. */
  readonly cancellable = input(true);
  /** The saved explanation of a task made from a suggestion. */
  readonly why = input<TaskWhy>();

  readonly cancelled = output();
  readonly deleted = output();

  private readonly titleInput = viewChild.required<ElementRef<HTMLInputElement>>('titleInput');
  private readonly alertElement = viewChild<ElementRef<HTMLElement>>('alert');

  /** The failure shown above the buttons; `failed` when the write threw. */
  protected readonly failure = signal<TaskFailure | 'failed' | null>(null);

  /** Filled from `task` once the inputs are set; the page shows a new form for another task. */
  private readonly model = signal<TaskModel>({ title: '', due: null, target: '' });
  protected readonly taskForm = form(
    this.model,
    (task) => {
      validate(task.title, ({ value }) => (value().trim() ? undefined : { kind: 'title-blank' }));
      validate(task.due, ({ value }) =>
        dueDateAllowed(value() ?? undefined, this.today(), this.task()?.due)
          ? undefined
          : { kind: 'due-date-past' },
      );
    },
    {
      submission: {
        action: async (fields) => {
          this.failure.set(null);
          try {
            const result = await this.save()(this.taskInput());
            if (result.ok) {
              return undefined;
            }
            if (result.failure === 'title-blank') {
              return { kind: result.failure, fieldTree: fields.title };
            }
            if (result.failure === 'due-date-past') {
              return { kind: result.failure, fieldTree: fields.due };
            }
            this.failure.set(result.failure);
          } catch {
            this.failure.set('failed');
          }
          afterNextRender(() => this.alertElement()?.nativeElement.focus(), {
            injector: this.injector,
          });
          return undefined;
        },
        onInvalid: () => this.taskForm().errorSummary()[0]?.fieldTree().focusBoundControl(),
      },
    },
  );

  /** The spaces with their plantings, for the For field. */
  protected readonly groups = computed(() =>
    this.spaces().map((space) => ({
      space,
      plantings: this.plantings()
        .filter(({ planting }) => planting.spaceId === space.id)
        .map(({ planting }) => planting),
    })),
  );

  /** The closed For field: the target in full, so two Basils are never confused. */
  protected readonly targetLabel = computed(() => {
    const key = this.taskForm.target().value();
    const language = this.language.language();
    if (!key) {
      return this.language.text('noTarget');
    }
    const target = this.task()?.target;
    if (target && targetKey(target) === key) {
      return targetText(target, language);
    }
    const [kind, id] = key.split(':');
    if (kind === 'space') {
      return this.spaces().find((space) => space.id === id)?.name ?? '';
    }
    const found = this.plantings().find(({ planting }) => planting.id === id);
    if (!found) {
      return '';
    }
    const { planting, spaceName } = found;
    return [...this.nameParts(planting).map(({ text }) => text), spaceName].join(' · ');
  });

  protected readonly alertKey = computed<MessageKey | null>(() => {
    switch (this.failure()) {
      case null:
        return null;
      case 'space-unavailable':
        return 'spaceUnavailable';
      case 'planting-unavailable':
        return 'plantingUnavailable';
      case 'task-unavailable':
        return 'taskUnavailable';
      case 'garden-unavailable':
        return 'gardenUnavailable';
      default:
        return 'taskSaveFailed';
    }
  });

  ngOnInit(): void {
    const task = this.task();
    if (task) {
      this.model.set({ title: task.title, due: task.due ?? null, target: targetKey(task.target) });
    }
  }

  /** Moves focus to Task, for the desktop panel once it shows a new form. */
  focusTitle(): void {
    this.titleInput().nativeElement.focus();
  }

  protected chooseTarget(key: string): void {
    this.taskForm.target().value.set(key);
    this.taskForm.target().markAsTouched();
  }

  protected targetValue(kind: 'space' | 'planting', id: HortinisUuid): string {
    return `${kind}:${id}`;
  }

  /** The crop and variety of a planting option, each tagged when shown in the other language. */
  protected nameParts(planting: { crop: PlantName; variety?: PlantName }): NamePart[] {
    const language = this.language.language();
    return [planting.crop, ...(planting.variety ? [planting.variety] : [])].map((name) => {
      const part = plantNameText(name, language);
      return part.language && part.language !== language ? part : { text: part.text };
    });
  }

  protected tagLabel(language: Language): string {
    return this.language.text(language === 'fr' ? 'frenchName' : 'englishName');
  }

  private taskInput(): TaskInput {
    const { title, due, target } = this.model();
    const input: TaskInput = { title };
    if (due) {
      input.due = due;
    }
    const work = workTarget(target);
    if (work) {
      input.target = work;
    }
    return input;
  }
}
