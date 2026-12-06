import { Copy, Link2, LoaderCircle, LogOut, Mic, MicOff, Volume2, Wifi } from 'lucide-react';
import type { LinkState } from './peer';
import type { VoiceStatus } from './voice';
export interface RoomControlsProps {
  code: string; inviteUrl: string; state: LinkState; voice: VoiceStatus; peerMic: boolean;
  onCopy: (value: string) => void; onMicrophone: () => void; onPlayback: () => void; onRetryVoice: () => void; onLeave: () => void;
}
export function RoomControls({ code, inviteUrl, state, voice, peerMic, onCopy, onMicrophone, onPlayback, onRetryVoice, onLeave }: RoomControlsProps) {
  const connected = state === 'connected';
  return <section className="room-card" aria-label="好友房间">
    <div className="room-card-heading"><span><Wifi size={16} />好友房间</span><button className="text-button" onClick={onLeave}><LogOut size={14} />离开</button></div>
    <button className="room-number" aria-label={`复制房间码 ${code}`} onClick={() => onCopy(code)}>{code}<Copy size={18} /></button>
    <div className="room-presence"><span className={connected ? 'connected-dot' : 'offline-dot'} />{connected ? '好友已入座 · 2 / 2' : state === 'waiting' ? '等待好友 · 1 / 2' : '正在恢复房间连接…'}</div>
    <button className="secondary-button full" onClick={() => onCopy(inviteUrl)}><Link2 size={16} />复制完整邀请链接</button>
    <div className="room-voice"><div><strong>房间语音</strong><span>{peerMic ? '好友麦克风已开启' : '好友麦克风未开启'}</span></div>
      <button className={`${voice.microphone === 'on' ? 'mic-on-button' : 'secondary-button'} full`} onClick={onMicrophone} disabled={!connected}>
        {voice.microphone === 'requesting' ? <LoaderCircle size={17} className="spin" /> : voice.microphone === 'on' ? <Mic size={17} /> : <MicOff size={17} />}
        {voice.microphone === 'requesting' ? '等待授权 · 点击取消' : voice.microphone === 'on' ? '麦克风已开 · 点击关闭' : '开启麦克风'}
      </button>
      <p>{!connected ? '好友入座后，即可开启语音。' : voice.microphone === 'on' ? voice.connection === 'connected' ? '正在房间内通话，离开后自动关闭麦克风。' : '麦克风已开启，正在连接好友语音…' : voice.connection === 'connected' ? '语音已就绪，点击按钮授权后开启麦克风。' : '点击按钮授权后才会开启麦克风。'}</p>
      {voice.playbackBlocked && <button className="secondary-button full" onClick={onPlayback}><Volume2 size={16} />播放好友语音</button>}
      {voice.error && <p className="voice-error" role="status">{voice.error}</p>}
      {voice.connection === 'failed' && connected && <button className="text-button" onClick={onRetryVoice}>重连语音</button>}
    </div>
  </section>;
}
