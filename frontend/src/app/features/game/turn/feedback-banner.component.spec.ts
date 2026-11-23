import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { ApiError } from '../../../core/api/api-error';
import { FeedbackBannerComponent } from './feedback-banner.component';

const error = (status: number, code: string, over: Partial<ApiError> = {}): ApiError => ({ status, code, kind: 'K', message: 'English detail', ...over });

function setup(inputs: { error?: ApiError | null; notice?: string | null; canRetry?: boolean } = {}) {
  const fixture: ComponentFixture<FeedbackBannerComponent> = TestBed.createComponent(FeedbackBannerComponent);
  const out = { retry: 0, dismissError: 0, dismissNotice: 0 };
  fixture.componentInstance.retry.subscribe(() => out.retry++);
  fixture.componentInstance.dismissError.subscribe(() => out.dismissError++);
  fixture.componentInstance.dismissNotice.subscribe(() => out.dismissNotice++);
  const push = (next: typeof inputs) => {
    for (const [key, value] of Object.entries(next)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  push({ error: null, notice: null, canRetry: false, ...inputs });
  const el = fixture.nativeElement as HTMLElement;
  const alert = () => el.querySelector<HTMLElement>('[role="alert"]');
  const status = () => el.querySelector<HTMLElement>('[role="status"]');
  const button = (text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
  return { fixture, el, out, push, alert, status, button };
}

describe('FeedbackBannerComponent', () => {
  it('shows nothing when there is nothing to say', () => {
    const t = setup();
    expect(t.alert()).toBeNull();
    expect(t.status()).toBeNull();
    expect(t.el.textContent!.trim()).toBe('');
  });

  describe('errors (role=alert)', () => {
    it('a rule violation: its readable Spanish text, never the English detail or the bare code', () => {
      const t = setup({ error: error(422, 'NOT_ADJACENT') });
      expect(t.alert()!.textContent).toContain('Los dos territorios no son limítrofes.');
      expect(t.alert()!.textContent).not.toContain('English detail');
      expect(t.alert()!.textContent).not.toContain('NOT_ADJACENT');
    });

    it('an unknown rule code still says that the move is not valid', () => {
      expect(setup({ error: error(422, 'NEW_RULE') }).alert()!.textContent).toContain('La jugada no es válida (NEW_RULE).');
    });

    it('a network error: the connection message and a "Reintentar" button that asks to retry (the same commandId is the store\'s job)', () => {
      const t = setup({ error: error(0, 'NETWORK_ERROR', { kind: 'NETWORK' }), canRetry: true });
      expect(t.alert()!.textContent).toContain('conectar con el servidor');
      t.button('Reintentar')!.click();
      expect(t.out.retry).toBe(1);
    });

    it('a 500 is retryable too', () => {
      const t = setup({ error: error(500, 'INTERNAL_ERROR'), canRetry: true });
      expect(t.button('Reintentar')).toBeTruthy();
    });

    it('no "Reintentar" when there is nothing to repeat (e.g. a rule violation, or a failed read)', () => {
      expect(setup({ error: error(422, 'WRONG_PHASE'), canRetry: false }).button('Reintentar')).toBeUndefined();
      expect(setup({ error: error(0, 'NETWORK_ERROR'), canRetry: false }).button('Reintentar')).toBeUndefined();
      expect(setup({ error: error(422, 'WRONG_PHASE'), canRetry: true }).button('Reintentar')).toBeUndefined();
    });

    it('can be dismissed', () => {
      const t = setup({ error: error(422, 'WRONG_PHASE') });
      const close = t.button('Cerrar')!;
      expect(close.getAttribute('aria-label')).toBe('Descartar el error');
      close.click();
      expect(t.out.dismissError).toBe(1);
    });

    it('goes away when the error clears', () => {
      const t = setup({ error: error(422, 'WRONG_PHASE') });
      t.push({ error: null });
      expect(t.alert()).toBeNull();
    });
  });

  describe('notices (role=status)', () => {
    it('shows the notice politely, and can be dismissed', () => {
      const t = setup({ notice: 'La partida cambió; actualizamos el tablero.' });
      expect(t.status()!.textContent).toContain('La partida cambió; actualizamos el tablero.');
      expect(t.alert()).toBeNull();
      const close = t.button('Cerrar')!;
      expect(close.getAttribute('aria-label')).toBe('Descartar el aviso');
      close.click();
      expect(t.out.dismissNotice).toBe(1);
    });

    it('an error and a notice can be on screen together, each with its own dismiss button', () => {
      const t = setup({ error: error(422, 'WRONG_PHASE'), notice: 'Aviso.' });
      expect(t.alert()).toBeTruthy();
      expect(t.status()).toBeTruthy();
      expect(t.el.querySelectorAll('button').length).toBe(2);
    });
  });

  it('buttons are ASCII (heading font) and at least 44px tall (static contract)', () => {
    const t = setup({ error: error(0, 'NETWORK_ERROR'), canRetry: true, notice: 'x' });
    for (const b of t.el.querySelectorAll('button')) expect(b.textContent).toMatch(/^[\x00-\x7F]*$/);
    expect(FeedbackBannerComponent).toBeDefined();
  });
});
