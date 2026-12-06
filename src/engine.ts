import type { Kind, Level, Session } from './game';

export interface EngineProgress { phase: 'loading' | 'ready' | 'thinking'; depth?: number; score?: number }
interface Waiter { test: (line: string) => boolean; resolve: (line: string) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
const CONFIG = [
  { skill: 0, depth: 2, time: 150 }, { skill: 3, depth: 4, time: 300 },
  { skill: 8, depth: 9, time: 700 }, { skill: 15, depth: 15, time: 1500 },
  { skill: 20, depth: 24, time: 3000 },
];
class Engine {
  private worker: Worker | null = null;
  private ready: Promise<void> | null = null;
  private waiters = new Set<Waiter>();
  private progress?: (info: EngineProgress) => void;
  private options = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private kind: Kind) {}
  private send(command: string) { this.worker?.postMessage(command); }
  private wait(test: (line: string) => boolean, timeout = 45_000): Promise<string> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { test, resolve, reject, timer: setTimeout(() => { this.waiters.delete(waiter); reject(new Error('引擎响应超时，请重试')); }, timeout) };
      this.waiters.add(waiter);
    });
  }
  private onLine(line: string) {
    if (line.startsWith('option name ')) this.options.add(line.slice(12).split(' type ')[0]);
    if (line.startsWith('info depth ')) {
      const depth = /\bdepth (\d+)/.exec(line)?.[1];
      const score = /\bscore cp (-?\d+)/.exec(line)?.[1];
      this.progress?.({ phase: 'thinking', depth: Number(depth ?? 0), score: score === undefined ? undefined : Number(score) });
    }
    for (const waiter of this.waiters) if (waiter.test(line)) {
      clearTimeout(waiter.timer); this.waiters.delete(waiter); waiter.resolve(line);
    }
  }
  async init() {
    if (this.ready) return this.ready;
    this.worker = new Worker(this.kind === 'xiangqi' ? '/engines/pikafish/worker.js' : '/engines/stockfish/stockfish-19-lite-single.js');
    this.worker.onmessage = ({ data }) => {
      if (data && typeof data === 'object' && data.error) { this.dispose(String(data.error)); return; }
      String(data).split('\n').forEach(line => this.onLine(line.trim()));
    };
    this.worker.onerror = () => this.dispose('引擎加载失败，请检查网络后重试');
    this.ready = (async () => {
      const uci = this.wait(line => line === 'uciok'); this.send('uci'); await uci;
      this.send('setoption name Hash value 16');
      const ready = this.wait(line => line === 'readyok'); this.send('isready'); await ready;
    })();
    try { await this.ready; } catch (e) { this.dispose(); throw e; }
  }
  search(session: Session, signal: AbortSignal, progress: (info: EngineProgress) => void, hint = false): Promise<string> {
    const task = this.queue.catch(() => {}).then(() => this.runSearch(session, signal, progress, hint));
    this.queue = task;
    return task;
  }
  private async runSearch(session: Session, signal: AbortSignal, progress: (info: EngineProgress) => void, hint = false): Promise<string> {
    this.progress = progress;
    const abort = () => this.dispose('已取消思考');
    signal.addEventListener('abort', abort, { once: true });
    try {
      if (signal.aborted) throw new Error('已取消思考');
      progress({ phase: this.ready ? 'thinking' : 'loading' });
      await this.init();
      if (signal.aborted) throw new Error('已取消思考');
      const config = CONFIG[(hint ? 5 : session.level) - 1];
      if (this.options.has('UCI_LimitStrength')) this.send('setoption name UCI_LimitStrength value false');
      if (this.options.has('Skill Level')) this.send(`setoption name Skill Level value ${config.skill}`);
      this.send('ucinewgame');
      const ready = this.wait(line => line === 'readyok'); this.send('isready'); await ready;
      this.send(`position fen ${session.initialFen}${session.moves.length ? ' moves ' + session.moves.join(' ') : ''}`);
      progress({ phase: 'thinking' });
      const best = this.wait(line => line.startsWith('bestmove '), config.time + 15_000);
      this.send(`go depth ${config.depth} movetime ${config.time}`);
      const result = (await best).split(/\s+/)[1];
      if (!result || result === '(none)' || result === '0000') throw new Error('引擎没有返回合法走法');
      return result;
    } catch (error) {
      this.dispose(); throw error;
    } finally { signal.removeEventListener('abort', abort); this.progress = undefined; }
  }
  dispose(message = '已停止引擎') {
    this.worker?.terminate(); this.worker = null; this.ready = null; this.options.clear();
    for (const waiter of this.waiters) { clearTimeout(waiter.timer); waiter.reject(new Error(message)); }
    this.waiters.clear();
  }
}
const engines: Record<Kind, Engine> = { xiangqi: new Engine('xiangqi'), chess: new Engine('chess') };
export const searchMove = (session: Session, signal: AbortSignal, progress: (info: EngineProgress) => void, hint = false) => engines[session.kind].search(session, signal, progress, hint);
export const stopEngines = () => Object.values(engines).forEach(engine => engine.dispose());
export const levelThinkTime = (level: Level) => CONFIG[level - 1].time;
