package cc.nanpo.xq;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.*;
import org.json.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Consumer;

public final class Sounds {
    private final Context context;private JSONObject catalog;private final Map<String,String> previous=new HashMap<>();private final Deque<String> queue=new ArrayDeque<>();private MediaPlayer player;private boolean selection=false;private int generation=0;
    public boolean sound=true,voice=true;public Consumer<String> onError=message->{};
    public Sounds(Context c){context=c;try(var in=c.getAssets().open("audio-catalog.json")){catalog=new JSONObject(new String(Store.read(in,200000),StandardCharsets.UTF_8));}catch(Exception e){catalog=new JSONObject();}}
    public JSONObject entries(boolean xq){return catalog.optJSONObject(xq?"xiangqi":"chess");}
    public String event(boolean xq,String event,boolean white){if(!sound&&!voice)return "";JSONObject entries=entries(xq),entry=entries==null?null:entries.optJSONObject(event);if(entry==null)return "";boolean quiet=event.equals("select")||event.equals("cancel_select");if(quiet&&player!=null&&!selection)return "";if(!quiet||selection)stop();selection=quiet;
        try{JSONArray clips=entry.getJSONArray("clips");String key=(xq?"xq:":"chess:")+event+white,last=previous.get(key);List<JSONObject> eligible=new ArrayList<>();for(int i=0;i<clips.length();i++){JSONObject clip=clips.getJSONObject(i);if(!clip.has("side")||clip.optString("side").equals(white?"w":"b"))eligible.add(clip);}JSONObject chosen=eligible.get(0);if(last==null){for(JSONObject clip:eligible)if(clip.optBoolean("primary"))chosen=clip;}else{List<JSONObject> alternatives=new ArrayList<>();for(JSONObject clip:eligible)if(!clip.optString("id").equals(last))alternatives.add(clip);if(!alternatives.isEmpty())chosen=alternatives.get(new Random().nextInt(alternatives.size()));}previous.put(key,chosen.getString("id"));String path=voice?chosen.getString(sound?"mixed":"voice"):entry.getString("foley");queue.add(path.startsWith("/")?path.substring(1):path);pump();return chosen.optString("text");}catch(Exception e){onError.accept("音效未能载入");return "";}
    }
    private void pump(){if(player!=null||queue.isEmpty())return;String path=queue.removeFirst();int gen=generation;try(AssetFileDescriptor fd=context.getAssets().openFd(path)){MediaPlayer p=new MediaPlayer();player=p;p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());p.setDataSource(fd.getFileDescriptor(),fd.getStartOffset(),fd.getLength());p.setVolume(.8f,.8f);p.setOnPreparedListener(m->{if(gen==generation)m.start();});p.setOnCompletionListener(m->{if(player==m){player=null;m.release();pump();}});p.setOnErrorListener((m,a,b)->{if(player==m){player=null;m.release();queue.clear();onError.accept("音效播放失败，请重新试听");}return true;});p.prepareAsync();}catch(Exception e){if(player!=null)player.release();player=null;queue.clear();onError.accept("音效资源未能载入");}}
    public void transition(GameState before,GameState after){if(after.moves.size()<before.moves.size()){event(after.xq(),"undo",after.rules().white);return;}if(after.moves.size()!=before.moves.size()+1)return;Rules old=before.rules(),next=after.rules();String u=after.moves.get(after.moves.size()-1);Rules.Move move=null;for(Rules.Move m:old.legal())if(old.uci(m).equals(u))move=m;if(move==null)return;char p=old.board[move.from()],target=old.board[move.to()];String end=after.result(),event="place";if(end!=null){event=end.contains("将死")?"checkmate":end.contains("困毙")||end.contains("逼和")?"stalemate":end.contains("长将")?"perpetual_check":"draw";}
        else if(next.check(next.white))event="check";
        else if(after.xq()){char type=Character.toLowerCase(p);if(target!=0)event=type=='c'&&Character.toLowerCase(target)=='c'?"move_cannon_fire":type=='r'?"capture_rook":type=='c'?"capture_cannon":type=='n'?"capture_horse":type=='p'?"capture_pawn":"capture";else if(type=='p'&&move.from()/9==(old.white?4:5)&&move.to()/9==(old.white?5:4))event="pawn_cross_river";else if(old.check(old.white))event="respond_check";else event=type=='k'?"move_king":type=='a'?"move_advisor":type=='b'?"move_elephant":type=='n'?"move_horse":type=='r'?"move_rook":type=='c'?"move_cannon_setup":"move_pawn";}
        else{char type=Character.toLowerCase(p);if(move.promotion()!=0)event=move.promotion()=='q'?"promote_queen":"promote_other";else if(type=='k'&&Math.abs(move.to()-move.from())==2)event=move.to()>move.from()?"castle_kingside":"castle_queenside";else if(type=='p'&&target==0&&move.to()==old.ep)event="en_passant";else if(target!=0)event="capture";else event=type=='k'?"move_king":type=='q'?"move_queen":type=='r'?"move_rook":type=='b'?"move_bishop":type=='n'?"move_knight":"move_pawn";}
        event(after.xq(),event,old.white);
    }
    public void stop(){generation++;queue.clear();if(player!=null){player.setOnCompletionListener(null);player.release();player=null;}}
}
