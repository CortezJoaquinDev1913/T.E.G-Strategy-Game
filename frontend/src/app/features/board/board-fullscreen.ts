/*
 * Helpers of the board's fullscreen layer. No Angular: each one takes what it touches, never throws, and returns what is needed to
 * undo it. The component only orchestrates them (see board.component.ts).
 */

/**
 * Where the Tab key must send the focus so that it cycles inside the layer: the first element after the last (Tab), the last before
 * the first (Shift+Tab), and the first/last when the focus is not on any of them. `null` = let the browser move the focus.
 */
export function trapTarget<T>(items: readonly T[], active: unknown, shift: boolean): T | null {
  if (items.length === 0) return null;
  const first = items[0];
  const last = items[items.length - 1];
  const index = items.indexOf(active as T);
  if (index === -1) return shift ? last : first;
  if (shift && index === 0) return last;
  if (!shift && index === items.length - 1) return first;
  return null;
}

/** Stops the page behind from scrolling (html and body overflow hidden). The returned function puts back what was there. */
export function lockPageScroll(doc: Document): () => void {
  const targets = [doc.documentElement, doc.body].filter((el): el is HTMLElement => !!el);
  const saved = targets.map((el) => ({ el, value: el.style.overflow }));
  for (const el of targets) el.style.overflow = 'hidden';
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const { el, value } of saved) el.style.overflow = value;
  };
}

/**
 * Makes `inert` every sibling of `layer` and of each of its ancestors up to the body (never the layer nor an ancestor), so the page
 * behind cannot be reached with the keyboard, the pointer or a screen reader. Whatever was already inert is left alone, also on restore.
 */
export function inertAround(layer: Element): () => void {
  const changed: Element[] = [];
  for (let node: Element | null = layer; node && node.parentElement; node = node.parentElement) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (sibling === node || sibling.hasAttribute('inert')) continue;
      sibling.setAttribute('inert', '');
      changed.push(sibling);
    }
    if (node.parentElement.tagName === 'BODY') break;
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const el of changed) el.removeAttribute('inert');
  };
}

const swallow = (result: unknown): void => {
  if (result && typeof (result as Promise<unknown>).catch === 'function') (result as Promise<unknown>).catch(() => undefined);
};

/** Tries the real Fullscreen API on `el`. Resolves true when it worked; false when it is absent, throws or is rejected. Never rejects. */
export async function enterNativeFullscreen(el: HTMLElement): Promise<boolean> {
  try {
    if (typeof el.requestFullscreen !== 'function') return false;
    await el.requestFullscreen();
    return true;
  } catch {
    return false;
  }
}

/** Leaves native fullscreen if `el` is the element in fullscreen. Never throws. */
export function exitNativeFullscreen(el: Element, doc: Document): void {
  try {
    if (doc.fullscreenElement !== el) return;
    swallow(doc.exitFullscreen?.());
  } catch {
    /* already out, or not allowed: nothing to undo */
  }
}

/** Tries to lock the screen to landscape (it usually only works in native fullscreen on Android). Never rejects. */
export async function lockLandscape(screen: Screen | undefined): Promise<void> {
  try {
    await screen?.orientation?.lock?.('landscape');
  } catch {
    /* unsupported or refused: the portrait hint covers it */
  }
}

export function unlockOrientation(screen: Screen | undefined): void {
  try {
    screen?.orientation?.unlock?.();
  } catch {
    /* nothing locked */
  }
}
