import { validateSession, type Session } from './game';

export type LinkState = 'idle' | 'gathering' | 'waiting' | 'connecting' | 'connected' | 'disconnected' | 'failed';
export interface ConnectionCode { v: 1; type: 'offer' | 'answer'; room: string; sdp: string }
export const DEFAULT_ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const LIMIT = 128_000;

export async function encodeCode(value: ConnectionCode): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const compressed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let binary = ''; compressed.forEach(b => { binary += String.fromCharCode(b); });
  return 'YJ1.' + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export async function decodeCode(raw: string): Promise<ConnectionCode> {
  const code = raw.trim().replace(/\s/g, '');
  if (!code.startsWith('YJ1.') || code.length > LIMIT) throw new Error('连接码格式不正确，请完整复制弈间连接码');
  try {
    const binary = atob(code.slice(4).replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks: Uint8Array[] = []; let length = 0;
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.length;
      if (length > LIMIT) { await reader.cancel(); throw new Error('连接码过大'); }
      chunks.push(value);
    }
    const joined = new Uint8Array(length); let offset = 0;
    chunks.forEach(c => { joined.set(c, offset); offset += c.length; });
    const v = JSON.parse(new TextDecoder().decode(joined));
    if (v.v !== 1 || !['offer', 'answer'].includes(v.type) || typeof v.room !== 'string' || v.room.length > 100
      || typeof v.sdp !== 'string' || v.sdp.length > 60_000 || !v.sdp.startsWith('v=0') || !v.sdp.includes('m=application')
      || /^m=(audio|video)/m.test(v.sdp)) throw new Error();
    return { v: 1, room: v.room, type: v.type, sdp: v.sdp };
  } catch { throw new Error('连接码损坏或版本不兼容，请重新复制'); }
}

export type Action = 'undo' | 'draw' | 'restart';
export type WireMessage =
  | { type: 'hello'; session: Session }
  | { type: 'move'; id: string; ply: number; before: string; uci: string; after: string }
  | { type: 'resign'; id: string; ply: number; before: string }
  | { type: 'request'; id: string; token: string; action: Action; ply: number; before: string }
  | { type: 'reply'; id: string; token: string; accepted: boolean; ply: number; before: string }
  | { type: 'ping' }
  | { type: 'pong' };

export function parseMessage(data: unknown): WireMessage {
  if (typeof data !== 'string' || data.length > 80_000) throw new Error('无效的对局消息');
  const m = JSON.parse(data);
  if (!m || typeof m !== 'object') throw new Error('无效的对局消息');
  if (m.type === 'ping' || m.type === 'pong') return { type: m.type };
  if (m.type === 'hello') return { type: 'hello', session: validateSession(m.session) };
  if (!['move', 'resign', 'request', 'reply'].includes(m.type) || typeof m.id !== 'string' || m.id.length > 100
    || !Number.isInteger(m.ply) || m.ply < 0 || m.ply > 2000 || typeof m.before !== 'string' || m.before.length > 200) throw new Error('无效的对局消息');
  if (m.type === 'move' && (typeof m.uci !== 'string' || m.uci.length > 5 || typeof m.after !== 'string' || m.after.length > 200)) throw new Error('无效的走棋消息');
  if (['request', 'reply'].includes(m.type) && (typeof m.token !== 'string' || m.token.length > 100)) throw new Error('无效的协商消息');
  if (m.type === 'request' && !['undo', 'draw', 'restart'].includes(m.action)) throw new Error('无效的协商类型');
  if (m.type === 'reply' && typeof m.accepted !== 'boolean') throw new Error('无效的协商回复');
  return m as WireMessage;
}

export class PeerLink {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private room = '';
  private beat?: ReturnType<typeof setInterval>;
  private lastSeen = 0;
  private connectingTimer?: ReturnType<typeof setTimeout>;
  private closed = false;
  onState: (state: LinkState) => void = () => {};
  onMessage: (message: WireMessage) => void = () => {};
  onOpen: () => void = () => {};
  onError: (message: string) => void = () => {};
  constructor(private iceServers: RTCIceServer[] = DEFAULT_ICE) {}
  private connection() {
    if (!('RTCPeerConnection' in window)) throw new Error('当前浏览器不支持直连，请使用新版 Safari、Chrome、Edge 或 Firefox');
    this.closed = false;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers }); this.pc = pc;
    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const state = pc.connectionState;
      if (state === 'connected') { clearTimeout(this.connectingTimer); this.onState('connected'); }
      else if (state === 'disconnected' || state === 'failed' || state === 'connecting') {
        this.onState(state);
        if (state === 'connecting') {
          clearTimeout(this.connectingTimer);
          this.connectingTimer = setTimeout(() => { if (!this.connected && !this.closed) { this.onState('failed'); this.onError('直连超时，请换网络或配置 TURN 中继后重新交换连接码'); } }, 35_000);
        }
      }
    };
    pc.ondatachannel = event => this.attach(event.channel);
    return pc;
  }
  private attach(channel: RTCDataChannel) {
    this.channel = channel;
    channel.onopen = () => {
      if (this.closed) return;
      this.lastSeen = Date.now(); this.onState('connected'); this.onOpen();
      this.beat = setInterval(() => {
        if (Date.now() - this.lastSeen > 20_000) this.onState('disconnected');
        try { this.send({ type: 'ping' }); } catch { this.onState('disconnected'); }
      }, 5000);
    };
    channel.onclose = () => { clearInterval(this.beat); if (!this.closed) this.onState('disconnected'); };
    channel.onerror = () => { if (!this.closed) this.onError('连接中断，请重新交换连接码'); };
    channel.onmessage = event => {
      this.lastSeen = Date.now();
      try {
        const message = parseMessage(event.data);
        if (message.type === 'ping') { this.send({ type: 'pong' }); this.onState('connected'); }
        else if (message.type === 'pong') this.onState('connected');
        else this.onMessage(message);
      } catch (error) { this.onError(error instanceof Error ? error.message : '对局消息读取失败'); }
    };
  }
  private async gather(pc: RTCPeerConnection) {
    if (pc.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve, reject) => {
      const finish = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', listener); resolve(); };
      const listener = () => { if (pc.iceGatheringState === 'complete') finish(); };
      const timer = setTimeout(finish, 10_000);
      pc.addEventListener('icegatheringstatechange', listener);
      if (this.closed) { finish(); reject(new Error('连接已取消')); }
    });
    if (this.closed || pc.signalingState === 'closed') throw new Error('连接已取消');
  }
  async invite(room: string) {
    this.close(); this.room = room;
    const pc = this.connection(); this.attach(pc.createDataChannel('yijian-v1', { ordered: true }));
    this.onState('gathering');
    await pc.setLocalDescription(await pc.createOffer()); await this.gather(pc);
    const code = await encodeCode({ v: 1, type: 'offer', room, sdp: pc.localDescription!.sdp });
    this.onState('waiting'); return code;
  }
  async answer(raw: string) {
    const invite = await decodeCode(raw);
    if (invite.type !== 'offer') throw new Error('这里需要邀请连接码，请让好友复制邀请连接码');
    this.close(); this.room = invite.room;
    const pc = this.connection(); this.onState('gathering');
    await pc.setRemoteDescription({ type: 'offer', sdp: invite.sdp });
    await pc.setLocalDescription(await pc.createAnswer()); await this.gather(pc);
    const code = await encodeCode({ v: 1, type: 'answer', room: invite.room, sdp: pc.localDescription!.sdp });
    this.onState('waiting'); return code;
  }
  async finish(raw: string) {
    const answer = await decodeCode(raw);
    if (answer.type !== 'answer' || answer.room !== this.room || !this.pc || this.pc.signalingState !== 'have-local-offer') throw new Error('应答码与当前邀请不匹配，请确认没有使用旧码');
    this.onState('connecting'); await this.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
  }
  send(message: WireMessage) {
    if (!this.channel || this.channel.readyState !== 'open') throw new Error('好友尚未连接，请先完成连接码交换');
    this.channel.send(JSON.stringify(message));
  }
  close() {
    this.closed = true; clearInterval(this.beat); clearTimeout(this.connectingTimer);
    if (this.channel) { this.channel.onclose = null; this.channel.close(); }
    this.pc?.close(); this.pc = null; this.channel = null; this.onState('idle');
  }
  get roomId() { return this.room; }
  get connected() { return this.channel?.readyState === 'open'; }
}
