import { CELLS, DISTRICT_ONE, type Action } from '@blackops/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { installAiApi } from './aiApi';
import { Board } from './components/Board';
import { Controls, coachFor } from './components/Controls';
import { EndPanel, trailOf } from './components/EndPanel';
import { Intro } from './components/Intro';
import { downloadPlaytest, playtest } from './playtest';
import { useHunt, type Settings } from './useHunt';

const SETTINGS_KEY = 'blackops.settings.v2';
const DEFAULT_SETTINGS: Settings = { profile: 'optimized', assist: true, level: 'package' };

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
  const [mode, setMode] = useState<Action>('scan');
  const [replayStep, setReplayStep] = useState(0);
  const [copied, setCopied] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const hunt = useHunt(settings);
  const { model } = hunt;
  const level = model.hunt.level;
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

  // Every turn starts in "walk & listen": throwing a net is always a deliberate second choice.
  useEffect(() => setMode('scan'), [model.outcomes.length]);
  useEffect(() => {
    if (model.hunt.netsLeft === 0) setMode('scan');
  }, [model.hunt.netsLeft]);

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
    const t = setTimeout(() => setReplayStep((s) => s + 1), 750);
    return () => clearTimeout(t);
  }, [replaying, replayStep, trail.length]);

  const fog = useMemo(() => {
    if (!settings.assist || over) return null;
    const f = new Float64Array(CELLS);
    for (let c = 0; c < CELLS; c++) f[c] = model.belief.prob(c);
    return f;
  }, [settings.assist, over, model.belief]);
  const possible = useMemo(() => (fog ? Array.from(fog.keys()).filter((c) => fog[c]! > 1e-9) : null), [fog]);

  const step = Math.min(replayStep, Math.max(0, trail.length - 1));
  const hunterShown = over ? (step === 0 ? DISTRICT_ONE.hunterStart : model.records[step - 1]!.hunter) : (model.pending?.dest ?? model.hunt.hunter);
  const outcomesShown = over ? model.outcomes.filter((o) => o.turn <= step) : model.outcomes;
  const turnShown = Math.min(model.hunt.turn + (over ? 0 : 1), level.maxTurns);
  const coach = coachFor(model.phase, model.outcomes, level, model.hunt.netsLeft, model.pending);

  const startNew = (voluntary: boolean, levelId = settings.level) => {
    if (levelId !== settings.level) setSettings({ ...settings, level: levelId });
    hunt.newHunt(voluntary, levelId);
    setFocusSignal((n) => n + 1);
  };

  return (
    <div className="app">
      <header className="hud">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <span className="brand-name">Hot &amp; Cold</span>
          <span className="district">
            in the dark · Level {level.moving ? 2 : 1}: {level.name}
          </span>
        </div>
        <div className="meters" aria-live="polite">
          <span className="meter">
            Turn <b>{turnShown}</b> of {level.maxTurns}
          </span>
          <span className="meter nets" aria-label={`${model.hunt.netsLeft} of ${level.nets} nets left`}>
            {Array.from({ length: level.nets }, (_, i) => (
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
            legal={over ? 0n : hunt.legal}
            planned={model.phase === 'pending' ? model.planned : model.phase === 'aim' ? model.selected : null}
            mode={mode}
            fog={fog}
            outcomes={outcomesShown}
            trail={over ? trail.slice(0, step + 1) : null}
            ghost={over ? (trail[step] ?? null) : null}
            interactive={!over && !showIntro}
            focusSignal={focusSignal}
            onActivate={(c) => {
              if (model.phase === 'pending') hunt.select(c);
              else void hunt.act(mode, c).catch(() => undefined);
            }}
            onMode={(m) => setMode(m === 'catch' && model.hunt.netsLeft === 0 ? 'scan' : m)}
          />
          {settings.assist && !over && (
            <p className="legend">
              <span>
                <span className="fog-dot" aria-hidden="true" /> glow = where it can still be
              </span>
              <span>
                <span className="walk-dot" aria-hidden="true" /> outlined = where you can {mode === 'catch' ? 'throw' : 'step'}
              </span>
            </p>
          )}
        </div>
        {over ? (
          <EndPanel
            status={model.hunt.status}
            level={level}
            records={model.records}
            outcomes={model.outcomes}
            replayStep={step}
            replaying={replaying}
            onReplayToggle={() => {
              if (replaying) setReplaying(false);
              else {
                if (step >= trail.length - 1) setReplayStep(0);
                setReplaying(true);
              }
            }}
            onStep={(d) => {
              setReplaying(false);
              setReplayStep((s) => Math.min(Math.max(0, s + d), trail.length - 1));
            }}
            onAgain={() => startNew(true)}
            onNextLevel={!level.moving && model.hunt.status === 'captured' ? () => startNew(true, 'courier') : null}
            onShared={hunt.markShared}
          />
        ) : (
          <Controls
            phase={model.phase}
            mode={mode}
            netsLeft={model.hunt.netsLeft}
            coach={coach}
            pending={model.pending}
            possible={possible}
            nudgeNet={(() => {
              const last = model.outcomes.at(-1);
              return model.phase !== 'pending' && last?.kind === 'scan' && last.band === 3 && !last.found;
            })()}
            onMode={setMode}
          />
        )}
      </main>

      <footer className="footer">
        <button
          type="button"
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(playtest.exportJson());
              setCopied(true);
            } catch {
              downloadPlaytest();
            }
          }}
        >
          {copied ? 'Copied: paste it in your message' : 'Copy my results'}
        </button>
        <button type="button" className="link" onClick={downloadPlaytest}>
          Export playtest data
        </button>
        <span className="fineprint">Plaintext prototype · not audited, endorsed or operated by Zama</span>
      </footer>

      {showIntro && (
        <Intro
          settings={settings}
          onSettings={setSettings}
          midHunt={model.records.length > 0 || model.pending !== null}
          onStart={() => {
            setShowIntro(false);
            startNew(false);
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
