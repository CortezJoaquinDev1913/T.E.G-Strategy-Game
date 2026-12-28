import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { GameView, ScorePointsView, ScoreWeightsView, StandingView } from '../../../core/api/api-types';
import { PlayerBadgeComponent } from '../../../shared/ui/player-badge.component';
import type { PlayerState } from '../../../shared/ui/player-shapes';
import { closeReasonLabel, commonObjectiveTarget, formatPoints, objectiveText, standingStatusLabel } from '../game-labels';

let nextStatsUid = 0;

/** The rows made of a quantity and its points: the key is the same in the weights and in the points of the standings. */
interface StatRow {
  readonly key: string;
  readonly label: string;
  readonly weight: keyof ScoreWeightsView & keyof ScorePointsView;
  readonly quantity: (row: StandingView) => number;
}

const STAT_ROWS: readonly StatRow[] = [
  { key: 'countries', label: 'Países al final', weight: 'countriesAtEnd', quantity: (r) => r.countriesAtEnd },
  { key: 'conquered', label: 'Países conquistados', weight: 'countriesConquered', quantity: (r) => r.stats.countriesConquered },
  { key: 'eliminations', label: 'Jugadores eliminados', weight: 'eliminations', quantity: (r) => r.stats.eliminations },
  { key: 'armies', label: 'Ejércitos colocados', weight: 'armiesPlaced', quantity: (r) => r.stats.armiesPlaced },
  { key: 'cards', label: 'Tarjetas ganadas', weight: 'cardsEarned', quantity: (r) => r.stats.cardsEarned },
];

/**
 * "Fin de la partida": who won, how the game closed and the table of the final standings, one column per participant in the order of
 * the standings (by score). The winner is the one the standings call "Winner" (the best-ranked CANDIDATE), which is not necessarily
 * the first column. Everything is public at this point: the missions are revealed. The weights of the points come with the standings.
 * A panel in the page, not a dialog: the board and the history stay readable under it, so Escape means nothing here. The focus goes
 * to the title when it appears (the announcement that was there is gone). PRESENTATIONAL.
 */
@Component({
  selector: 'app-final-stats',
  imports: [RouterLink, PlayerBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel finished" data-testid="finished" [attr.aria-labelledby]="titleId">
      <h2 #title tabindex="-1" [id]="titleId" data-heading>Fin de la partida</h2>

      @if (winner(); as won) {
        <div class="winner" data-testid="finished-winner">
          <app-player-badge [color]="won.color" [name]="won.name" />
          <p class="who">{{ won.name }} ha ganado</p>
        </div>
      } @else {
        <p>La partida terminó.</p>
      }
      @if (reason(); as text) {
        <p class="reason" data-testid="finished-reason">{{ text }}</p>
      }

      @if (table(); as t) {
        <div class="scroll" role="region" tabindex="0" aria-label="Estadísticas finales (se desplaza hacia los lados)" data-testid="finished-scroll">
          <table>
            <caption class="sr-only">Estadísticas finales por jugador. En cada celda: cantidad · puntos.</caption>
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Concepto</span></th>
                @for (c of t.columns; track c.seat) {
                  <th scope="col" [class.is-winner]="c.isWinner">
                    <app-player-badge [color]="c.color" [name]="c.name" [state]="c.state" />
                    @if (c.isBot) {
                      <span class="kind">(bot)</span>
                    }
                    @if (c.isWinner) {
                      <span class="mark">GANADOR</span>
                    }
                  </th>
                }
              </tr>
            </thead>
            <tbody>
              <tr data-stat="status">
                <th scope="row">Estado</th>
                @for (c of t.columns; track c.seat) {
                  <td [class.is-winner]="c.isWinner">{{ c.statusLabel }}</td>
                }
              </tr>
              @for (r of t.stats; track r.key) {
                <tr [attr.data-stat]="r.key">
                  <th scope="row">{{ r.label }} <span class="note">x{{ r.weight }}</span></th>
                  @for (cell of r.cells; track $index) {
                    <td [class.is-winner]="cell.isWinner">{{ cell.text }}</td>
                  }
                </tr>
              }
              <tr data-stat="total" class="total">
                <th scope="row">Total de puntos</th>
                @for (c of t.columns; track c.seat) {
                  <td [class.is-winner]="c.isWinner">{{ c.total }}</td>
                }
              </tr>
              <tr data-stat="mission">
                <th scope="row">Misión secreta</th>
                @for (c of t.columns; track c.seat) {
                  <td class="mission" [class.is-winner]="c.isWinner">
                    @if (c.mission.text === null) {
                      <span class="note">Sin misión</span>
                    } @else {
                      <span>{{ c.mission.text }}</span>
                      @if (c.mission.round !== null) {
                        <span class="ok"><span role="img" aria-label="Cumplida">✔</span> ronda {{ c.mission.round }}, {{ c.mission.closed ? 'cerró' : 'siguió' }}</span>
                      } @else {
                        <span class="no"><span role="img" aria-label="No cumplida">✘</span></span>
                      }
                    }
                  </td>
                }
              </tr>
              <tr data-stat="common">
                <th scope="row">Objetivo común <span class="note">({{ t.commonTarget }} países)</span></th>
                @for (c of t.columns; track c.seat) {
                  <td [class.is-winner]="c.isWinner">
                    @if (c.commonMet) {
                      <span class="ok" role="img" aria-label="Cumplido">✔</span>
                    } @else {
                      <span class="no" role="img" aria-label="No cumplido">✘</span>
                    }
                  </td>
                }
              </tr>
            </tbody>
          </table>
        </div>
      }

      <div class="actions" data-testid="finished-actions">
        <a class="btn btn-primary" routerLink="/new">Nueva partida</a>
        <button type="button" class="btn" (click)="showHistory.emit()">Ver historial</button>
        <a class="btn" routerLink="/">Volver al menu</a>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .finished {
      display: grid;
      gap: var(--space-4);
      min-width: 0;
      border-color: var(--color-primary);
    }
    .finished > * {
      margin: 0;
      min-width: 0;
    }
    .winner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2) var(--space-4);
    }
    .who {
      margin: 0;
      font-size: var(--text-body-lg);
      overflow-wrap: anywhere;
    }
    .reason {
      color: var(--color-secondary);
      font-size: var(--text-body-lg);
    }
    /* Wide table, narrow screen: it scrolls on its own and the row labels stay in sight. */
    .scroll {
      overflow-x: auto;
      border: var(--border-thin) solid var(--color-border);
    }
    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
    }
    th,
    td {
      min-width: 6.5rem;
      padding: var(--space-2) var(--space-3);
      border-bottom: var(--border-thin) solid var(--color-border);
      text-align: center;
      vertical-align: top;
      font-weight: 400;
      overflow-wrap: anywhere;
    }
    tbody th {
      position: sticky;
      left: 0;
      z-index: var(--z-base);
      min-width: 8.5rem;
      background: var(--color-surface);
      text-align: left;
    }
    thead th {
      vertical-align: bottom;
    }
    tr:last-child > * {
      border-bottom: 0;
    }
    .is-winner {
      background: var(--color-surface-raised);
      border-inline: var(--border-thin) solid var(--color-primary);
    }
    .kind,
    .note {
      color: var(--color-muted);
    }
    .mark {
      display: block;
      font-family: var(--font-heading);
      font-size: var(--text-tag);
      color: var(--color-primary);
    }
    .total td {
      font-family: var(--font-heading);
      font-size: var(--text-h2);
      color: var(--color-primary);
    }
    .mission {
      min-width: 11rem;
      text-align: left;
    }
    .mission > span {
      display: block;
    }
    .ok {
      color: var(--color-success);
    }
    .no {
      color: var(--color-danger);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    .btn {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  `,
})
export class FinalStatsComponent {
  readonly game = input.required<GameView>();
  /** The player wants to read the history: the page takes the keyboard there. */
  readonly showHistory = output<void>();

  protected readonly titleId = `final-stats-title-${nextStatsUid++}`;
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  protected readonly winner = computed(() => {
    const game = this.game();
    return game.winner === null ? null : (game.participants.find((p) => p.seat === game.winner) ?? null);
  });
  protected readonly reason = computed(() => closeReasonLabel(this.game().winReason, this.game().standings?.byScore ?? false));

  /** The standings as rows and columns, ready to print; null when the view carries none. */
  protected readonly table = computed(() => {
    const game = this.game();
    const standings = game.standings;
    if (!standings) return null;
    const columns = standings.rows.flatMap((row) => {
      const who = game.participants.find((p) => p.seat === row.seat);
      if (!who) return [];
      const noMission = row.mission.kind === 'None';
      return [
        {
          seat: row.seat,
          name: who.name,
          color: who.color,
          isBot: who.kind === 'Bot',
          isWinner: row.status === 'Winner',
          state: (row.status === 'Eliminated' ? 'eliminated' : 'normal') as PlayerState,
          statusLabel: standingStatusLabel(row.status),
          standing: row,
          total: formatPoints(row.points.total),
          mission: {
            text: noMission ? null : objectiveText(row.mission),
            round: row.missionFulfilledRound,
            // The mission "closed" the game only when it was what ended it, and this participant is who closed it.
            closed: game.winReason === 'SecretObjective' && game.closedBy === row.seat,
          },
          commonMet: row.commonObjectiveMet,
        },
      ];
    });
    const stats = STAT_ROWS.map((def) => ({
      key: def.key,
      label: def.label,
      weight: formatPoints(standings.weights[def.weight]),
      cells: columns.map((c) => ({
        isWinner: c.isWinner,
        text: `${def.quantity(c.standing)} · ${formatPoints(c.standing.points[def.weight])}`,
      })),
    }));
    return { columns, stats, commonTarget: commonObjectiveTarget(game.participants.length) };
  });

  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }
}
