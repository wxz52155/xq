package cc.nanpo.xq;
import android.content.Context;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import org.json.*;
import org.webrtc.*;
import java.util.*;
import java.util.function.Consumer;

/** Native WebRTC audio, microphone created only after the explicit permission button. */
public final class RoomVoice {
    private final Context context;private final Consumer<JSONObject> send;private final Consumer<String> status;
    private final Handler main=new Handler(Looper.getMainLooper());private PeerConnectionFactory factory;private PeerConnection pc;
    private AudioSource source;private AudioTrack track;private boolean host;private int generation=0;private final List<IceCandidate> candidates=new ArrayList<>();
    public RoomVoice(Context c,Consumer<JSONObject> send,Consumer<String> status){context=c;this.send=send;this.status=status;PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(c).createInitializationOptions());factory=PeerConnectionFactory.builder().createPeerConnectionFactory();}
    public boolean microphone(){return track!=null&&track.enabled();}
    public void start(boolean host){if(pc!=null)return;this.host=host;int gen=++generation;PeerConnection.RTCConfiguration config=new PeerConnection.RTCConfiguration(Collections.singletonList(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer()));config.sdpSemantics=PeerConnection.SdpSemantics.UNIFIED_PLAN;
        pc=factory.createPeerConnection(config,new PeerConnection.Observer(){
            public void onSignalingChange(PeerConnection.SignalingState s){}public void onIceConnectionReceivingChange(boolean r){}public void onIceGatheringChange(PeerConnection.IceGatheringState s){}
            public void onIceConnectionChange(PeerConnection.IceConnectionState s){main.post(()->{if(gen!=generation)return;if(s==PeerConnection.IceConnectionState.CONNECTED||s==PeerConnection.IceConnectionState.COMPLETED)status.accept("语音已连接");if(s==PeerConnection.IceConnectionState.FAILED||s==PeerConnection.IceConnectionState.DISCONNECTED)status.accept("语音暂未连通，可重连语音或切换网络");});}
            public void onIceCandidate(IceCandidate c){main.post(()->{if(gen==generation)send.accept(GameState.obj("candidate",GameState.obj("candidate",c.sdp,"sdpMid",c.sdpMid==null?JSONObject.NULL:c.sdpMid,"sdpMLineIndex",c.sdpMLineIndex)));});}
            public void onIceCandidatesRemoved(IceCandidate[] c){}public void onAddStream(MediaStream s){}public void onRemoveStream(MediaStream s){}public void onDataChannel(DataChannel c){}public void onRenegotiationNeeded(){}
            public void onAddTrack(RtpReceiver r,MediaStream[] streams){if(r.track() instanceof AudioTrack)((AudioTrack)r.track()).setEnabled(true);}
        });
        if(pc==null){status.accept("此设备无法建立语音连接");return;}pc.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO,new RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_RECV));
        AudioManager audio=(AudioManager)context.getSystemService(Context.AUDIO_SERVICE);audio.setMode(AudioManager.MODE_IN_COMMUNICATION);audio.setSpeakerphoneOn(true);
        status.accept("正在连接语音…");if(host)offer(false);
        main.postDelayed(()->{if(gen==generation&&pc!=null&&pc.iceConnectionState()!=PeerConnection.IceConnectionState.CONNECTED&&pc.iceConnectionState()!=PeerConnection.IceConnectionState.COMPLETED)status.accept("语音暂未连通，可重连语音；走棋不受影响");},25000);
    }
    private SdpObserver observer(Runnable success,Consumer<SessionDescription> created){int gen=generation;return new SdpObserver(){public void onCreateSuccess(SessionDescription s){main.post(()->{if(gen==generation)created.accept(s);});}public void onSetSuccess(){main.post(()->{if(gen==generation)success.run();});}public void onCreateFailure(String e){main.post(()->{if(gen==generation)status.accept("语音协商失败，请重试");});}public void onSetFailure(String e){onCreateFailure(e);}};}
    private void offer(boolean answer){if(pc==null)return;SdpObserver created=observer(()->{},description->{if(pc==null)return;pc.setLocalDescription(observer(()->send.accept(GameState.obj("description",GameState.obj("type",description.type.canonicalForm(),"sdp",description.description))),s->{}),description);});if(answer)pc.createAnswer(created,new MediaConstraints());else pc.createOffer(created,new MediaConstraints());}
    public void receive(JSONObject signal){if(signal==null)return;if(signal.optBoolean("restart")){close();start(host);return;}if(pc==null)start(host);if(pc==null)return;
        JSONObject description=signal.optJSONObject("description");if(description!=null){String type=description.optString("type");if((host&&!type.equals("answer"))||(!host&&!type.equals("offer")))return;SessionDescription s=new SessionDescription(SessionDescription.Type.fromCanonicalForm(type),description.optString("sdp"));pc.setRemoteDescription(observer(()->{if(pc==null)return;for(IceCandidate c:candidates)pc.addIceCandidate(c);candidates.clear();if(type.equals("offer"))offer(true);},unused->{}),s);}
        else{JSONObject c=signal.optJSONObject("candidate");if(c!=null){IceCandidate candidate=new IceCandidate(c.isNull("sdpMid")?null:c.optString("sdpMid"),c.optInt("sdpMLineIndex",0),c.optString("candidate"));if(pc.getRemoteDescription()==null)candidates.add(candidate);else pc.addIceCandidate(candidate);}}
    }
    public void enableMicrophone(){if(pc==null){status.accept("请等待好友入座后开启麦克风");return;}if(microphone())return;
        MediaConstraints constraints=new MediaConstraints();constraints.mandatory.add(new MediaConstraints.KeyValuePair("googEchoCancellation","true"));constraints.mandatory.add(new MediaConstraints.KeyValuePair("googNoiseSuppression","true"));source=factory.createAudioSource(constraints);track=factory.createAudioTrack("yijian-microphone",source);track.setEnabled(true);
        if(!pc.getTransceivers().isEmpty())pc.getTransceivers().get(0).getSender().setTrack(track,false);
        sendMicrophone(true);status.accept("麦克风已开启");
    }
    private void sendMicrophone(boolean enabled){send.accept(GameState.obj("__microphone",enabled));}
    public void disableMicrophone(){boolean wasActive=track!=null;if(track!=null){track.setEnabled(false);if(pc!=null&&!pc.getTransceivers().isEmpty())pc.getTransceivers().get(0).getSender().setTrack(null,false);track.dispose();track=null;}if(source!=null){source.dispose();source=null;}if(wasActive)sendMicrophone(false);}
    public void retry(){send.accept(GameState.obj("restart",true));boolean role=host;close();start(role);}
    public void close(){generation++;disableMicrophone();if(pc!=null){pc.close();pc.dispose();pc=null;}candidates.clear();AudioManager a=(AudioManager)context.getSystemService(Context.AUDIO_SERVICE);a.setMode(AudioManager.MODE_NORMAL);}
    public void dispose(){close();factory.dispose();}
}
