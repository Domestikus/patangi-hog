import type { GameOverCause, SkyPhase } from '../core/types';
import type { LayoutMode } from '../render/viewport';
import type { LeaderboardEntry } from '../storage/leaderboard';
import type { InitialsSlotIndex, KioskState } from './kioskFsm';

export interface OverlayCallbacks {
  onToggleMute(): void;
  onInitialsStep(index: InitialsSlotIndex, delta: 1 | -1): void;
  onInitialsSelectSlot(index: InitialsSlotIndex): void;
  onInitialsSave(): void;
  onInitialsSkip(): void;
  onPlayAgain(): void;
}

export interface OverlayController {
  element: HTMLElement;
  setLayoutMode(mode: LayoutMode): void;
  update(state: KioskState, entries: readonly LeaderboardEntry[]): void;
  destroy(): void;
}

const FAILURE_CAUSE_COPY: Readonly<Record<GameOverCause, string>> = {
  sling_snap: 'Sling Snapped!',
  thunder_cloud: 'Zapped by Thunder Cloud!',
  rooftops: 'Hit the Rooftops!',
  rival_kite: 'Clipped a Rival Kite!',
};

const SKY_PHASE_LABELS: Readonly<Record<SkyPhase, string>> = {
  MORNING: 'Morning',
  AFTERNOON: 'Afternoon',
  GOLDEN_SUNSET: 'Golden Sunset',
  NEON_NIGHT: 'Neon Night',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function isolateControl(el: HTMLElement): void {
  el.dataset.uiControl = '';
  el.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
  });
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

function buildSliceRuleIcon(): SVGSVGElement {
  const svg = createSvgElement('svg', {
    width: '24',
    height: '24',
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
  });
  // Golden Target Manja line being severed by a cyan slash
  svg.appendChild(
    createSvgElement('line', {
      x1: '6',
      y1: '20',
      x2: '18',
      y2: '4',
      stroke: '#FFD22E',
      'stroke-width': '3',
      'stroke-linecap': 'round',
    }),
  );
  svg.appendChild(
    createSvgElement('line', {
      x1: '4',
      y1: '8',
      x2: '20',
      y2: '15',
      stroke: '#38BDF8',
      'stroke-width': '2.5',
      'stroke-linecap': 'round',
    }),
  );
  svg.appendChild(
    createSvgElement('circle', {
      cx: '12',
      cy: '12',
      r: '3',
      fill: '#FFF4B8',
      stroke: '#181425',
      'stroke-width': '1.2',
    }),
  );
  return svg;
}

function buildDodgeRuleIcon(): SVGSVGElement {
  const svg = createSvgElement('svg', {
    width: '24',
    height: '24',
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
  });
  // Red Hazard Kite diamond + barbed Hazard Manja
  svg.appendChild(
    createSvgElement('line', {
      x1: '12',
      y1: '14',
      x2: '7',
      y2: '22',
      stroke: '#FF3355',
      'stroke-width': '2.4',
      'stroke-dasharray': '3 2',
      'stroke-linecap': 'round',
    }),
  );
  svg.appendChild(
    createSvgElement('polygon', {
      points: '12,2 20,9 12,16 4,9',
      fill: '#E62E4D',
      stroke: '#181425',
      'stroke-width': '2',
      'stroke-linejoin': 'round',
    }),
  );
  return svg;
}

function buildSpeakerIcon(muted: boolean): SVGSVGElement {
  const svg = createSvgElement('svg', {
    width: '15',
    height: '15',
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
  });
  svg.appendChild(
    createSvgElement('polygon', {
      points: '3,9 8,9 13,4 13,20 8,15 3,15',
      fill: 'currentColor',
    }),
  );
  if (muted) {
    svg.appendChild(
      createSvgElement('line', {
        x1: '16',
        y1: '8',
        x2: '22',
        y2: '16',
        stroke: 'currentColor',
        'stroke-width': '2.5',
        'stroke-linecap': 'round',
      }),
    );
    svg.appendChild(
      createSvgElement('line', {
        x1: '22',
        y1: '8',
        x2: '16',
        y2: '16',
        stroke: 'currentColor',
        'stroke-width': '2.5',
        'stroke-linecap': 'round',
      }),
    );
  } else {
    svg.appendChild(
      createSvgElement('path', {
        d: 'M16.5 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12',
        stroke: 'currentColor',
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
      }),
    );
  }
  return svg;
}

function renderLeaderboardRows(
  listEl: HTMLOListElement,
  entries: readonly LeaderboardEntry[],
  highlightedRank: number | null,
): void {
  const rows: HTMLLIElement[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) {
      continue;
    }
    const li = createEl(
      'li',
      highlightedRank === i ? 'lb-row lb-row--highlight' : 'lb-row',
    );
    const rank = createEl('span', 'lb-rank', `#${i + 1}`);
    const initials = createEl('span', 'lb-initials', entry.initials);
    const score = createEl('span', 'lb-score', entry.score.toLocaleString('en-US'));
    const slices = createEl('span', 'lb-slices', `${entry.slices}S`);
    const dot = createEl('span', `lb-phase-dot lb-phase-dot--${entry.phase}`);
    dot.title = SKY_PHASE_LABELS[entry.phase];
    li.append(rank, initials, score, slices, dot);
    rows.push(li);
  }
  listEl.replaceChildren(...rows);
}

/**
 * Formats a GameOverCause into canonical human-readable arcade copy.
 */
export function formatFailureCause(cause: GameOverCause): string {
  return FAILURE_CAUSE_COPY[cause];
}

/**
 * Builds and updates the pointer-isolated DOM overlays inside the 960x540 stage.
 */
export function createOverlayController(callbacks: OverlayCallbacks): OverlayController {
  const root = createEl('div', 'kiosk-overlays');

  // Persistent top-right Mute button (always accessible, isolated from playfield flaps)
  const muteBtn = createEl('button', 'kiosk-btn mute-btn');
  muteBtn.type = 'button';
  muteBtn.setAttribute('aria-label', 'Toggle sound');
  isolateControl(muteBtn);
  muteBtn.addEventListener('click', () => callbacks.onToggleMute());

  // Transient toast banner
  const toastEl = createEl('div', 'kiosk-toast');
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  toastEl.hidden = true;

  // 1. ATTRACT screen
  const attractScreen = createEl('section', 'kiosk-screen');
  attractScreen.dataset.screen = 'ATTRACT';

  const brand = createEl('div', 'attract-brand');
  brand.setAttribute('aria-label', 'PATANG — PYGMY HOG SKY RUNNER');
  const title = createEl('h1', 'attract-title', 'PATANG');
  const subtitle = createEl('p', 'attract-subtitle', 'PYGMY HOG SKY RUNNER');
  brand.append(title, subtitle);

  const bottomBar = createEl('div', 'attract-bottom-bar');
  const attractCta = createEl('div', 'cta-pill', 'TAP / SPACE TO FLY');

  const ruleStrip = createEl('div', 'rule-strip');
  const sliceRule = createEl('span', 'rule-item rule-item--slice');
  sliceRule.append(buildSliceRuleIcon(), createEl('span', undefined, 'SLICE'));
  const divider = createEl('span', 'rule-divider');
  const dodgeRule = createEl('span', 'rule-item rule-item--dodge');
  dodgeRule.append(buildDodgeRuleIcon(), createEl('span', undefined, 'DODGE'));
  ruleStrip.append(sliceRule, divider, dodgeRule);
  bottomBar.append(attractCta, ruleStrip);

  const attractLbCard = createEl('aside', 'attract-leaderboard');
  attractLbCard.appendChild(createEl('h2', 'panel-heading', 'TOP 5 SKY RUNNERS'));
  const attractLbList = createEl('ol', 'lb-list');
  attractLbCard.appendChild(attractLbList);

  attractScreen.append(brand, bottomBar, attractLbCard);

  // 2. INITIALS_ENTRY screen
  const initialsScreen = createEl('section', 'kiosk-screen');
  initialsScreen.dataset.screen = 'INITIALS_ENTRY';
  const initialsBackdrop = createEl('div', 'modal-backdrop');
  const initialsCard = createEl('div', 'modal-card');
  isolateControl(initialsCard);

  initialsCard.appendChild(createEl('div', 'badge-top5', 'NEW TOP 5!'));
  initialsCard.appendChild(createEl('h2', 'modal-title', 'ENTER YOUR INITIALS'));
  const initialsSubstats = createEl('p', 'modal-substats');
  initialsCard.appendChild(initialsSubstats);

  const slotsContainer = createEl('div', 'initials-slots');
  const slotCharBtns: HTMLButtonElement[] = [];

  for (let idx = 0; idx < 3; idx++) {
    const slotIdx = idx as InitialsSlotIndex;
    const col = createEl('div', 'initial-slot-col');

    const upBtn = createEl('button', 'kiosk-btn stepper-btn', '▲');
    upBtn.type = 'button';
    upBtn.setAttribute('aria-label', `Next letter for slot ${idx + 1}`);
    isolateControl(upBtn);
    upBtn.addEventListener('click', () => callbacks.onInitialsStep(slotIdx, 1));

    const charBtn = createEl('button', 'kiosk-btn slot-char-btn', 'A');
    charBtn.type = 'button';
    charBtn.setAttribute('aria-label', `Select initial slot ${idx + 1}`);
    isolateControl(charBtn);
    charBtn.addEventListener('click', () => callbacks.onInitialsSelectSlot(slotIdx));
    slotCharBtns.push(charBtn);

    const downBtn = createEl('button', 'kiosk-btn stepper-btn', '▼');
    downBtn.type = 'button';
    downBtn.setAttribute('aria-label', `Previous letter for slot ${idx + 1}`);
    isolateControl(downBtn);
    downBtn.addEventListener('click', () => callbacks.onInitialsStep(slotIdx, -1));

    col.append(upBtn, charBtn, downBtn);
    slotsContainer.appendChild(col);
  }
  initialsCard.appendChild(slotsContainer);

  const initialsActions = createEl('div', 'initials-actions');
  const saveBtn = createEl('button', 'kiosk-btn btn-primary', 'SAVE');
  saveBtn.type = 'button';
  isolateControl(saveBtn);
  saveBtn.addEventListener('click', () => callbacks.onInitialsSave());

  const skipBtn = createEl('button', 'kiosk-btn btn-secondary', 'SKIP');
  skipBtn.type = 'button';
  isolateControl(skipBtn);
  skipBtn.addEventListener('click', () => callbacks.onInitialsSkip());

  initialsActions.append(saveBtn, skipBtn);
  initialsCard.appendChild(initialsActions);
  initialsCard.appendChild(createEl('p', 'modal-hint', 'ENTER TO SAVE • ESC TO SKIP'));

  initialsBackdrop.appendChild(initialsCard);
  initialsScreen.appendChild(initialsBackdrop);

  // 3. GAME_OVER screen
  const gameOverScreen = createEl('section', 'kiosk-screen');
  gameOverScreen.dataset.screen = 'GAME_OVER';
  const gameOverBackdrop = createEl('div', 'modal-backdrop');
  const gameOverCard = createEl('div', 'modal-card modal-card--wide');
  isolateControl(gameOverCard);

  const causeHeading = createEl('h2', 'modal-cause');
  const statsGrid = createEl('div', 'stats-grid');

  function makeStatBox(label: string) {
    const box = createEl('div', 'stat-box');
    box.appendChild(createEl('span', 'stat-label', label));
    const valueEl = createEl('span', 'stat-value', '0');
    box.appendChild(valueEl);
    statsGrid.appendChild(box);
    return valueEl;
  }

  const statScoreEl = makeStatBox('Score');
  const statSlicesEl = makeStatBox('Slices');
  const statStreakEl = makeStatBox('Best Streak');
  const statPhaseEl = makeStatBox('Sky Phase');

  const gameOverLbWrap = createEl('div', 'gameover-lb-wrap');
  gameOverLbWrap.appendChild(createEl('h3', 'panel-heading', 'TOP 5 SKY RUNNERS'));
  const gameOverLbList = createEl('ol', 'lb-list');
  gameOverLbWrap.appendChild(gameOverLbList);

  const playAgainWrap = createEl('div', 'gameover-cta-wrap');
  const playAgainBtn = createEl('button', 'kiosk-btn cta-pill', 'TAP / SPACE TO PLAY AGAIN');
  playAgainBtn.type = 'button';
  isolateControl(playAgainBtn);
  playAgainBtn.addEventListener('click', () => callbacks.onPlayAgain());
  playAgainWrap.appendChild(playAgainBtn);

  gameOverCard.append(causeHeading, statsGrid, gameOverLbWrap, playAgainWrap);
  gameOverBackdrop.appendChild(gameOverCard);
  gameOverScreen.appendChild(gameOverBackdrop);

  root.append(muteBtn, toastEl, attractScreen, initialsScreen, gameOverScreen);

  let lastMuted: boolean | null = null;
  let lastScreen: KioskState['screen'] | null = null;
  let lastEntriesRef: readonly LeaderboardEntry[] | null = null;
  let lastHighlightedRank: number | null | undefined = undefined;
  let lastToastMessage: string | null | undefined = undefined;
  let lastInitialsKey = '';
  let lastMuteBelowHitbox: boolean | null = null;
  let lastLayoutMode: LayoutMode | null = null;

  function renderMuteButton(muted: boolean, belowHitbox: boolean): void {
    if (lastMuted === muted && lastMuteBelowHitbox === belowHitbox) {
      return;
    }
    lastMuteBelowHitbox = belowHitbox;
    muteBtn.classList.toggle('mute-btn--below-hitbox', belowHitbox);
    if (lastMuted === muted) {
      return;
    }
    lastMuted = muted;
    muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    const label = createEl('span', undefined, muted ? 'MUTED' : 'SOUND');
    const hint = createEl('span', 'mute-key-hint', 'M');
    muteBtn.replaceChildren(buildSpeakerIcon(muted), label, hint);
  }

  return {
    element: root,

    setLayoutMode(mode: LayoutMode): void {
      if (lastLayoutMode === mode) {
        return;
      }
      lastLayoutMode = mode;
      attractCta.textContent = mode === 'portrait' ? 'TAP TO FLY' : 'TAP / SPACE TO FLY';
      playAgainBtn.textContent = mode === 'portrait' ? 'PLAY AGAIN' : 'TAP / SPACE TO PLAY AGAIN';
    },

    update(state: KioskState, entries: readonly LeaderboardEntry[]): void {
      const belowHitbox = state.screen === 'PLAYING' && state.showHitboxes;
      renderMuteButton(state.muted, belowHitbox);

      if (lastToastMessage !== state.toastMessage) {
        lastToastMessage = state.toastMessage;
        if (state.toastMessage) {
          toastEl.textContent = state.toastMessage;
          toastEl.hidden = false;
        } else {
          toastEl.hidden = true;
        }
      }

      const screenChanged = lastScreen !== state.screen;
      if (screenChanged) {
        lastScreen = state.screen;
        attractScreen.hidden = state.screen !== 'ATTRACT';
        initialsScreen.hidden = state.screen !== 'INITIALS_ENTRY';
        gameOverScreen.hidden = state.screen !== 'GAME_OVER';
      }

      const entriesChanged = lastEntriesRef !== entries;
      const highlightedRank = state.runSummary?.highlightedRank ?? null;

      if (state.screen === 'ATTRACT') {
        if (screenChanged || entriesChanged) {
          lastEntriesRef = entries;
          renderLeaderboardRows(attractLbList, entries, null);
        }
      } else if (state.screen === 'INITIALS_ENTRY') {
        const initialsKey = `${state.initials.join('')}:${state.slotIndex}`;
        if (screenChanged || initialsKey !== lastInitialsKey) {
          lastInitialsKey = initialsKey;
          const summary = state.runSummary;
          if (summary && screenChanged) {
            initialsSubstats.textContent = `SCORE ${summary.finalScore.toLocaleString('en-US')} • ${summary.slices} SLICES`;
          }
          for (let i = 0; i < 3; i++) {
            const btn = slotCharBtns[i];
            if (!btn) {
              continue;
            }
            btn.textContent = state.initials[i] ?? 'A';
            btn.classList.toggle('slot-char-btn--active', state.slotIndex === i);
          }
        }
      } else if (state.screen === 'GAME_OVER') {
        if (screenChanged || entriesChanged || lastHighlightedRank !== highlightedRank) {
          lastEntriesRef = entries;
          lastHighlightedRank = highlightedRank;
          const summary = state.runSummary;
          if (summary) {
            causeHeading.textContent = formatFailureCause(summary.cause);
            statScoreEl.textContent = summary.finalScore.toLocaleString('en-US');
            statSlicesEl.textContent = String(summary.slices);
            statStreakEl.textContent = `${summary.bestStreak}×`;
            statPhaseEl.textContent = SKY_PHASE_LABELS[summary.phase];
            renderLeaderboardRows(gameOverLbList, entries, summary.highlightedRank);
          } else {
            renderLeaderboardRows(gameOverLbList, entries, null);
          }
        }
      }
    },

    destroy(): void {
      root.remove();
    },
  };
}
