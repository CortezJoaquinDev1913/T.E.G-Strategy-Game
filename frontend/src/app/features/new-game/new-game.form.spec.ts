import { NewGameForm, defaultName } from './new-game.form';

const names = (f: NewGameForm) => f.rows.controls.map((r) => r.controls.name.value);
const colors = (f: NewGameForm) => f.rows.controls.map((r) => r.controls.color.value);

describe('NewGameForm (pure form logic)', () => {
  describe('rows', () => {
    it('starts with 2 human rows, default names and the first two colours, and is valid', () => {
      const f = new NewGameForm();
      expect(f.count).toBe(2);
      expect(names(f)).toEqual(['Jugador 1', 'Jugador 2']);
      expect(f.rows.controls.map((r) => r.controls.kind.value)).toEqual(['Human', 'Human']);
      expect(colors(f)).toEqual(['Azul', 'Rojo']);
      expect(f.form.valid).toBe(true);
    });

    it('adds rows up to 4; each new row takes the first FREE colour and a default name', () => {
      const f = new NewGameForm();
      expect(f.canAdd()).toBe(true);
      expect(f.addRow()).toBe(true);
      expect(colors(f)).toEqual(['Azul', 'Rojo', 'Negro']);
      expect(f.addRow()).toBe(true);
      expect(colors(f)).toEqual(['Azul', 'Rojo', 'Negro', 'Amarillo']);
      expect(names(f)).toEqual(['Jugador 1', 'Jugador 2', 'Jugador 3', 'Jugador 4']);
      expect(f.canAdd()).toBe(false);
      expect(f.addRow()).toBe(false);
      expect(f.count).toBe(4);
    });

    it('a new row takes a colour freed earlier (first free, not next in sequence)', () => {
      const f = new NewGameForm();
      f.addRow();
      f.setColor(0, 'Verde'); // Azul is now free
      f.addRow();
      expect(colors(f)).toEqual(['Verde', 'Rojo', 'Negro', 'Azul']);
    });

    it('rows 1 and 2 cannot be removed; later rows can; never below 2', () => {
      const f = new NewGameForm();
      expect(f.canRemove(0)).toBe(false);
      expect(f.canRemove(1)).toBe(false);
      expect(f.removeRow(0)).toBe(false);
      expect(f.removeRow(1)).toBe(false);
      f.addRow();
      f.addRow();
      expect(f.canRemove(2)).toBe(true);
      expect(f.canRemove(3)).toBe(true);
      expect(f.removeRow(3)).toBe(true);
      expect(f.removeRow(2)).toBe(true);
      expect(f.count).toBe(2);
      expect(f.removeRow(2)).toBe(false);
    });

    it('removing a row frees its colour and renumbers the default names that were not edited', () => {
      const f = new NewGameForm();
      f.addRow();
      f.addRow();
      f.removeRow(2);
      expect(names(f)).toEqual(['Jugador 1', 'Jugador 2', 'Jugador 3']);
      expect(colors(f)).toEqual(['Azul', 'Rojo', 'Amarillo']);
      f.addRow();
      expect(colors(f)[3]).toBe('Negro');
    });
  });

  describe('colours are unique', () => {
    it('isColorTaken is about OTHER rows only', () => {
      const f = new NewGameForm();
      expect(f.isColorTaken(0, 'Rojo')).toBe(true);
      expect(f.isColorTaken(0, 'Azul')).toBe(false);
      expect(f.isColorTaken(0, 'Verde')).toBe(false);
      expect(f.isColorTaken(1, 'Azul')).toBe(true);
    });

    it('setColor refuses a colour another row has and leaves the row as it was', () => {
      const f = new NewGameForm();
      expect(f.setColor(0, 'Rojo')).toBe(false);
      expect(colors(f)).toEqual(['Azul', 'Rojo']);
      expect(f.setColor(0, 'Magenta')).toBe(true);
      expect(colors(f)).toEqual(['Magenta', 'Rojo']);
      expect(f.setColor(1, 'Rojo')).toBe(true); // its own colour is fine
    });

    it('a duplicated colour set around the guard still invalidates the form (defence in depth)', () => {
      const f = new NewGameForm();
      f.rows.at(0).controls.color.setValue('Rojo');
      expect(f.form.valid).toBe(false);
      expect(f.tableErrors()).toContain('duplicateColors');
    });
  });

  describe('kinds and default names', () => {
    it('setKind(Bot) suggests "Bot N" when the name was not edited, and back to "Jugador N"', () => {
      const f = new NewGameForm();
      f.setKind(1, 'Bot');
      expect(names(f)).toEqual(['Jugador 1', 'Bot 2']);
      f.setKind(1, 'Human');
      expect(names(f)).toEqual(['Jugador 1', 'Jugador 2']);
    });

    it('an edited name is never replaced by a suggestion', () => {
      const f = new NewGameForm();
      f.rows.at(1).controls.name.setValue('Marta');
      f.setKind(1, 'Bot');
      expect(names(f)).toEqual(['Jugador 1', 'Marta']);
      f.setKind(1, 'Human');
      expect(names(f)).toEqual(['Jugador 1', 'Marta']);
    });

    it('defaultName follows kind and position', () => {
      expect(defaultName('Human', 0)).toBe('Jugador 1');
      expect(defaultName('Bot', 2)).toBe('Bot 3');
    });
  });

  describe('order of the table', () => {
    it('moves a row up or down; the ends cannot move further', () => {
      const f = new NewGameForm();
      f.addRow();
      expect(f.canMoveUp(0)).toBe(false);
      expect(f.canMoveDown(2)).toBe(false);
      expect(f.canMoveUp(2)).toBe(true);
      f.rows.at(2).controls.name.setValue('Zoe');
      expect(f.moveUp(2)).toBe(true);
      expect(names(f)).toEqual(['Jugador 1', 'Zoe', 'Jugador 3']);
      expect(colors(f)).toEqual(['Azul', 'Negro', 'Rojo']); // colours travel with their rows
      expect(f.moveDown(0)).toBe(true);
      expect(names(f)).toEqual(['Zoe', 'Jugador 2', 'Jugador 3']);
      expect(f.moveUp(0)).toBe(false);
      expect(f.moveDown(2)).toBe(false);
    });

    it('unedited default names follow the NEW positions (and kind)', () => {
      const f = new NewGameForm();
      f.setKind(1, 'Bot');
      f.moveUp(1);
      expect(names(f)).toEqual(['Bot 1', 'Jugador 2']);
    });
  });

  describe('validation', () => {
    it('at least one human: all bots invalidates, one human back validates', () => {
      const f = new NewGameForm();
      f.setKind(0, 'Bot');
      expect(f.form.valid).toBe(true);
      f.setKind(1, 'Bot');
      expect(f.form.valid).toBe(false);
      expect(f.tableErrors()).toContain('noHuman');
      f.setKind(0, 'Human');
      expect(f.form.valid).toBe(true);
      expect(f.tableErrors()).toEqual([]);
    });

    it.each([
      ['', 'required'],
      ['   ', 'required'],
      ['x'.repeat(21), 'maxlength'],
    ])('name %j is invalid (%s)', (value, error) => {
      const f = new NewGameForm();
      const control = f.rows.at(0).controls.name;
      control.setValue(value);
      expect(control.valid).toBe(false);
      expect(control.errors).toHaveProperty(error);
      expect(f.form.valid).toBe(false);
    });

    it('a name of 1 or 20 characters (after trimming) is valid', () => {
      const f = new NewGameForm();
      f.rows.at(0).controls.name.setValue('A');
      expect(f.form.valid).toBe(true);
      f.rows.at(0).controls.name.setValue(`  ${'x'.repeat(20)}  `);
      expect(f.form.valid).toBe(true);
    });

    it('names must be unique, ignoring case and surrounding spaces', () => {
      const f = new NewGameForm();
      f.rows.at(0).controls.name.setValue('Ana');
      f.rows.at(1).controls.name.setValue('  aNA ');
      expect(f.form.valid).toBe(false);
      expect(f.tableErrors()).toContain('duplicateNames');
      expect(f.isDuplicateName(0)).toBe(true);
      expect(f.isDuplicateName(1)).toBe(true);
      f.rows.at(1).controls.name.setValue('Ani');
      expect(f.form.valid).toBe(true);
      expect(f.isDuplicateName(0)).toBe(false);
    });

    it('two blank names are "blank", not "duplicates"', () => {
      const f = new NewGameForm();
      f.rows.at(0).controls.name.setValue('');
      f.rows.at(1).controls.name.setValue(' ');
      expect(f.tableErrors()).not.toContain('duplicateNames');
    });
  });

  describe('buildRequest', () => {
    it('is exactly what the backend expects: participants [{name, kind, color}] in table order, trimmed, no seed', () => {
      const f = new NewGameForm();
      f.rows.at(0).controls.name.setValue('  Ana ');
      f.setKind(1, 'Bot');
      f.addRow();
      expect(f.buildRequest()).toEqual({
        participants: [
          { name: 'Ana', kind: 'Human', color: 'Azul' },
          { name: 'Bot 2', kind: 'Bot', color: 'Rojo' },
          { name: 'Jugador 3', kind: 'Human', color: 'Negro' },
        ],
      });
      expect(Object.keys(f.buildRequest())).toEqual(['participants']);
      expect(Object.keys(f.buildRequest().participants[0]).sort()).toEqual(['color', 'kind', 'name']);
    });

    it('follows the reordered list', () => {
      const f = new NewGameForm();
      f.moveDown(0);
      expect(f.buildRequest().participants.map((p) => p.color)).toEqual(['Rojo', 'Azul']);
    });
  });
});
