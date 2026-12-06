import { validateSession, type Session } from './game';

export type Role = 'host' | 'guest';
export type Action = 'undo' | 'draw' | 'restart';
export interface PendingRequest { token: string; action: Action; by: Role }
export interface RoomSnapshot {
  type: 'sync'; code: string; role: Role; session: Session; peerOnline: boolean; peerMic: boolean;
  pending: PendingRequest | null; expiresAt: number;
}
export type VoiceSignal = { description: { type: 'offer' | 'answer'; sdp: string } } | { candidate: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } } | { restart: true };
export type WireMessage =
  | { type: 'move'; id: string; ply: number; before: string; uci: string; after: string }
  | { type: 'resign'; id: string; ply: number; before: string }
  | { type: 'request'; id: string; token: string; action: Action; ply: number; before: string }
  | { type: 'reply'; id: string; token: string; accepted: boolean; ply: number; before: string }
  | { type: 'signal'; signal: VoiceSignal }
  | { type: 'microphone'; enabled: boolean };
export type RoomEvent = RoomSnapshot | { type: 'signal'; signal: VoiceSignal } | { type: 'error'; message: string };

export function roomCodeFromInput(raw: string): string {
  const value = raw.trim();
  if (/^\d{6}$/.test(value)) return value;
  try { const code = new URL(value).searchParams.get('room'); if (code && /^\d{6}$/.test(code)) return code; } catch { /* plain input */ }
  throw new Error('请输入 6 位数字房间码，或粘贴完整邀请链接');
}
export function invitationUrl(code: string, origin: string): string {
  if (!/^\d{6}$/.test(code)) throw new Error('房间码不正确');
  return new URL(`/?room=${code}`, origin).href;
}
export function parseMessage(data: unknown): WireMessage {
  if (typeof data !== 'string' || data.length > 24_000) throw new Error('无效的房间消息');
  const m = JSON.parse(data);
  if (!m || typeof m !== 'object') throw new Error('无效的房间消息');
  if (m.type === 'microphone' && typeof m.enabled === 'boolean') return { type: 'microphone', enabled: m.enabled };
  if (m.type === 'signal') {
    const s = m.signal;
    if (s?.restart === true) return { type: 'signal', signal: { restart: true } };
    if (s?.description && ['offer', 'answer'].includes(s.description.type) && typeof s.description.sdp === 'string' && s.description.sdp.length < 20_000) {
      return { type: 'signal', signal: { description: { type: s.description.type, sdp: s.description.sdp } } };
    }
    if (s?.candidate && typeof s.candidate.candidate === 'string' && s.candidate.candidate.length < 2000
      && (s.candidate.sdpMid === null || typeof s.candidate.sdpMid === 'string')
      && (s.candidate.sdpMLineIndex === null || Number.isInteger(s.candidate.sdpMLineIndex))) {
      return { type: 'signal', signal: { candidate: s.candidate } };
    }
    throw new Error('语音连接消息无效');
  }
  if (!['move', 'resign', 'request', 'reply'].includes(m.type) || typeof m.id !== 'string' || m.id.length > 100
    || !Number.isInteger(m.ply) || m.ply < 0 || m.ply > 2000 || typeof m.before !== 'string' || m.before.length > 200) throw new Error('无效的对局消息');
  if (m.type === 'move' && (typeof m.uci !== 'string' || m.uci.length > 5 || typeof m.after !== 'string' || m.after.length > 200)) throw new Error('无效的走棋消息');
  if (['request', 'reply'].includes(m.type) && (typeof m.token !== 'string' || m.token.length < 1 || m.token.length > 100)) throw new Error('无效的协商消息');
  if (m.type === 'request' && !['undo', 'draw', 'restart'].includes(m.action)) throw new Error('无效的协商类型');
  if (m.type === 'reply' && typeof m.accepted !== 'boolean') throw new Error('无效的协商回复');
  return m as WireMessage;
}
export function parseSnapshot(value: RoomSnapshot): RoomSnapshot {
  if (value.type !== 'sync' || !/^\d{6}$/.test(value.code) || !['host', 'guest'].includes(value.role)
    || typeof value.peerOnline !== 'boolean' || typeof value.peerMic !== 'boolean' || !Number.isFinite(value.expiresAt)) throw new Error('房间状态无效');
  return { ...value, session: validateSession(value.session) };
}
