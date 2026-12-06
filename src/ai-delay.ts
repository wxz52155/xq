export const AI_DELAY_OPTIONS = [
  { value: 'random', label: '随机 2–5 秒（推荐）' },
  { value: '2', label: '固定 2 秒' },
  { value: '3', label: '固定 3 秒' },
  { value: '5', label: '固定 5 秒' },
  { value: 'none', label: '立即出棋' },
] as const;
export type AiDelay = typeof AI_DELAY_OPTIONS[number]['value'];
export function normalizeAiDelay(value: unknown): AiDelay {
  return AI_DELAY_OPTIONS.some(option => option.value === value) ? value as AiDelay : 'random';
}
export function aiDelayMilliseconds(setting: AiDelay, random = Math.random) {
  return setting === 'none' ? 0 : setting === 'random' ? (2 + Math.min(3, Math.floor(Math.max(0, random()) * 4))) * 1000 : Number(setting) * 1000;
}
const cancelled = () => new DOMException('已取消出棋', 'AbortError');
function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(cancelled()); return; }
    const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(cancelled()); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, milliseconds);
    signal.addEventListener('abort', abort, { once: true });
  });
}
// Count the delay from the start of the turn, alongside calculation, not on top of it.
export async function pacedAiMove<T>(search: () => Promise<T>, setting: AiDelay, signal: AbortSignal, onWaiting: () => void) {
  if (signal.aborted) throw cancelled();
  const deadline = performance.now() + aiDelayMilliseconds(setting);
  const result = await search();
  if (signal.aborted) throw cancelled();
  const remaining = deadline - performance.now();
  if (remaining > 0) { onWaiting(); await wait(remaining, signal); }
  if (signal.aborted) throw cancelled();
  return result;
}
