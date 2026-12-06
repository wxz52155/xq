import { Chess, DEFAULT_POSITION, type Square } from 'chess.js';
import * as X from './rules/xiangqi';

export type Kind = 'xiangqi' | 'chess';
export type Mode = 'ai' | 'local' | 'online';
export type Side = 'w' | 'b';
export type Level = 1 | 2 | 3 | 4 | 5;
export interface Outcome { winner: Side | null; reason: string }
export interface Session {
  version: 1; id: string; kind: Kind; mode: Mode; level: Level; player: Side;
  initialFen: string; moves: string[]; createdAt: number; updatedAt: number;
  outcome?: Outcome;
}
export interface Piece { side: Side; type: string; label: string }
export interface LegalMove { from: number; to: number; uci: string; promotion?: string }
export interface GameView {
  fen: string; turn: Side; board: (Piece | null)[]; legal: LegalMove[];
  notations: string[]; fens: string[]; inCheck: boolean; king: number | null;
  outcome?: Outcome; lastMove?: LegalMove;
}
export const LEVEL_NAMES = ['入门', '简单', '普通', '困难', '大师'];
export const KIND_NAMES: Record<Kind, string> = { xiangqi: '中国象棋', chess: '国际象棋' };
export const MODE_NAMES: Record<Mode, string> = { ai: 'AI 对战', local: '双人同屏', online: '好友联机' };
export const opposite = (side: Side): Side => side === 'w' ? 'b' : 'w';
export const sideName = (kind: Kind, side: Side) => kind === 'xiangqi' ? (side === 'w' ? '红方' : '黑方') : (side === 'w' ? '白方' : '黑方');
export function createSession(kind: Kind, mode: Mode, level: Level = 3, player: Side = 'w'): Session {
  return { version: 1, id: crypto.randomUUID(), kind, mode, level, player,
    initialFen: kind === 'chess' ? DEFAULT_POSITION : X.START_FEN,
    moves: [], createdAt: Date.now(), updatedAt: Date.now() };
}
const squareIndex = (square: string) => Number(square[1]) * 8 - 8 + square.charCodeAt(0) - 97;
const indexSquare = (i: number): Square => `${'abcdefgh'[i % 8]}${Math.floor(i / 8) + 1}` as Square;
function xLegal(move: X.Move): LegalMove { return { from: move.from, to: move.to, uci: X.moveToUcci(move.from, move.to) }; }

export function gameView(session: Session, ply = session.moves.length): GameView {
  if (!Number.isInteger(ply) || ply < 0 || ply > session.moves.length) throw new Error('无效的回放位置');
  const moves = session.moves.slice(0, ply);
  const notations: string[] = [], fens: string[] = [session.initialFen];
  if (session.kind === 'chess') {
    const chess = new Chess(session.initialFen);
    let lastMove: LegalMove | undefined;
    for (const uci of moves) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('棋谱包含无效走法');
      const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      notations.push(m.san); fens.push(chess.fen());
      lastMove = { from: squareIndex(m.from), to: squareIndex(m.to), uci, promotion: m.promotion };
    }
    const board: (Piece | null)[] = Array.from({ length: 64 }, (_, i) => {
      const p = chess.get(indexSquare(i));
      return p ? { side: p.color, type: p.type, label: ({ k: '王', q: '后', r: '车', b: '象', n: '马', p: '兵' })[p.type] } : null;
    });
    let outcome: Outcome | undefined;
    if (chess.isCheckmate()) outcome = { winner: opposite(chess.turn()), reason: '将死' };
    else if (chess.isStalemate()) outcome = { winner: null, reason: '逼和' };
    else if (chess.isInsufficientMaterial()) outcome = { winner: null, reason: '子力不足' };
    else if (chess.isThreefoldRepetition()) outcome = { winner: null, reason: '三次重复局面' };
    else if (chess.isDrawByFiftyMoves()) outcome = { winner: null, reason: '五十回合规则' };
    return { fen: chess.fen(), turn: chess.turn(), board,
      legal: outcome ? [] : chess.moves({ verbose: true }).map(m => ({ from: squareIndex(m.from), to: squareIndex(m.to), uci: m.from + m.to + (m.promotion ?? ''), promotion: m.promotion })),
      notations, fens, inCheck: chess.isCheck(), king: board.findIndex(p => p?.side === chess.turn() && p.type === 'k'),
      outcome: ply === session.moves.length ? session.outcome ?? outcome : outcome, lastMove };
  }
  let position = X.parseFen(session.initialFen);
  const hashes = [X.hashPosition(position)];
  const checks: boolean[] = [];
  const turns: Side[] = [];
  let lastMove: LegalMove | undefined;
  for (const uci of moves) {
    const parsed = X.parseUcci(uci);
    if (!parsed) throw new Error('棋谱包含无效走法');
    turns.push(position.turn === 'r' ? 'w' : 'b');
    const r = X.applyMove(position, parsed.from, parsed.to);
    if (!r.ok) throw new Error('棋谱包含非法走法');
    position = r.position; notations.push(r.notation); checks.push(r.givesCheck);
    hashes.push(X.hashPosition(position)); fens.push(X.toFen(position)); lastMove = xLegal(r.move);
  }
  const result = X.evaluateBoard(position, { positionHashes: hashes });
  let outcome: Outcome | undefined;
  if (result.status === 'win') outcome = { winner: result.winner === 'r' ? 'w' : 'b', reason: result.reason === 'checkmate' ? '将死' : '困毙' };
  if (result.status === 'draw') {
    outcome = { winner: null, reason: ({ repetition: '三次重复局面', 'no-capture': '六十回合无吃子', 'bare-kings': '双方仅剩将帅' })[result.reason] };
    if (result.reason === 'repetition') {
      const indices = hashes.map((h, i) => h === hashes.at(-1) ? i : -1).filter(i => i >= 0);
      const start = indices.at(-3)!;
      const perpetual = (['w', 'b'] as const).filter(side => {
        const own = turns.map((turn, i) => ({ turn, check: checks[i], i })).filter(t => t.i >= start && t.turn === side);
        return own.length > 0 && own.every(t => t.check);
      });
      if (perpetual.length === 1) outcome = { winner: opposite(perpetual[0]), reason: '单方长将判负' };
    }
  }
  const turn: Side = position.turn === 'r' ? 'w' : 'b';
  return { fen: X.toFen(position), turn,
    board: position.board.map(p => p ? { side: p.color === 'r' ? 'w' : 'b', type: p.type, label: X.PIECE_GLYPHS[p.color][p.type] } : null),
    legal: outcome ? [] : X.generateLegalMoves(position).map(xLegal), notations, fens,
    inCheck: X.isInCheck(position, position.turn), king: X.getKingSquare(position.board, position.turn),
    outcome: ply === session.moves.length ? session.outcome ?? outcome : outcome, lastMove };
}

export function playMove(session: Session, uci: string): Session {
  const current = gameView(session);
  if (current.outcome || !current.legal.some(m => m.uci === uci)) throw new Error('这步棋不能走');
  return { ...session, moves: [...session.moves, uci], outcome: undefined, updatedAt: Date.now() };
}

export function validateSession(value: unknown): Session {
  if (!value || typeof value !== 'object') throw new Error('棋谱格式不正确');
  const s = value as Session;
  if (s.version !== 1 || !['xiangqi', 'chess'].includes(s.kind) || !['ai', 'local', 'online'].includes(s.mode)
    || ![1, 2, 3, 4, 5].includes(s.level) || !['w', 'b'].includes(s.player) || typeof s.id !== 'string' || s.id.length > 100
    || typeof s.initialFen !== 'string' || s.initialFen.length > 200 || !Array.isArray(s.moves) || s.moves.length > 2000
    || s.moves.some(m => typeof m !== 'string' || m.length > 5) || !Number.isFinite(s.createdAt) || !Number.isFinite(s.updatedAt)
    || (s.outcome && (!['w', 'b', null].includes(s.outcome.winner) || typeof s.outcome.reason !== 'string' || s.outcome.reason.length > 60))) throw new Error('棋谱格式不正确');
  const clean: Session = { version: 1, id: s.id, kind: s.kind, mode: s.mode, level: s.level, player: s.player,
    initialFen: s.initialFen, moves: [...s.moves], createdAt: s.createdAt, updatedAt: s.updatedAt,
    ...(s.outcome ? { outcome: { winner: s.outcome.winner, reason: s.outcome.reason } } : {}) };
  gameView(clean);
  return clean;
}

export function outcomeText(kind: Kind, outcome: Outcome) {
  return outcome.winner ? `${sideName(kind, outcome.winner)}获胜` : '和棋';
}

export function exportPgn(session: Session) {
  if (session.kind !== 'chess') throw new Error('中国象棋请导出棋谱文件');
  const c = new Chess(session.initialFen);
  session.moves.forEach(m => c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }));
  c.header('Event', '弈间对局', 'Date', new Date(session.createdAt).toISOString().slice(0, 10).replaceAll('-', '.'));
  const result = gameView(session).outcome;
  c.header('Result', result ? result.winner === 'w' ? '1-0' : result.winner === 'b' ? '0-1' : '1/2-1/2' : '*');
  return c.pgn();
}

export function importPgn(text: string): Session {
  const c = new Chess(); c.loadPgn(text);
  const s = createSession('chess', 'local');
  const history = c.history({ verbose: true });
  return validateSession({ ...s, initialFen: history[0]?.before ?? c.fen(), moves: history.map(m => m.from + m.to + (m.promotion ?? '')) });
}
