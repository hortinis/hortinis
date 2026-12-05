import { Component, inject, signal } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { AppLanguage } from '../../localization/app-language';
import { type Garden as GardenModel } from '../garden';
import { CreateGardenHandler } from './create-garden/create-garden-handler';
import { GardenService } from './garden-service';

@Component({
  imports: [MatButton, MatIcon, MatIconButton],
  selector: 'hortinis-garden',
  styleUrl: './garden.scss',
  templateUrl: './garden.html',
})
export class Garden {
  protected readonly language = inject(AppLanguage);

  private readonly createGardenHandler = inject(CreateGardenHandler);
  private readonly gardenService = inject(GardenService);

  protected readonly gardens = this.gardenService.enabledGardens();
  protected readonly deletionFailed = signal(false);

  protected async createGarden(): Promise<void> {
    await this.createGardenHandler.createGarden();
  }

  protected async deleteGarden(garden: GardenModel): Promise<void> {
    const result = await this.gardenService.deleteGarden(garden.id);
    this.deletionFailed.set(!result.ok);
  }
}
