import { gameView, opposite, playMove, type Session } from '../src/game';
import type { PendingRequest, Role, WireMessage } from '../src/room-protocol';

export function applyCommand(session: Session, pending: PendingRequest | null, role: Role, message: Exclude<WireMessage, { type: 'signal' | 'microphone' }>): { session: Session; pending: PendingRequest | null } {
  const view = gameView(session);
  if (message.id !== session.id || message.ply !== session.moves.length || message.before !== view.fen) throw new Error('局面已更新，已为你同步最新棋盘，请重新落子');
  const side = role === 'host' ? session.player : opposite(session.player);
  if (message.type === 'move') {
    if (pending) throw new Error('请先处理对局协商');
    if (view.turn !== side) throw new Error('还没轮到你走棋');
    if (session.moves.length >= 2000) throw new Error('本局已达到走棋上限，请重新开局');
    const next = playMove(session, message.uci);
    if (gameView(next).fen !== message.after) throw new Error('走棋校验失败');
    return { session: next, pending: null };
  }
  if (message.type === 'resign') {
    if (view.outcome) throw new Error('本局已经结束');
    return { session: { ...session, outcome: { winner: opposite(side), reason: '认输' }, updatedAt: Date.now() }, pending: null };
  }
  if (message.type === 'request') {
    if (pending) throw new Error('已有一条协商等待回应');
    if (view.outcome && message.action !== 'restart') throw new Error('本局已经结束');
    if (message.action === 'undo' && !session.moves.length) throw new Error('还没有可以撤回的棋步');
    return { session, pending: { token: message.token, action: message.action, by: role } };
  }
  if (!pending || pending.by === role || message.token !== pending.token) throw new Error('协商已失效');
  if (!message.accepted) return { session, pending: null };
  if (pending.action === 'undo') return { session: { ...session, moves: session.moves.slice(0, -1), outcome: undefined, updatedAt: Date.now() }, pending: null };
  if (pending.action === 'draw') return { session: { ...session, outcome: { winner: null, reason: '双方同意和棋' }, updatedAt: Date.now() }, pending: null };
  return { session: { ...session, id: crypto.randomUUID(), moves: [], outcome: undefined, createdAt: Date.now(), updatedAt: Date.now() }, pending: null };
}
