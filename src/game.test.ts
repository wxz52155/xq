import { describe, expect, it } from 'vitest';
import { createSession, gameView, playMove, validateSession, exportPgn, importPgn } from './game';

describe('统一对局规则与棋谱', () => {
  it('国际象棋完整将死，禁止继续走棋', () => {
    let s = createSession('chess', 'local');
    for (const m of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) s = playMove(s, m);
    expect(gameView(s).outcome).toEqual({ winner: 'b', reason: '将死' });
    expect(() => playMove(s, 'a2a3')).toThrow();
    expect(gameView(importPgn(exportPgn(s))).fen).toBe(gameView(s).fen);
  });
  it('王车易位、吃过路兵、四种升变', () => {
    let s = createSession('chess', 'local');
    s = { ...s, initialFen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1' };
    expect(gameView(playMove(s, 'e1g1')).board[5]?.type).toBe('r');
    s = { ...s, initialFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1' };
    expect(gameView(playMove(s, 'e5d6')).board[35]).toBeNull();
    s = { ...s, initialFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1' };
    expect(gameView(s).legal.filter(m => m.from === 48)).toHaveLength(4);
    expect(gameView(playMove(s, 'a7a8n')).board[56]?.type).toBe('n');
  });
  it('中国象棋和回放使用同一规则，拒绝非法棋谱', () => {
    const s = playMove(createSession('xiangqi', 'local'), 'h2e2');
    expect(gameView(s).notations).toEqual(['炮二平五']);
    expect(gameView(s, 0).turn).toBe('w');
    expect(() => validateSession({ ...s, moves: ['h2e8'] })).toThrow();
  });
  it('逼和在国际象棋中判和', () => {
    const s = { ...createSession('chess', 'local'), initialFen: '7k/5K2/6Q1/8/8/8/8/8 b - - 0 1' };
    expect(gameView(s).outcome).toEqual({ winner: null, reason: '逼和' });
  });
});
