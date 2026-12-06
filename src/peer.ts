import { parseSnapshot, roomCodeFromInput, type RoomEvent, type RoomSnapshot, type WireMessage } from './room-protocol';
import { RoomVoice, INITIAL_VOICE, type VoiceStatus } from './voice';
export type { Action, WireMessage } from './room-protocol';
export { parseMessage } from './room-protocol';
export type LinkState = 'idle' | 'connecting' | 'waiting' | 'connected' | 'disconnected' | 'failed';
interface Credentials { code: string; token: string }
export class RoomLink {
  private ws: WebSocket | null = null;
  private credentials: Credentials | null = null;
  private voice: RoomVoice | null = null;
  private peerOnline = false;
  private closed = false;
  private beat?: ReturnType<typeof setInterval>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private attempts = 0;
  private lastSeen = 0;
  private signalQueue: Promise<void> = Promise.resolve();
  onState: (state: LinkState) => void = () => {};
  onSnapshot: (snapshot: RoomSnapshot) => void = () => {};
  onVoice: (status: VoiceStatus) => void = () => {};
  onError: (message: string) => void = () => {};
  private saveCredentials(credentials: Credentials) {
    this.credentials = credentials;
    try { localStorage.setItem('yijian-room-' + credentials.code, JSON.stringify(credentials)); localStorage.setItem('yijian-last-room', credentials.code); } catch { /* connection still works in private mode */ }
  }
  private async request(path: string, body: unknown): Promise<Credentials> {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    let value;
    try { value = await response.json(); } catch { throw new Error('房间服务暂未就绪，请刷新页面后重试'); }
    if (!response.ok) throw new Error(value.error || '加入房间失败，请重试');
    if (!/^\d{6}$/.test(value.code) || !/^[a-f0-9]{64}$/.test(value.token)) throw new Error('房间服务返回了无效信息');
    return value;
  }
  async create(session: import('./game').Session) {
    const value = await this.request('/api/rooms', session);
    if (this.closed) throw new Error('已取消进入房间');
    this.saveCredentials(value); this.connect(); return value.code;
  }
  async join(raw: string) {
    const code = roomCodeFromInput(raw); let token = '';
    try { token = JSON.parse(localStorage.getItem('yijian-room-' + code) || '{}').token || ''; } catch { /* no saved seat */ }
    const value = await this.request(`/api/rooms/${code}/join`, { token });
    if (this.closed) throw new Error('已取消进入房间');
    this.saveCredentials(value); this.connect(); return value.code;
  }
  private connect() {
    if (this.closed || !this.credentials) return;
    this.onState('connecting'); const { code, token } = this.credentials;
    const url = new URL(`/api/rooms/${code}/socket`, location.origin); url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url, ['yijian-room-v1', 'token.' + token]); this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempts = 0; this.lastSeen = Date.now();
      this.beat = setInterval(() => { if (Date.now() - this.lastSeen > 35_000) ws.close(); else if (ws.readyState === WebSocket.OPEN) ws.send('ping'); }, 12_000);
    };
    ws.onmessage = event => {
      if (this.closed || this.ws !== ws) return;
      this.lastSeen = Date.now(); if (event.data === 'pong') return;
      try {
        const value = JSON.parse(event.data) as RoomEvent;
        if (value.type === 'error') { this.onError(value.message); return; }
        if (value.type === 'signal') { this.signalQueue = this.signalQueue.then(() => this.voice?.receive(value.signal)).catch(() => this.onError('语音连接失败，可点击重连语音')); return; }
        if (value.type !== 'sync') return;
        const snapshot = parseSnapshot(value);
        if (!this.voice) {
          this.voice = new RoomVoice(snapshot.role, signal => { if (this.ws?.readyState === WebSocket.OPEN) this.send({ type: 'signal', signal }); });
          this.voice.onStatus = status => this.onVoice(status);
          this.voice.onMicrophone = enabled => { if (this.ws?.readyState === WebSocket.OPEN) this.send({ type: 'microphone', enabled }); };
        }
        this.onSnapshot(snapshot); this.onState(snapshot.peerOnline ? 'connected' : 'waiting');
        if (snapshot.peerOnline && !this.peerOnline) void this.voice.start();
        if (!snapshot.peerOnline && this.peerOnline) this.voice.close();
        this.peerOnline = snapshot.peerOnline;
      } catch (error) { this.onError(error instanceof Error ? error.message : '房间消息读取失败'); }
    };
    ws.onclose = event => {
      if (this.ws !== ws) return;
      clearInterval(this.beat); this.voice?.close(); this.peerOnline = false;
      if (this.closed) return;
      if ([4001, 4004, 4008].includes(event.code)) { this.onState('failed'); this.onError(event.reason || '房间连接已结束'); return; }
      this.onState('disconnected');
      if (++this.attempts <= 8) this.reconnectTimer = setTimeout(() => this.connect(), Math.min(1000 * 2 ** (this.attempts - 1), 10_000));
      else { this.onState('failed'); this.onError('网络未恢复，请点击重新加入房间'); }
    };
    ws.onerror = () => { /* onclose performs reconnect */ };
  }
  send(message: WireMessage) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('房间连接已断开，正在尝试重连');
    this.ws.send(JSON.stringify(message));
  }
  async enableMicrophone() { if (this.peerOnline) await this.voice?.enableMicrophone(); }
  disableMicrophone() { this.voice?.disableMicrophone(); }
  playRemote() { return this.voice?.playRemote(); }
  retryVoice() { this.voice?.retry(); }
  close() {
    this.closed = true; clearInterval(this.beat); clearTimeout(this.reconnectTimer);
    this.voice?.close(); this.voice = null; this.ws?.close(1000, '离开房间'); this.ws = null; this.peerOnline = false;
    this.onVoice({ ...INITIAL_VOICE }); this.onState('idle');
  }
  get roomId() { return this.credentials?.code || ''; }
  get connected() { return this.ws?.readyState === WebSocket.OPEN && this.peerOnline; }
}
