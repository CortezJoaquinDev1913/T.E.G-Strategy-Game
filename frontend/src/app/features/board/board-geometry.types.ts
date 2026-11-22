/*
 * Shape of data/board-geometry.json: a committed copy of docs/tablero/tablero-50.json, which tools/board/build-board.mjs generates
 * (`npm run sync:board` refreshes the copy; a test fails when they drift). Positions are in viewBox units. No colours in the file.
 */

export interface BoardPoint {
  readonly x: number;
  readonly y: number;
}

export type TextAnchor = 'start' | 'middle' | 'end';

export interface BoardLabelPos extends BoardPoint {
  readonly anchor: TextAnchor;
  /** True when the name is written in the sea, next to the territory. */
  readonly outside: boolean;
  /** Font size override in viewBox units (default: DEFAULT_LABEL_SIZE). */
  readonly size?: number;
}

export interface BoardTerritoryGeometry {
  /** The stable id of docs/mapa.json. */
  readonly id: string;
  readonly name: string;
  readonly continent: string;
  /** Number of grid cells. */
  readonly cells: number;
  readonly labelPos: BoardLabelPos;
  /** Centre of the army counter. */
  readonly counterPos: BoardPoint;
  /** Stepped (axis-aligned) outline in viewBox units. */
  readonly d: string;
}

export interface BoardRouteLabel extends BoardPoint {
  readonly anchor: TextAnchor;
  readonly text: string;
}

export interface BoardRoute {
  readonly id: string;
  readonly a: string;
  readonly b: string;
  readonly status: string;
  /** True when the route leaves the map by one edge and enters by the other (the Pacific). */
  readonly wrap: boolean;
  readonly paths: readonly string[];
  /** Arrow heads at the map edge (wrap routes only). */
  readonly marks: readonly string[];
  readonly ports: readonly BoardPoint[];
  /** The name of the destination at each edge (wrap routes only). */
  readonly labels: readonly BoardRouteLabel[];
}

export interface BoardConnection {
  readonly a: string;
  readonly b: string;
  readonly type: 'land' | 'bridge';
  readonly status: string;
  readonly source: string;
}

export interface BoardGeometry {
  readonly version: number;
  readonly board: string;
  readonly territoryCount: number;
  readonly viewBox: { readonly width: number; readonly height: number };
  readonly grid: { readonly width: number; readonly height: number; readonly cell: number };
  readonly territories: readonly BoardTerritoryGeometry[];
  readonly routes: readonly BoardRoute[];
  readonly connections: readonly BoardConnection[];
}
