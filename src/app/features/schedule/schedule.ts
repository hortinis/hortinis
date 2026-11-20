import { Component, inject } from '@angular/core';
import { AppLanguage } from '../../localization/app-language';

@Component({
  imports: [],
  selector: 'hortinis-schedule',
  styleUrl: './schedule.scss',
  templateUrl: './schedule.html',
})
export class Schedule {
  protected readonly language = inject(AppLanguage);
}
