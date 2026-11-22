import { RULES } from '@blackops/rules';
import { useEffect, useRef } from 'react';
import { PROFILES, type ProfileId } from '../latency';
import type { Settings } from '../useHunt';

export const RULES_TEXT = [
  'A courier is hiding somewhere in the Underpass. Nobody knows where, not even us.',
  `You have ${RULES.maxTurns} turns. Every turn has two steps: move up to 2 streets (or stay), then Scan or Throw a net.`,
  'Scan tells only you how close it is, counting squares straight across the grid (through buildings, diagonals count 2): HOT within 1, WARM 2–3, COOL 4–5, COLD 6+.',
  `A net covers your square and the 4 squares touching its sides (not diagonals). You have ${RULES.nets} nets.`,
  'After every turn the courier moves one street. It never steps next to you, so standing at the mouth of a dead end traps it.',
];

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  /** Opened from "How to play" during a hunt: closing returns to it. */
  midHunt: boolean;
  onStart: () => void;
  onClose: () => void;
}

export function Intro({ settings, onSettings, midHunt, onStart, onClose }: Props) {
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="intro-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="intro">
        <button type="button" className="close" aria-label="Close" onClick={onClose}>
          ×
        </button>
        <p className="kicker">BLACKOPS · playtest</p>
        <h1 id="intro-title">Catch the courier nobody can see.</h1>
        <p className="lede">{RULES_TEXT[0]}</p>
        <ul className="cards">
          <li>
            <span className="card-icon move" aria-hidden="true" />
            <strong>1 · Move</strong>
            <span>up to 2 streets (or stay), then:</span>
          </li>
          <li>
            <span className="card-icon scan" aria-hidden="true" />
            <strong>2 · Scan</strong>
            <span>
              <b className="hot">HOT</b> ≤1 · <b className="warm">WARM</b> 2–3 · <b className="cool">COOL</b> 4–5 · <b className="cold">COLD</b> 6+
              squares, straight through buildings
            </span>
          </li>
          <li>
            <span className="card-icon net" aria-hidden="true" />
            <strong>or Net</strong>
            <span>covers a + shape: your square and the 4 touching it · {RULES.nets} nets</span>
          </li>
        </ul>
        <p className="lede small">It moves one street after every turn and never steps next to you. Stand at the mouth of a dead end and it is trapped.</p>

        <div className="settings">
          <label className="toggle">
            <input type="checkbox" checked={settings.assist} onChange={(e) => onSettings({ ...settings, assist: e.target.checked })} />
            <span>Show where it could be</span>
          </label>
          <label className="select">
            <span>Network speed</span>
            <select value={settings.profile} onChange={(e) => onSettings({ ...settings, profile: e.target.value as ProfileId })}>
              {Object.values(PROFILES).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <p className="fineprint">{PROFILES[settings.profile].blurb}</p>
        </div>
        <button ref={start} type="button" className="primary big" onClick={midHunt ? onClose : onStart}>
          {midHunt ? 'Back to the hunt' : 'Start the hunt'}
        </button>
      </div>
    </div>
  );
}
