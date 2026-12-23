import { Component, inject } from '@angular/core';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { AppLanguage } from '../../localization/app-language';
import { type GuideSectionId } from '../guide';
import { GuideSectionList, type SectionOption } from './guide-section-list';

export interface GuideSectionsData {
  sections: readonly SectionOption[];
  current: GuideSectionId;
}

/** Phone bottom sheet with the guide's sections. Closes with the chosen one. */
@Component({
  imports: [GuideSectionList],
  selector: 'hortinis-guide-sections',
  styles: `
    .handle {
      width: 36px;
      height: 4px;
      margin: 12px auto 8px;
      border-radius: 2px;
      background: var(--mat-sys-outline);
    }

    h2 {
      margin: 0;
      padding: 8px 12px;
      font: 400 1.375rem/1.75rem system-ui;
      letter-spacing: normal;
    }

    :host {
      display: block;
      padding-bottom: calc(env(safe-area-inset-bottom) + 8px);
    }
  `,
  template: `
    <div class="handle" aria-hidden="true"></div>
    <h2>{{ language.text('guideSections') }}</h2>
    <hortinis-guide-section-list
      [sections]="data.sections"
      [current]="data.current"
      (choose)="sheet.dismiss($event)"
    />
  `,
})
export class GuideSections {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<GuideSectionsData>(MAT_BOTTOM_SHEET_DATA);
  protected readonly sheet =
    inject<MatBottomSheetRef<GuideSections, GuideSectionId>>(MatBottomSheetRef);
}
