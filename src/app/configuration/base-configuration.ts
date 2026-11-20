import { Component, inject } from '@angular/core';
import { LanguageSelect } from '../localization/language-select';
import { AppLanguage } from '../localization/app-language';
import { MatButton } from '@angular/material/button';
import { Router } from '@angular/router';
import { CreateGardenHandler } from '../features/garden/create-garden/create-garden-handler';

@Component({
  imports: [LanguageSelect, MatButton],
  selector: 'hortinis-configuration',
  styleUrl: './base-configuration.scss',
  templateUrl: './base-configuration.html',
})
export class BaseConfiguration {
  protected readonly language = inject(AppLanguage);

  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly router = inject(Router);

  protected async newGarden(): Promise<void> {
    const result = await this.createGardenHandler.createGarden(true);
    if (result) {
      await this.router.navigate(['/']);
    }
  }
}
