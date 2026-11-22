import type { BoardGeometry } from './board-geometry.types';
import raw from './data/board-geometry.json';

/** The 50-territory board, typed. Source of truth: tools/board/build-board.mjs (see scripts/sync-board.mjs). */
export const BOARD_GEOMETRY = raw as unknown as BoardGeometry;

/** Font size (viewBox units) of a territory name unless `labelPos.size` says otherwise. */
export const DEFAULT_LABEL_SIZE = 19;
