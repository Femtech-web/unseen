import { CELLS, DISTRICT_ONE, RULES, type Action } from '@blackops/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { installAiApi } from './aiApi';
import { Board } from './components/Board';
import { EndPanel, trailOf } from './components/EndPanel';
import { Intro } from './components/Intro';
import { TurnPanel, describe } from './components/TurnPanel';
import { PROFILES, type ProfileId } from './latency';
import { downloadPlaytest } from './playtest';
import { useHunt, type Settings } from './useHunt';

const SETTINGS_KEY = 'blackops.settings.v1';
const DEFAULT_SETTINGS: Settings = { profile: 'optimized', assist: true };

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [showIntro, setShowIntro] = useState(true);
  const [preview, setPreview] = useState<Action | null>(null);
  const [replayStep, setReplayStep] = useState(0);
  const [replaying, setReplaying] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const hunt = useHunt(settings);
  const { model } = hunt;
  const over = model.phase === 'over';

  const controller = useRef(hunt);
  controller.current = hunt;
  useEffect(() => installAiApi(() => controller.current), []);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Settings simply do not persist when storage is blocked.
    }
  }, [settings]);

  useEffect(() => {
    if (model.phase !== 'aim') setPreview(null);
  }, [model.phase]);

  useEffect(() => {
    if (!over) return;
    setReplayStep(0);
    setReplaying(true);
    hunt.markReplayWatched();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over]);

  const trail = useMemo(() => (over ? trailOf(model.records) : []), [over, model.records]);
  useEffect(() => {
    if (!replaying) return;
    if (replayStep >= trail.length - 1) {
      setReplaying(false);
      return;
    }
    const t = setTimeout(() => setReplayStep((s) => s + 1), 700);
    return () => clearTimeout(t);
  }, [replaying, replayStep, trail.length]);

  const fog = useMemo(() => {
    if (!settings.assist || over) return null;
    const f = new Float64Array(CELLS);
    for (let c = 0; c < CELLS; c++) f[c] = model.belief.prob(c);
    return f;
  }, [settings.assist, over, model.belief]);
  const possible = fog ? fog.filter((v) => v > 1e-9).length : 0;

  const last = model.outcomes.at(-1);
  const announcement = last ? `${describe(last).title}. ${describe(last).detail}` : '';

  const step = Math.min(replayStep, Math.max(0, trail.length - 1));
  const hunterShown = over ? (step === 0 ? DISTRICT_ONE.hunterStart : model.records[step - 1]!.hunter) : (model.pending?.dest ?? model.hunt.hunter);
  const outcomesShown = over ? model.outcomes.filter((o) => o.turn <= step) : model.outcomes;
  const currentTurn = Math.min(model.hunt.turn + (over ? 0 : 1), RULES.maxTurns);

  return (
    <div className="app">
      <header className="hud">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <span className="brand-name">BLACKOPS</span>
          <span className="district">{DISTRICT_ONE.name}</span>
        </div>
        <div className="meters">
          <span className="meter" aria-label={`Turn ${currentTurn} of ${RULES.maxTurns}`}>
            Turn <b>{currentTurn}</b>/{RULES.maxTurns}
          </span>
          <span className="meter nets" aria-label={`${model.hunt.netsLeft} of ${RULES.nets} nets left`}>
            {Array.from({ length: RULES.nets }, (_, i) => (
              <span key={i} className={i < model.hunt.netsLeft ? 'net-dot full' : 'net-dot'} aria-hidden="true" />
            ))}
          </span>
          <button type="button" className="link" onClick={() => setShowIntro(true)}>
            How to play
          </button>
        </div>
      </header>

      <main className="layout">
        <div className="stage">
          <Board
            hunter={hunterShown}
            legal={hunt.legal}
            selected={model.phase === 'pending' ? model.planned : model.selected}
            preview={preview}
            fog={fog}
            outcomes={outcomesShown}
            showLastScanRegion={!settings.assist && !over}
            trail={over ? trail.slice(0, step + 1) : null}
            ghost={over ? (trail[step] ?? null) : null}
            interactive={!over && !showIntro}
            canAct={model.phase === 'choose' || model.phase === 'aim'}
            focusSignal={focusSignal}
            onSelect={hunt.select}
            onAct={(a) => void hunt.act(a).catch(() => undefined)}
            onCancel={hunt.cancel}
          />
          {fog && !over && (
            <p className="possible" aria-live="polite">
              {possible === 1 ? 'Only one place it can be.' : `It could be in ${possible} places.`}
            </p>
          )}
        </div>
        {over ? (
          <EndPanel
            status={model.hunt.status}
            records={model.records}
            outcomes={model.outcomes}
            replayStep={step}
            replaying={replaying}
            onReplay={() => {
              setReplayStep(0);
              setReplaying(true);
            }}
            onStep={(d) => {
              setReplaying(false);
              setReplayStep((s) => Math.min(Math.max(0, s + d), trail.length - 1));
            }}
            onAgain={() => {
              hunt.newHunt(true);
              setFocusSignal((n) => n + 1);
            }}
            onShared={hunt.markShared}
          />
        ) : (
          <TurnPanel
            phase={model.phase}
            turn={model.hunt.turn}
            netsLeft={model.hunt.netsLeft}
            selected={model.selected}
            pending={model.pending}
            planned={model.planned}
            outcomes={model.outcomes}
            onAct={(a) => void hunt.act(a).catch(() => undefined)}
            onCancel={hunt.cancel}
            onPreview={setPreview}
          />
        )}
      </main>

      <footer className="footer">
        <label className="toggle">
          <input type="checkbox" checked={settings.assist} onChange={(e) => setSettings({ ...settings, assist: e.target.checked })} />
          <span>Show where it could be</span>
        </label>
        <label className="select">
          <span>Network</span>
          <select value={settings.profile} onChange={(e) => setSettings({ ...settings, profile: e.target.value as ProfileId })}>
            {Object.values(PROFILES).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="link" onClick={downloadPlaytest}>
          Export playtest data
        </button>
        <span className="fineprint">Plaintext prototype · not audited, endorsed or operated by Zama</span>
      </footer>

      <div className="sr-only" aria-live="assertive">
        {announcement}
      </div>

      {showIntro && (
        <Intro
          settings={settings}
          onSettings={setSettings}
          midHunt={model.records.length > 0 || model.pending !== null}
          onStart={() => {
            setShowIntro(false);
            if (model.records.length === 0 && model.pending === null) hunt.newHunt(false);
            setFocusSignal((n) => n + 1);
          }}
          onClose={() => {
            setShowIntro(false);
            setFocusSignal((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
