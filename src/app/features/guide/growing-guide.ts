import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogClose } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AppLanguage } from '../../localization/app-language';
import { type MessageKey } from '../../localization/messages.en';
import {
  type GuideDescription,
  type GuideDetail,
  type GuidePart,
  type GuideScopeGroup,
  type GuideSectionId,
  type GuideSource,
  type GuideTrait,
  type GuideValue,
} from '../guide';
import { displayName, plantNameText } from '../planting/crop-search.rule';
import { plantingText } from '../planting/planting-form/planting-model';
import { type CatalogText, type EvidenceScope } from '../suggestion';
import { CatalogEvidenceService, type EvidencePlanting } from '../suggestion/catalog-evidence';
import { type Shown, shownText } from '../suggestion/catalog-text';
import { closeOnBack } from './close-watcher';
import { relationshipKeys, sectionKeys, strengthKeys } from './guide-labels';
import { GuideSectionList, type SectionOption } from './guide-section-list';
import { GuideSections, type GuideSectionsData } from './guide-sections';
import {
  codeText,
  detailLabel,
  detailText,
  type DetailText,
  traitName,
  traitValue,
} from './guide-text';

export interface GrowingGuideData extends EvidencePlanting {
  /** The side sheet of a larger screen, with its section list beside the text. */
  wide: boolean;
}

/** Why there is no guide: an icon, a heading and what to do next. */
interface GuideMessage {
  icon: string;
  heading: string;
  text: string;
}

const sectionIcons: Record<GuideSectionId, string> = {
  care: 'hortinis:care',
  watering: 'hortinis:water',
  feeding: 'hortinis:feed',
  harvest: 'hortinis:harvest',
  spacing: 'hortinis:ruler',
  site: 'hortinis:sun',
  traits: 'hortinis:tag',
};

const scopeKeys: Record<EvidenceScope, MessageKey> = {
  variety: 'scopeVariety',
  crop: 'scopeCrop',
  'broader-crop': 'scopeBroaderCrop',
};

/**
 * The growing guide of a crop and variety: what the active catalog says, shown as written with
 * its source and review status, or why there is nothing (ADR-0025). It is read-only.
 */
@Component({
  imports: [GuideSectionList, MatButton, MatDialogClose, MatIcon, MatIconButton, NgTemplateOutlet],
  selector: 'hortinis-growing-guide',
  styleUrl: './growing-guide.scss',
  templateUrl: './growing-guide.html',
})
export class GrowingGuide {
  protected readonly language = inject(AppLanguage);
  protected readonly data = inject<GrowingGuideData>(MAT_DIALOG_DATA);
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly injector = inject(Injector);

  protected readonly read = inject(CatalogEvidenceService).guide(() => this.data);
  protected readonly scopeKeys = scopeKeys;
  protected readonly sectionIcons = sectionIcons;

  protected readonly name = computed(() => plantingText(this.data, this.language.language()));
  protected readonly guide = computed(() => {
    const guide = this.read.value();
    return guide?.status === 'guide' ? guide : undefined;
  });
  /** The active release, once, at the top. */
  protected readonly release = computed(() => {
    const guide = this.read.value();
    return guide && guide.status !== 'no-catalog' ? guide.release : undefined;
  });

  protected readonly options = computed<SectionOption[]>(() =>
    (this.guide()?.sections ?? []).map(({ id, scopes }) => ({
      id,
      icon: sectionIcons[id],
      name: this.sectionName(id),
      count: scopes.reduce((count, { items }) => count + items.length, 0),
    })),
  );
  private readonly reached = signal<GuideSectionId | undefined>(undefined);
  /** The section being read: the one at the top of the text. */
  protected readonly current = computed(
    () => this.options().find(({ id }) => id === this.reached()) ?? this.options()[0],
  );
  protected readonly position = computed(() => {
    const options = this.options();
    const current = this.current();
    return this.language.text('guideSectionOf', {
      i: this.language.number(current ? options.indexOf(current) + 1 : 0),
      n: this.language.number(options.length),
    });
  });

  protected readonly note = computed(() => {
    const note = this.guide()?.note;
    const keys = {
      'own-variety': 'guideOwnVariety',
      'missing-variety': 'guideVarietyGone',
      'nothing-on-variety': 'guideVarietyNothing',
      'missing-crop': 'guideCropGoneVariety',
    } as const;
    return note && this.data.variety
      ? this.language.text(keys[note], {
          crop: plantNameText(this.data.crop, this.language.language()).text,
          variety: plantNameText(this.data.variety, this.language.language()).text,
        })
      : '';
  });

  /** "The catalog has nothing for this crop on: care, watering." */
  protected readonly nothingOn = computed(() => {
    const empty = this.guide()?.empty ?? [];
    const list = empty.map((id) => {
      const name = this.sectionName(id);
      return name.charAt(0).toLowerCase() + name.slice(1);
    });
    return list.length ? this.language.text('guideNothingOn', { list: list.join(', ') }) : '';
  });

  protected readonly message = computed<GuideMessage | undefined>(() => {
    const text = (key: MessageKey) =>
      this.language.text(key, {
        crop: plantNameText(this.data.crop, this.language.language()).text,
        release: this.data.crop.source === 'catalog' ? this.data.crop.release : '',
      });
    switch (this.read.value()?.status) {
      case 'own-crop':
        return {
          icon: 'hortinis:edit',
          heading: text('guideOwnCropH'),
          text: text('guideOwnCropP'),
        };
      case 'not-in-catalog':
        return {
          icon: 'hortinis:search',
          heading: text('guideCropGoneH'),
          text: text('guideCropGoneP'),
        };
      case 'no-catalog':
        return {
          icon: 'hortinis:catalog-off',
          heading: text('guideNoCatalogH'),
          text: text('guideNoCatalogP'),
        };
      case 'no-guidance':
        return {
          icon: 'hortinis:guide',
          heading: text('guideEmptyH'),
          text: text('guideEmptyP'),
        };
      default:
        return undefined;
    }
  });

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');
  private readonly nameHeading = viewChild.required<ElementRef<HTMLElement>>('nameHeading');
  /** Where the last jump scrolled to: a short last section may not reach the top. */
  private jumpedTo: number | undefined;

  protected sectionName(id: GuideSectionId): string {
    const key = sectionKeys[id];
    return key ? this.language.text(key) : id;
  }

  /** Marks the section at the top of the text, or the last one at the end of the guide. */
  protected scrolled(): void {
    const scroller = this.scroller().nativeElement;
    if (this.jumpedTo !== undefined && Math.abs(scroller.scrollTop - this.jumpedTo) < 2) {
      return;
    }
    this.jumpedTo = undefined;
    const headings = this.headings();
    const top = scroller.getBoundingClientRect().top + 48;
    const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    const reached = atEnd
      ? headings.at(-1)
      : headings.filter((heading) => heading.getBoundingClientRect().top <= top).at(-1);
    this.reached.set(reached?.dataset['section'] as GuideSectionId | undefined);
  }

  /** Scrolls to a section and moves focus to its heading. */
  protected jump(id: GuideSectionId): void {
    const heading = this.headings().find(({ dataset }) => dataset['section'] === id);
    if (!heading) {
      return;
    }
    const scroller = this.scroller().nativeElement;
    scroller.scrollTop +=
      heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
    this.jumpedTo = scroller.scrollTop;
    this.reached.set(id);
    heading.focus({ preventScroll: true });
  }

  /** The section list of a phone. Back and Escape close it before the guide. */
  protected async openSections(): Promise<void> {
    const current = this.current();
    if (!current) {
      return;
    }
    const sheet = this.bottomSheet.open<GuideSections, GuideSectionsData, GuideSectionId>(
      GuideSections,
      {
        data: { sections: this.options(), current: current.id },
        ariaLabel: this.language.text('guideSections'),
        autoFocus: '[aria-current]',
      },
    );
    const stopWatching = closeOnBack(() => sheet.dismiss());
    const chosen = await firstValueFrom(sheet.afterDismissed());
    stopWatching();
    if (chosen) {
      this.jump(chosen);
    }
  }

  /** Reads the guide again; Try again goes away, so focus moves to the plant's name. */
  protected retry(): void {
    this.read.reload();
    afterNextRender(() => this.nameHeading().nativeElement.focus(), { injector: this.injector });
  }

  protected shown(text: CatalogText): Shown {
    return shownText(text, this.language);
  }

  protected subject(group: GuideScopeGroup | GuideDescription): Shown {
    return displayName(group.subjectNames, this.language.language()) ?? { text: group.subjectId };
  }

  /** "One of these:" or "In this order:"; `''` for independent parts. */
  protected relationship(code: string): string {
    const key = relationshipKeys[code];
    return key ? this.language.text(key) : code === 'independent' ? '' : `${code}:`;
  }

  protected title(part: GuidePart): string {
    return codeText(part.title, this.language);
  }

  /** A site option to avoid: its title stands out like "Do not". */
  protected avoided({ title }: GuidePart): boolean {
    return title.kind === 'role' && title.code === 'avoid';
  }

  protected strength(code: string): string {
    const key = strengthKeys[code];
    return key ? this.language.text(key) : code;
  }

  /** Types the details a template passes to another one. */
  protected asDetails(list: unknown): readonly GuideDetail[] {
    return list as readonly GuideDetail[];
  }

  /** Types the value a template passes to another one. */
  protected asValue(value: unknown): DetailText {
    return value as DetailText;
  }

  /** Types the fact or description a template passes to another one. */
  protected asSource(item: unknown): GuideSource {
    return item as GuideSource;
  }

  protected traitName(trait: GuideTrait): string {
    return traitName(trait, this.language);
  }

  protected traitValue(value: GuideValue): DetailText {
    return traitValue(value, this.language);
  }

  protected label(detail: GuideDetail): string {
    return detailLabel(detail, this.language);
  }

  protected value(detail: GuideDetail): DetailText {
    return detailText(detail, this.language);
  }

  private headings(): HTMLElement[] {
    return Array.from(
      this.scroller().nativeElement.querySelectorAll<HTMLElement>('[data-section]'),
    );
  }
}
