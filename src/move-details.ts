import { gameView, type GameView, type Kind, type LegalMove, type Piece, type Session, type Side } from './game';

export interface MoveDetails {
  move: LegalMove; piece: Piece; before: GameView; notation: string; ply: number;
  captured?: Piece; promoted?: Piece; rook?: { from: number; to: number };
}
export function lastMoveDetails(session: Session, view: GameView): MoveDetails | null {
  const move = view.lastMove, fen = view.fens.at(-2);
  if (!move || !fen) return null;
  // Reconstruct just the previous position, without replaying the full game again.
  const before = gameView({ ...session, initialFen: fen, moves: [], outcome: undefined });
  const piece = before.board[move.from];
  if (!piece) return null;
  let captured = before.board[move.to] || undefined;
  let rook: MoveDetails['rook'];
  if (session.kind === 'chess') {
    if (piece.type === 'p' && move.from % 8 !== move.to % 8 && !captured) captured = before.board[Math.floor(move.from / 8) * 8 + move.to % 8] || undefined;
    if (piece.type === 'k' && Math.abs(move.to - move.from) === 2) {
      const rank = Math.floor(move.from / 8) * 8;
      rook = move.to > move.from ? { from: rank + 7, to: rank + 5 } : { from: rank, to: rank + 3 };
    }
  }
  return { move, piece, before, notation: view.notations.at(-1) || '', ply: view.notations.length, captured,
    promoted: move.promotion ? view.board[move.to] || undefined : undefined, rook };
}
export function squareDescription(kind: Kind, square: number, orientation: Side) {
  const cols = kind === 'xiangqi' ? 9 : 8, rows = kind === 'xiangqi' ? 10 : 8;
  const file = square % cols, rank = Math.floor(square / cols);
  return { coordinate: `${'abcdefghi'[file]}${rank + (kind === 'xiangqi' ? 0 : 1)}`,
    column: orientation === 'w' ? file + 1 : cols - file,
    row: orientation === 'w' ? rows - rank : rank + 1 };
}

export function animatedPieces(details: MoveDetails) {
  const { move, piece, rook, before, captured } = details;
  const pieces = [{ from: move.from, to: move.to, piece }];
  const rookPiece = rook && before.board[rook.from];
  if (rook && rookPiece) pieces.push({ ...rook, piece: rookPiece });
  const captureSquare = before.board[move.to] ? move.to : Math.floor(move.from / 8) * 8 + move.to % 8;
  return { pieces, captured: captured ? { piece: captured, square: captureSquare } : undefined };
}
