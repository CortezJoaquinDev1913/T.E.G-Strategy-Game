import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import type { GameView } from '../../core/api/api-types';
import { GAME_ID, MAP, makeGame } from '../../core/api/game.fixtures';
import { GamesApiService } from '../../core/api/games-api.service';
import { CURRENT_GAME_KEY, GAME_SESSION_STORAGE, SessionStorageLike } from '../../core/state/game-session';
import { HomePage } from './home.page';

class MemoryStorage implements SessionStorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

async function setup(options: { saved?: string; getGame?: () => Observable<GameView>; storage?: SessionStorageLike | null } = {}) {
  const storage = new MemoryStorage();
  if (options.saved) storage.setItem(CURRENT_GAME_KEY, options.saved);
  const api = {
    getGame: vi.fn<GamesApiService['getGame']>(options.getGame ?? (() => of(makeGame()))),
    getMap: vi.fn<GamesApiService['getMap']>(() => of(MAP)),
  };
  TestBed.configureTestingModule({
    imports: [HomePage],
    providers: [
      provideRouter([]),
      { provide: GamesApiService, useValue: api },
      { provide: GAME_SESSION_STORAGE, useValue: options.storage === undefined ? storage : options.storage },
    ],
  });
  const fixture = TestBed.createComponent(HomePage);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const find = (label: string) => [...el.querySelectorAll<HTMLElement>('a, button')].find((n) => n.textContent?.trim() === label);
  return { api, el, settle, find, storage };
}

describe('HomePage menu', () => {
  it('"Nueva partida" is an enabled link to /new', async () => {
    const t = await setup();
    await t.settle();
    const link = t.find('Nueva partida')!;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/new');
    expect(link.hasAttribute('disabled')).toBe(false);
  });

  it('keeps the link to the styleguide', async () => {
    const t = await setup();
    expect(t.find('Estilos')!.getAttribute('href')).toBe('/styleguide');
  });

  describe('"Continuar"', () => {
    it('with nothing saved: disabled, with the hint "No hay partida guardada", and no request', async () => {
      const t = await setup();
      await t.settle();
      const button = t.find('Continuar') as HTMLButtonElement;
      expect(button.tagName).toBe('BUTTON');
      expect(button.disabled).toBe(true);
      expect(t.el.textContent).toContain('No hay partida guardada');
      expect(t.api.getGame).not.toHaveBeenCalled();
    });

    it('with a saved game that exists: an enabled link to /games/:id, no "no saved game" hint', async () => {
      const t = await setup({ saved: GAME_ID });
      await t.settle();
      const link = t.find('Continuar')!;
      expect(link.tagName).toBe('A');
      expect(link.getAttribute('href')).toBe(`/games/${GAME_ID}`);
      expect(t.el.textContent).not.toContain('No hay partida guardada');
    });

    it('while it checks the saved game: disabled with a loading message', async () => {
      const pending = new Subject<GameView>();
      const t = await setup({ saved: GAME_ID, getGame: () => pending });
      const button = t.find('Continuar') as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(t.el.querySelector('[role="status"]')!.textContent).toContain('Buscando partida guardada');
      pending.next(makeGame());
      pending.complete();
      await t.settle();
      expect(t.find('Continuar')!.tagName).toBe('A');
      expect(t.el.querySelector('[role="status"]')).toBeNull();
    });

    it('a saved game the API no longer has (404): disabled, hint shown, and the saved id is cleared', async () => {
      const t = await setup({
        saved: GAME_ID,
        getGame: () => throwError(() => ({ status: 404, code: 'NOT_FOUND', kind: 'NOT_FOUND', message: 'x' })),
      });
      await t.settle();
      expect((t.find('Continuar') as HTMLButtonElement).disabled).toBe(true);
      expect(t.el.textContent).toContain('No hay partida guardada');
      expect(t.storage.data.has(CURRENT_GAME_KEY)).toBe(false);
    });

    it('a saved game that is finished is not offered', async () => {
      const finished = makeGame({ status: 'Finished', phase: 'Finished', winner: 0, activePrivate: null });
      const t = await setup({ saved: GAME_ID, getGame: () => of(finished) });
      await t.settle();
      expect((t.find('Continuar') as HTMLButtonElement).disabled).toBe(true);
      expect(t.el.textContent).toContain('No hay partida guardada');
    });

    it('works when localStorage is unavailable: disabled with the hint, no crash', async () => {
      const t = await setup({ storage: null });
      await t.settle();
      expect((t.find('Continuar') as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
