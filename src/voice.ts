import type { Role, VoiceSignal } from './room-protocol';

export interface VoiceStatus { microphone: 'off' | 'requesting' | 'on'; connection: 'idle' | 'connecting' | 'connected' | 'failed'; playbackBlocked: boolean; error: string }
export const INITIAL_VOICE: VoiceStatus = { microphone: 'off', connection: 'idle', playbackBlocked: false, error: '' };
const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export class RoomVoice {
  private pc: RTCPeerConnection | null = null;
  private stream: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private candidates: RTCIceCandidateInit[] = [];
  private generation = 0;
  private micRequest = 0;
  private status: VoiceStatus = { ...INITIAL_VOICE };
  private timer?: ReturnType<typeof setTimeout>;
  onStatus: (status: VoiceStatus) => void = () => {};
  onMicrophone: (enabled: boolean) => void = () => {};
  constructor(private role: Role, private send: (signal: VoiceSignal) => void) {}
  private update(patch: Partial<VoiceStatus>) { this.status = { ...this.status, ...patch }; this.onStatus(this.status); }
  async start() {
    if (this.pc) return;
    if (!('RTCPeerConnection' in window)) { this.update({ connection: 'failed', error: '当前浏览器不支持语音，请使用新版浏览器' }); return; }
    const pc = new RTCPeerConnection({ iceServers: ICE }); this.pc = pc;
    pc.addTransceiver('audio', { direction: 'sendrecv' });
    this.update({ connection: 'connecting', error: '' });
    pc.onicecandidate = event => {
      if (this.pc !== pc || !event.candidate) return;
      this.send({ candidate: { candidate: event.candidate.candidate, sdpMid: event.candidate.sdpMid, sdpMLineIndex: event.candidate.sdpMLineIndex } });
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === 'connected') { clearTimeout(this.timer); this.update({ connection: 'connected', error: '' }); }
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') this.update({ connection: 'failed', error: '语音连接中断，可点击重连语音；走棋不受影响' });
    };
    pc.ontrack = event => {
      if (this.pc !== pc) return;
      this.audio ??= new Audio(); this.audio.autoplay = true;
      this.audio.srcObject = event.streams[0] || new MediaStream([event.track]);
      void this.playRemote();
    };
    this.timer = setTimeout(() => { if (this.pc === pc && pc.connectionState !== 'connected') this.update({ connection: 'failed', error: '语音暂未连通，请重试或换个网络；仍可正常下棋' }); }, 25_000);
    if (this.role === 'host') {
      try {
        await pc.setLocalDescription(await pc.createOffer());
        if (this.pc === pc) this.send({ description: { type: 'offer', sdp: pc.localDescription!.sdp } });
      } catch { if (this.pc === pc) this.update({ connection: 'failed', error: '语音连接未成功，请重试' }); }
    }
  }
  async receive(signal: VoiceSignal) {
    if ('restart' in signal) { this.close(); await this.start(); return; }
    await this.start(); const pc = this.pc; if (!pc) return;
    try {
      if ('description' in signal) {
        if ((this.role === 'host' && signal.description.type !== 'answer') || (this.role === 'guest' && signal.description.type !== 'offer')) return;
        await pc.setRemoteDescription(signal.description);
        for (const candidate of this.candidates.splice(0)) await pc.addIceCandidate(candidate);
        if (signal.description.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          if (this.pc === pc) this.send({ description: { type: 'answer', sdp: pc.localDescription!.sdp } });
        }
      } else if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate);
      else this.candidates.push(signal.candidate);
    } catch { if (this.pc === pc) this.update({ connection: 'failed', error: '语音连接未成功，请点击重连语音' }); }
  }
  async enableMicrophone() {
    if (this.stream || this.status.microphone === 'requesting') return;
    if (!navigator.mediaDevices?.getUserMedia) { this.update({ error: '浏览器无法使用麦克风，请通过 HTTPS 在新版浏览器打开' }); return; }
    const generation = this.generation, request = ++this.micRequest;
    this.update({ microphone: 'requesting', error: '' });
    try {
      // This method is called only by the explicit microphone button.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (generation !== this.generation || request !== this.micRequest || !this.pc) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      const sender = this.pc.getTransceivers()[0]?.sender;
      if (!sender) throw new Error('请等待好友进入后再开启麦克风');
      await sender.replaceTrack(stream.getAudioTracks()[0]);
      if (generation !== this.generation || request !== this.micRequest) return;
      stream.getAudioTracks()[0].onended = () => this.disableMicrophone();
      this.update({ microphone: 'on' }); this.onMicrophone(true); await this.playRemote();
    } catch (e) {
      if (generation !== this.generation || request !== this.micRequest) return;
      this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
      const name = e instanceof DOMException ? e.name : '';
      this.update({ microphone: 'off', error: name === 'NotAllowedError' ? '麦克风未获授权，请在浏览器地址栏允许麦克风后重试' : name === 'NotFoundError' ? '没有找到麦克风，请连接设备后重试' : name === 'NotReadableError' ? '麦克风正被其他应用占用，请关闭占用后重试' : '麦克风未能开启，请检查设备后重试' });
    }
  }
  disableMicrophone() {
    this.micRequest++;
    this.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); }); this.stream = null;
    void this.pc?.getTransceivers()[0]?.sender.replaceTrack(null).catch(() => {});
    this.update({ microphone: 'off' }); this.onMicrophone(false);
  }
  async playRemote() {
    if (!this.audio?.srcObject) return;
    try { await this.audio.play(); this.update({ playbackBlocked: false }); }
    catch { this.update({ playbackBlocked: true }); }
  }
  retry() { this.send({ restart: true }); this.close(); void this.start(); }
  close() {
    this.generation++; this.disableMicrophone(); clearTimeout(this.timer);
    this.pc?.close(); this.pc = null; this.candidates = [];
    if (this.audio) { this.audio.pause(); this.audio.srcObject = null; this.audio = null; }
    this.update({ ...INITIAL_VOICE });
  }
}
