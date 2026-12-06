import { describe, expect, it } from 'vitest';
import { createSession, gameView, playMove } from '../src/game';
import { applyCommand } from './room-model';
const base = (s: ReturnType<typeof createSession>) => ({ id: s.id, ply: s.moves.length, before: gameView(s).fen });
describe('房间裁判与协商', () => {
  it('只允许正确的一方落子，并检查棋盘及并发旧消息', () => {
    const s = createSession('chess', 'online'), next = playMove(s, 'e2e4');
    const move = { ...base(s), type: 'move' as const, uci: 'e2e4', after: gameView(next).fen };
    expect(() => applyCommand(s, null, 'guest', move)).toThrow('还没轮到');
    expect(applyCommand(s, null, 'host', move).session.moves).toEqual(['e2e4']);
    expect(() => applyCommand(next, null, 'host', move)).toThrow('局面已更新');
    expect(() => applyCommand(s, null, 'host', { ...move, after: 'fake' })).toThrow('校验失败');
  });
  it('悔棋只能由对方同意，协商期间不能继续下棋', () => {
    const s = playMove(createSession('xiangqi', 'online'), 'h2e2');
    const r = applyCommand(s, null, 'host', { ...base(s), type: 'request', token: 'undo-1', action: 'undo' });
    expect(() => applyCommand(s, r.pending, 'host', { ...base(s), type: 'reply', token: 'undo-1', accepted: true })).toThrow('失效');
    const legal = gameView(s).legal[0].uci;
    expect(() => applyCommand(s, r.pending, 'guest', { ...base(s), type: 'move', uci: legal, after: gameView(playMove(s, legal)).fen })).toThrow('协商');
    expect(applyCommand(s, r.pending, 'guest', { ...base(s), type: 'reply', token: 'undo-1', accepted: true }).session.moves).toEqual([]);
  });
  it('认输按席位判负，重新开局保留执子并换对局 ID', () => {
    const s = createSession('chess', 'online', 3, 'b');
    expect(applyCommand(s, null, 'host', { ...base(s), type: 'resign' }).session.outcome?.winner).toBe('w');
    const r = applyCommand(s, null, 'guest', { ...base(s), type: 'request', action: 'restart', token: 'again' });
    const result = applyCommand(s, r.pending, 'host', { ...base(s), type: 'reply', token: 'again', accepted: true });
    expect(result.session.id).not.toBe(s.id); expect(result.session.player).toBe('b'); expect(result.pending).toBeNull();
  });
});
