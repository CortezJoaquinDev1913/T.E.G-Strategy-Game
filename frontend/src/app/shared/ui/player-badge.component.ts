import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PLAYER_VISUALS, PlayerColor, PlayerState, playerAriaLabel } from './player-shapes';

let nextUid = 0;

/**
 * A player marker that never relies on colour alone: unique SHAPE + unique PATTERN + visible NAME,
 * plus a text tag for the active / eliminated states.
 */
@Component({
  selector: 'app-player-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './player-badge.component.html',
  styleUrl: './player-badge.component.css',
})
export class PlayerBadgeComponent {
  readonly color = input.required<PlayerColor>();
  readonly name = input.required<string>();
  readonly state = input<PlayerState>('normal');

  private readonly uid = nextUid++;

  protected readonly visual = computed(() => PLAYER_VISUALS[this.color()]);
  protected readonly circle = computed(() => {
    const s = this.visual().shape;
    return s.kind === 'circle' ? s : null;
  });
  protected readonly polygon = computed(() => {
    const s = this.visual().shape;
    return s.kind === 'polygon' ? s : null;
  });
  protected readonly ariaLabel = computed(() => playerAriaLabel(this.name(), this.color(), this.state()));
  protected readonly patternRef = computed(() => `pat-${this.uid}-${this.visual().pattern.id}`);
  protected readonly patternUrl = computed(() => `url(#${this.patternRef()})`);
}
