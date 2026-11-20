import { Component, inject } from '@angular/core';
import { AppLanguage } from '../../localization/app-language';

@Component({
  imports: [],
  selector: 'hortinis-diary',
  styleUrl: './diary.scss',
  templateUrl: './diary.html',
})
export class Diary {
  protected readonly language = inject(AppLanguage);
}
