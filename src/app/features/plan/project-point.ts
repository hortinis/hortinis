import { Component, computed, inject, signal } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatInput } from '@angular/material/input';
import { AppLanguage } from '../../localization/app-language';
import { type ProjectPoint } from '../crop-project';
import { type GardenSize } from '../garden';
import { type Rectangle } from '../space';
import { GardenPlan, type PlanSpace } from './garden-plan';
import { metresText, parseMetres } from './metres.rule';
import { pointInMetres, toPoint } from './plan-geometry.rule';

export interface ProjectPointData {
  readonly size: GardenSize;
  readonly spaces: readonly PlanSpace[];
  readonly space: PlanSpace & { rectangle: Rectangle };
  readonly point?: ProjectPoint;
}

/** The chosen point, or none for the whole space; `undefined` when closed. */
export type ProjectPointResult = { point?: ProjectPoint } | undefined;

/**
 * Where in a space a crop goes: tap the zoomed plan or type metres from the garden's top-left
 * corner. Full screen on a phone.
 */
@Component({
  imports: [
    GardenPlan,
    MatButton,
    MatDialogModule,
    MatFormField,
    MatIcon,
    MatIconButton,
    MatInput,
    MatLabel,
  ],
  selector: 'hortinis-project-point',
  styleUrl: './project-point.scss',
  templateUrl: './project-point.html',
})
export class ProjectPointDialog {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<ProjectPointData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<ProjectPointDialog, ProjectPointResult>>(MatDialogRef);

  private readonly start = this.data.point
    ? pointInMetres(this.data.space.rectangle, this.data.point)
    : {
        x: this.data.space.rectangle.x + this.data.space.rectangle.width / 2,
        y: this.data.space.rectangle.y + this.data.space.rectangle.length / 2,
      };
  protected readonly left = signal(metresText(this.start.x, this.language.language()));
  protected readonly top = signal(metresText(this.start.y, this.language.language()));
  protected readonly tried = signal(false);

  /** The typed point in metres, or `undefined` when a field is not a number. */
  protected readonly metres = computed(() => {
    const x = parseMetres(this.left());
    const y = parseMetres(this.top());
    return typeof x === 'number' && typeof y === 'number' ? { x, y } : undefined;
  });
  protected readonly point = computed(() => {
    const metres = this.metres();
    return metres ? toPoint(this.data.space.rectangle, metres.x, metres.y) : undefined;
  });
  protected readonly outside = computed(() => this.tried() && !this.point());

  protected readonly inside = computed(() => {
    const { x, y, width, length } = this.data.space.rectangle;
    const text = (value: number) => metresText(value, this.language.language());
    return this.language.text('pointInside', {
      space: this.data.space.name,
      left: text(x),
      right: text(x + width),
      top: text(y),
      bottom: text(y + length),
    });
  });

  protected picked({ x, y }: { x: number; y: number }): void {
    this.left.set(metresText(x, this.language.language()));
    this.top.set(metresText(y, this.language.language()));
    this.tried.set(true);
  }

  protected use(): void {
    this.tried.set(true);
    const point = this.point();
    if (point) {
      this.dialogRef.close({ point });
    }
  }

  protected wholeSpace(): void {
    this.dialogRef.close({});
  }
}
