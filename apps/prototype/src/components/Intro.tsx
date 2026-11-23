import { LEVELS, RULES } from '@blackops/rules';
import { useEffect, useRef } from 'react';
import { PROFILES, type ProfileId } from '../latency';
import type { LevelId, Settings } from '../useHunt';

export const RULES_TEXT = [
  'Something is hiding in the city. Every step gives you a clue. Find it before it escapes.',
  'Tap a square up to 2 steps away to step there. You hear how close it is: Hot (next to you), Warm (2–3 squares), Cool (4–5), Cold (6+). Distance counts straight across the map, through buildings.',
  'Step onto its square and you find it. The purple glow shows every square it can still be on.',
  `Close but not sure? Choose Throw net and tap a square: the net covers that square and the 4 touching it (not diagonals), but gives no clue. You have ${RULES.nets} nets and ${RULES.maxTurns} turns.`,
  'Level 1: the package stands still. Level 2: the courier sneaks one square away after every turn, and never steps next to you.',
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
        <h1 id="intro-title">Something is hiding in the city.</h1>
        <p className="lede">Every step gives you a clue: hot or cold. Find it before it escapes. Nobody knows where it is, not even us.</p>
        <ol className="steps">
          <li>
            <span className="step-icon walk" aria-hidden="true" />
            <span>
              <strong>Tap a square to step there.</strong> You hear if you are getting <b className="hot">warmer</b> or <b className="cold">colder</b>.
            </span>
          </li>
          <li>
            <span className="step-icon glow" aria-hidden="true" />
            <span>
              <strong>Follow the purple glow.</strong> It shows every square it can still be on.
            </span>
          </li>
          <li>
            <span className="step-icon net" aria-hidden="true" />
            <span>
              <strong>Step onto it to find it.</strong> Not sure which square? Throw a net over 5 squares ({RULES.nets} nets).
            </span>
          </li>
        </ol>
        <p className="why">
          It is encrypted on Ethereum: no player can see it, and neither can we. When the hunt ends, every clue is checked onchain.
        </p>
        <button ref={start} type="button" className="primary big" onClick={midHunt ? onClose : onStart}>
          {midHunt ? 'Back to the hunt' : 'Start'}
        </button>
        <details className="options">
          <summary>Options</summary>
          <label className="select">
            <span>Level</span>
            <select value={settings.level} onChange={(e) => onSettings({ ...settings, level: e.target.value as LevelId })}>
              <option value="package">1 · {LEVELS.package.name} (stands still)</option>
              <option value="courier">2 · {LEVELS.courier.name} (moves)</option>
            </select>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.assist} onChange={(e) => onSettings({ ...settings, assist: e.target.checked })} />
            <span>Show the purple glow</span>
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
          <p className="fineprint">{PROFILES[settings.profile].blurb} Keyboard: arrow keys look around, Enter acts, N for the net.</p>
        </details>
      </div>
    </div>
  );
}
