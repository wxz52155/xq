import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, BookOpen, Check, ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, CircleHelp, Copy, Download, Flag, Handshake, History, Lightbulb, Link2, LoaderCircle, Monitor, Moon, MoreHorizontal, PanelRightClose, Play, Plus, RotateCcw, Settings2, ShieldCheck, Sparkles, Sun, Swords, Upload, Users, Wifi, WifiOff, X } from 'lucide-react';
import Board, { ChessPiece } from './Board';
import { Modal, Toggle } from './components';
import { createSession, exportPgn, gameView, importPgn, KIND_NAMES, LEVEL_NAMES, MODE_NAMES, opposite, outcomeText, playMove, sideName, validateSession, type GameView, type Kind, type Level, type Mode, type Session, type Side } from './game';
import { searchMove, stopEngines, type EngineProgress } from './engine';
import { DEFAULT_ICE, PeerLink, type Action, type LinkState, type WireMessage } from './peer';
import { listSessions, saveSession } from './storage';
import { prepareOffline } from './offline';

type Page = 'play' | 'history';
type Dialog = 'setup' | 'settings' | 'online' | 'rules' | 'about' | null;
interface Settings { hints: boolean; sound: boolean; face: boolean; autoFlip: boolean; dark: boolean; animation: boolean }
interface Request { direction: 'in' | 'out'; token: string; action: Action; ply: number; before: string; id: string }
interface Confirm { title: string; text: string; run: () => void }
const ACTION_NAMES: Record<Action, string> = { undo: '悔棋', draw: '求和', restart: '重新开局' };
const LINK_NAMES: Record<LinkState, string> = { idle: '尚未连接', gathering: '正在准备连接码', waiting: '等待交换连接码', connecting: '正在连接好友', connected: '好友已连接', disconnected: '连接已中断', failed: '直连未成功' };
function loadSettings(): Settings {
  const defaults = { hints: true, sound: true, face: false, autoFlip: false, dark: false, animation: true };
  try { const v = JSON.parse(localStorage.getItem('yijian-settings') ?? '{}'); for (const key of Object.keys(defaults) as (keyof Settings)[]) if (typeof v[key] === 'boolean') defaults[key] = v[key]; } catch { /* storage may be disabled */ }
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
  const [dialog, setDialog] = useState<Dialog>(null);
  const [setupKind, setSetupKind] = useState<Kind>('xiangqi');
  const [setupMode, setSetupMode] = useState<Mode>('ai');
  const [setupLevel, setSetupLevel] = useState<Level>(3);
  const [setupSide, setSetupSide] = useState<Side | 'random'>('w');
  const [selected, setSelected] = useState<number | null>(null);
  const [orientation, setOrientation] = useState<Side>('w');
  const [replay, setReplay] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: number; to: number } | null>(null);
  const [hint, setHint] = useState<{ from: number; to: number }>();
  const [settings, setSettings] = useState(loadSettings);
  const [toast, setToast] = useState('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [engine, setEngine] = useState<EngineProgress | null>(null);
  const [engineError, setEngineError] = useState('');
  const [retry, setRetry] = useState(0);
  const [hintBusy, setHintBusy] = useState(false);
  const hintController = useRef<AbortController | null>(null);
  const [linkState, setLinkState] = useState<LinkState>('idle');
  const linkRef = useRef<PeerLink | null>(null);
  const hostRef = useRef(false);
  const [onlineTab, setOnlineTab] = useState<'host' | 'guest'>('host');
  const [invite, setInvite] = useState('');
  const [answer, setAnswer] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [request, setRequest] = useState<Request | null>(null);
  const requestRef = useRef<Request | null>(null);
  const [iceText, setIceText] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const moveList = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const [historyKind, setHistoryKind] = useState<Kind | 'all'>('all');
  const [offlineState, setOfflineState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [offlineNote, setOfflineNote] = useState('');

  const live = useMemo(() => gameView(session), [session]);
  const view = useMemo(() => replay === null ? live : gameView(session, replay), [session, live, replay]);
  const displayOrientation = settings.autoFlip && session.mode === 'local' && replay === null ? view.turn : orientation;
  const onlineReady = session.mode !== 'online' || linkState === 'connected';
  const busy = !loaded || replay !== null || !!live.outcome || hintBusy || !!request || !onlineReady || (session.mode !== 'local' && live.turn !== session.player);
  const activePly = replay ?? session.moves.length;
  const notify = useCallback((message: string) => setToast(message), []);

  const commit = useCallback((next: Session) => {
    ref.current = next; setSession(next); setSelected(null); setHint(undefined); setPromotion(null); setReplay(null); setEngineError('');
  }, []);
  const clearRequest = useCallback(() => { requestRef.current = null; setRequest(null); }, []);
  const setPending = useCallback((r: Request) => { requestRef.current = r; setRequest(r); }, []);
  const playSound = useCallback(() => {
    if (!settings.sound) return;
    try {
      audio.current ??= new AudioContext();
      const ctx = audio.current;
      if (ctx.state !== 'running') { void ctx.resume().catch(() => {}); return; }
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine'; osc.frequency.setValueAtTime(620, ctx.currentTime); osc.frequency.exponentialRampToValueAtTime(250, ctx.currentTime + .075);
      gain.gain.setValueAtTime(.1, ctx.currentTime); gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .09);
      osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + .1);
    } catch { /* audio unavailable */ }
  }, [settings.sound]);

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
    setEngine(null);
    if (!loaded || replay !== null || session.mode !== 'ai' || live.outcome || live.turn === session.player) return;
    const controller = new AbortController(), before = live.fen, id = session.id;
    searchMove(session, controller.signal, progress => { if (!controller.signal.aborted) setEngine(progress); }).then(uci => {
      if (controller.signal.aborted || ref.current.id !== id || gameView(ref.current).fen !== before) return;
      commit(playMove(ref.current, uci)); playSound();
    }).catch(error => { if (!controller.signal.aborted) setEngineError(getError(error)); }).finally(() => { if (!controller.signal.aborted) setEngine(null); });
    return () => controller.abort();
  }, [loaded, replay, session.id, session.moves, session.mode, session.player, session.level, session.outcome, live.turn, live.fen, live.outcome, retry, commit, playSound]);
  useEffect(() => () => { linkRef.current?.close(); hintController.current?.abort(); stopEngines(); audio.current?.close().catch(() => {}); }, []);

  function applyAgreement(action: Action) {
    const s = ref.current;
    if (action === 'undo') commit({ ...s, moves: s.moves.slice(0, -1), outcome: undefined, updatedAt: Date.now() });
    else if (action === 'draw') commit({ ...s, outcome: { winner: null, reason: '双方同意和棋' }, updatedAt: Date.now() });
    else commit({ ...s, id: requestRef.current!.token, moves: [], outcome: undefined, createdAt: Date.now(), updatedAt: Date.now() });
    clearRequest();
  }
  // Handlers always read refs: multiple ordered network messages can arrive before React renders.
  const messageHandler = useRef<(message: WireMessage) => void>(() => {});
  messageHandler.current = message => {
    if (message.type === 'ping' || message.type === 'pong') return;
    const current = ref.current, currentView = gameView(current);
    if (message.type === 'hello') {
      if (hostRef.current || message.session.mode !== 'online' || message.session.id !== linkRef.current?.roomId) throw new Error('收到不匹配的对局');
      const incoming = message.session;
      if (current.id === incoming.id) {
        if (current.kind !== incoming.kind || current.initialFen !== incoming.initialFen || current.player !== opposite(incoming.player)
          || current.moves.length !== incoming.moves.length || current.moves.some((m, i) => incoming.moves[i] !== m)
          || JSON.stringify(current.outcome) !== JSON.stringify(incoming.outcome)) throw new Error('重连双方的棋谱不一致，请保留棋谱后另开新局');
      }
      commit({ ...incoming, player: opposite(incoming.player) }); setOrientation(opposite(incoming.player)); setDialog(null); setPage('play'); clearRequest(); notify('好友已连接，可以开始对弈'); return;
    }
    if (current.mode !== 'online' || message.id !== current.id || message.ply !== current.moves.length || message.before !== currentView.fen) throw new Error('双方局面不一致，请重新连接核对棋谱');
    if (message.type === 'move') {
      if (currentView.turn === current.player || currentView.outcome || requestRef.current) throw new Error('好友走棋顺序不正确');
      const next = playMove(current, message.uci);
      if (gameView(next).fen !== message.after) throw new Error('收到的棋盘校验未通过');
      commit(next); playSound();
    } else if (message.type === 'resign') {
      if (currentView.outcome) return;
      clearRequest(); commit({ ...current, outcome: { winner: current.player, reason: '认输' }, updatedAt: Date.now() });
    } else if (message.type === 'request') {
      if (requestRef.current || (currentView.outcome && message.action !== 'restart') || (message.action === 'undo' && !current.moves.length)) {
        linkRef.current?.send({ ...message, type: 'reply', accepted: false }); return;
      }
      setPending({ ...message, direction: 'in' });
    } else if (message.type === 'reply') {
      const pending = requestRef.current;
      if (!pending || pending.direction !== 'out' || pending.token !== message.token) throw new Error('收到过期的协商回复');
      if (message.accepted) { applyAgreement(pending.action); notify(`好友已同意${ACTION_NAMES[pending.action]}`); }
      else { clearRequest(); notify('好友暂时没有同意，继续对弈吧'); }
    }
  };
  function makeLink(isHost: boolean) {
    linkRef.current?.close(); clearRequest();
    let ice = DEFAULT_ICE;
    if (iceText.trim()) {
      const input = JSON.parse(iceText);
      if (!Array.isArray(input) || input.length > 10 || input.some(i => !i || !i.urls || (typeof i.urls !== 'string' && !Array.isArray(i.urls)))) throw new Error('网络配置格式不正确');
      ice = input;
    }
    const link = new PeerLink(ice); linkRef.current = link; hostRef.current = isHost;
    link.onState = state => { setLinkState(state); if (state === 'disconnected' || state === 'failed') clearRequest(); };
    link.onError = error => { setLinkError(error); notify(error); if (/不一致|校验|顺序|匹配|过期/.test(error)) link.close(); };
    link.onMessage = msg => messageHandler.current(msg);
    link.onOpen = () => {
      if (isHost) { link.send({ type: 'hello', session: ref.current }); setDialog(null); notify('好友已连接，可以开始对弈'); }
    };
    return link;
  }
  async function createInvite() {
    setLinkBusy(true); setLinkError(''); setInvite(''); setAnswer('');
    try {
      if (ref.current.mode !== 'online') throw new Error('请先选择好友联机模式');
      const link = makeLink(true); setInvite(await link.invite(ref.current.id));
    } catch (e) { setLinkError(getError(e)); } finally { setLinkBusy(false); }
  }
  async function acceptInvite() {
    setLinkBusy(true); setLinkError(''); setAnswer('');
    try { const link = makeLink(false); setAnswer(await link.answer(codeInput)); }
    catch (e) { setLinkError(getError(e)); } finally { setLinkBusy(false); }
  }
  async function finishConnect() {
    setLinkBusy(true); setLinkError('');
    try { if (!hostRef.current || !linkRef.current) throw new Error('请先生成邀请连接码'); await linkRef.current.finish(codeInput); }
    catch (e) { setLinkError(getError(e)); } finally { setLinkBusy(false); }
  }
  function openSetup(kind = session.kind, mode = session.mode) {
    setSetupKind(kind); setSetupMode(mode); setSetupLevel(session.level); setSetupSide(session.player); setDialog('setup');
  }
  function beginSession() {
    const run = () => {
      hintController.current?.abort(); linkRef.current?.close(); linkRef.current = null; clearRequest();
      const side = setupSide === 'random' ? (Math.random() < .5 ? 'w' : 'b') : setupSide;
      commit(createSession(setupKind, setupMode, setupLevel, side)); setOrientation(setupMode === 'local' ? 'w' : side);
      setInvite(''); setAnswer(''); setCodeInput(''); setLinkError(''); setPage('play'); setDialog(setupMode === 'online' ? 'online' : null); setOnlineTab('host');
    };
    if (session.mode === 'online' && linkState === 'connected') {
      setConfirm({ title: '离开当前联机对局？', text: '好友会看到连接中断。当前棋谱会保存在本机。', run: () => { run(); setConfirm(null); } });
    } else run();
  }
  function chooseMove(from: number, to: number, promotionType?: string) {
    if (busy) return;
    const choices = live.legal.filter(m => m.from === from && m.to === to);
    if (!choices.length) { setSelected(null); return; }
    if (choices.length > 1 && !promotionType) { setPromotion({ from, to }); return; }
    const move = choices.find(m => !promotionType || m.promotion === promotionType)!;
    try {
      const next = playMove(ref.current, move.uci);
      if (session.mode === 'online') linkRef.current!.send({ type: 'move', id: session.id, ply: session.moves.length, before: live.fen, uci: move.uci, after: gameView(next).fen });
      commit(next); playSound();
    } catch (e) { notify(getError(e)); }
  }
  function selectSquare(square: number) {
    if (busy) return;
    if (selected === square) { setSelected(null); return; }
    if (selected !== null && live.legal.some(m => m.from === selected && m.to === square)) { chooseMove(selected, square); return; }
    setSelected(live.board[square]?.side === live.turn ? square : null);
  }
  function undo() {
    if (session.mode === 'online') { ask('undo'); return; }
    hintController.current?.abort();
    const count = session.mode === 'ai' && live.turn === session.player && session.moves.length >= 2 ? 2 : 1;
    commit({ ...session, moves: session.moves.slice(0, Math.max(0, session.moves.length - count)), outcome: undefined, updatedAt: Date.now() });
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
    try { linkRef.current.send({ ...r, type: 'request' }); setPending(r); }
    catch (e) { notify(getError(e)); }
  }
  function reply(accepted: boolean) {
    const r = requestRef.current; if (!r) return;
    try {
      linkRef.current!.send({ type: 'reply', id: r.id, token: r.token, accepted, before: r.before, ply: r.ply });
      if (accepted) applyAgreement(r.action); else clearRequest();
    } catch (e) { clearRequest(); notify(getError(e)); }
  }
  function resign() {
    const loser = session.mode === 'local' ? live.turn : session.player;
    setConfirm({ title: '确认认输？', text: `${sideName(session.kind, opposite(loser))}将获得本局胜利，棋谱会自动保存。`, run: () => {
      try {
        if (session.mode === 'online') linkRef.current!.send({ type: 'resign', id: session.id, ply: session.moves.length, before: live.fen });
        commit({ ...session, outcome: { winner: opposite(loser), reason: '认输' }, updatedAt: Date.now() }); clearRequest(); setConfirm(null);
      } catch (e) { notify(getError(e)); }
    } });
  }
  async function copy(value: string) { try { await navigator.clipboard.writeText(value); notify('已复制，发送给好友即可'); } catch { notify('复制失败，请长按连接码手动复制'); } }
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
      if (session.mode === 'online' && linkState === 'connected') throw new Error('请先结束当前联机对局，再导入棋谱');
      linkRef.current?.close(); commit(s); setOrientation('w'); setPage('play'); notify('棋谱已导入，当前为双人同屏模式');
    } catch (e) { notify(`导入失败：${getError(e)}`); }
    finally { if (importInput.current) importInput.current.value = ''; }
  }
  function openHistory(s: Session) {
    if (session.mode === 'online' && linkState === 'connected') { notify('请先结束当前联机对局，再打开其他棋谱'); return; }
    linkRef.current?.close(); commit(s); setOrientation(s.mode === 'local' ? 'w' : s.player); setReplay(s.moves.length); setPage('play');
  }
  const status = replay !== null ? `回放 · 第 ${Math.ceil(replay / 2)} 回合` : live.outcome ? outcomeText(session.kind, live.outcome)
    : session.mode === 'online' && linkState !== 'connected' ? LINK_NAMES[linkState]
    : hintBusy ? '正在寻找好棋…' : engineError ? 'AI 暂时未就绪' : engine ? engine.phase === 'loading' ? '正在准备 AI 引擎…' : 'AI 正在思考…'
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

  return <div className="app-shell">
    <header className="app-header">
      <button className="brand" onClick={() => setPage('play')} aria-label="弈间首页"><span className="brand-symbol">弈</span><span className="brand-type">弈间<small>YIJIAN · CHESS ROOM</small></span></button>
      <nav className="top-nav" aria-label="主导航"><button className={page === 'play' ? 'active' : ''} onClick={() => setPage('play')}><Swords size={17} />对弈</button><button className={page === 'history' ? 'active' : ''} onClick={() => setPage('history')}><BookOpen size={17} />我的棋谱</button></nav>
      <div className="header-actions"><span className="local-note"><ShieldCheck size={15} />无需登录 · 棋谱留在本机</span><button className="icon-button theme-button" aria-label={settings.dark ? '切换浅色模式' : '切换深色模式'} onClick={() => setSettings(s => ({ ...s, dark: !s.dark }))}>{settings.dark ? <Sun size={19} /> : <Moon size={19} />}</button><button className="icon-button" aria-label="打开设置" onClick={() => setDialog('settings')}><Settings2 size={20} /></button></div>
    </header>
    <main className="main-content">
      {page === 'play' ? <>
        <div className="page-heading"><div><div className="eyebrow">一方棋盘，两种天地</div><h1>落子，见招。</h1><p>和 AI 切磋，也和朋友下一盘。</p></div><div className="heading-actions"><button className="text-button" onClick={() => setDialog('rules')}><CircleHelp size={17} />玩法说明</button><button className="primary-button" onClick={() => openSetup()}><Plus size={18} />新建对局</button></div></div>
        <div className="game-toolbar"><div className="kind-tabs" role="group" aria-label="选择棋种">{(['xiangqi', 'chess'] as Kind[]).map(kind => <button key={kind} className={session.kind === kind ? 'active' : ''} onClick={() => { if (kind !== session.kind) openSetup(kind); }}>{kind === 'xiangqi' ? <span className="tab-glyph">象</span> : <span className="tab-chess"><ChessPiece type="n" side={session.kind === kind ? 'w' : 'b'} /></span>}{KIND_NAMES[kind]}</button>)}</div><div className="toolbar-right"><button className="mode-pill" onClick={() => openSetup()}>{session.mode === 'ai' ? <Sparkles size={15} /> : session.mode === 'local' ? <Users size={15} /> : <Link2 size={15} />}{MODE_NAMES[session.mode]}<ChevronDown size={14} /></button><button className="icon-button landscape-tools" aria-label="打开棋桌菜单" onClick={() => setDialog('settings')}><MoreHorizontal size={19} /></button></div></div>
        <div className="play-layout">
          <section className="table-section" aria-label="对弈棋桌">
            <div className="chess-table">
              {playerRow(opposite(displayOrientation), true)}
              <Board kind={session.kind} view={view} orientation={displayOrientation} selected={selected} onSquare={selectSquare} onDrag={(from, to) => chooseMove(from, to)} hints={settings.hints} disabled={busy} faceToFace={settings.face && session.mode === 'local'} hint={hint} />
              {playerRow(displayOrientation, false)}
            </div>
            <div className="table-bottom"><span><Monitor size={14} />{session.mode === 'local' ? '同屏轮流落子' : session.mode === 'online' ? '点对点加密连接' : 'AI 在本机计算'}</span><button onClick={() => { setOrientation(opposite(orientation)); setSelected(null); }}><ArrowLeftRight size={15} />翻转棋盘</button></div>
          </section>
          <aside className="game-sidebar">
            <section className="status-card"><div className="card-label">当前对局<span className="quiet-tag">{session.kind === 'xiangqi' ? '红先黑后' : '白先黑后'}</span></div><div className={`status-title ${live.outcome ? 'finished-title' : ''}`}>{engine || hintBusy ? <LoaderCircle size={21} className="spin" /> : session.mode === 'online' && linkState !== 'connected' ? <WifiOff size={21} /> : live.outcome ? <Flag size={21} /> : <span className="status-token" />}{status}</div><p>{replay !== null ? '正在查看棋谱，返回当前对局后可继续。' : live.outcome ? `${live.outcome.reason} · 棋谱已在本机自动保存` : live.inCheck ? `${sideName(session.kind, live.turn)}被将军，请先解除将军。` : engine?.depth ? `正在搜索第 ${engine.depth} 层，请稍候` : session.mode === 'online' ? linkState === 'connected' ? '好友对弈中，每一步都会由双方校验。' : '交换邀请与应答连接码，和好友一起开局。' : '点击棋子，再点击落点；也可以拖动走棋。'}</p>
              {engineError && <div className="inline-error">{engineError}<button onClick={() => { setEngineError(''); setRetry(n => n + 1); }}>重试 AI</button></div>}
              {session.mode === 'online' && linkState !== 'connected' && <button className="primary-button full" onClick={() => setDialog('online')}><Link2 size={17} />{linkState === 'idle' ? '连接好友' : '重新连接'}</button>}
              {request?.direction === 'out' && <div className="request-note"><LoaderCircle size={16} className="spin" />等待好友回应{ACTION_NAMES[request.action]}…</div>}
              {live.outcome && <button className="primary-button full" onClick={() => session.mode === 'online' ? ask('restart') : openSetup()}><RotateCcw size={16} />再来一局</button>}
              <div className="game-metrics"><div><span>回合</span><strong>{Math.floor(session.moves.length / 2) + 1}<small> / 无时限</small></strong></div><div><span>对战模式</span><strong>{session.mode === 'ai' ? LEVEL_NAMES[session.level - 1] + ' AI' : session.mode === 'online' ? '好友直连' : '双人同屏'}</strong></div></div>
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
      <label className="field-label">选择对手</label><div className="mode-options">{(['ai', 'local', 'online'] as Mode[]).map(mode => <button key={mode} className={setupMode === mode ? 'selected-option' : ''} onClick={() => setSetupMode(mode)}>{mode === 'ai' ? <Sparkles size={20} /> : mode === 'local' ? <Users size={20} /> : <Link2 size={20} />}<strong>{MODE_NAMES[mode]}</strong><small>{mode === 'ai' ? '随时切磋' : mode === 'local' ? '共用一台设备' : '连接码直连'}</small></button>)}</div>
      {setupMode === 'ai' && <><label className="field-label">AI 难度<span>{setupKind === 'xiangqi' ? 'Pikafish' : 'Stockfish'} 引擎</span></label><div className="level-options">{LEVEL_NAMES.map((name, i) => <button key={name} className={setupLevel === i + 1 ? 'selected-option' : ''} onClick={() => setSetupLevel((i + 1) as Level)}><span className="level-bars">{Array.from({ length: 5 }, (_, j) => <i className={j <= i ? 'filled' : ''} key={j} />)}</span>{name}</button>)}</div><p className="field-help">{['先熟悉走法，慢慢找到棋感。', '轻松切磋，允许你从容布局。', '认真思考，适合日常练习。', '更深入的计算，考验你的应对。', '开放最高强度，每步最多思考约 3 秒。'][setupLevel - 1]}</p></>}
      {setupMode !== 'local' && <><label className="field-label">你的执子</label><div className="side-options">{(['w', 'b', 'random'] as const).map(side => <button key={side} className={setupSide === side ? 'selected-option' : ''} onClick={() => setSetupSide(side)}>{side === 'random' ? <ArrowLeftRight size={17} /> : <span className={`side-dot ${side === 'w' && setupKind === 'xiangqi' ? 'red-side' : side === 'w' ? 'white-side' : 'black-side'}`} />}{side === 'random' ? '随机' : sideName(setupKind, side) + (side === 'w' ? '先手' : '后手')}</button>)}</div></>}
      {setupMode === 'online' && <p className="info-box"><Link2 size={17} />创建后把邀请连接码发给好友，再粘贴好友的应答码。无需注册或游戏服务器。</p>}
      <div className="modal-actions"><button className="secondary-button" onClick={() => setDialog(null)}>取消</button><button className="primary-button" onClick={beginSession}>{setupMode === 'online' ? <Link2 size={17} /> : <Play size={17} />}{setupMode === 'online' ? '准备联机' : '开始对弈'}</button></div>
    </Modal>}

    {dialog === 'settings' && <Modal title="让棋桌更合心意" eyebrow="偏好设置" onClose={() => setDialog(null)}>
      <Toggle label="合法落点提示" detail="选中棋子后，显示可以到达的位置" checked={settings.hints} onChange={v => setSettings(s => ({ ...s, hints: v }))} />
      <Toggle label="走棋音效" detail="落子时播放轻柔提示音" checked={settings.sound} onChange={v => setSettings(s => ({ ...s, sound: v }))} />
      <Toggle label="界面动效" detail="棋子选中、按钮和卡片的过渡效果" checked={settings.animation} onChange={v => setSettings(s => ({ ...s, animation: v }))} />
      <Toggle label="深色模式" detail="适合夜间使用的深色棋室" checked={settings.dark} onChange={v => setSettings(s => ({ ...s, dark: v }))} />
      <div className="offline-prep"><strong>离线对弈</strong><p>一次准备两种 AI 及页面资源。校验和引擎自检完成后，可断网重新打开本站下棋。</p><button className="secondary-button full" disabled={offlineState === 'loading' || engine !== null || hintBusy} onClick={async () => {
        setOfflineState('loading'); setOfflineNote('正在准备离线资源…');
        try { await prepareOffline(setOfflineNote); setOfflineState('ready'); setOfflineNote('离线就绪：两种 AI 已校验并通过自检。浏览器清理缓存后需要重新准备。'); }
        catch (e) { setOfflineState('error'); setOfflineNote(getError(e)); }
      }}>{offlineState === 'loading' ? <LoaderCircle size={16} className="spin" /> : offlineState === 'ready' ? <Check size={16} /> : <Download size={16} />}{offlineState === 'loading' ? '正在准备' : offlineState === 'ready' ? '重新检查离线资源' : '准备离线对弈'}</button>{offlineNote && <p role="status" className={offlineState === 'error' ? 'inline-error' : 'field-help'}>{offlineNote}</p>}</div>
      <div className="setting-section-label">双人同屏</div><Toggle label="轮流翻转棋盘" detail="每次落子后，让当前走棋方位于下方" checked={settings.autoFlip} onChange={v => setSettings(s => ({ ...s, autoFlip: v }))} />
      <Toggle label="面对面摆放" detail="将上方玩家的棋子旋转，方便对坐下棋" checked={settings.face} onChange={v => setSettings(s => ({ ...s, face: v }))} />
      <div className="settings-links"><button onClick={() => { setDialog(null); setPage('history'); }}><BookOpen size={16} />我的棋谱</button><button onClick={() => setDialog('rules')}><CircleHelp size={16} />玩法说明</button><button onClick={() => { setDialog(null); importInput.current?.click(); }}><Upload size={16} />导入棋谱</button><button onClick={() => download('json')}><Download size={16} />导出当前棋谱</button>{session.kind === 'chess' && <button onClick={() => download('pgn')}><BookOpen size={16} />导出 PGN</button>}</div>
      <p className="field-help">设置与棋谱保存在此浏览器。清除浏览器数据会移除这些记录，请及时导出重要棋谱。</p>
    </Modal>}

    {dialog === 'online' && <Modal title="和好友连一盘" eyebrow="好友直连" onClose={() => setDialog(null)} wide>
      <div className="online-status"><span className={linkState === 'connected' ? 'connected-dot' : 'offline-dot'} />{LINK_NAMES[linkState]}<span>无需账号 · 走棋直接传给好友</span></div>
      <div className="connection-tabs"><button className={onlineTab === 'host' ? 'active' : ''} onClick={() => { setOnlineTab('host'); setCodeInput(''); setLinkError(''); }}>我来邀请</button><button className={onlineTab === 'guest' ? 'active' : ''} onClick={() => { setOnlineTab('guest'); setCodeInput(''); setLinkError(''); }}>加入好友</button></div>
      {onlineTab === 'host' ? <>
        <div className="connection-step"><span className="step-number">1</span><div><h3>生成邀请，发送给好友</h3><p>连接码较长，请完整复制。双方保持本页面打开。</p></div></div>
        {session.mode !== 'online' ? <button className="primary-button full" onClick={() => openSetup(session.kind, 'online')}>先创建联机对局</button> : <button className="secondary-button full" disabled={linkBusy || linkState === 'connected'} onClick={createInvite}>{linkBusy ? <LoaderCircle size={16} className="spin" /> : <Link2 size={16} />}{invite ? '重新生成邀请连接码' : '生成邀请连接码'}</button>}
        {invite && <div className="code-output"><textarea aria-label="邀请连接码" readOnly value={invite} rows={3} /><button className="secondary-button" onClick={() => copy(invite)}><Copy size={15} />复制邀请连接码</button></div>}
        <div className="connection-step"><span className="step-number">2</span><div><h3>粘贴好友发回的应答码</h3><p>好友选择“加入好友”，粘贴邀请后会生成应答码。</p></div></div>
        <textarea className="code-input" aria-label="好友的应答码" placeholder="在这里粘贴好友发回的 YJ1. 应答码" rows={3} value={codeInput} onChange={e => setCodeInput(e.target.value)} maxLength={128_000} />
        <button className="primary-button full" onClick={finishConnect} disabled={!invite || !codeInput.trim() || linkBusy || linkState === 'connected'}><Wifi size={17} />完成连接</button>
      </> : <>
        <div className="connection-step"><span className="step-number">1</span><div><h3>粘贴好友的邀请连接码</h3><p>棋种和执子将使用邀请方的对局设置。</p></div></div>
        <textarea className="code-input" aria-label="好友的邀请连接码" placeholder="在这里粘贴好友发来的 YJ1. 邀请连接码" rows={3} value={codeInput} onChange={e => setCodeInput(e.target.value)} maxLength={128_000} />
        <button className="primary-button full" onClick={acceptInvite} disabled={!codeInput.trim() || linkBusy || linkState === 'connected'}>{linkBusy ? <LoaderCircle size={17} className="spin" /> : <Link2 size={17} />}生成应答连接码</button>
        {answer && <><div className="connection-step"><span className="step-number">2</span><div><h3>把应答码发回，等待好友连接</h3><p>好友粘贴应答码后，双方会自动进入棋桌。</p></div></div><div className="code-output"><textarea aria-label="应答连接码" readOnly value={answer} rows={3} /><button className="secondary-button" onClick={() => copy(answer)}><Copy size={15} />复制应答连接码</button></div></>}
      </>}
      {linkError && <p className="inline-error">{linkError}</p>}
      {(linkState === 'failed' || linkState === 'disconnected') && <p className="inline-error">请双方重新交换连接码。移动网络或公司网络可能限制直连，可换用 Wi-Fi，或在高级连接选项中配置中继。</p>}
      <details className="network-options" open={advanced} onToggle={e => setAdvanced(e.currentTarget.open)}><summary>高级连接选项</summary><p>默认使用 Cloudflare STUN 协助直连。可填入自备的 STUN / TURN 配置；中继凭据仅在当前页面使用，不会保存。不要填写 Cloudflare API Token。</p><textarea aria-label="自定义 ICE 服务器" placeholder={'[{"urls":"stun:stun.cloudflare.com:3478"}]'} rows={3} value={iceText} onChange={e => setIceText(e.target.value)} /><p>直连不需要摄像头和麦克风权限。网络切换或刷新后，需要重新交换连接码；重新连接同一对局时双方棋谱必须一致。</p></details>
    </Modal>}

    {dialog === 'rules' && <Modal title="落子之前，了解这些" eyebrow="玩法说明" onClose={() => setDialog(null)}>
      <div className="prose"><h3>中国象棋</h3><p>红先黑后。支持蹩马腿、塞象眼、炮架、九宫、过河兵和将帅不得照面等走法限制。将死、困毙均判负。</p><p>休闲规则：三次重复局面判和；若一方在重复过程中始终将军，则长将方判负。连续 60 回合无吃子判和。长捉等复杂棋例暂不按赛事规则自动裁定，可双方求和。</p><h3>国际象棋</h3><p>白先黑后。支持王车易位、吃过路兵及升后、车、象、马。将死判胜，逼和与子力不足判和。</p><p>休闲规则：三次重复和五十回合无吃子、无兵移动时自动判和。赛事中涉及申请和棋的流程，本版本采用自动结束。</p><h3>怎么操作</h3><p>点击棋子再点击目标，或直接拖动。选中棋子后显示合法落点；键盘方向键移动焦点，回车选择。国际象棋兵到达底线时会弹出升变选项。</p><h3>好友直连</h3><p>邀请方发邀请码，加入方返回应答码，邀请方粘贴应答码后连接。双方独立校验走法；悔棋、求和和重开需要对方同意。部分网络需要自备 TURN 中继。</p></div>
    </Modal>}
    {dialog === 'about' && <Modal title="弈间，安静下一盘" eyebrow="关于与开源" onClose={() => setDialog(null)}><div className="prose"><p>只做中国象棋与国际象棋。没有账号，棋谱保存在你的设备；AI 在浏览器中计算，完成资源加载和缓存后可离线对战。</p><p>本项目以 GPL-3.0 发布。中国象棋规则模块源自 chess-train，国际象棋规则使用 chess.js，AI 分别采用 Pikafish 和 Stockfish.js。棋盘与国际象棋棋子由本项目绘制。</p><p>Pikafish 神经网络权重适用其独立许可，当前版本仅用于免费非商业场景。</p><div className="license-links"><a href="https://github.com/wxz52155/xq" target="_blank" rel="noreferrer">项目完整源码</a><a href="/licenses/THIRD-PARTY.txt" target="_blank" rel="noreferrer">第三方与构建来源</a><a href="/licenses/GPL-3.0.txt" target="_blank" rel="noreferrer">GPL-3.0</a><a href="/licenses/NNUE-License.txt" target="_blank" rel="noreferrer">Pikafish 权重许可</a></div></div></Modal>}
    {promotion && <Modal title="选择升变棋子" eyebrow="兵已到达底线" onClose={() => setPromotion(null)}><p className="field-help">你可以将兵升变为后、车、象或马。</p><div className="promotion-options">{(['q', 'r', 'b', 'n'] as const).map(type => <button key={type} onClick={() => chooseMove(promotion.from, promotion.to, type)}><ChessPiece type={type} side={live.turn} /><strong>{{ q: '后', r: '车', b: '象', n: '马' }[type]}</strong></button>)}</div></Modal>}
    {confirm && <Modal title={confirm.title} onClose={() => setConfirm(null)}><p className="confirm-text">{confirm.text}</p><div className="modal-actions"><button className="secondary-button" onClick={() => setConfirm(null)}>取消</button><button className="primary-button" onClick={confirm.run}>确认</button></div></Modal>}
    {request?.direction === 'in' && <Modal title={`好友请求${ACTION_NAMES[request.action]}`} eyebrow="对局协商" onClose={() => reply(false)}><p className="confirm-text">{request.action === 'undo' ? '同意后将撤回最近一步，双方棋盘同步恢复。' : request.action === 'draw' ? '同意后，本局将以和棋结束。' : '同意后将以相同执子重新开局。当前棋谱会保留在“我的棋谱”中。'}</p><div className="modal-actions"><button className="secondary-button" onClick={() => reply(false)}>继续当前对局</button><button className="primary-button" onClick={() => reply(true)}>同意{ACTION_NAMES[request.action]}</button></div></Modal>}
    {toast && <div className="toast" role="status"><Check size={17} /><span>{toast}</span><button aria-label="关闭提示" onClick={() => setToast('')}><X size={15} /></button></div>}
  </div>;
}
