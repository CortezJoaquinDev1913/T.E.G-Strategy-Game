import { AbstractControl, FormArray, FormControl, FormGroup, ValidationErrors } from '@angular/forms';
import type { CreateGameRequest, ParticipantKind } from '../../core/api/api-types';
import { PLAYER_COLORS, PlayerColor } from '../../shared/ui/player-shapes';

export const MIN_PARTICIPANTS = 2;
export const MAX_PARTICIPANTS = 4;
export const MAX_NAME_LENGTH = 20;

export type RowGroup = FormGroup<{
  name: FormControl<string>;
  kind: FormControl<ParticipantKind>;
  color: FormControl<PlayerColor>;
}>;

/** What can be wrong with the table as a whole (not with one field). */
export type TableError = 'count' | 'noHuman' | 'duplicateColors' | 'duplicateNames';

/** The name a row has until the user types one of their own: "Jugador N" or "Bot N" (N = position, from 1). */
export function defaultName(kind: ParticipantKind, index: number): string {
  return `${kind === 'Bot' ? 'Bot' : 'Jugador'} ${index + 1}`;
}

const normalized = (name: string) => name.trim().toLowerCase();

/** A name is 1 to 20 characters once trimmed. */
function nameValidator(control: AbstractControl): ValidationErrors | null {
  const length = String(control.value ?? '').trim().length;
  if (length === 0) return { required: true };
  if (length > MAX_NAME_LENGTH) return { maxlength: { max: MAX_NAME_LENGTH, actual: length } };
  return null;
}

function duplicatedIndexes(values: readonly string[]): number[] {
  return values.map((v, i) => (v !== '' && values.indexOf(v) !== values.lastIndexOf(v) ? i : -1)).filter((i) => i >= 0);
}

function tableValidator(control: AbstractControl): ValidationErrors | null {
  const rows = (control as FormArray<RowGroup>).controls;
  const errors: Record<string, unknown> = {};
  if (rows.length < MIN_PARTICIPANTS || rows.length > MAX_PARTICIPANTS) errors['count'] = true;
  if (!rows.some((r) => r.controls.kind.value === 'Human')) errors['noHuman'] = true;
  if (duplicatedIndexes(rows.map((r) => r.controls.color.value)).length > 0) errors['duplicateColors'] = true;
  if (duplicatedIndexes(rows.map((r) => normalized(r.controls.name.value))).length > 0) errors['duplicateNames'] = true;
  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * The "Nueva partida" form as a plain class around a Reactive Forms FormArray: 2 to 4 rows (name, kind, colour), unique colours
 * and names, at least one human. No Angular component here, so every rule is testable on its own.
 */
export class NewGameForm {
  readonly rows = new FormArray<RowGroup>([], { validators: tableValidator });
  readonly form = new FormGroup({ participants: this.rows });

  private readonly edited = new WeakSet<RowGroup>();
  private readonly ids = new WeakMap<RowGroup, number>();
  private nextId = 0;
  private writingDefault = false;

  constructor() {
    for (let i = 0; i < MIN_PARTICIPANTS; i++) this.addRow();
  }

  get count(): number {
    return this.rows.length;
  }

  /** A stable number per row (survives reordering): for ids of inputs in the template. */
  rowId(row: RowGroup): number {
    return this.ids.get(row) ?? -1;
  }

  // ---- rows ---------------------------------------------------------------------------------------------------------------------

  canAdd(): boolean {
    return this.count < MAX_PARTICIPANTS;
  }

  addRow(): boolean {
    if (!this.canAdd()) return false;
    const index = this.count;
    const color = PLAYER_COLORS.find((c) => !this.isColorTaken(-1, c));
    if (!color) return false;
    const row: RowGroup = new FormGroup({
      name: new FormControl(defaultName('Human', index), { nonNullable: true, validators: [nameValidator] }),
      kind: new FormControl<ParticipantKind>('Human', { nonNullable: true }),
      color: new FormControl<PlayerColor>(color, { nonNullable: true }),
    });
    row.controls.name.valueChanges.subscribe(() => {
      if (!this.writingDefault) this.edited.add(row);
    });
    // An unedited name follows the kind ("Jugador N" / "Bot N"), however the kind was changed (select or code).
    row.controls.kind.valueChanges.subscribe(() => this.renumber());
    this.ids.set(row, this.nextId++);
    this.rows.push(row);
    return true;
  }

  /** Rows 1 and 2 are the minimum table and stay; later rows can go. */
  canRemove(index: number): boolean {
    return index >= MIN_PARTICIPANTS && index < this.count;
  }

  removeRow(index: number): boolean {
    if (!this.canRemove(index)) return false;
    this.rows.removeAt(index);
    this.renumber();
    return true;
  }

  canMoveUp(index: number): boolean {
    return index > 0 && index < this.count;
  }

  canMoveDown(index: number): boolean {
    return index >= 0 && index < this.count - 1;
  }

  moveUp(index: number): boolean {
    return this.canMoveUp(index) && this.swap(index - 1, index);
  }

  moveDown(index: number): boolean {
    return this.canMoveDown(index) && this.swap(index, index + 1);
  }

  // ---- colours and kinds --------------------------------------------------------------------------------------------------------

  /** True when a row OTHER than `index` has this colour. */
  isColorTaken(index: number, color: PlayerColor): boolean {
    return this.rows.controls.some((r, i) => i !== index && r.controls.color.value === color);
  }

  /** Changes the colour of a row; a colour another row has is refused (false) and nothing changes. */
  setColor(index: number, color: PlayerColor): boolean {
    const row = this.rows.at(index);
    if (!row || this.isColorTaken(index, color)) return false;
    row.controls.color.setValue(color);
    return true;
  }

  /** Changes the kind of a row; an unedited name follows ("Jugador N" / "Bot N"). */
  setKind(index: number, kind: ParticipantKind): void {
    const row = this.rows.at(index);
    if (!row) return;
    row.controls.kind.setValue(kind);
  }

  // ---- validation ---------------------------------------------------------------------------------------------------------------

  tableErrors(): TableError[] {
    return Object.keys(this.rows.errors ?? {}) as TableError[];
  }

  /** True when another row has the same name (trimmed, case-insensitive). Blank names are "required", not duplicates. */
  isDuplicateName(index: number): boolean {
    return duplicatedIndexes(this.rows.controls.map((r) => normalized(r.controls.name.value))).includes(index);
  }

  /** The request exactly as the API expects it: participants in table order (= registration order = turn order). */
  buildRequest(): CreateGameRequest {
    return {
      participants: this.rows.controls.map((r) => ({
        name: r.controls.name.value.trim(),
        kind: r.controls.kind.value,
        color: r.controls.color.value,
      })),
    };
  }

  // ---- internals ----------------------------------------------------------------------------------------------------------------

  private swap(a: number, b: number): boolean {
    const first = this.rows.at(a);
    const second = this.rows.at(b);
    this.rows.removeAt(b);
    this.rows.removeAt(a);
    this.rows.insert(a, second);
    this.rows.insert(b, first);
    this.renumber();
    return true;
  }

  /** Gives every row whose name the user has not typed the default name of its kind and position. */
  private renumber(): void {
    this.rows.controls.forEach((row, index) => {
      if (this.edited.has(row)) return;
      const wanted = defaultName(row.controls.kind.value, index);
      if (row.controls.name.value === wanted) return;
      this.writingDefault = true;
      try {
        row.controls.name.setValue(wanted);
      } finally {
        this.writingDefault = false;
      }
    });
  }
}
