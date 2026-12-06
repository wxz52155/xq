import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, BookOpen, Check, ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CircleHelp, Copy, Download, Flag, Handshake, History, Lightbulb, Link2, LoaderCircle, Maximize2, Minimize2, Monitor, Moon, MoreHorizontal, PanelRightClose, Play, Plus, RotateCcw, Settings2, ShieldCheck, Sparkles, Sun, Swords, Upload, Users, WifiOff, Volume2, X } from 'lucide-react';
import Board, { ChessPiece } from './Board';
import { lastMoveDetails } from './move-details';
import { Modal, Toggle } from './components';
import { createSession, exportPgn, gameView, importPgn, KIND_NAMES, LEVEL_NAMES, MODE_NAMES, opposite, outcomeText, playMove, sideName, validateSession, type GameView, type Kind, type Level, type Mode, type Session, type Side } from './game';
import { searchMove, stopEngines, type EngineProgress } from './engine';
import { AI_DELAY_OPTIONS, normalizeAiDelay, pacedAiMove, type AiDelay } from './ai-delay';
import { RoomLink, type Action, type LinkState } from './peer';
import { invitationUrl, roomCodeFromInput } from './room-protocol';
import { INITIAL_VOICE, type VoiceStatus } from './voice';
import { AUDIO_CATALOG, invalidMoveSound, MoveAudio } from './sound';
import { RoomControls } from './RoomPanel';
import { listSessions, saveSession } from './storage';
import { prepareOffline } from './offline';

type Page = 'play' | 'history';
type Dialog = 'setup' | 'settings' | 'online' | 'rules' | 'about' | null;
interface Settings { hints: boolean; sound: boolean; voice: boolean; face: boolean; autoFlip: boolean; dark: boolean; animation: boolean; aiDelay: AiDelay }
interface Request { direction: 'in' | 'out'; token: string; action: Action; ply: number; before: string; id: string }
interface Confirm { title: string; text: string; run: () => void }
const ACTION_NAMES: Record<Action, string> = { undo: '悔棋', draw: '求和', restart: '重新开局' };
const LINK_NAMES: Record<LinkState, string> = { idle: '尚未加入房间', waiting: '等待好友入座', connecting: '正在进入房间', connected: '好友已入座', disconnected: '网络中断，正在重连', failed: '连接未成功' };
function loadSettings(): Settings {
  const defaults: Settings = { hints: true, sound: true, voice: true, face: false, autoFlip: false, dark: false, animation: true, aiDelay: 'random' };
  try { const v = JSON.parse(localStorage.getItem('yijian-settings') ?? '{}'); for (const key of ['hints', 'sound', 'voice', 'face', 'autoFlip', 'dark', 'animation'] as const) if (typeof v[key] === 'boolean') defaults[key] = v[key]; defaults.aiDelay = normalizeAiDelay(v.aiDelay); } catch { /* storage may be disabled */ }
  return defaults;
}
function getError(e: unknown) { return e instanceof Error ? e.message : '操作未完成，请重试'; }
function dateText(n: number) { return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(n); }

export default function App() {
  const [session, setSession] = useState(() => createSession('xiangqi', 'ai'));
  const ref = useRef(session);
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<Session[]>([]);
  const [page, setPage] = useState<Page>('play');
  const [fullscreen, setFullscreen] = useState(false);
  const appRef = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [setupKind, setSetupKind] = useState<Kind>('xiangqi');
  const [setupMode, setSetupMode] = useState<Mode>('ai');
  const [setupLevel, setSetupLevel] = useState<Level>(3);
  const [setupSide, setSetupSide] = useState<Side | 'random'>('w');
  const [selected, setSelected] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<Side>('w');
  const [replay, setReplay] = useState<number | null>(null);
  const [moveReplay, setMoveReplay] = useState(0);
  const [promotion, setPromotion] = useState<{ from: number; to: number } | null>(null);
  const [hint, setHint] = useState<{ from: number; to: number }>();
  const [settings, setSettings] = useState(loadSettings);
  const [toast, setToast] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [engine, setEngine] = useState<EngineProgress | null>(null);
  const [engineError, setEngineError] = useState('');
  const [aiWaiting, setAiWaiting] = useState(false);
  const [retry, setRetry] = useState(0);
  const [hintBusy, setHintBusy] = useState(false);
  const hintController = useRef<AbortController | null>(null);
  const [linkState, setLinkState] = useState<LinkState>('idle');
  const linkRef = useRef<RoomLink | null>(null);
  const [onlineTab, setOnlineTab] = useState<'host' | 'guest'>('host');
  const [roomCode, setRoomCode] = useState('');
  const [voice, setVoice] = useState<VoiceStatus>({ ...INITIAL_VOICE });
  const [peerMic, setPeerMic] = useState(false);
  const roomStartup = useRef(false);
  const [codeInput, setCodeInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const requestRef = useRef<Request | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const moveList = useRef<HTMLDivElement>(null);
  const sounds = useRef<MoveAudio | null>(null);
  const settingsRef = useRef(settings); settingsRef.current = settings;
  function soundController() { sounds.current ??= new MoveAudio(); sounds.current.onError = message => setToast(message); sounds.current.onStatus = setSoundStatus; return sounds.current; }
  const [historyKind, setHistoryKind] = useState<Kind | 'all'>('all');
  const [offlineState, setOfflineState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [offlineNote, setOfflineNote] = useState('');
  const [sampleEvent, setSampleEvent] = useState('move_horse');
  const [sampleText, setSampleText] = useState('');
  const [soundStatus, setSoundStatus] = useState('');

  const live = useMemo(() => gameView(session), [session]);
  const view = useMemo(() => replay === null ? live : gameView(session, replay), [session, live, replay]);
  const displayOrientation = settings.autoFlip && session.mode === 'local' && replay === null ? view.turn : orientation;
  const onlineReady = session.mode !== 'online' || linkState === 'connected';
  const busy = !loaded || replay !== null || !!live.outcome || hintBusy || !!request || !onlineReady || (session.mode !== 'local' && live.turn !== session.player);
  const activePly = replay ?? session.moves.length;
  const moveDetails = useMemo(() => lastMoveDetails(session, view), [session, view]);
  const notify = useCallback((message: string) => setToast(message), []);

  const commit = useCallback((next: Session) => {
    ref.current = next; setSession(next); setSelected(null); setHint(undefined); setPromotion(null); setReplay(null); setEngineError('');
  }, []);
  const clearRequest = useCallback(() => { requestRef.current = null; setRequest(null); }, []);
  const setPending = useCallback((r: Request) => { requestRef.current = r; setRequest(r); }, []);
  const playFeedback = useCallback((before: Session, after: Session) => {
    sounds.current ??= new MoveAudio();
    sounds.current.play(before, after, settingsRef.current);
  }, []);

  function playEvent(event: string, kind = ref.current.kind) { soundController().event(kind, event, settingsRef.current); }

  useEffect(() => {
    let cancelled = false;
    listSessions().then(items => {
      if (cancelled) return;
      setHistory(items);
      let id: string | null = null; try { id = localStorage.getItem('yijian-current'); } catch { /* storage disabled */ }
      const current = items.find(s => s.id === id);
      if (current) { commit(current); setOrientation(current.mode === 'local' ? 'w' : current.player); }
    }).catch(() => notify('当前浏览器无法保存棋谱；本次对局仍可使用，请及时导出。')).finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [commit, notify]);
  useEffect(() => {
    if (!loaded) return;
    saveSession(session).then(() => setHistory(items => [session, ...items.filter(s => s.id !== session.id)].sort((a, b) => b.updatedAt - a.updatedAt)))
      .catch(() => notify('棋谱保存失败，请导出棋谱保留本局。'));
  }, [session, loaded, notify]);
  useEffect(() => {
    document.documentElement.dataset.theme = settings.dark ? 'dark' : 'light';
    document.documentElement.dataset.motion = settings.animation ? 'on' : 'off';
    try { localStorage.setItem('yijian-settings', JSON.stringify(settings)); } catch { /* optional */ }
  }, [settings]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4200); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (moveList.current && replay === null) moveList.current.scrollTop = moveList.current.scrollHeight; }, [session.moves.length, replay]);
  useEffect(() => { hintController.current?.abort(); setHintBusy(false); setHint(undefined); }, [session.id, session.moves.length, session.mode, replay]);
  useEffect(() => {
    setEngine(null); setAiWaiting(false);
    if (!loaded || replay !== null || session.mode !== 'ai' || live.outcome || live.turn === session.player) return;
    const controller = new AbortController(), before = live.fen, id = session.id;
    pacedAiMove(() => searchMove(session, controller.signal, progress => { if (!controller.signal.aborted) setEngine(progress); }), settings.aiDelay, controller.signal, () => { if (!controller.signal.aborted) setAiWaiting(true); }).then(uci => {
      if (controller.signal.aborted || ref.current.id !== id || gameView(ref.current).fen !== before) return;
      const beforeSession = ref.current, next = playMove(beforeSession, uci);
      commit(next); playFeedback(beforeSession, next);
    }).catch(error => { if (!controller.signal.aborted) setEngineError(getError(error)); }).finally(() => { if (!controller.signal.aborted) { setEngine(null); setAiWaiting(false); } });
    return () => controller.abort();
  }, [loaded, replay, session.id, session.moves, session.mode, session.player, session.level, session.outcome, live.turn, live.fen, live.outcome, settings.aiDelay, retry, commit, playFeedback]);
  useEffect(() => () => { linkRef.current?.close(); hintController.current?.abort(); stopEngines(); sounds.current?.dispose(); sounds.current = null; }, []);

  useEffect(() => {
    const changed = () => { if (!document.fullscreenElement) setFullscreen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) { setFullscreen(false); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); } };
    document.addEventListener('fullscreenchange', changed); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('fullscreenchange', changed); document.removeEventListener('keydown', escape); };
  }, []);
  async function toggleFullscreen() {
    if (fullscreen) { setFullscreen(false); if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); }
    else { setFullscreen(true); await appRef.current?.requestFullscreen?.().catch(() => {}); }
  }
  function faceToFace() {
    if (session.mode !== 'local') { openSetup(session.kind, 'local'); setSettings(s => ({ ...s, face: true, autoFlip: false })); }
    else { setSettings(s => ({ ...s, face: !s.face, autoFlip: false })); setOrientation('w'); }
  }

  function makeLink() {
    linkRef.current?.close(); clearRequest();
    const link = new RoomLink(); linkRef.current = link;
    let first = true;
    link.onState = state => { if (linkRef.current === link) { setLinkState(state); if (state === 'disconnected' || state === 'failed') clearRequest(); } };
    link.onError = error => { if (linkRef.current === link) { setLinkError(error); notify(error); } };
    link.onVoice = status => { if (linkRef.current === link) setVoice(status); };
    link.onSnapshot = snapshot => {
      if (linkRef.current !== link) return;
      const current = ref.current, next = snapshot.session;
      const changed = JSON.stringify(current) !== JSON.stringify(next);
      if (changed) {
        if (!first) playFeedback(current, next);
        commit(next);
      }
      if (first) { setOrientation(next.player); setPage('play'); setOnlineTab('host'); if (!next.moves.length && !gameView(next).outcome) playEvent('game_start', next.kind); }
      first = false; setRoomCode(snapshot.code); setPeerMic(snapshot.peerMic); setLinkError('');
      const pending = snapshot.pending;
      if (pending?.action === 'draw' && pending.token !== requestRef.current?.token) playEvent('draw_offer', next.kind);
      if (pending) setPending({ ...pending, direction: pending.by === snapshot.role ? 'out' : 'in', id: next.id, ply: next.moves.length, before: gameView(next).fen });
      else clearRequest();
      if (snapshot.peerOnline) setDialog(currentDialog => currentDialog === 'online' ? null : currentDialog);
      try { const url = new URL(location.href); url.searchParams.set('room', snapshot.code); window.history.replaceState(null, '', url); } catch { /* optional */ }
    };
    return link;
  }
  async function createRoom(next = ref.current) {
    if (linkBusy) return;
    setLinkBusy(true); setLinkError(''); setRoomCode('');
    if (next.mode !== 'online' || next.moves.length || next.outcome) { next = createSession(next.kind, 'online', next.level, next.player); commit(next); setOrientation(next.player); }
    const link = makeLink();
    try { const code = await link.create(next); if (linkRef.current === link) setRoomCode(code); }
    catch (e) { if (linkRef.current === link) { setLinkError(getError(e)); link.close(); } }
    finally { if (linkRef.current === link) setLinkBusy(false); }
  }
  async function joinRoom(raw = codeInput) {
    if (linkBusy) return;
    try { roomCodeFromInput(raw); } catch (e) { setLinkError(getError(e)); return; }
    setLinkBusy(true); setLinkError('');
    const link = makeLink();
    try { const code = await link.join(raw); if (linkRef.current === link) setRoomCode(code); }
    catch (e) { if (linkRef.current === link) { setLinkError(getError(e)); link.close(); } }
    finally { if (linkRef.current === link) setLinkBusy(false); }
  }
  function leaveRoom() {
    linkRef.current?.close(); linkRef.current = null; setRoomCode(''); setPeerMic(false); clearRequest(); setDialog(null);
    try { localStorage.removeItem('yijian-last-room'); const url = new URL(location.href); url.searchParams.delete('room'); window.history.replaceState(null, '', url); } catch { /* optional */ }
    commit(createSession(ref.current.kind, 'ai')); setOrientation('w'); notify('已离开房间，麦克风已关闭，棋谱已保存在本机');
  }
  useEffect(() => {
    if (!loaded || roomStartup.current) return;
    roomStartup.current = true;
    const code = new URLSearchParams(location.search).get('room');
    if (code) {
      setOnlineTab('guest'); setCodeInput(code); setDialog('online');
      try { if (localStorage.getItem('yijian-room-' + code)) void joinRoom(code); } catch { /* manual join remains available */ }
    } else if (ref.current.mode === 'online') {
      try { const saved = localStorage.getItem('yijian-last-room'); if (saved) { setCodeInput(saved); void joinRoom(saved); } } catch { /* optional recovery */ }
    }
  }, [loaded]);
  function openSetup(kind = session.kind, mode = session.mode) {
    setSetupKind(kind); setSetupMode(mode); setSetupLevel(session.level); setSetupSide(session.player); setDialog('setup');
  }
  function beginSession() {
    const run = () => {
      hintController.current?.abort(); linkRef.current?.close(); linkRef.current = null; clearRequest();
      const side = setupSide === 'random' ? (Math.random() < .5 ? 'w' : 'b') : setupSide;
      const restarting = ref.current.kind === setupKind && (ref.current.moves.length > 0 || !!gameView(ref.current).outcome);
      const next = createSession(setupKind, setupMode, setupLevel, side);
      soundController().stopVoice();
      commit(next);
      if (setupMode !== 'online') playEvent(restarting && setupKind === 'xiangqi' ? 'restart' : 'game_start', setupKind); setOrientation(setupMode === 'local' ? 'w' : side); setRoomCode(''); setPeerMic(false);
      setCodeInput(''); setLinkError(''); setPage('play'); setDialog(setupMode === 'online' ? 'online' : null); setOnlineTab('host');
      try { localStorage.removeItem('yijian-last-room'); const url = new URL(location.href); url.searchParams.delete('room'); window.history.replaceState(null, '', url); } catch { /* optional */ }
      if (setupMode === 'online') void createRoom(next);
    };
    if (roomCode) {
      setConfirm({ title: '离开当前联机对局？', text: '好友会看到连接中断。当前棋谱会保存在本机。', run: () => { run(); setConfirm(null); } });
    } else run();
  }
  function chooseMove(from: number, to: number, promotionType?: string) {
    if (busy) return;
    const choices = live.legal.filter(m => m.from === from && m.to === to);
    if (!choices.length) { playEvent(invalidMoveSound(ref.current, from, to)); setSelected(null); return; }
    if (choices.length > 1 && !promotionType) { setPromotion({ from, to }); return; }
    const move = choices.find(m => !promotionType || m.promotion === promotionType)!;
    try {
      const next = playMove(ref.current, move.uci);
      if (session.mode === 'online') linkRef.current!.send({ type: 'move', id: session.id, ply: session.moves.length, before: live.fen, uci: move.uci, after: gameView(next).fen });
      else { commit(next); playFeedback(session, next); }
    } catch (e) { notify(getError(e)); }
  }
  function selectSquare(square: number) {
    if (busy) return;
    if (selected === square) { playEvent('cancel_select'); setSelected(null); return; }
    if (selected !== null && live.board[square]?.side !== live.turn) { chooseMove(selected, square); return; }
    if (live.board[square]?.side === live.turn) { playEvent('select'); setSelected(square); } else setSelected(null);
  }
  function undo() {
    if (session.mode === 'online') { ask('undo'); return; }
    hintController.current?.abort();
    const count = session.mode === 'ai' && live.turn === session.player && session.moves.length >= 2 ? 2 : 1;
    const next = { ...session, moves: session.moves.slice(0, Math.max(0, session.moves.length - count)), outcome: undefined, updatedAt: Date.now() };
    commit(next); playFeedback(session, next);
  }
  async function giveHint() {
    if (busy || session.mode !== 'ai') return;
    setHintBusy(true); setEngineError(''); const controller = new AbortController(); hintController.current = controller;
    try {
      const uci = await searchMove(session, controller.signal, progress => { if (!controller.signal.aborted) setEngine(progress); }, true);
      if (controller.signal.aborted) return;
      const move = live.legal.find(m => m.uci === uci);
      if (!move) throw new Error('引擎返回的提示没有通过规则校验');
      setHint(move); setSelected(move.from); notify(`建议走：${gameView(playMove(session, uci)).notations.at(-1)}`);
    } catch (e) { if (!controller.signal.aborted) notify(getError(e)); }
    finally { if (!controller.signal.aborted) { setHintBusy(false); setEngine(null); } }
  }
  function ask(action: Action) {
    if (!linkRef.current?.connected || linkState !== 'connected') { setDialog('online'); return; }
    if (requestRef.current) return;
    const r: Request = { direction: 'out', token: crypto.randomUUID(), action, id: session.id, ply: session.moves.length, before: live.fen };
    try { linkRef.current.send({ type: 'request', token: r.token, action, id: r.id, ply: r.ply, before: r.before }); }
    catch (e) { notify(getError(e)); }
  }
  function reply(accepted: boolean) {
    const r = requestRef.current; if (!r) return;
    try {
      linkRef.current!.send({ type: 'reply', id: r.id, token: r.token, accepted, before: r.before, ply: r.ply });
    } catch (e) { clearRequest(); notify(getError(e)); }
  }
  function resign() {
    const loser = session.mode === 'local' ? live.turn : session.player;
    setConfirm({ title: '确认认输？', text: `${sideName(session.kind, opposite(loser))}将获得本局胜利，棋谱会自动保存。`, run: () => {
      try {
        if (session.mode === 'online') linkRef.current!.send({ type: 'resign', id: session.id, ply: session.moves.length, before: live.fen });
        else { const next = { ...session, outcome: { winner: opposite(loser), reason: '认输' }, updatedAt: Date.now() }; commit(next); playFeedback(session, next); }
        clearRequest(); setConfirm(null);
      } catch (e) { notify(getError(e)); }
    } });
  }
  async function copy(value: string) { try { await navigator.clipboard.writeText(value); notify('已复制，发送给好友即可'); } catch { notify('复制失败，请长按房间码或邀请链接手动复制'); } }
  function download(format: 'json' | 'pgn') {
    const data = format === 'pgn' ? exportPgn(session) : JSON.stringify(session, null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: format === 'pgn' ? 'application/x-chess-pgn' : 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `弈间-${KIND_NAMES[session.kind]}-${new Date(session.createdAt).toISOString().slice(0, 10)}.${format}`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importFile(file?: File) {
    if (!file) return;
    if (file.size > 300_000) { notify('棋谱文件过大，请使用 300 KB 以内的文件'); return; }
    try {
      const text = await file.text(); const imported = file.name.toLowerCase().endsWith('.pgn') ? importPgn(text) : validateSession(JSON.parse(text));
      const s = { ...imported, id: crypto.randomUUID(), mode: 'local' as const, updatedAt: Date.now() };
      if (roomCode) throw new Error('请先离开当前房间，再导入棋谱');
      linkRef.current?.close(); commit(s); setOrientation('w'); setPage('play'); notify('棋谱已导入，当前为双人同屏模式');
    } catch (e) { notify(`导入失败：${getError(e)}`); }
    finally { if (importInput.current) importInput.current.value = ''; }
  }
  function openHistory(s: Session) {
    if (roomCode) { notify('请先离开当前房间，再打开其他棋谱'); return; }
    linkRef.current?.close(); commit(s); setOrientation(s.mode === 'local' ? 'w' : s.player); setReplay(s.moves.length); setPage('play');
  }
  const status = replay !== null ? `回放 · 第 ${Math.ceil(replay / 2)} 回合` : live.outcome ? outcomeText(session.kind, live.outcome)
    : session.mode === 'online' && linkState !== 'connected' ? LINK_NAMES[linkState]
    : hintBusy ? '正在寻找好棋…' : aiWaiting ? 'AI 正在准备落子…' : engineError ? 'AI 暂时未就绪' : engine ? engine.phase === 'loading' ? '正在准备 AI 引擎…' : 'AI 正在思考…'
    : session.mode === 'local' ? `轮到${sideName(session.kind, live.turn)}走棋` : live.turn === session.player ? '轮到你走棋' : session.mode === 'online' ? '轮到好友走棋' : '轮到 AI 走棋';
  function playerName(side: Side) {
    if (session.mode === 'local') return sideName(session.kind, side) + '棋手';
    if (side === session.player) return '你';
    return session.mode === 'online' ? '好友' : `${session.kind === 'xiangqi' ? 'Pikafish' : 'Stockfish'} AI`;
  }
  function playerRow(side: Side, top: boolean) {
    return <div className={`player-strip ${top ? 'opponent' : 'self'} ${live.turn === side && !live.outcome ? 'current-player' : ''}`}>
      <span className={`avatar ${session.kind === 'xiangqi' && side === 'w' ? 'red-avatar' : ''}`}>{session.kind === 'xiangqi' ? side === 'w' ? '帅' : '将' : <ChessPiece type="k" side={side} />}</span>
      <span className="player-description"><strong>{playerName(side)}{session.mode === 'ai' && side !== session.player && <span className="small-tag">{LEVEL_NAMES[session.level - 1]}</span>}</strong><small>{sideName(session.kind, side)} · {side === 'w' ? '先手' : '后手'}</small></span>
      <span className="player-state">{live.outcome ? live.outcome.winner === side ? '胜' : live.outcome.winner === null ? '和' : '负' : live.turn === side ? <><span className="turn-dot" />走棋中</> : '等待落子'}</span>
    </div>;
  }

  const inviteUrl = roomCode ? invitationUrl(roomCode, location.origin) : '';
  const roomControls = { code: roomCode, inviteUrl, state: linkState, voice, peerMic, onCopy: (value: string) => void copy(value),
    onMicrophone: () => { if (voice.microphone === 'off') void linkRef.current?.enableMicrophone(); else linkRef.current?.disableMicrophone(); },
    onPlayback: () => { void linkRef.current?.playRemote(); }, onRetryVoice: () => linkRef.current?.retryVoice(),
    onLeave: () => setConfirm({ title: '离开好友房间？', text: '麦克风会立即关闭。棋谱已保存在本机，仍可通过原房间码重新进入。', run: () => { leaveRoom(); setConfirm(null); } }) };
  return <div ref={appRef} className="app-shell" onPointerDown={() => soundController().unlock()} onClick={() => soundController().unlock()} onKeyDown={() => soundController().unlock()}>
    <header className="app-header">
      <button className="brand" onClick={() => setPage('play')} aria-label="弈间首页"><span className="brand-symbol">弈</span><span className="brand-type">弈间<small>YIJIAN · CHESS ROOM</small></span></button>
      <nav className="top-nav" aria-label="主导航"><button className={page === 'play' ? 'active' : ''} onClick={() => setPage('play')}><Swords size={17} />对弈</button><button className={page === 'history' ? 'active' : ''} onClick={() => setPage('history')}><BookOpen size={17} />我的棋谱</button></nav>
      <div className="header-actions"><span className="local-note"><ShieldCheck size={15} />无需登录 · 棋谱留在本机</span><button className="icon-button theme-button" aria-label={settings.dark ? '切换浅色模式' : '切换深色模式'} onClick={() => setSettings(s => ({ ...s, dark: !s.dark }))}>{settings.dark ? <Sun size={19} /> : <Moon size={19} />}</button><button className="icon-button" aria-label="打开设置" onClick={() => setDialog('settings')}><Settings2 size={20} /></button></div>
    </header>
    <main className="main-content">
      {page === 'play' ? <>
        <div className="page-heading"><div><div className="eyebrow">一方棋盘，两种天地</div><h1>落子，见招。</h1><p>和 AI 切磋，也和朋友下一盘。</p></div><div className="heading-actions"><button className="text-button" onClick={() => setDialog('rules')}><CircleHelp size={17} />玩法说明</button><button className="primary-button" onClick={() => openSetup()}><Plus size={18} />新建对局</button></div></div>
        <div className="game-toolbar"><div className="kind-tabs" role="group" aria-label="选择棋种">{(['xiangqi', 'chess'] as Kind[]).map(kind => <button key={kind} className={session.kind === kind ? 'active' : ''} onClick={() => { if (kind !== session.kind) openSetup(kind); }}>{kind === 'xiangqi' ? <span className="tab-glyph">象</span> : <span className="tab-chess"><ChessPiece type="n" side={session.kind === kind ? 'w' : 'b'} /></span>}{KIND_NAMES[kind]}</button>)}</div><div className="toolbar-right"><button className="join-room-button" onClick={() => { setOnlineTab(roomCode ? 'host' : 'guest'); setLinkError(''); setDialog('online'); }}><Link2 size={16} />{roomCode ? '我的房间' : '加入房间'}</button><button className="mode-pill" onClick={() => openSetup()}>{session.mode === 'ai' ? <Sparkles size={15} /> : session.mode === 'local' ? <Users size={15} /> : <Link2 size={15} />}{MODE_NAMES[session.mode]}<ChevronDown size={14} /></button><button className="icon-button landscape-tools" aria-label="打开棋桌菜单" onClick={() => setDialog('settings')}><MoreHorizontal size={19} /></button></div></div>
        <div className="play-layout">
          <section className={`table-section ${fullscreen ? 'fullscreen-table' : ''} ${session.mode === 'local' && settings.face ? 'face-table' : ''}`} aria-label="对弈棋桌">
            <div className="table-display-controls"><div><button className={session.mode === 'local' && settings.face ? 'active' : ''} aria-pressed={session.mode === 'local' && settings.face} onClick={faceToFace}><Users size={15} />面对面对战</button><button onClick={() => void toggleFullscreen()} aria-label={fullscreen ? '退出全屏对战' : '全屏对战'}>{fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}{fullscreen ? '退出全屏' : '全屏'}</button></div></div>
            {fullscreen && <div className="fullscreen-actions"><button disabled={!session.moves.length || replay !== null || !!request || !onlineReady} onClick={undo}><RotateCcw size={14} />悔棋</button><button disabled={busy || session.mode !== 'ai'} onClick={giveHint}><Lightbulb size={14} />提示</button><button onClick={() => setDialog('settings')}><Settings2 size={14} />设置</button>{session.mode === 'online' && <button onClick={() => { setOnlineTab('host'); setDialog('online'); }}><Link2 size={14} />房间与语音</button>}{replay !== null && <button onClick={() => setReplay(null)}>返回对局</button>}</div>}
            <div className="chess-table">
              {playerRow(opposite(displayOrientation), true)}
              <Board key={session.id} kind={session.kind} view={view} moveDetails={moveDetails} replayToken={moveReplay} animation={settings.animation} orientation={displayOrientation} selected={selected} onSquare={selectSquare} onDrag={(from, to) => chooseMove(from, to)} hints={settings.hints} disabled={busy} faceToFace={settings.face && session.mode === 'local'} hint={hint} />
              {playerRow(displayOrientation, false)}
            </div>
            <div className="table-bottom"><span><Monitor size={14} />{session.mode === 'local' ? '同屏轮流落子' : session.mode === 'online' ? '好友房间 · 实时同步' : 'AI 在本机计算'}</span><div className="table-view-actions">{view.lastMove && <button onClick={() => { setMoveReplay(n => n + 1); setSelected(null); setSettings(s => ({ ...s, animation: true })); }}><History size={15} />重播上一步</button>}<button onClick={() => { setOrientation(opposite(orientation)); setSelected(null); }}><ArrowLeftRight size={15} />翻转棋盘</button></div></div>
          </section>
          <aside className="game-sidebar">
            {session.mode === 'online' && roomCode && <RoomControls {...roomControls} />}
            <section className="status-card"><div className="card-label">当前对局<span className="quiet-tag">{session.kind === 'xiangqi' ? '红先黑后' : '白先黑后'}</span></div><div className={`status-title ${live.outcome ? 'finished-title' : ''}`}>{engine || hintBusy ? <LoaderCircle size={21} className="spin" /> : session.mode === 'online' && linkState !== 'connected' ? <WifiOff size={21} /> : live.outcome ? <Flag size={21} /> : <span className="status-token" />}{status}</div><p>{replay !== null ? '正在查看棋谱，返回当前对局后可继续。' : live.outcome ? `${live.outcome.reason} · 棋谱已在本机自动保存` : live.inCheck ? `${sideName(session.kind, live.turn)}被将军，请先解除将军。` : aiWaiting ? '按设置的出棋节奏稍候，留点时间观察棋盘。' : engine?.depth ? `正在搜索第 ${engine.depth} 层，请稍候` : session.mode === 'online' ? linkState === 'connected' ? '好友对弈中，每一步都会由双方校验。' : '发送邀请链接，或让好友输入 6 位房间码。' : '点击棋子，再点击落点；也可以拖动走棋。'}</p>
              {engineError && <div className="inline-error">{engineError}<button onClick={() => { setEngineError(''); setRetry(n => n + 1); }}>重试 AI</button></div>}
              {session.mode === 'online' && linkState !== 'connected' && <button className="primary-button full" onClick={() => setDialog('online')}><Link2 size={17} />{roomCode ? '查看房间 / 重新加入' : '创建或加入房间'}</button>}
              {request?.direction === 'out' && <div className="request-note"><LoaderCircle size={16} className="spin" />等待好友回应{ACTION_NAMES[request.action]}…</div>}
              {live.outcome && <button className="primary-button full" onClick={() => session.mode === 'online' ? ask('restart') : openSetup()}><RotateCcw size={16} />再来一局</button>}
              <div className="game-metrics"><div><span>回合</span><strong>{Math.floor(session.moves.length / 2) + 1}<small> / 无时限</small></strong></div><div><span>对战模式</span><strong>{session.mode === 'ai' ? LEVEL_NAMES[session.level - 1] + ' AI' : session.mode === 'online' ? '好友房间' : '双人同屏'}</strong></div></div>
            </section>
            <section className="action-card" aria-label="对局操作"><button onClick={undo} disabled={!session.moves.length || replay !== null || !!request || (session.mode === 'online' && !onlineReady)}><RotateCcw size={19} /><span>悔棋</span></button><button onClick={giveHint} disabled={busy || session.mode !== 'ai'}><Lightbulb size={19} /><span>{hintBusy ? '思考中' : '提示'}</span></button><button onClick={() => setOrientation(opposite(orientation))}><ArrowLeftRight size={19} /><span>翻转</span></button><button onClick={resign} disabled={!!live.outcome || replay !== null || !!request || !onlineReady}><Flag size={19} /><span>认输</span></button></section>
            {session.mode === 'online' && <button className="secondary-button full draw-button" onClick={() => ask('draw')} disabled={!!live.outcome || !!request || !onlineReady}><Handshake size={17} />向好友求和</button>}
            <section className="record-card"><div className="card-label">走棋记录<span className="record-head-actions"><button title="导出棋谱" aria-label="导出棋谱" onClick={() => download('json')}><Download size={16} /></button><span>{session.moves.length} 手</span></span></div><div ref={moveList} className="move-list">{view.notations.length === 0 && session.moves.length === 0 ? <div className="empty-moves"><span className="empty-grid"><i /><i /><i /><i /></span><strong>好棋，从第一步开始</strong><p>走棋后，棋谱会自动记录在这里。</p></div> : Array.from({ length: Math.ceil(session.moves.length / 2) }, (_, i) => <div className="move-row" key={i}><span>{i + 1}.</span>{[i * 2, i * 2 + 1].map(ply => <button key={ply} disabled={ply >= session.moves.length} className={activePly === ply + 1 ? 'current-move' : ''} onClick={() => { setReplay(ply + 1); setSelected(null); }}>{live.notations[ply] ?? '—'}</button>)}</div>)}</div><div className="replay-controls"><button aria-label="回到棋谱开头" onClick={() => { setReplay(0); setSelected(null); }} disabled={!session.moves.length}><ChevronFirst size={18} /></button><button aria-label="上一步" onClick={() => { setReplay(Math.max(0, activePly - 1)); setSelected(null); }} disabled={!activePly}><ChevronLeft size={19} /></button><button className="return-live" onClick={() => { setReplay(null); setSelected(null); }}>{replay === null ? '当前对局' : '返回对局'}</button><button aria-label="下一步" onClick={() => { setReplay(Math.min(session.moves.length, activePly + 1)); setSelected(null); }} disabled={activePly === session.moves.length}><ChevronRight size={19} /></button><button aria-label="回到最新一步" onClick={() => { setReplay(session.moves.length); setSelected(null); }} disabled={!session.moves.length}><ChevronLast size={18} /></button></div></section>
            <div className="table-note"><ShieldCheck size={17} /><p>安心下棋，随时回来。<br /><span>棋谱自动保存在此设备，支持导出备份。</span></p></div>
          </aside>
        </div>
      </> : <>
        <div className="page-heading"><div><div className="eyebrow">每一次落子，都值得回看</div><h1>我的棋谱</h1><p>保存在这台设备的对局，随时回放或继续。</p></div><button className="secondary-button" onClick={() => importInput.current?.click()}><Upload size={17} />导入棋谱</button></div>
        <div className="history-filters">{(['all', 'xiangqi', 'chess'] as const).map(kind => <button key={kind} className={historyKind === kind ? 'active' : ''} onClick={() => setHistoryKind(kind)}>{kind === 'all' ? '全部对局' : KIND_NAMES[kind]}</button>)}<span>{history.filter(s => s.moves.length).length} 份棋谱</span></div>
        <div className="history-grid">{history.filter(s => s.moves.length && (historyKind === 'all' || s.kind === historyKind)).map(s => {
          const v = gameView(s); return <button className="history-card" key={s.id} onClick={() => openHistory(s)}><span className={`history-icon ${s.kind}`}>{s.kind === 'xiangqi' ? '象' : <ChessPiece type="n" side="b" />}</span><span><strong>{KIND_NAMES[s.kind]}<span className="quiet-tag">{MODE_NAMES[s.mode]}</span></strong><small>{dateText(s.updatedAt)} · {s.moves.length} 手</small><em>{v.outcome ? outcomeText(s.kind, v.outcome) + ' · ' + v.outcome.reason : '未结束 · 可以继续'}</em></span><ChevronRight size={19} /></button>;
        })}</div>
        {!history.some(s => s.moves.length && (historyKind === 'all' || s.kind === historyKind)) && <div className="empty-history"><BookOpen size={40} strokeWidth={1} /><h2>你的下一盘，会留在这里</h2><p>开始一场对弈，或导入已有的棋谱。</p><button className="primary-button" onClick={() => openSetup()}>开始下棋</button></div>}
      </>}
    </main>
    <footer className="app-footer"><span>弈间 <span className="footer-divider">/</span> 落子有声，胜负从容。</span><div><button onClick={() => setDialog('about')}>关于与开源</button><span>中国象棋 · 国际象棋</span></div></footer>
    <input ref={importInput} className="visually-hidden" type="file" accept=".json,.pgn" aria-label="导入棋谱文件" onChange={e => void importFile(e.target.files?.[0])} />

    {dialog === 'setup' && <Modal title="开启一盘好棋" eyebrow="新的对局" onClose={() => setDialog(null)}>
      <div className="setup-kind">{(['xiangqi', 'chess'] as Kind[]).map(k => <button className={setupKind === k ? 'selected-option' : ''} key={k} onClick={() => setSetupKind(k)}><span className={`setup-glyph ${k}`}>{k === 'xiangqi' ? '象' : <ChessPiece type="n" side="b" />}</span><strong>{KIND_NAMES[k]}</strong><small>{k === 'xiangqi' ? '楚河汉界，运筹帷幄' : '黑白之间，步步为营'}</small>{setupKind === k && <Check size={16} className="option-check" />}</button>)}</div>
      <label className="field-label">选择对手</label><div className="mode-options">{(['ai', 'local', 'online'] as Mode[]).map(mode => <button key={mode} className={setupMode === mode ? 'selected-option' : ''} onClick={() => setSetupMode(mode)}>{mode === 'ai' ? <Sparkles size={20} /> : mode === 'local' ? <Users size={20} /> : <Link2 size={20} />}<strong>{MODE_NAMES[mode]}</strong><small>{mode === 'ai' ? '随时切磋' : mode === 'local' ? '共用一台设备' : '6 位码 · 语音聊天'}</small></button>)}</div>
      {setupMode === 'local' && <Toggle label="面对面对坐" detail="两人坐在设备两侧，上方棋子朝向对面的棋手" checked={settings.face} onChange={v => setSettings(s => ({ ...s, face: v, autoFlip: false }))} />}
      {setupMode === 'ai' && <><label className="field-label">AI 难度<span>{setupKind === 'xiangqi' ? 'Pikafish' : 'Stockfish'} 引擎</span></label><div className="level-options">{LEVEL_NAMES.map((name, i) => <button key={name} className={setupLevel === i + 1 ? 'selected-option' : ''} onClick={() => setSetupLevel((i + 1) as Level)}><span className="level-bars">{Array.from({ length: 5 }, (_, j) => <i className={j <= i ? 'filled' : ''} key={j} />)}</span>{name}</button>)}</div><p className="field-help">{['先熟悉走法，慢慢找到棋感。', '轻松切磋，允许你从容布局。', '认真思考，适合日常练习。', '更深入的计算，考验你的应对。', '开放最高强度，每步最多思考约 3 秒。'][setupLevel - 1]}</p></>}
      {setupMode !== 'local' && <><label className="field-label">你的执子</label><div className="side-options">{(['w', 'b', 'random'] as const).map(side => <button key={side} className={setupSide === side ? 'selected-option' : ''} onClick={() => setSetupSide(side)}>{side === 'random' ? <ArrowLeftRight size={17} /> : <span className={`side-dot ${side === 'w' && setupKind === 'xiangqi' ? 'red-side' : side === 'w' ? 'white-side' : 'black-side'}`} />}{side === 'random' ? '随机' : sideName(setupKind, side) + (side === 'w' ? '先手' : '后手')}</button>)}</div></>}
      {setupMode === 'online' && <p className="info-box"><Link2 size={17} />创建房间后，发送完整邀请链接或 6 位数字房间码。好友进入即可对弈，也可手动开启麦克风聊天。</p>}
      <div className="modal-actions"><button className="secondary-button" onClick={() => setDialog(null)}>取消</button><button className="primary-button" onClick={beginSession}>{setupMode === 'online' ? <Link2 size={17} /> : <Play size={17} />}{setupMode === 'online' ? '创建房间' : '开始对弈'}</button></div>
    </Modal>}

    {dialog === 'settings' && <Modal title="让棋桌更合心意" eyebrow="偏好设置" onClose={() => setDialog(null)}>
      <div className="ai-delay-setting"><label htmlFor="ai-move-delay" className="field-label">AI 出棋延迟</label><select id="ai-move-delay" value={settings.aiDelay} onChange={e => setSettings(s => ({ ...s, aiDelay: normalizeAiDelay(e.target.value) }))}>{AI_DELAY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select><p className="field-help">给你留出观察棋盘的时间，适用于两种棋的所有 AI 难度。若 AI 思考超过设定时间，会在准备好后落子。</p></div>
      <Toggle label="合法落点提示" detail="选中棋子后，显示可以到达的位置" checked={settings.hints} onChange={v => setSettings(s => ({ ...s, hints: v }))} />
      <Toggle label="棋子拟音" detail="使用音效包里的落子、吃子和操作拟音" checked={settings.sound} onChange={v => { soundController().stopVoice(); setSettings(s => ({ ...s, sound: v })); }} />
      <Toggle label="趣味中文喊话" detail="按棋子和场景随机播放你的音效包，不朗读坐标" checked={settings.voice} onChange={v => { setSettings(s => ({ ...s, voice: v })); if (!v) soundController().stopVoice(); }} />
      <div className="sound-sampler"><label htmlFor="sound-event" className="field-label">音效试听 · {KIND_NAMES[session.kind]}</label>
        <select id="sound-event" value={AUDIO_CATALOG[session.kind][sampleEvent] ? sampleEvent : 'place'} onChange={e => { setSampleEvent(e.target.value); setSampleText(''); }}>{Object.entries(AUDIO_CATALOG[session.kind]).map(([event, value]) => <option key={event} value={event}>{value.name}</option>)}</select>
        <button className="secondary-button full sound-preview" onClick={() => { const clip = soundController().preview(settings, session.kind, AUDIO_CATALOG[session.kind][sampleEvent] ? sampleEvent : 'place'); if (clip) setSampleText(clip.text); }} disabled={!settings.sound && !settings.voice}><Volume2 size={16} />试听 · 再点换个备用音效</button>
        {sampleText && <p className="field-help" role="status">本次试听：{settings.voice ? sampleText : '纯拟音'} · {soundStatus || '等待播放'}</p>}
      </div>
      <Toggle label="界面动效" detail="棋子滑动、落子光圈与界面过渡效果" checked={settings.animation} onChange={v => setSettings(s => ({ ...s, animation: v }))} />
      <Toggle label="深色模式" detail="适合夜间使用的深色棋室" checked={settings.dark} onChange={v => setSettings(s => ({ ...s, dark: v }))} />
      <div className="offline-prep"><strong>离线对弈</strong><p>一次准备两种 AI、页面与趣味音效。校验和引擎自检完成后，可断网重新打开本站下棋。</p><button className="secondary-button full" disabled={offlineState === 'loading' || engine !== null || hintBusy} onClick={async () => {
        setOfflineState('loading'); setOfflineNote('正在准备离线资源…');
        try { await prepareOffline(setOfflineNote); setOfflineState('ready'); setOfflineNote('离线就绪：两种 AI 已校验并通过自检。浏览器清理缓存后需要重新准备。'); }
        catch (e) { setOfflineState('error'); setOfflineNote(getError(e)); }
      }}>{offlineState === 'loading' ? <LoaderCircle size={16} className="spin" /> : offlineState === 'ready' ? <Check size={16} /> : <Download size={16} />}{offlineState === 'loading' ? '正在准备' : offlineState === 'ready' ? '重新检查离线资源' : '准备离线对弈'}</button>{offlineNote && <p role="status" className={offlineState === 'error' ? 'inline-error' : 'field-help'}>{offlineNote}</p>}</div>
      <div className="setting-section-label">双人同屏</div><Toggle label="轮流翻转棋盘" detail="每次落子后，让当前走棋方位于下方" checked={settings.autoFlip} onChange={v => setSettings(s => ({ ...s, autoFlip: v }))} />
      <Toggle label="面对面摆放" detail="将上方玩家的棋子旋转，方便对坐下棋" checked={settings.face} onChange={v => setSettings(s => ({ ...s, face: v }))} />
      <div className="settings-links"><button onClick={() => { setDialog(null); setPage('history'); }}><BookOpen size={16} />我的棋谱</button><button onClick={() => setDialog('rules')}><CircleHelp size={16} />玩法说明</button><button onClick={() => { setDialog(null); importInput.current?.click(); }}><Upload size={16} />导入棋谱</button><button onClick={() => download('json')}><Download size={16} />导出当前棋谱</button>{session.kind === 'chess' && <button onClick={() => download('pgn')}><BookOpen size={16} />导出 PGN</button>}</div>
      <p className="field-help">设置与棋谱保存在此浏览器。清除浏览器数据会移除这些记录，请及时导出重要棋谱。</p>
    </Modal>}

    {dialog === 'online' && <Modal title="和好友下一盘" eyebrow="好友房间" onClose={() => setDialog(null)}>
      <div className="connection-tabs"><button className={onlineTab === 'host' ? 'active' : ''} onClick={() => { setOnlineTab('host'); setLinkError(''); }}>{roomCode ? '我的房间' : '创建房间'}</button><button className={onlineTab === 'guest' ? 'active' : ''} onClick={() => { setOnlineTab('guest'); setLinkError(''); }}>加入房间</button></div>
      {onlineTab === 'host' ? roomCode ? <>
        <RoomControls {...roomControls} />
        {(linkState === 'failed' || linkState === 'disconnected') && <button className="primary-button full" disabled={linkBusy} onClick={() => void joinRoom(roomCode)}>重新加入房间</button>}
        <label className="field-label" htmlFor="invitation-url">完整邀请链接</label>
        <input id="invitation-url" className="invite-url-input" readOnly value={inviteUrl} onFocus={e => e.currentTarget.select()} />
        <p className="field-help">发给好友，打开后点击加入即可。房间保留 24 小时，刷新后可重新进入。</p>
      </> : <div className="room-create-empty"><Users size={32} /><h3>{linkBusy ? '正在为你准备房间…' : '邀一位好友，边聊边下'}</h3><p>自动生成 6 位数字房间码和完整邀请链接，无需互发应答码。</p>
        <button className="primary-button full" disabled={linkBusy} onClick={() => session.mode === 'online' ? void createRoom() : openSetup(session.kind, 'online')}>{linkBusy ? <LoaderCircle size={17} className="spin" /> : <Plus size={17} />}{linkBusy ? '正在创建' : '创建好友房间'}</button>
      </div> : <form onSubmit={e => { e.preventDefault(); void joinRoom(); }}>
        <label className="field-label" htmlFor="room-code">6 位房间码或邀请链接</label>
        <input autoFocus id="room-code" className="room-code-input" inputMode="numeric" autoComplete="off" placeholder="例如 123456" value={codeInput} onChange={e => setCodeInput(e.target.value)} maxLength={512} />
        <p className="field-help">也可以直接粘贴好友发来的完整邀请链接。</p>
        <button className="primary-button full" type="submit" disabled={!codeInput.trim() || linkBusy}>{linkBusy ? <LoaderCircle size={17} className="spin" /> : <Link2 size={17} />}{linkBusy ? '正在加入…' : '加入房间'}</button>
        {roomCode && linkState !== 'connected' && <button type="button" className="text-button full" onClick={() => void joinRoom(roomCode)}>重新加入当前房间 {roomCode}</button>}
      </form>}
      {linkError && <p className="inline-error" role="alert">{linkError}</p>}
    </Modal>}

    {dialog === 'rules' && <Modal title="落子之前，了解这些" eyebrow="玩法说明" onClose={() => setDialog(null)}>
      <div className="prose"><h3>中国象棋</h3><p>红先黑后。支持蹩马腿、塞象眼、炮架、九宫、过河兵和将帅不得照面等走法限制。将死、困毙均判负。</p><p>休闲规则：三次重复局面判和；若一方在重复过程中始终将军，则长将方判负。连续 60 回合无吃子判和。长捉等复杂棋例暂不按赛事规则自动裁定，可双方求和。</p><h3>国际象棋</h3><p>白先黑后。支持王车易位、吃过路兵及升后、车、象、马。将死判胜，逼和与子力不足判和。</p><p>休闲规则：三次重复和五十回合无吃子、无兵移动时自动判和。赛事中涉及申请和棋的流程，本版本采用自动结束。</p><h3>怎么操作</h3><p>点击棋子再点击目标，或直接拖动。选中棋子后显示合法落点；键盘方向键移动焦点，回车选择。国际象棋兵到达底线时会弹出升变选项。</p><h3>好友房间与语音</h3><p>创建房间后，把完整邀请链接或 6 位数字房间码发给好友。每间房间两位棋手，有效期 24 小时；刷新后可重连。悔棋、求和和重开需对方同意。点击“开启麦克风”并允许浏览器授权后，即可在房间聊天；关闭麦克风或离开房间会停止收音。语音不录制。</p></div>
    </Modal>}
    {dialog === 'about' && <Modal title="弈间，安静下一盘" eyebrow="关于与开源" onClose={() => setDialog(null)}><div className="prose"><p>只做中国象棋与国际象棋。没有账号，棋谱保存在你的设备；AI 在浏览器中计算，完成资源加载和缓存后可离线对战。</p><p>本项目以 GPL-3.0 发布。中国象棋规则模块源自 chess-train，国际象棋规则使用 chess.js，AI 分别采用 Pikafish 和 Stockfish.js。棋盘与国际象棋棋子由本项目绘制。</p><p>Pikafish 神经网络权重适用其独立许可，当前版本仅用于免费非商业场景。</p><div className="license-links"><a href="https://github.com/wxz52155/xq" target="_blank" rel="noreferrer">项目完整源码</a><a href="/licenses/THIRD-PARTY.txt" target="_blank" rel="noreferrer">第三方与构建来源</a><a href="/licenses/GPL-3.0.txt" target="_blank" rel="noreferrer">GPL-3.0</a><a href="/licenses/NNUE-License.txt" target="_blank" rel="noreferrer">Pikafish 权重许可</a></div></div></Modal>}
    {promotion && <Modal title="选择升变棋子" eyebrow="兵已到达底线" onClose={() => setPromotion(null)}><p className="field-help">你可以将兵升变为后、车、象或马。</p><div className="promotion-options">{(['q', 'r', 'b', 'n'] as const).map(type => <button key={type} onClick={() => chooseMove(promotion.from, promotion.to, type)}><ChessPiece type={type} side={live.turn} /><strong>{{ q: '后', r: '车', b: '象', n: '马' }[type]}</strong></button>)}</div></Modal>}
    {confirm && <Modal title={confirm.title} onClose={() => setConfirm(null)}><p className="confirm-text">{confirm.text}</p><div className="modal-actions"><button className="secondary-button" onClick={() => setConfirm(null)}>取消</button><button className="primary-button" onClick={confirm.run}>确认</button></div></Modal>}
    {request?.direction === 'in' && <Modal title={`好友请求${ACTION_NAMES[request.action]}`} eyebrow="对局协商" onClose={() => reply(false)}><p className="confirm-text">{request.action === 'undo' ? '同意后将撤回最近一步，双方棋盘同步恢复。' : request.action === 'draw' ? '同意后，本局将以和棋结束。' : '同意后将以相同执子重新开局。当前棋谱会保留在“我的棋谱”中。'}</p><div className="modal-actions"><button className="secondary-button" onClick={() => reply(false)}>继续当前对局</button><button className="primary-button" onClick={() => reply(true)}>同意{ACTION_NAMES[request.action]}</button></div></Modal>}
    {toast && <div className="toast" role="status"><Check size={17} /><span>{toast}</span><button aria-label="关闭提示" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>;
}
