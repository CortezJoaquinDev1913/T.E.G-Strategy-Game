import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { apiErrorMessage } from '../../core/api/api-error';
import { GameStore } from '../../core/state/game.store';
import { PLAYER_COLORS } from '../../shared/ui/player-shapes';
import { PlayerBadgeComponent } from '../../shared/ui/player-badge.component';
import { NewGameForm, RowGroup, TableError } from './new-game.form';

/** Spanish copy for what is wrong with the table as a whole. Body font: accents are fine here. */
const TABLE_MESSAGES: Readonly<Record<TableError, string>> = {
  noHuman: 'Tiene que haber al menos un jugador humano.',
  duplicateColors: 'Cada jugador necesita un color distinto.',
  duplicateNames: 'Los nombres no pueden repetirse (da igual si son mayúsculas o minúsculas).',
  count: 'La partida es de 2 a 4 jugadores.',
};

/** Container of the "Nueva partida" screen: owns the form model and talks to the store; the template is plain markup. */
@Component({
  selector: 'app-new-game-page',
  imports: [ReactiveFormsModule, RouterLink, PlayerBadgeComponent],
  templateUrl: './new-game.page.html',
  styleUrl: './new-game.page.css',
})
export class NewGamePage {
  private readonly store = inject(GameStore);
  private readonly router = inject(Router);

  protected readonly model = new NewGameForm();
  protected readonly colors = PLAYER_COLORS;
  protected readonly creating = signal(false);
  /** The server's refusal, in Spanish. Cleared as soon as the user edits something. */
  protected readonly apiMessage = signal<string | null>(null);
  private readonly submitAttempted = signal(false);

  constructor() {
    this.model.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.apiMessage.set(null));
  }

  protected async submit(): Promise<void> {
    if (this.creating()) return;
    this.submitAttempted.set(true);
    if (this.model.form.invalid) {
      this.model.form.markAllAsTouched();
      return;
    }
    this.apiMessage.set(null);
    this.creating.set(true);
    try {
      const game = await this.store.create(this.model.buildRequest());
      if (game) {
        await this.router.navigate(['/games', game.id]);
        return;
      }
      const error = this.store.error();
      this.apiMessage.set(apiErrorMessage(error ?? { status: 0, code: 'UNKNOWN', kind: 'UNKNOWN', message: '' }));
    } finally {
      this.creating.set(false);
    }
  }

  /** Errors only show once the user has touched something (or tried to submit): never on first render. */
  private interacted(): boolean {
    return (
      this.submitAttempted() ||
      this.model.rows.controls.some((row) => Object.values(row.controls).some((control) => control.touched || control.dirty))
    );
  }

  protected tableMessages(): string[] {
    return this.interacted() ? this.model.tableErrors().map((code) => TABLE_MESSAGES[code]) : [];
  }

  /** The message under the name field of a row (required / too long), once that field was touched or edited. */
  protected nameError(index: number): string | null {
    const control = this.model.rows.at(index).controls.name;
    if (!control.errors || !(control.touched || control.dirty || this.submitAttempted())) return null;
    return control.errors['required'] ? 'Escribí un nombre.' : 'Máximo 20 caracteres.';
  }

  protected nameInvalid(index: number): boolean {
    return this.nameError(index) !== null || this.duplicateShown(index);
  }

  private duplicateShown(index: number): boolean {
    return this.model.isDuplicateName(index) && this.tableMessages().includes(TABLE_MESSAGES.duplicateNames);
  }

  /** The ids of the elements that describe the name field: its hint, its own error and the table message about duplicates. */
  protected describedBy(index: number, id: string): string {
    const ids = [`${id}-name-hint`];
    if (this.nameError(index)) ids.push(`${id}-name-error`);
    if (this.duplicateShown(index)) ids.push('table-errors');
    return ids.join(' ');
  }

  protected previewName(row: RowGroup): string {
    return row.controls.name.value.trim() || 'Sin nombre';
  }

  protected rowLabel(row: RowGroup, index: number): string {
    return row.controls.name.value.trim() || `jugador ${index + 1}`;
  }
}
