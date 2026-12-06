import { describe, expect, it } from 'vitest';
import { encodeCode, decodeCode, parseMessage } from './peer';

describe('直连消息边界', () => {
  it('连接码压缩往返并拒绝损坏数据', async () => {
    const data = { v: 1 as const, type: 'offer' as const, room: 'room', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' };
    expect(await decodeCode(await encodeCode(data))).toEqual(data);
    await expect(decodeCode('123456')).rejects.toThrow();
    await expect(decodeCode(await encodeCode({ ...data, sdp: data.sdp + 'm=audio 9 RTP/AVP 0' }))).rejects.toThrow();
  });
  it('拒绝越界、未知指令和无效快照', () => {
    expect(() => parseMessage(JSON.stringify({ type: 'move', ply: -1 }))).toThrow();
    expect(() => parseMessage(JSON.stringify({ type: 'hello', session: {} }))).toThrow();
    expect(() => parseMessage(JSON.stringify({ type: 'delete-all' }))).toThrow();
  });
});
