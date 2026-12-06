import { describe, expect, it } from 'vitest';
import { invitationUrl, parseMessage, roomCodeFromInput } from './room-protocol';

describe('房间邀请与消息边界', () => {
  it('支持六位码和完整邀请链接，保留数字原样', () => {
    expect(roomCodeFromInput(' 123456 ')).toBe('123456');
    expect(roomCodeFromInput('https://xq.nanpo.cc/?room=123456')).toBe('123456');
    expect(invitationUrl('123456', 'https://xq.nanpo.cc')).toBe('https://xq.nanpo.cc/?room=123456');
    for (const input of ['12345', '1234567', 'YJ1.xxx', 'abcdef', 'https://example.com/?room=abc']) expect(() => roomCodeFromInput(input)).toThrow();
  });
  it('拒绝越界、未知指令和无效语音信令', () => {
    expect(() => parseMessage(JSON.stringify({ type: 'move', ply: -1 }))).toThrow();
    expect(() => parseMessage(JSON.stringify({ type: 'hello', session: {} }))).toThrow();
    expect(() => parseMessage(JSON.stringify({ type: 'signal', signal: { description: { type: 'offer', sdp: 'x'.repeat(24000) } } }))).toThrow();
    expect(parseMessage(JSON.stringify({ type: 'microphone', enabled: false }))).toEqual({ type: 'microphone', enabled: false });
  });
});
