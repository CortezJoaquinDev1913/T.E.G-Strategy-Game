import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import type { ApiError } from '../../core/api/api-error';
import type { GameView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame } from '../../core/api/game.fixtures';
import { GamesApiService } from '../../core/api/games-api.service';
import { GAME_SESSION_STORAGE } from '../../core/state/game-session';
import { NewGamePage } from './new-game.page';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

function setup() {
  const api = {
    createGame: vi.fn<GamesApiService['createGame']>(() => of(makeGame())),
    getGame: vi.fn<GamesApiService['getGame']>(() => of(makeGame())),
    submitAction: vi.fn<GamesApiService['submitAction']>(),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
  };
  TestBed.configureTestingModule({
    imports: [NewGamePage],
    providers: [provideRouter([]), { provide: GamesApiService, useValue: api }, { provide: GAME_SESSION_STORAGE, useValue: memoryStorage() }],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture: ComponentFixture<NewGamePage> = TestBed.createComponent(NewGamePage);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;

  const rowEls = () => [...el.querySelectorAll<HTMLElement>('[data-row]')];
  const row = (i: number) => rowEls()[i];
  const nameInput = (i: number) => row(i).querySelector<HTMLInputElement>('input[type="text"]')!;
  const kindSelect = (i: number) => row(i).querySelector<HTMLSelectElement>('select[data-field="kind"]')!;
  const colorSelect = (i: number) => row(i).querySelector<HTMLSelectElement>('select[data-field="color"]')!;
  const action = (name: string, i?: number) =>
    (i === undefined ? el : row(i)).querySelector<HTMLButtonElement>(`[data-action="${name}"]`);
  const submitButton = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const alerts = () => [...el.querySelectorAll('[role="alert"]')].map((a) => a.textContent ?? '');
  const refresh = () => fixture.detectChanges();

  const typeInto = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    refresh();
  };
  const blur = (input: HTMLElement) => {
    input.dispatchEvent(new Event('blur'));
    refresh();
  };
  const pick = (select: HTMLSelectElement, value: string) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
    refresh();
  };
  const click = (button: HTMLElement | null) => {
    button!.click();
    refresh();
  };
  const settle = async () => {
    await fixture.whenStable();
    refresh();
  };
  const optionState = (select: HTMLSelectElement) =>
    Object.fromEntries([...select.options].map((o) => [o.value, o.disabled]));

  return { fixture, el, api, navigate, rowEls, row, nameInput, kindSelect, colorSelect, action, submitButton, alerts, typeInto, blur, pick, click, settle, optionState, refresh };
}

const apiError = (code: string, status = 400): ApiError => ({ status, code, kind: 'VALIDATION', message: 'English detail' });

describe('NewGamePage (the "Nueva partida" form)', () => {
  describe('initial state', () => {
    it('has a title, 2 rows (Jugador 1/2, Humano, Azul/Rojo), a valid form and an enabled submit', () => {
      const t = setup();
      expect(t.el.querySelector('h1')!.textContent).toContain('Nueva partida');
      expect(t.rowEls().length).toBe(2);
      expect([0, 1].map((i) => t.nameInput(i).value)).toEqual(['Jugador 1', 'Jugador 2']);
      expect([0, 1].map((i) => t.kindSelect(i).value)).toEqual(['Human', 'Human']);
      expect([0, 1].map((i) => t.colorSelect(i).value)).toEqual(['Azul', 'Rojo']);
      expect(t.submitButton().disabled).toBe(false);
      expect(t.submitButton().textContent).toContain('Empezar partida');
      expect(t.action('add')!.disabled).toBe(false);
    });

    it('shows no error and no alert on first render', () => {
      const t = setup();
      expect(t.alerts()).toEqual([]);
      expect(t.el.querySelectorAll('[aria-invalid="true"]').length).toBe(0);
    });

    it('explains that the order of the list is the order of the table', () => {
      const t = setup();
      expect(t.el.textContent).toContain('El orden de la mesa es el orden de esta lista');
    });

    it('rows 1 and 2 have no remove button', () => {
      const t = setup();
      expect(t.action('remove', 0)).toBeNull();
      expect(t.action('remove', 1)).toBeNull();
    });

    it('has a link back to the menu', () => {
      const t = setup();
      const link = [...t.el.querySelectorAll('a')].find((a) => a.textContent?.includes('Volver al menu'));
      expect(link).toBeTruthy();
      expect(link!.getAttribute('href')).toBe('/');
    });

    it('each row has a live player badge preview (shape + name + colour)', () => {
      const t = setup();
      const badges = t.el.querySelectorAll('app-player-badge');
      expect(badges.length).toBe(2);
      const label = badges[0].querySelector('[role="img"]')!.getAttribute('aria-label');
      expect(label).toBe('Jugador Jugador 1, color azul');
      expect(badges[1].querySelector('svg')!.getAttribute('data-shape')).toBe('triangle');
    });

    it('the preview follows the name and the colour', () => {
      const t = setup();
      t.typeInto(t.nameInput(0), 'Ana');
      t.pick(t.colorSelect(0), 'Verde');
      const badge = t.row(0).querySelector('app-player-badge')!;
      expect(badge.textContent).toContain('Ana');
      expect(badge.querySelector('svg')!.getAttribute('data-shape')).toBe('hexagon');
      expect(badge.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('Jugador Ana, color verde');
    });
  });

  describe('adding and removing rows', () => {
    it('adds up to 4 rows; the add button disables at 4', () => {
      const t = setup();
      t.click(t.action('add'));
      expect(t.rowEls().length).toBe(3);
      expect(t.action('add')!.disabled).toBe(false);
      t.click(t.action('add'));
      expect(t.rowEls().length).toBe(4);
      expect(t.action('add')!.disabled).toBe(true);
      t.click(t.action('add'));
      expect(t.rowEls().length).toBe(4);
    });

    it('a new row is human, takes the first free colour and "Jugador N"', () => {
      const t = setup();
      t.click(t.action('add'));
      expect(t.nameInput(2).value).toBe('Jugador 3');
      expect(t.colorSelect(2).value).toBe('Negro');
      t.click(t.action('add'));
      expect(t.colorSelect(3).value).toBe('Amarillo');
    });

    it('rows 3 and 4 can be removed; removing re-enables the add button; rows 1-2 stay', () => {
      const t = setup();
      t.click(t.action('add'));
      t.click(t.action('add'));
      expect(t.action('remove', 2)).toBeTruthy();
      expect(t.action('remove', 3)).toBeTruthy();
      expect(t.action('remove', 0)).toBeNull();
      t.click(t.action('remove', 3));
      expect(t.rowEls().length).toBe(3);
      expect(t.action('add')!.disabled).toBe(false);
      t.click(t.action('remove', 2));
      expect(t.rowEls().length).toBe(2);
      expect(t.action('remove', 1)).toBeNull();
    });
  });

  describe('unique colours', () => {
    it('options used by another row are disabled; the row\'s own colour and the free ones are not', () => {
      const t = setup();
      expect(t.optionState(t.colorSelect(0))).toEqual({ Azul: false, Rojo: true, Negro: false, Amarillo: false, Verde: false, Magenta: false });
      expect(t.optionState(t.colorSelect(1))).toEqual({ Azul: true, Rojo: false, Negro: false, Amarillo: false, Verde: false, Magenta: false });
    });

    it('lists all six colours in each row, in Spanish', () => {
      const t = setup();
      expect([...t.colorSelect(0).options].map((o) => o.textContent!.trim())).toEqual(['Azul', 'Rojo', 'Negro', 'Amarillo', 'Verde', 'Magenta']);
    });

    it('changing a colour frees the old one for the others', () => {
      const t = setup();
      t.pick(t.colorSelect(1), 'Negro');
      expect(t.optionState(t.colorSelect(0))['Rojo']).toBe(false);
      expect(t.optionState(t.colorSelect(0))['Negro']).toBe(true);
    });

    it('a duplicate forced around the disabled options still blocks the form and says why', () => {
      const t = setup();
      t.pick(t.colorSelect(0), 'Rojo'); // not reachable with a real pointer: disabled option
      expect(t.submitButton().disabled).toBe(true);
      expect(t.alerts().join(' ')).toContain('color distinto');
    });
  });

  describe('kinds: at least one human', () => {
    it('Humano and Bot are the two options, Humano by default', () => {
      const t = setup();
      expect([...t.kindSelect(0).options].map((o) => [o.value, o.textContent!.trim()])).toEqual([
        ['Human', 'Humano'],
        ['Bot', 'Bot'],
      ]);
    });

    it('all bots disables the submit button and shows a clear message; one human back re-enables it', () => {
      const t = setup();
      t.pick(t.kindSelect(0), 'Bot');
      expect(t.submitButton().disabled).toBe(false);
      t.pick(t.kindSelect(1), 'Bot');
      expect(t.submitButton().disabled).toBe(true);
      expect(t.alerts().join(' ')).toContain('al menos un jugador humano');
      t.pick(t.kindSelect(0), 'Human');
      expect(t.submitButton().disabled).toBe(false);
      expect(t.alerts()).toEqual([]);
    });

    it('switching a row to Bot suggests "Bot N" unless the user edited the name', () => {
      const t = setup();
      t.pick(t.kindSelect(1), 'Bot');
      expect(t.nameInput(1).value).toBe('Bot 2');
      t.pick(t.kindSelect(1), 'Human');
      expect(t.nameInput(1).value).toBe('Jugador 2');
      t.typeInto(t.nameInput(1), 'Marta');
      t.pick(t.kindSelect(1), 'Bot');
      expect(t.nameInput(1).value).toBe('Marta');
    });
  });

  describe('names', () => {
    it('a blank name shows an error AFTER touching, linked with aria-describedby, and blocks submit', () => {
      const t = setup();
      expect(t.alerts()).toEqual([]);
      t.typeInto(t.nameInput(0), '   ');
      t.blur(t.nameInput(0));
      const input = t.nameInput(0);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      const ids = input.getAttribute('aria-describedby')!.split(' ');
      const messages = ids.map((id) => t.el.querySelector(`#${id}`)).filter((n) => n?.getAttribute('role') === 'alert');
      expect(messages.length).toBe(1);
      expect(messages[0]!.textContent).toContain('nombre');
      expect(t.submitButton().disabled).toBe(true);
    });

    it('more than 20 characters is an error', () => {
      const t = setup();
      t.typeInto(t.nameInput(0), 'x'.repeat(21));
      expect(t.alerts().join(' ')).toContain('20');
      expect(t.submitButton().disabled).toBe(true);
    });

    it('duplicate names (case-insensitive, trimmed) block submit and say so', () => {
      const t = setup();
      t.typeInto(t.nameInput(0), 'Ana');
      t.typeInto(t.nameInput(1), '  ana ');
      expect(t.submitButton().disabled).toBe(true);
      expect(t.alerts().join(' ')).toContain('repetirse');
      t.typeInto(t.nameInput(1), 'Beto');
      expect(t.submitButton().disabled).toBe(false);
      expect(t.alerts()).toEqual([]);
    });

    it('says in a hint that names have to be different', () => {
      const t = setup();
      expect(t.el.textContent).toContain('nombres tienen que ser distintos');
    });
  });

  describe('order of the table', () => {
    it('moves rows with up/down buttons; the ends are disabled', () => {
      const t = setup();
      expect(t.action('up', 0)!.disabled).toBe(true);
      expect(t.action('down', 1)!.disabled).toBe(true);
      t.click(t.action('down', 0));
      expect([0, 1].map((i) => t.colorSelect(i).value)).toEqual(['Rojo', 'Azul']);
      t.click(t.action('up', 1));
      expect([0, 1].map((i) => t.colorSelect(i).value)).toEqual(['Azul', 'Rojo']);
    });

    it('the reordered list is what gets sent', async () => {
      const t = setup();
      t.click(t.action('down', 0));
      t.click(t.submitButton());
      await t.settle();
      expect(t.api.createGame.mock.calls[0][0].participants.map((p) => p.color)).toEqual(['Rojo', 'Azul']);
    });
  });

  describe('submitting', () => {
    it('sends exactly the request the backend expects (2 humans)', async () => {
      const t = setup();
      t.typeInto(t.nameInput(0), '  Ana ');
      t.click(t.submitButton());
      await t.settle();
      expect(t.api.createGame).toHaveBeenCalledTimes(1);
      expect(t.api.createGame.mock.calls[0][0]).toEqual({
        participants: [
          { name: 'Ana', kind: 'Human', color: 'Azul' },
          { name: 'Jugador 2', kind: 'Human', color: 'Rojo' },
        ],
      });
    });

    it('3 participants, mixed human and bot', async () => {
      const t = setup();
      t.click(t.action('add'));
      t.pick(t.kindSelect(1), 'Bot');
      t.click(t.submitButton());
      await t.settle();
      expect(t.api.createGame.mock.calls[0][0]).toEqual({
        participants: [
          { name: 'Jugador 1', kind: 'Human', color: 'Azul' },
          { name: 'Bot 2', kind: 'Bot', color: 'Rojo' },
          { name: 'Jugador 3', kind: 'Human', color: 'Negro' },
        ],
      });
    });

    it('4 participants, 3 bots and 1 human, colours changed', async () => {
      const t = setup();
      t.click(t.action('add'));
      t.click(t.action('add'));
      [1, 2, 3].forEach((i) => t.pick(t.kindSelect(i), 'Bot'));
      t.pick(t.colorSelect(3), 'Magenta');
      t.click(t.submitButton());
      await t.settle();
      expect(t.api.createGame.mock.calls[0][0].participants).toEqual([
        { name: 'Jugador 1', kind: 'Human', color: 'Azul' },
        { name: 'Bot 2', kind: 'Bot', color: 'Rojo' },
        { name: 'Bot 3', kind: 'Bot', color: 'Negro' },
        { name: 'Bot 4', kind: 'Bot', color: 'Magenta' },
      ]);
    });

    it('Enter in a field (a submit event on the form) submits', async () => {
      const t = setup();
      t.el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await t.settle();
      expect(t.api.createGame).toHaveBeenCalledTimes(1);
    });

    it('while the request is in flight: disabled button with a loading text, and a second submit is ignored', async () => {
      const t = setup();
      const pending = new Subject<GameView>();
      t.api.createGame.mockReturnValue(pending);
      t.click(t.submitButton());
      expect(t.submitButton().disabled).toBe(true);
      expect(t.submitButton().textContent).toContain('Creando');
      t.el.querySelector('form')!.dispatchEvent(new Event('submit'));
      expect(t.api.createGame).toHaveBeenCalledTimes(1);
      pending.next(makeGame());
      pending.complete();
      await t.settle();
      expect(t.navigate).toHaveBeenCalledTimes(1);
    });

    it('on success navigates to /games/:id', async () => {
      const t = setup();
      t.click(t.submitButton());
      await t.settle();
      expect(t.navigate).toHaveBeenCalledWith(['/games', GAME_ID]);
    });

    it('an invalid form never reaches the API: it marks everything as touched and shows the errors', async () => {
      const t = setup();
      t.typeInto(t.nameInput(0), '');
      t.el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await t.settle();
      expect(t.api.createGame).not.toHaveBeenCalled();
      expect(t.navigate).not.toHaveBeenCalled();
      expect(t.nameInput(0).getAttribute('aria-invalid')).toBe('true');
    });
  });

  describe('API errors keep what the user typed', () => {
    it.each([
      ['NO_HUMAN_PARTICIPANT', 'al menos un jugador humano'],
      ['DUPLICATE_COLOR', 'mismo color'],
      ['INVALID_PARTICIPANT_COUNT', '2 a 4 jugadores'],
      ['BLANK_NAME', 'necesitan un nombre'],
      ['INVALID_COLOR', 'no es válido'],
      ['INTERNAL_ERROR', 'Algo falló'],
      ['SOMETHING_ELSE', 'No se pudo completar'],
    ])('%s -> a Spanish message ("%s"), no navigation, data intact, button usable again', async (code, fragment) => {
      const t = setup();
      t.typeInto(t.nameInput(0), 'Ana');
      t.click(t.action('add'));
      t.pick(t.kindSelect(2), 'Bot');
      t.api.createGame.mockReturnValue(throwError(() => apiError(code)));
      t.click(t.submitButton());
      await t.settle();

      expect(t.alerts().join(' ')).toContain(fragment);
      expect(t.alerts().join(' ')).not.toContain('English detail');
      expect(t.navigate).not.toHaveBeenCalled();
      expect(t.rowEls().length).toBe(3);
      expect(t.nameInput(0).value).toBe('Ana');
      expect(t.kindSelect(2).value).toBe('Bot');
      expect(t.submitButton().disabled).toBe(false);
      expect(t.submitButton().textContent).toContain('Empezar partida');
    });

    it('a network error says the server could not be reached', async () => {
      const t = setup();
      t.api.createGame.mockReturnValue(throwError(() => ({ status: 0, code: 'NETWORK_ERROR', kind: 'NETWORK', message: 'x' })));
      t.click(t.submitButton());
      await t.settle();
      expect(t.alerts().join(' ')).toContain('conectar con el servidor');
    });

    it('the message goes away as soon as the user edits the form', async () => {
      const t = setup();
      t.api.createGame.mockReturnValue(throwError(() => apiError('DUPLICATE_COLOR')));
      t.click(t.submitButton());
      await t.settle();
      expect(t.alerts().length).toBe(1);
      t.pick(t.colorSelect(0), 'Verde');
      expect(t.alerts()).toEqual([]);
    });

    it('a retry after an error can succeed', async () => {
      const t = setup();
      t.api.createGame.mockReturnValueOnce(throwError(() => apiError('INTERNAL_ERROR', 500)));
      t.click(t.submitButton());
      await t.settle();
      t.click(t.submitButton());
      await t.settle();
      expect(t.navigate).toHaveBeenCalledWith(['/games', GAME_ID]);
      expect(t.alerts()).toEqual([]);
    });
  });

  describe('accessibility and layout', () => {
    it('every input and select has a visible label associated through for/id', () => {
      const t = setup();
      t.click(t.action('add'));
      const controls = [...t.el.querySelectorAll<HTMLElement>('input, select')];
      expect(controls.length).toBe(9);
      for (const control of controls) {
        expect(control.id).not.toBe('');
        const label = t.el.querySelector(`label[for="${control.id}"]`);
        expect(label, `label for ${control.id}`).toBeTruthy();
        expect(label!.textContent!.trim().length).toBeGreaterThan(0);
      }
      expect(new Set(controls.map((c) => c.id)).size).toBe(controls.length);
    });

    it('each row is a fieldset with a legend', () => {
      const t = setup();
      for (const row of t.rowEls()) {
        expect(row.tagName).toBe('FIELDSET');
        expect(row.querySelector('legend')!.textContent!.trim().length).toBeGreaterThan(0);
      }
    });

    it('icon-less buttons carry an accessible name that says which row they act on', () => {
      const t = setup();
      t.click(t.action('add'));
      expect(t.action('up', 1)!.getAttribute('aria-label')).toContain('Subir');
      expect(t.action('remove', 2)!.getAttribute('aria-label')).toContain('Quitar');
      expect(t.action('remove', 2)!.getAttribute('aria-label')).toContain('Jugador 3');
    });

    it('text drawn in the heading font (buttons, headings, legends, field labels) has no accented letters', () => {
      const t = setup();
      t.click(t.action('add'));
      const texts = [...t.el.querySelectorAll('h1, h2, legend, .btn, .field-label')].map((n) => n.textContent ?? '');
      expect(texts.length).toBeGreaterThan(8);
      for (const text of texts) expect(text, text).toMatch(/^[\x00-\x7F]*$/);
    });

    it('touch targets are at least 44px and rows can wrap at 320px (stylesheet)', async () => {
      const { readFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const css = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'new-game', 'new-game.page.css'), 'utf8');
      expect(css).toContain('min-height: 2.75rem');
      expect(css).toMatch(/min-width:\s*0/);
      expect(css).toContain('flex-wrap: wrap');
    });
  });
});
