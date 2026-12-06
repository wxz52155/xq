import { DurableObject } from 'cloudflare:workers';
import { opposite, validateSession, type Session } from '../src/game';
import { parseMessage, type PendingRequest, type Role, type RoomSnapshot } from '../src/room-protocol';
import { applyCommand } from './room-model';

const DAY = 24 * 60 * 60 * 1000;
interface StoredRoom { code: string; session: Session; hostHash: string; guestHash: string | null; pending: PendingRequest | null; expiresAt: number }
interface Attachment { role: Role; mic: boolean; window: number; count: number }
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const errorText = (e: unknown) => e instanceof Error ? e.message : '房间暂时不可用，请重试';
async function readJson(request: Request): Promise<unknown> {
  if (!request.body) throw new Error('请求内容为空');
  const reader = request.body.getReader(); let length = 0; const chunks: Uint8Array[] = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.length; if (length > 24_000) { await reader.cancel(); throw new Error('请求内容过大'); } chunks.push(value); }
  const bytes = new Uint8Array(length); let offset = 0; for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function hash(token: string) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))); }
async function tokenHash(token: string) { return Array.from(await hash(token), b => b.toString(16).padStart(2, '0')).join(''); }
function equalHash(a: string, b: string) { let diff = a.length ^ b.length; for (let i = 0; i < 64; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return diff === 0; }
const newToken = () => crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return json({ error: '请从棋室页面操作' }, 403);
    if (url.pathname === '/api/health') return json({ ok: true, rooms: true });
    if (!(await env.ROOM_LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' })).success) return json({ error: '操作太频繁，请一分钟后再试' }, 429);
    try {
      if (url.pathname === '/api/rooms' && request.method === 'POST') {
        const session = validateSession(await readJson(request));
        if (session.mode !== 'online' || session.moves.length || session.outcome) return json({ error: '请新建一局好友房间' }, 400);
        for (let attempt = 0; attempt < 8; attempt++) {
          const code = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
          const result = await env.ROOMS.getByName(code).create(code, session);
          if (result) return json(result, 201);
        }
        return json({ error: '房间较忙，请稍后重试' }, 503);
      }
      const match = /^\/api\/rooms\/(\d{6})\/(join|socket)$/.exec(url.pathname);
      if (!match) return json({ error: '房间地址不正确' }, 404);
      const room = env.ROOMS.getByName(match[1]);
      if (match[2] === 'join' && request.method === 'POST') {
        const input = await readJson(request) as { token?: unknown };
        const result = await room.join(typeof input.token === 'string' ? input.token : '');
        return json(result, 'error' in result ? 400 : 200);
      }
      if (match[2] === 'socket' && request.method === 'GET') return room.fetch(request);
      return json({ error: '不支持的请求' }, 405);
    } catch (e) { return json({ error: errorText(e) }, 400); }
  },
} satisfies ExportedHandler<Env>;

export class ChessRoom extends DurableObject<Env> {
  private room: StoredRoom | undefined;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.room = await ctx.storage.get<StoredRoom>('room'); });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  async create(code: string, session: Session) {
    if (this.room && this.room.expiresAt > Date.now()) return null;
    const token = newToken(); const hostHash = await tokenHash(token);
    // Recheck after hashing: a simultaneous reservation may have completed.
    if (this.room && this.room.expiresAt > Date.now()) return null;
    const room: StoredRoom = { code, session, hostHash, guestHash: null, pending: null, expiresAt: Date.now() + DAY };
    await this.ctx.storage.put('room', room); this.room = room;
    await this.ctx.storage.setAlarm(room.expiresAt);
    return { code, token };
  }
  private active() {
    if (!this.room || this.room.expiresAt <= Date.now()) throw new Error('房间不存在或已过期，请让好友重新创建');
    return this.room;
  }
  private async roleFor(token: string): Promise<Role | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const digest = await tokenHash(token); const room = this.active();
    if (equalHash(digest, room.hostHash)) return 'host';
    if (room.guestHash && equalHash(digest, room.guestHash)) return 'guest';
    return null;
  }
  async join(token: string) {
    try { return await this.joinSeat(token); } catch (e) { return { error: errorText(e) }; }
  }
  private async joinSeat(token: string) {
    this.active();
    if (token) {
      const role = await this.roleFor(token);
      if (role) return { code: this.active().code, token };
      throw new Error('此设备的房间凭据已失效，请创建新房间');
    }
    const nextToken = newToken(); const guestHash = await tokenHash(nextToken); const room = this.active();
    if (room.guestHash) throw new Error('房间已有两位棋手，请核对房间码');
    const next = { ...room, guestHash }; await this.ctx.storage.put('room', next); this.room = next;
    return { code: next.code, token: nextToken };
  }
  private sockets(role?: Role) { return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN && (!role || (ws.deserializeAttachment() as Attachment).role === role)); }
  private snapshot(role: Role): RoomSnapshot {
    const room = this.active(); const peers = this.sockets(role === 'host' ? 'guest' : 'host');
    return { type: 'sync', code: room.code, role, session: { ...room.session, player: role === 'host' ? room.session.player : opposite(room.session.player) },
      peerOnline: peers.length > 0, peerMic: peers.some(ws => (ws.deserializeAttachment() as Attachment).mic), pending: room.pending, expiresAt: room.expiresAt };
  }
  private broadcast() {
    for (const ws of this.sockets()) { try { ws.send(JSON.stringify(this.snapshot((ws.deserializeAttachment() as Attachment).role))); } catch { ws.close(1011, '请重新连接'); } }
  }
  async fetch(request: Request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: '需要房间连接' }, 426);
    const protocols = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(s => s.trim()) || [];
    const token = protocols.find(s => s.startsWith('token.'))?.slice(6) || '';
    const role = await this.roleFor(token);
    if (!role || !protocols.includes('yijian-room-v1')) return json({ error: '请重新加入房间' }, 403);
    for (const old of this.sockets(role)) old.close(4001, '你已在另一个页面进入此房间');
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, mic: false, window: Date.now(), count: 0 } satisfies Attachment);
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'yijian-room-v1' } });
  }
  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    try {
      const room = this.active(); const attachment = ws.deserializeAttachment() as Attachment;
      if (Date.now() - attachment.window > 10_000) { attachment.window = Date.now(); attachment.count = 0; }
      if (++attachment.count > 100) { ws.close(4008, '消息太频繁'); return; }
      ws.serializeAttachment(attachment);
      const message = parseMessage(data);
      if (message.type === 'signal') {
        for (const peer of this.sockets(attachment.role === 'host' ? 'guest' : 'host')) peer.send(JSON.stringify(message));
        return;
      }
      if (message.type === 'microphone') { ws.serializeAttachment({ ...attachment, mic: message.enabled }); this.broadcast(); return; }
      if (!this.sockets(attachment.role === 'host' ? 'guest' : 'host').length) throw new Error('好友已离线，请等对方重新进入房间');
      const result = applyCommand(room.session, room.pending, attachment.role, message);
      const next = { ...room, ...result }; await this.ctx.storage.put('room', next); this.room = next;
      this.broadcast();
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', message: errorText(e) }));
      if (this.room && this.room.expiresAt > Date.now()) ws.send(JSON.stringify(this.snapshot((ws.deserializeAttachment() as Attachment).role)));
    }
  }
  async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
    if (code !== 1006) ws.close(code >= 1000 && code !== 1005 ? code : 1000, reason);
    await this.disconnected();
  }
  async webSocketError(ws: WebSocket) { ws.close(1011, '连接中断'); await this.disconnected(); }
  private async disconnected() {
    if (!this.room || this.room.expiresAt <= Date.now()) return;
    const next = { ...this.room, pending: null }; await this.ctx.storage.put('room', next); this.room = next; this.broadcast();
  }
  async alarm() {
    if (this.room && this.room.expiresAt > Date.now()) { await this.ctx.storage.setAlarm(this.room.expiresAt); return; }
    for (const ws of this.sockets()) ws.close(4004, '房间已过期，请重新创建');
    await this.ctx.storage.deleteAll(); this.room = undefined;
  }
}
