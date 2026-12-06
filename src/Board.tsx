import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { sideName, type GameView, type Kind, type Piece, type Side } from './game';
import { animatedPieces, type MoveDetails } from './move-details';

export function ChessPiece({ type, side }: { type: string; side: Side }) {
  const fill = side === 'w' ? '#fbf8f0' : '#293d37';
  const stroke = side === 'w' ? '#6c7463' : '#10271f';
  const detail = side === 'w' ? '#a8a38b' : '#9da99a';
  return <svg viewBox="0 0 64 64" aria-hidden="true" className="chess-piece">
    <g fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      {type === 'p' && <><circle cx="32" cy="17" r="8" /><path d="M26 25h12l-2 9 7 12H21l7-12z" /><path d="M21 46h22l3 7H18z" /></>}
      {type === 'r' && <><path d="M18 11h7v7h5v-7h5v7h5v-7h7v15l-7 5 3 15H21l3-15-6-5z" /><path d="M18 46h28l2 7H16z" /><path d="M24 29h16" fill="none" /></>}
      {type === 'b' && <><path d="M32 7c-3 6-12 12-12 20 0 6 5 9 12 9s12-3 12-9c0-8-9-14-12-20z" /><path d="m33 16-7 10" fill="none" /><path d="M27 36h10l3 10H24zM20 46h24l4 7H16z" /></>}
      {type === 'n' && <><path d="m22 46 3-11 10-8-8-3-8 6-5-5 9-15 14-3 8 9 3 20-6 10z" /><path d="m26 9 1-5 6 5" /><circle cx="33" cy="17" r="1.7" fill={stroke} stroke="none" /><path d="m18 25 7-1M20 46h26l3 7H16z" /></>}
      {type === 'q' && <><path d="m17 20 8 7 7-13 7 13 8-7-6 24H23z" /><circle cx="16" cy="17" r="3" /><circle cx="32" cy="10" r="3" /><circle cx="48" cy="17" r="3" /><path d="M22 43h20v5H22zM19 48h26l3 6H16z" /></>}
      {type === 'k' && <><path d="M32 5v13m-6-8h12" fill="none" strokeWidth="3" /><path d="M26 19c-12-9-19 7-8 14l6 12h16l6-12c11-7 4-23-8-14-3 3-9 3-12 0z" /><path d="M23 43h18v5H23zM19 48h26l3 6H16z" /><path d="M32 23v15" fill="none" /></>}
    </g>
    <path d="M23 50h18" stroke={detail} strokeWidth="1.3" fill="none" />
  </svg>;
}

function BoardPiece({ piece, rotate }: { piece: Piece; rotate: boolean }) {
  return piece.type === piece.type.toUpperCase()
    ? <span className={`xq-piece ${piece.side === 'w' ? 'red-piece' : 'black-piece'} ${rotate ? 'rotated' : ''}`}><svg className="xq-glyph" viewBox="0 0 45 45" aria-hidden="true"><text x="22.5" y="23" textAnchor="middle" dominantBaseline="central" fontSize="27">{piece.label}</text></svg></span>
    : <span className={rotate ? 'rotated intl-piece' : 'intl-piece'}><ChessPiece type={piece.type} side={piece.side} /></span>;
}

interface Props {
  kind: Kind; view: GameView; orientation: Side; selected: number | null;
  onSquare: (square: number) => void; onDrag: (from: number, to: number) => void;
  moveDetails: MoveDetails | null; replayToken: number; animation: boolean;
  hints: boolean; disabled: boolean; faceToFace: boolean; hint?: { from: number; to: number };
}
export default function Board({ kind, view, orientation, selected, onSquare, onDrag, hints, disabled, faceToFace, hint, moveDetails, replayToken, animation }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const start = useRef<{ square: number; x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const previous = useRef<{ fen: string; ply: number; orientation: Side; replayToken: number } | null>(null);
  const [motion, setMotion] = useState<{ details: MoveDetails; key: number } | null>(null);
  const motionKey = useRef(0);
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { fen: view.fen, ply: view.notations.length, orientation, replayToken };
    const replaying = !!last && last.replayToken !== replayToken;
    const advanced = !!last && view.notations.length === last.ply + 1 && view.fens.at(-2) === last.fen;
    if (!animation || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !moveDetails || !last || last.orientation !== orientation || (!replaying && !advanced)) {
      setMotion(null); return;
    }
    setMotion({ details: moveDetails, key: ++motionKey.current });
    const timer = window.setTimeout(() => setMotion(null), 1200);
    return () => window.clearTimeout(timer);
  }, [view.fen, view.notations.length, view.fens, moveDetails, orientation, replayToken, animation]);
  const moving = motion ? animatedPieces(motion.details) : null;
  const locked = disabled || !!motion;
  const xq = kind === 'xiangqi';
  const cols = xq ? 9 : 8, rows = xq ? 10 : 8;
  const width = xq ? 470 : 480, height = xq ? 520 : 480;
  const point = (square: number) => {
    let file = square % cols, rank = Math.floor(square / cols);
    if (orientation === 'b') { file = cols - 1 - file; rank = rows - 1 - rank; }
    return xq ? { x: 35 + file * 50, y: 35 + (9 - rank) * 50 } : { x: file * 60 + 30, y: (7 - rank) * 60 + 30 };
  };
  const coord = (square: number) => `${'abcdefghi'[square % cols]}${Math.floor(square / cols) + (xq ? 0 : 1)}`;
  function pointerUp(e: PointerEvent<HTMLButtonElement>) {
    const from = start.current; start.current = null;
    if (!from || Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) return;
    dragged.current = true;
    const rect = outer.current!.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * width, y = (e.clientY - rect.top) / rect.height * height;
    const file = xq ? Math.round((x - 35) / 50) : Math.floor(x / 60);
    const row = xq ? Math.round((y - 35) / 50) : Math.floor(y / 60);
    if (file < 0 || file >= cols || row < 0 || row >= rows) return;
    const to = orientation === 'w' ? (rows - 1 - row) * cols + file : row * cols + cols - 1 - file;
    if (!locked) onDrag(from.square, to);
  }
  function navigate(e: KeyboardEvent, square: number) {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (!arrows[e.key]) return;
    e.preventDefault();
    const [df, dr] = arrows[e.key], direction = orientation === 'w' ? 1 : -1;
    const file = square % cols + df * direction, rank = Math.floor(square / cols) + dr * direction;
    if (file >= 0 && file < cols && rank >= 0 && rank < rows) outer.current?.querySelector<HTMLButtonElement>(`[data-square="${coord(rank * cols + file)}"]`)?.focus();
  }
  const destinations = new Set(selected === null || !hints ? [] : view.legal.filter(m => m.from === selected).map(m => m.to));
  return <div className={`board-frame ${xq ? 'xiangqi-frame' : 'chess-frame'}`}>
    <div ref={outer} className={`board ${xq ? 'xiangqi-board' : 'chess-board'}`} style={{ aspectRatio: `${width}/${height}` }} role="group" aria-label={xq ? '中国象棋棋盘' : '国际象棋棋盘'}>
      <svg viewBox={`0 0 ${width} ${height}`} className="board-drawing" aria-hidden="true">
        <defs>
          <linearGradient id="wood" x2=".8" y2="1"><stop stopColor="#f8faf3" /><stop offset=".5" stopColor="#e8eee3" /><stop offset="1" stopColor="#d6e0d4" /></linearGradient>
          <pattern id="grain" width="90" height="29" patternUnits="userSpaceOnUse"><path d="M-10 8Q35-2 100 11M-10 24Q60 16 100 27" fill="none" stroke="#8d6235" strokeOpacity=".055" strokeWidth="1" /></pattern>
          <marker id="hint-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0 10 5 0 10z" fill="#c28c3c" /></marker>
        </defs>
        {xq ? <>
          <rect width="470" height="520" rx="8" fill="url(#wood)" /><rect x="22" y="237" width="426" height="46" fill="#b9cec0" opacity=".2" />
          <rect x="21" y="21" width="428" height="478" rx="4" fill="none" stroke="#83998b" strokeWidth="1.7" /><path d="M14 45V14h31m380 0h31v31M14 475v31h31m380 0h31v-31" stroke="#b4aa81" strokeWidth="2.5" fill="none" />
          {Array.from({ length: 10 }, (_, i) => <line key={`h${i}`} x1="35" x2="435" y1={35 + i * 50} y2={35 + i * 50} stroke="#8b9f90" strokeWidth="1.1" />)}
          {Array.from({ length: 9 }, (_, i) => <g key={`v${i}`} stroke="#8b9f90" strokeWidth="1.1"><line x1={35 + i * 50} x2={35 + i * 50} y1="35" y2={i === 0 || i === 8 ? 485 : 235} />{i > 0 && i < 8 && <line x1={35 + i * 50} x2={35 + i * 50} y1="285" y2="485" />}</g>)}
          <path d="m185 35 100 100m0-100-100 100m0 250 100 100m0-100-100 100" stroke="#8b9f90" strokeWidth="1.1" />
          <text x="135" y="269" textAnchor="middle" className="river">楚 河</text><text x="335" y="269" textAnchor="middle" className="river">汉 界</text>
          {[[1, 2], [7, 2], [1, 7], [7, 7], [0, 3], [2, 3], [4, 3], [6, 3], [8, 3], [0, 6], [2, 6], [4, 6], [6, 6], [8, 6]].map(([f, r], i) => <g key={i} transform={`translate(${35 + f * 50},${35 + r * 50})`} stroke="#8b9f90" strokeWidth="1" fill="none">{f > 0 && <path d="M-5-12v7h-7m7 17V5h-7" />}{f < 8 && <path d="M5-12v7h7M5 12V5h7" />}</g>)}
        </> : <>{Array.from({ length: 64 }, (_, i) => <rect key={i} x={i % 8 * 60} y={Math.floor(i / 8) * 60} width="60" height="60" fill={(Math.floor(i / 8) + i % 8) % 2 ? '#91a58c' : '#f0e8d4'} />)}</>}
        {view.lastMove && [view.lastMove.from, view.lastMove.to].map((s, i) => {
          const p = point(s); return xq ? <circle key={i} cx={p.x} cy={p.y} r="22" fill="#c3a45b" opacity=".24" /> : <rect key={i} x={p.x - 30} y={p.y - 30} width="60" height="60" fill="#e8cd70" opacity=".55" />;
        })}
        {hint && (() => { const a = point(hint.from), b = point(hint.to); return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#c28c3c" strokeWidth="9" strokeLinecap="round" opacity=".85" markerEnd="url(#hint-arrow)" />; })()}
      </svg>
      {view.board.map((piece: Piece | null, square) => {
        const p = point(square); const checked = view.inCheck && square === view.king;
        const label = piece ? `${sideName(kind, piece.side)}${piece.label} ${coord(square)}` : `空位 ${coord(square)}`;
        const rotate = faceToFace && piece && piece.side !== orientation;
        const style: CSSProperties = { left: `${p.x / width * 100}%`, top: `${p.y / height * 100}%`, width: `${(xq ? 45 : 60) / width * 100}%`, height: `${(xq ? 45 : 60) / height * 100}%` };
        return <button key={square} type="button" data-square={coord(square)} aria-label={label} aria-pressed={selected === square} aria-disabled={locked}
          className={`board-square ${xq ? 'xq-square' : 'intl-square'} ${selected === square ? 'selected' : ''} ${checked ? 'in-check' : ''} ${destinations.has(square) ? piece ? 'capture-target' : 'move-target' : ''}`}
          style={style} onKeyDown={e => navigate(e, square)}
          onClick={() => { if (dragged.current) { dragged.current = false; return; } if (!locked) onSquare(square); }}
          onPointerDown={e => { dragged.current = false; start.current = { square, x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerUp={pointerUp} onPointerCancel={() => { start.current = null; }}>
          {piece && !moving?.pieces.some(m => m.to === square) && <BoardPiece piece={piece} rotate={!!rotate} />}
        </button>;
      })}
      {motion && moving && <div key={motion.key} className="move-animation" aria-hidden="true">
        <svg className="move-flight-effects" viewBox={`0 0 ${width} ${height}`}>
          {moving.pieces.map((move, i) => { const a = point(move.from), b = point(move.to); return <g key={i}>
            <line className="flight-trail" x1={a.x} y1={a.y} x2={b.x} y2={b.y} pathLength="1" />
            <circle className="departure-glow" cx={a.x} cy={a.y} r="19" />
            <circle className={`landing-glow ${moving.captured ? 'capture-glow' : ''}`} cx={b.x} cy={b.y} r="24" />
          </g>; })}
        </svg>
        {moving.captured && (() => { const { piece, square } = moving.captured, p = point(square); return <span className="captured-piece" style={{ left: `${p.x / width * 100}%`, top: `${p.y / height * 100}%`, width: `${(xq ? 45 : 60) / width * 100}%`, height: `${(xq ? 45 : 60) / height * 100}%` }}><BoardPiece piece={piece} rotate={faceToFace && piece.side !== orientation} /></span>; })()}
        {moving.pieces.map((move, i) => {
          const a = point(move.from), b = point(move.to), size = xq ? 45 : 60;
          const style = { left: `${b.x / width * 100}%`, top: `${b.y / height * 100}%`, width: `${size / width * 100}%`, height: `${size / height * 100}%`, '--move-x': `${(a.x - b.x) / size * 100}%`, '--move-y': `${(a.y - b.y) / size * 100}%` } as CSSProperties;
          return <span className="sliding-piece" key={i} style={style}><BoardPiece piece={move.piece} rotate={faceToFace && move.piece.side !== orientation} /></span>;
        })}
      </div>}

    </div>
    <div className="board-files" aria-hidden="true">{Array.from({ length: cols }, (_, i) => <span key={i}>{xq ? (orientation === 'w' ? ['九', '八', '七', '六', '五', '四', '三', '二', '一'][i] : i + 1) : 'abcdefgh'[orientation === 'w' ? i : 7 - i]}</span>)}</div>
  </div>;
}
