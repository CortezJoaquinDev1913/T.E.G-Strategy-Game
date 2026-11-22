import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, Observable, shareReplay, throwError } from 'rxjs';
import { toApiError } from './api-error';
import type {
  ActionResponse,
  BotTurnRequest,
  BotTurnResponse,
  CreateGameRequest,
  GameStatusFilter,
  GameSummary,
  GameView,
  HistoryEntry,
  LegalMovesView,
  MapView,
  SubmitActionRequest,
} from './api-types';

const BASE = '/api';

/**
 * The HTTP client of the game API (Angular dev proxy: /api -> :5080). Every method returns a cold Observable that fails with an
 * `ApiError` (see api-error.ts). The commandId of an action is NOT generated here: the caller makes one per user action and
 * reuses it when it retries, so that a retry is idempotent.
 */
@Injectable({ providedIn: 'root' })
export class GamesApiService {
  private readonly http = inject(HttpClient);
  private map$: Observable<MapView> | null = null;

  createGame(request: CreateGameRequest): Observable<GameView> {
    return this.mapErrors(this.http.post<GameView>(`${BASE}/games`, request));
  }

  getGame(id: string): Observable<GameView> {
    return this.mapErrors(this.http.get<GameView>(this.gameUrl(id)));
  }

  listGames(status?: GameStatusFilter): Observable<GameSummary[]> {
    const params = status ? new HttpParams().set('status', status) : undefined;
    return this.mapErrors(this.http.get<GameSummary[]>(`${BASE}/games`, { params }));
  }

  getLegalMoves(id: string): Observable<LegalMovesView> {
    return this.mapErrors(this.http.get<LegalMovesView>(`${this.gameUrl(id)}/legal-moves`));
  }

  submitAction(id: string, request: SubmitActionRequest): Observable<ActionResponse> {
    const body = { expectedVersion: request.expectedVersion, commandId: request.commandId, command: request.command };
    return this.mapErrors(this.http.post<ActionResponse>(`${this.gameUrl(id)}/actions`, body));
  }

  /** Plays ONE step of the active bot. With no argument no body is sent (the endpoint accepts it). */
  botTurn(id: string, request?: BotTurnRequest): Observable<BotTurnResponse> {
    return this.mapErrors(this.http.post<BotTurnResponse>(`${this.gameUrl(id)}/bot-turn`, request ?? null));
  }

  getEvents(id: string, afterSeq?: number): Observable<HistoryEntry[]> {
    const params = afterSeq === undefined ? undefined : new HttpParams().set('afterSeq', afterSeq);
    return this.mapErrors(this.http.get<HistoryEntry[]>(`${this.gameUrl(id)}/events`, { params }));
  }

  /** The board never changes: it is requested once and shared (a failed request is not kept). */
  getMap(): Observable<MapView> {
    this.map$ ??= this.http.get<MapView>(`${BASE}/map`).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    return this.mapErrors(this.map$);
  }

  private gameUrl(id: string): string {
    return `${BASE}/games/${encodeURIComponent(id)}`;
  }

  private mapErrors<T>(source: Observable<T>): Observable<T> {
    return source.pipe(catchError((error: unknown) => throwError(() => toApiError(error))));
  }
}
