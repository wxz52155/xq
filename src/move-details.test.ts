import { describe, expect, it } from 'vitest';
import { createSession, gameView, playMove } from './game';
import { animatedPieces, lastMoveDetails, squareDescription } from './move-details';

describe('走棋动画数据', () => {
  it('显示对手真实棋子、起终点与走前局面，回放不混入后面的走法', () => {
    let session = createSession('xiangqi', 'ai');
    for (const move of ['h2e2', 'b7e7', 'h0g2']) session = playMove(session, move);
    const detail = lastMoveDetails(session, gameView(session, 2))!;
    expect(detail.piece.side).toBe('b'); expect(detail.piece.type).toBe('C'); expect(detail.move.uci).toBe('b7e7');
    expect(detail.before.board[detail.move.from]?.side).toBe('b'); expect(detail.before.notations).toEqual([]);
    expect(animatedPieces(detail).pieces[0]).toMatchObject({ from: 64, to: 67, piece: { side: 'b', type: 'C' } });
    expect(detail.ply).toBe(2); expect(lastMoveDetails(session, gameView(session, 0))).toBeNull();
  });
  it('翻转棋盘后位置描述同步翻转，棋谱坐标不变', () => {
    expect(squareDescription('xiangqi', 64, 'w')).toEqual({ coordinate: 'b7', column: 2, row: 3 });
    expect(squareDescription('xiangqi', 64, 'b')).toEqual({ coordinate: 'b7', column: 8, row: 8 });
    expect(squareDescription('chess', 12, 'w')).toEqual({ coordinate: 'e2', column: 5, row: 7 });
  });
  it('吃过路兵准确显示被吃的兵，升变保留走前的兵身份', () => {
    const start = createSession('chess', 'local');
    const passant = playMove({ ...start, initialFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1' }, 'e5d6');
    const capture = lastMoveDetails(passant, gameView(passant))!;
    expect(capture.captured).toEqual({ side: 'b', type: 'p', label: '兵' });
    expect(animatedPieces(capture).captured?.square).toBe(35);
    const promotion = playMove({ ...start, initialFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1' }, 'a7a8q');
    const detail = lastMoveDetails(promotion, gameView(promotion))!;
    expect(detail.piece.type).toBe('p'); expect(detail.promoted?.type).toBe('q');
  });
  it('王车易位同时展示车的路线', () => {
    const start = { ...createSession('chess', 'local'), initialFen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1' };
    for (const [uci, from, to] of [['e1g1', 7, 5], ['e1c1', 0, 3]] as const) {
      const moved = playMove(start, uci); const details = lastMoveDetails(moved, gameView(moved))!; expect(details.rook).toEqual({ from, to });
      expect(animatedPieces(details).pieces).toHaveLength(2); expect(animatedPieces(details).pieces[1]).toMatchObject({ from, to, piece: { type: 'r' } });
    }
  });
});
