import { enterNativeFullscreen, exitNativeFullscreen, inertAround, lockLandscape, lockPageScroll, trapTarget, unlockOrientation } from './board-fullscreen';

describe('board-fullscreen: trapTarget (Tab cycles inside the layer)', () => {
  const items = ['a', 'b', 'c'];

  it('does nothing in the middle of the list: the browser moves the focus', () => {
    expect(trapTarget(items, 'b', false)).toBeNull();
    expect(trapTarget(items, 'b', true)).toBeNull();
    expect(trapTarget(items, 'a', false)).toBeNull();
    expect(trapTarget(items, 'c', true)).toBeNull();
  });

  it('Tab on the last goes to the first, Shift+Tab on the first goes to the last', () => {
    expect(trapTarget(items, 'c', false)).toBe('a');
    expect(trapTarget(items, 'a', true)).toBe('c');
  });

  it('with the focus outside the list (body, lost): Tab goes to the first, Shift+Tab to the last', () => {
    expect(trapTarget(items, null, false)).toBe('a');
    expect(trapTarget(items, 'x', false)).toBe('a');
    expect(trapTarget(items, null, true)).toBe('c');
    expect(trapTarget(items, 'x', true)).toBe('c');
  });

  it('a single element keeps the focus; an empty list has nowhere to go', () => {
    expect(trapTarget(['a'], 'a', false)).toBe('a');
    expect(trapTarget(['a'], 'a', true)).toBe('a');
    expect(trapTarget([], null, false)).toBeNull();
  });
});

describe('board-fullscreen: lockPageScroll', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('style');
    document.body.removeAttribute('style');
  });

  it('hides the page overflow (html and body) and restores what was there', () => {
    document.documentElement.style.overflow = 'scroll';
    const restore = lockPageScroll(document);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('hidden');
    restore();
    expect(document.documentElement.style.overflow).toBe('scroll');
    expect(document.body.style.overflow).toBe('');
  });

  it('restoring twice is harmless', () => {
    const restore = lockPageScroll(document);
    restore();
    document.body.style.overflow = 'auto'; // someone else changed it afterwards
    restore();
    expect(document.body.style.overflow).toBe('auto');
  });
});

describe('board-fullscreen: inertAround (the rest of the page behind the layer)', () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <header id="header"></header>
      <main id="main">
        <p id="before"></p>
        <section id="holder"><div id="layer"><button id="inside"></button></div><span id="beside"></span></section>
        <p id="after"></p>
      </main>
      <footer id="footer" inert></footer>`;
    document.body.appendChild(root);
  });
  afterEach(() => root.remove());
  const el = (id: string) => root.querySelector<HTMLElement>(`#${id}`)!;

  it('makes inert every sibling of the layer and of each of its ancestors, never the layer or its ancestors', () => {
    const restore = inertAround(el('layer'));
    for (const id of ['header', 'before', 'after', 'beside']) expect(el(id).hasAttribute('inert'), id).toBe(true);
    for (const id of ['layer', 'inside', 'holder', 'main']) expect(el(id).hasAttribute('inert'), id).toBe(false);
    restore();
  });

  it('reaches up to the body: the siblings of the root are inert too', () => {
    const other = document.createElement('div');
    document.body.appendChild(other);
    const restore = inertAround(el('layer'));
    expect(other.hasAttribute('inert')).toBe(true);
    expect(root.hasAttribute('inert')).toBe(false);
    restore();
    other.remove();
  });

  it('restore removes only what it added: what was already inert stays inert', () => {
    const restore = inertAround(el('layer'));
    restore();
    for (const id of ['header', 'before', 'after', 'beside']) expect(el(id).hasAttribute('inert'), id).toBe(false);
    expect(el('footer').hasAttribute('inert')).toBe(true);
  });

  it('restoring twice is harmless', () => {
    const restore = inertAround(el('layer'));
    restore();
    el('header').setAttribute('inert', '');
    restore();
    expect(el('header').hasAttribute('inert')).toBe(true);
  });
});

describe('board-fullscreen: native Fullscreen API (absent, throwing, rejecting)', () => {
  const stubDoc = (current: Element | null = null) => {
    const doc = { fullscreenElement: current, exitFullscreen: vi.fn(() => Promise.resolve()) };
    return doc as unknown as Document & { exitFullscreen: ReturnType<typeof vi.fn> };
  };

  it('requests fullscreen on the element and says it worked', async () => {
    const el = { requestFullscreen: vi.fn(() => Promise.resolve()) } as unknown as HTMLElement;
    await expect(enterNativeFullscreen(el)).resolves.toBe(true);
    expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('browsers without the API: nothing happens, no error', async () => {
    await expect(enterNativeFullscreen({} as HTMLElement)).resolves.toBe(false);
  });

  it('a request that throws synchronously is swallowed', async () => {
    const el = {
      requestFullscreen: () => {
        throw new Error('not allowed');
      },
    } as unknown as HTMLElement;
    await expect(enterNativeFullscreen(el)).resolves.toBe(false);
  });

  it('a request that is rejected (permissions, iOS) is swallowed', async () => {
    const el = { requestFullscreen: () => Promise.reject(new TypeError('denied')) } as unknown as HTMLElement;
    await expect(enterNativeFullscreen(el)).resolves.toBe(false);
  });

  it('an old API returning undefined instead of a promise still works', async () => {
    const el = { requestFullscreen: () => undefined } as unknown as HTMLElement;
    await expect(enterNativeFullscreen(el)).resolves.toBe(true);
  });

  it('exit: leaves fullscreen only when the element is the one in fullscreen', async () => {
    const el = {} as HTMLElement;
    const doc = stubDoc(el);
    exitNativeFullscreen(el, doc);
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1);
    const other = stubDoc({} as Element);
    exitNativeFullscreen(el, other);
    expect(other.exitFullscreen).not.toHaveBeenCalled();
    const none = stubDoc(null);
    exitNativeFullscreen(el, none);
    expect(none.exitFullscreen).not.toHaveBeenCalled();
  });

  it('exit never throws: missing exitFullscreen, a throwing one, a rejected one', async () => {
    const el = {} as HTMLElement;
    expect(() => exitNativeFullscreen(el, { fullscreenElement: el } as unknown as Document)).not.toThrow();
    expect(() =>
      exitNativeFullscreen(el, {
        fullscreenElement: el,
        exitFullscreen: () => {
          throw new Error('x');
        },
      } as unknown as Document),
    ).not.toThrow();
    expect(() => exitNativeFullscreen(el, { fullscreenElement: el, exitFullscreen: () => Promise.reject(new Error('y')) } as unknown as Document)).not.toThrow();
    await Promise.resolve(); // the rejection was handled: no unhandled rejection fails the run
  });
});

describe('board-fullscreen: screen orientation (best effort)', () => {
  const stubScreen = (orientation: unknown) => ({ orientation }) as unknown as Screen;

  it('locks to landscape and unlocks', async () => {
    const orientation = { lock: vi.fn(() => Promise.resolve()), unlock: vi.fn() };
    await lockLandscape(stubScreen(orientation));
    expect(orientation.lock).toHaveBeenCalledWith('landscape');
    unlockOrientation(stubScreen(orientation));
    expect(orientation.unlock).toHaveBeenCalledTimes(1);
  });

  it('no Screen Orientation API: nothing happens', async () => {
    await expect(lockLandscape(stubScreen(undefined))).resolves.toBeUndefined();
    await expect(lockLandscape(stubScreen({}))).resolves.toBeUndefined();
    expect(() => unlockOrientation(stubScreen(undefined))).not.toThrow();
    expect(() => unlockOrientation(stubScreen({}))).not.toThrow();
    expect(() => unlockOrientation(undefined)).not.toThrow();
    await expect(lockLandscape(undefined)).resolves.toBeUndefined();
  });

  it('a lock that is rejected (not fullscreen, iOS) or throws is swallowed', async () => {
    await expect(lockLandscape(stubScreen({ lock: () => Promise.reject(new DOMException('no', 'NotSupportedError')) }))).resolves.toBeUndefined();
    await expect(
      lockLandscape(
        stubScreen({
          lock: () => {
            throw new Error('x');
          },
        }),
      ),
    ).resolves.toBeUndefined();
  });

  it('an unlock that throws is swallowed', () => {
    expect(() =>
      unlockOrientation(
        stubScreen({
          unlock: () => {
            throw new Error('x');
          },
        }),
      ),
    ).not.toThrow();
  });
});
