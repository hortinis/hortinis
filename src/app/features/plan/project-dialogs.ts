import { DOCUMENT, inject, Service } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import { Device } from '../../utils/device';
import { Today } from '../../utils/today';
import { type HortinisUuid } from '../../utils/uuid-v7';
import { type CropProject, type ProjectView } from '../crop-project';
import { type Planting } from '../planting';
import { sheetDialogConfig, shortDialogConfig } from '../planting/planting-form/sheet-dialog';
import { PlantingService } from '../planting/planting-service';
import { remainingAmount } from './crop-project.rule';
import { CropProjectService } from './crop-project-service';
import { type ProjectFormData } from './project-form';
import { type ProjectScreenData } from './project-screen';
import { countText, projectName, secondProjectText, windowText } from './project-text';
import { type RecordProjectData, type RecordProjectResult } from './record-project';
import { RecordedMessage, type RecordedMessageData } from './recorded-message';
import { type RescheduleProjectData } from './reschedule-project';

/** How long a message stays, in milliseconds. */
const messageDuration = 6000;

/**
 * Plan a crop, the project screen on a phone, Reschedule, Record and Delete, from any page,
 * with the same dialogs and messages. Dialogs load on demand.
 */
@Service()
export class ProjectDialogs {
  private readonly dialog = inject(MatDialog);
  private readonly device = inject(Device);
  private readonly snackBar = inject(MatSnackBar);
  private readonly language = inject(AppLanguage);
  private readonly today = inject(Today).date;
  private readonly projects = inject(CropProjectService);
  private readonly plantings = inject(PlantingService);
  private readonly document = inject(DOCUMENT);

  /** Plan a crop, or change a project; resolves with it once saved. */
  async form(data: ProjectFormData): Promise<CropProject | undefined> {
    const { ProjectForm: component } = await import('./project-form');
    const wide = this.device.wide();
    const ref = this.dialog.open<InstanceType<typeof component>, ProjectFormData, CropProject>(
      component,
      {
        ...sheetDialogConfig(wide, data),
        autoFocus: 'first-heading',
        width: wide ? '900px' : '100vw',
        maxWidth: wide ? 'calc(100vw - 48px)' : '100vw',
      },
    );
    const project = await firstValueFrom(ref.afterClosed());
    if (project) {
      this.message('projectSaved');
    }
    return project;
  }

  /** The project full screen, on a phone; resolves `'deleted'` when it was deleted there. */
  async open(gardenId: HortinisUuid, projectId: HortinisUuid): Promise<'deleted' | undefined> {
    const { ProjectScreen: component } = await import('./project-screen');
    const data: ProjectScreenData = {
      gardenId,
      projectId,
      change: (view) => this.form({ gardenId, project: view.project }),
      delete: (view) => this.delete(gardenId, view),
      reschedule: (view) => this.reschedule(gardenId, view),
      record: (view) => this.record(gardenId, view),
      planRemaining: (view) => this.planRemaining(gardenId, view),
    };
    const ref = this.dialog.open<InstanceType<typeof component>, ProjectScreenData, 'deleted'>(
      component,
      {
        ...sheetDialogConfig(false, data),
        autoFocus: 'first-heading',
      },
    );
    return firstValueFrom(ref.afterClosed());
  }

  /** Reschedule; resolves with the project once its window changed. */
  async reschedule(gardenId: HortinisUuid, view: ProjectView): Promise<CropProject | undefined> {
    const { RescheduleProject: component } = await import('./reschedule-project');
    const ref = this.dialog.open<
      InstanceType<typeof component>,
      RescheduleProjectData,
      CropProject
    >(component, this.short({ gardenId, view }));
    const project = await firstValueFrom(ref.afterClosed());
    if (project) {
      this.snackBar.open(
        this.language.text('rescheduled', {
          window: windowText(project.window, this.language, this.today()),
        }),
        undefined,
        { duration: messageDuration, panelClass: 'hortinis-snackbar' },
      );
    }
    return project;
  }

  /**
   * "Plan the remaining 20": Plan a crop, filled in from a recorded project. Nothing is saved
   * until the gardener saves it.
   */
  planRemaining(gardenId: HortinisUuid, view: ProjectView): Promise<CropProject | undefined> {
    return this.form({ gardenId, remainderOf: view });
  }

  /**
   * Record sowing or planting; resolves with the planting. When the dialog added it, its
   * message has Undo, which removes the planting and reopens the project; `undone` runs once
   * it has. With fewer seeds or plants than planned, the message also offers to plan the rest,
   * unless another project does. A project already recorded keeps its planting and says so, without Undo.
   */
  async record(
    gardenId: HortinisUuid,
    view: ProjectView,
    undone?: () => void,
  ): Promise<Planting | undefined> {
    const { RecordProject: component } = await import('./record-project');
    // An earlier recording, since undone, may have left a project that plans the rest.
    const second = await this.secondProject(gardenId, view);
    const ref = this.dialog.open<
      InstanceType<typeof component>,
      RecordProjectData,
      RecordProjectResult
    >(component, this.short({ gardenId, view, remainderPlanned: !!second }));
    const result = await firstValueFrom(ref.afterClosed());
    if (!result) {
      return undefined;
    }
    const { planting, added } = result;
    if (!added) {
      this.snackBar.open(
        this.language.text('alreadyRecorded', {
          crop: projectName(view.project, this.language),
          space: view.spaceName,
        }),
        undefined,
        { duration: messageDuration, panelClass: 'hortinis-snackbar' },
      );
      return planting;
    }
    const sown = planting.start === 'sown';
    const crop = projectName(view.project, this.language);
    const space = view.spaceName;
    const undo = () => void this.undoRecording(gardenId, view, planting, undone);
    const remaining = remainingAmount(view.project, planting, second ? [second] : []);
    if (remaining !== undefined && planting.amount !== undefined) {
      this.snackBar.openFromComponent<RecordedMessage, RecordedMessageData>(RecordedMessage, {
        duration: messageDuration,
        panelClass: 'hortinis-snackbar',
        data: {
          text: this.language.text(sown ? 'sownAmountSnack' : 'plantedAmountSnack', {
            amount: countText(planting.start, planting.amount, this.language),
            crop,
            space,
          }),
          planText: this.language.text('planRemaining', {
            count: this.language.number(remaining),
          }),
          plan: () => void this.planFromMessage(gardenId, { ...view, remaining }, planting),
          undo,
        },
      });
      return planting;
    }
    const text = this.language.text(sown ? 'sownSnack' : 'plantedSnack', { crop, space });
    const message = this.snackBar.open(text, this.language.text('undo'), {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
    message.onAction().subscribe(undo);
    return planting;
  }

  /**
   * Removes the recorded planting, which reopens the project with its plan. A second project
   * that plans the rest stays, and the message names it unless it is done too.
   */
  private async undoRecording(
    gardenId: HortinisUuid,
    view: ProjectView,
    planting: Planting,
    undone?: () => void,
  ): Promise<void> {
    let removed = false;
    try {
      removed = (await this.plantings.remove(planting.id)).ok;
    } catch {
      // Nothing was removed, as the message says.
    }
    if (!removed) {
      this.message('undoFailed');
      return;
    }
    undone?.();
    const second = await this.secondProject(gardenId, view);
    if (second && !second.recorded) {
      this.show(
        `${this.language.text('recordingUndone')} ${secondProjectText(second, this.language)}`,
      );
    }
  }

  /**
   * The project that plans the rest of this one, if any. A failed read counts as none: it must
   * not stop recording, and saving the rest still refuses a second one.
   */
  private async secondProject(
    gardenId: HortinisUuid,
    view: ProjectView,
  ): Promise<CropProject | undefined> {
    try {
      return await this.projects.remainderProject(gardenId, view.project.id);
    } catch {
      return undefined;
    }
  }

  /** The message that opened the form is gone, so focus goes to the project it came from. */
  private async planFromMessage(
    gardenId: HortinisUuid,
    view: ProjectView,
    planting: Planting,
  ): Promise<void> {
    const saved = await this.planRemaining(gardenId, view);
    const id = view.project.id;
    const target = [
      saved ? `[data-project-name="${id}"]` : `[data-remaining="${id}"]`,
      `[data-project="${id}"]`,
      `[data-planting="${planting.id}"] button`,
      'h1[tabindex]',
    ]
      .map((selector) => this.document.querySelector<HTMLElement>(selector))
      .find((element) => !!element);
    target?.focus();
  }

  /** Deletes a project not done, at once; resolves with whether it is gone. */
  async delete(gardenId: HortinisUuid, view: ProjectView): Promise<boolean> {
    const result = await this.projects.delete(gardenId, view.project.id);
    // A project another tab already deleted is gone all the same.
    const gone = result.ok || result.failure === 'project-unavailable';
    this.message(gone ? 'projectDeleted' : 'projectDeleteFailed');
    return gone;
  }

  private short<D>(data: D) {
    const wide = this.device.wide();
    return { ...shortDialogConfig(wide, data), width: wide ? '560px' : '100vw' };
  }

  private message(key: MessageKey): void {
    this.show(this.language.text(key));
  }

  private show(text: string): void {
    this.snackBar.open(text, undefined, {
      duration: messageDuration,
      panelClass: 'hortinis-snackbar',
    });
  }
}
