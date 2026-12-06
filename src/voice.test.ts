import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomVoice, type VoiceStatus } from './voice';
const replaceTrack = vi.fn(async () => {});
class FakePeer {
  addTransceiver() {} getTransceivers() { return [{ sender: { replaceTrack } }]; } close() {}
}
let getUserMedia: ReturnType<typeof vi.fn>;
let voice: RoomVoice;
let status: VoiceStatus;
beforeEach(() => {
  vi.useFakeTimers(); replaceTrack.mockClear(); getUserMedia = vi.fn();
  vi.stubGlobal('window', { RTCPeerConnection: FakePeer }); vi.stubGlobal('RTCPeerConnection', FakePeer);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  voice = new RoomVoice('guest', () => {}); voice.onStatus = value => { status = value; };
});
afterEach(() => { voice.close(); vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('手动麦克风与资源释放', () => {
  it('连接房间不会申请麦克风，只有点击后的调用才申请，拒绝后可重试', async () => {
    await voice.start(); expect(getUserMedia).not.toHaveBeenCalled();
    getUserMedia.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    await voice.enableMicrophone(); expect(getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    expect(status.microphone).toBe('off'); expect(status.error).toContain('未获授权');
  });
  it('离开期间迟到的授权也会立即停止音轨', async () => {
    const track = { stop: vi.fn(), onended: null };
    let resolve!: (stream: unknown) => void; getUserMedia.mockReturnValue(new Promise(r => { resolve = r; }));
    await voice.start(); const pending = voice.enableMicrophone(); voice.close();
    resolve({ getTracks: () => [track], getAudioTracks: () => [track] }); await pending;
    expect(track.stop).toHaveBeenCalledOnce(); expect(status.microphone).toBe('off');
  });
  it('开启后可关闭，关闭会停止实际收音而非仅隐藏按钮', async () => {
    const track = { stop: vi.fn(), onended: null };
    getUserMedia.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] });
    await voice.start(); await voice.enableMicrophone(); expect(status.microphone).toBe('on');
    voice.disableMicrophone(); expect(track.stop).toHaveBeenCalled(); expect(replaceTrack).toHaveBeenLastCalledWith(null); expect(status.microphone).toBe('off');
  });
});
