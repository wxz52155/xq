import { gameView, type Kind, type Session, type Side } from './game';
import { generatePseudoMoves, parseFen } from './rules/xiangqi';
import rawCatalog from './audio-catalog.json';

export interface SoundPreferences { sound: boolean; voice: boolean }
export interface AudioClip { id: string; text: string; primary: boolean; mixed: string; voice: string; side?: Side }
export interface AudioEvent { name: string; when: string; foley: string; clips: AudioClip[] }
export const AUDIO_CATALOG = rawCatalog as Record<Kind, Record<string, AudioEvent>>;
export interface SoundCue { kind: Kind; event: string; side?: Side }
interface QueuedClip { path: string; priority: number }

function outcomeEvents(after: Session): SoundCue[] {
  const outcome = gameView(after).outcome;
  if (!outcome) return [];
  let event = outcome.reason === '单方长将判负' ? 'perpetual_check'
    : ['困毙', '逼和'].includes(outcome.reason) ? 'stalemate'
    : !outcome.winner ? 'draw'
    : outcome.reason === '认输' ? after.mode === 'local' || outcome.winner !== after.player ? 'resign' : 'win'
    : 'checkmate';
  if (!AUDIO_CATALOG[after.kind][event]) event = outcome.winner ? 'checkmate' : 'draw';
  const cues: SoundCue[] = [{ kind: after.kind, event }];
  if (after.kind === 'xiangqi' && after.mode !== 'local' && outcome.winner && outcome.reason !== '认输') {
    cues.push({ kind: after.kind, event: outcome.winner === after.player ? 'win' : 'lose' });
  }
  return cues;
}

export function transitionSounds(before: Session, after: Session): SoundCue[] {
  if (before.kind !== after.kind) return [];
  if (before.id !== after.id) return after.moves.length === 0 ? [{ kind: after.kind, event: after.kind === 'xiangqi' ? 'restart' : 'game_start' }] : [];
  const previous = gameView(before), next = gameView(after);
  if (next.outcome && !previous.outcome) return outcomeEvents(after);
  if (after.moves.length < before.moves.length && after.moves.every((move, i) => before.moves[i] === move)) return [{ kind: after.kind, event: 'undo' }];
  if (after.moves.length !== before.moves.length + 1 || !before.moves.every((move, i) => after.moves[i] === move) || !next.lastMove) return [];
  const move = next.lastMove, piece = previous.board[move.from];
  const capture = next.board.filter(Boolean).length < previous.board.filter(Boolean).length;
  let event = 'place';
  if (after.kind === 'chess') {
    const san = next.notations.at(-1) || '';
    if (move.promotion) event = move.promotion === 'q' ? 'promote_queen' : 'promote_other';
    else if (san.startsWith('O-O-O')) event = 'castle_queenside';
    else if (san.startsWith('O-O')) event = 'castle_kingside';
    else if (capture && piece?.type === 'p' && !previous.board[move.to]) event = 'en_passant';
    else if (capture) event = 'capture';
    else event = ({ k: 'move_king', q: 'move_queen', r: 'move_rook', b: 'move_bishop', n: 'move_knight', p: 'move_pawn' })[piece?.type || ''] || 'place';
  } else if (capture) {
    event = piece?.type === 'C' && previous.board[move.to]?.type === 'C' ? 'move_cannon_fire'
      : ({ R: 'capture_rook', C: 'capture_cannon', N: 'capture_horse', P: 'capture_pawn' })[piece?.type || ''] || 'capture';
  } else if (piece?.type === 'P' && (piece.side === 'w' ? Math.floor(move.from / 9) === 4 && Math.floor(move.to / 9) === 5 : Math.floor(move.from / 9) === 5 && Math.floor(move.to / 9) === 4)) event = 'pawn_cross_river';
  else if (previous.inCheck) event = 'respond_check';
  else event = ({ K: 'move_king', A: 'move_advisor', B: 'move_elephant', N: 'move_horse', R: 'move_rook', C: 'move_cannon_setup', P: 'move_pawn' })[piece?.type || ''] || 'place';
  if (next.inCheck) {
    const double = after.kind === 'xiangqi' && next.king !== null && generatePseudoMoves(parseFen(next.fen), next.turn === 'w' ? 'b' : 'r').filter(m => m.to === next.king).length > 1;
    const check: SoundCue = { kind: after.kind, event: double ? 'double_check' : 'check' };
    if (['promote_queen', 'promote_other', 'en_passant', 'castle_kingside', 'castle_queenside'].includes(event)) return [{ kind: after.kind, event, side: piece?.side }, check];
    return [check];
  }
  return [{ kind: after.kind, event, side: piece?.side }];
}

export function invalidMoveSound(session: Session, from: number, to: number): string {
  if (session.kind !== 'xiangqi') return 'illegal';
  const board = gameView(session).board, piece = board[from];
  if (!piece || board[to]?.side === piece.side) return 'illegal';
  const dx = to % 9 - from % 9, dy = Math.floor(to / 9) - Math.floor(from / 9);
  if (piece.type === 'N' && ((Math.abs(dx) === 2 && Math.abs(dy) === 1) || (Math.abs(dx) === 1 && Math.abs(dy) === 2))) {
    const leg = from + (Math.abs(dx) === 2 ? Math.sign(dx) : Math.sign(dy) * 9);
    if (board[leg]) return 'blocked';
  }
  if (piece.type === 'B' && Math.abs(dx) === 2 && Math.abs(dy) === 2 && board[from + dx / 2 + dy / 2 * 9]) return 'blocked';
  return 'illegal';
}

export function pickClip(entry: AudioEvent, previousId?: string, side?: Side, random = Math.random): AudioClip {
  const eligible = entry.clips.filter(clip => !clip.side || clip.side === side);
  const available = eligible.length ? eligible : entry.clips;
  if (!previousId) return available.find(clip => clip.primary) || available[0];
  const choices = available.filter(clip => clip.id !== previousId);
  if (!choices.length) return available[0];
  let sample = random() * choices.reduce((total, clip) => total + (clip.primary ? 2 : 1), 0);
  for (const clip of choices) { sample -= clip.primary ? 2 : 1; if (sample < 0) return clip; }
  return choices[choices.length - 1];
}

// Reuse one native media element: Safari grants playback permission per element.
// Starting play() synchronously in the gesture also avoids an async decode losing it.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';
export class MoveAudio {
  private audio: HTMLAudioElement | null = null;
  private previous = new Map<string, string>();
  private pending: QueuedClip[] = [];
  private current: QueuedClip | null = null;
  private generation = 0;
  private priority = -1;
  private ready = false;
  onError: (message: string) => void = () => {};
  onStatus: (message: string) => void = () => {};
  private player() {
    if (!this.audio) {
      const audio = new Audio(); audio.preload = 'auto'; audio.volume = .8;
      audio.onplaying = () => { this.ready = true; if (this.current) this.onStatus('正在播放'); };
      audio.onended = () => {
        if (!this.current) return;
        this.current = null; this.priority = -1;
        this.onStatus('播放完成'); this.pump();
      };
      audio.onerror = () => { if (this.current) this.failed('音效加载失败，请检查网络后重新试听'); };
      this.audio = audio;
    }
    return this.audio;
  }
  unlock() {
    const audio = this.player();
    if (this.current) {
      if (audio.paused) this.start();
      return;
    }
    if (this.ready) return;
    audio.src = SILENCE;
    // A silent two-frame WAV unlocks this same element for later AI/room moves.
    void audio.play().then(() => { if (this.audio === audio) this.ready = true; }).catch(() => {});
  }
  private failed(message: string) {
    this.current = null; this.pending = []; this.priority = -1;
    this.onStatus(message); this.onError(message);
  }
  private start() {
    const audio = this.player(), generation = this.generation;
    this.onStatus('正在加载音效…');
    void audio.play().catch((error: unknown) => {
      if (generation !== this.generation) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      if (error instanceof Error && error.name === 'NotAllowedError') {
        // Keep the cue so the next explicit click can retry this same element.
        this.ready = false;
        this.onStatus('浏览器暂停了声音，请再点一次试听');
        this.onError('浏览器暂停了声音，请点击设置中的试听按钮开启');
      } else this.failed('音效播放失败，请重新试听');
    });
  }
  private pump() {
    if (this.current || !this.pending.length) return;
    this.current = this.pending.shift()!; this.priority = this.current.priority;
    const audio = this.player(); audio.src = this.current.path;
    this.start();
  }
  private enqueue(cues: SoundCue[], preferences: SoundPreferences, priority: number): AudioClip | undefined {
    if (!preferences.sound && !preferences.voice) return;
    if (priority === 0 && this.priority > 0) return;
    if (priority > 1 || this.priority === 0) this.stopVoice();
    let selected: AudioClip | undefined;
    for (const cue of cues) {
      const entry = AUDIO_CATALOG[cue.kind][cue.event]; if (!entry) continue;
      const key = `${cue.kind}:${cue.event}:${cue.side || ''}`;
      selected = pickClip(entry, this.previous.get(key), cue.side); this.previous.set(key, selected.id);
      this.pending.push({ path: preferences.voice ? preferences.sound ? selected.mixed : selected.voice : entry.foley, priority });
    }
    if (this.pending.length > 3) this.pending.splice(0, this.pending.length - 3);
    this.pump(); return selected;
  }
  play(before: Session, after: Session, preferences: SoundPreferences) {
    if (!preferences.sound && !preferences.voice) return;
    const cues = transitionSounds(before, after);
    if (!cues.length) return;
    this.enqueue(cues, preferences, gameView(after).outcome || cues.some(cue => ['undo', 'restart', 'check', 'double_check'].includes(cue.event)) ? 2 : 1);
  }
  event(kind: Kind, event: string, preferences: SoundPreferences, side?: Side) {
    return this.enqueue([{ kind, event, side }], preferences, ['select', 'cancel_select'].includes(event) ? 0 : 2);
  }
  preview(preferences: SoundPreferences, kind: Kind, event: string) {
    return this.enqueue([{ kind, event, side: 'w' }], preferences, 2);
  }
  stopVoice() {
    this.generation++; this.pending = []; this.current = null; this.priority = -1;
    this.audio?.pause();
  }
  dispose() {
    this.stopVoice();
    if (this.audio) {
      this.audio.onended = null; this.audio.onplaying = null; this.audio.onerror = null;
      this.audio.removeAttribute('src'); this.audio.load(); this.audio = null;
    }
    this.ready = false;
  }
}
