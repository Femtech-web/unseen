// The pieces several screens share. Each returns or holds Tailwind classes; one class per CSS property, since the
// stylesheet's order, not a class list's, decides between two that set the same thing.
import { cn } from './cn';

export const app = 'mx-auto flex min-h-dvh max-w-[520px] flex-col gap-3.5 px-4 pt-3 pb-7 wide:max-w-[1040px]';

/** A screen of text keeps a readable column on wide displays. */
export const narrow = 'w-full wide:mx-auto wide:max-w-[520px]';

/**
 * A screen with a board. On a phone its three parts stack in order: what is happening, the board, what to do. On a
 * wide display the board takes the left column and the other two stack beside it, so nothing needs scrolling.
 */
export const split = 'flex flex-col gap-3.5 wide:grid wide:grid-cols-[minmax(0,1fr)_380px] wide:grid-rows-[auto_auto_1fr] wide:items-start wide:gap-x-10';
export const splitTop = 'flex flex-col gap-3.5 wide:col-start-2 wide:row-start-1';
/** Beside the controls the board is as large as the column allows and never taller than the window. */
export const splitBoard = 'relative wide:col-start-1 wide:row-span-3 wide:row-start-1 wide:w-[min(100%,calc(100dvh-6.5rem))] wide:justify-self-center';
export const splitRest = 'flex flex-col gap-3.5 wide:col-start-2 wide:row-start-2';
/** A third part, for screens with more to say beside the board (a replay's controls, then the checks). */
export const splitLast = 'flex flex-col gap-3.5 wide:col-start-2 wide:row-start-3';

/** A screen that introduces something: a title, a lede, then what to do. */
export const stack = 'flex flex-col gap-4.5 pt-2';
export const title = 'm-0 text-[34px] leading-[1.08] font-bold tracking-[-0.03em]';
export const lede = 'm-0 text-[17px] leading-[1.45] text-ink-2';
export const field = 'flex flex-col gap-1.5 text-[14px] text-ink-2';
export const input = 'w-full rounded-control border border-line bg-bg px-3.5 py-3 text-[16px] text-ink';
export const fine = 'm-0 text-center text-[12.5px] leading-normal text-ink-3 [&_a]:text-ink-2';
export const mono = 'font-mono text-[12.5px] break-all';
export const row = 'flex gap-2 *:flex-1';
export const panel = 'flex flex-col gap-3.5';
export const notice = 'flex flex-col gap-2.5 rounded-card bg-paper p-4 text-[15px] leading-[1.45]';
export const verdict = 'm-0 text-[28px] font-extrabold tracking-[-0.02em]';
export const elapsed = 'text-ink-3 tabular-nums';

const BUTTON = { ink: 'bg-ink text-bg', yellow: 'bg-yellow text-on-yellow', quiet: 'bg-paper text-ink' } as const;

export const button = (tone: keyof typeof BUTTON = 'ink') =>
  cn('w-full rounded-[14px] border-0 px-5 py-[15px] text-[16px] font-[650] disabled:cursor-default disabled:opacity-50', BUTTON[tone]);

export const link = (color = 'text-ink-2') => cn('border-0 bg-transparent px-0 py-1 text-[14px] underline underline-offset-3', color);

export const iconButton = 'grid size-9 flex-none place-items-center rounded-full border border-line bg-bg text-[16px]';

export const badge = (live: boolean) =>
  cn(
    'rounded-full px-2.5 py-[5px] text-[12px] font-semibold whitespace-nowrap',
    live
      ? "bg-ink text-bg before:mr-1.5 before:inline-block before:size-1.5 before:rounded-full before:bg-yellow before:align-[1px] before:content-['']"
      : 'bg-paper text-ink-2'
  );

export const segmented = 'grid grid-cols-2 gap-1.5 rounded-[14px] bg-paper p-1';

export const segment = (on: boolean, nudge = false) =>
  cn(
    'flex flex-col items-center gap-0.5 rounded-[11px] border-0 px-2.5 py-3 text-[15px] font-[650] disabled:cursor-not-allowed disabled:opacity-40',
    on ? 'bg-raised shadow-card' : nudge ? 'animate-nudge bg-transparent' : 'bg-transparent'
  );
export const segmentNote = 'text-[12px] font-[450] text-ink-2';

export const hint = (warn: boolean) =>
  cn('m-0 min-h-5 text-center text-[14px]', warn ? 'font-semibold text-ink' : 'text-ink-2');

export const result = (refused: boolean) =>
  cn('rounded-control px-3.5 py-3 text-[14px] leading-[1.45]', refused ? 'bg-alert text-alert-ink' : 'bg-paper');

// ───────── clues ─────────

const TONE = { cold: 'text-cold', cool: 'text-cool', warm: 'text-warm', hot: 'text-hot', found: 'text-ok' } as const;
export type Tone = keyof typeof TONE;

export const clue = 'flex min-h-[74px] flex-col justify-center gap-0.5';
export const clueWord = (tone?: Tone, size = 'text-[30px]') => cn('leading-[1.1] font-extrabold tracking-[-0.02em]', size, tone && TONE[tone]);
/** While a turn confirms the word is smaller: it describes the wait, not a clue. */
export const clueWaiting = 'text-[20px] leading-[1.1] font-bold tracking-[-0.02em] text-ink';
export const clueLine = 'text-[15px] text-ink-2 [&_strong]:font-semibold [&_strong]:text-ink';
export const shimmer =
  'mt-2 h-[3px] animate-shimmer rounded-[3px] bg-[linear-gradient(90deg,var(--color-line)_0%,var(--color-yellow)_50%,var(--color-line)_100%)] bg-size-[200%_100%]';
