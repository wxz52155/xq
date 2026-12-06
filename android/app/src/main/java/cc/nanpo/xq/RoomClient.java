package cc.nanpo.xq;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import okhttp3.*;
import org.json.*;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

public final class RoomClient extends WebSocketListener {
    public interface Listener { void snapshot(JSONObject data); void signal(JSONObject signal); void status(String message,boolean connected); }
    private final OkHttpClient http=new OkHttpClient.Builder().connectTimeout(15,TimeUnit.SECONDS).readTimeout(20,TimeUnit.SECONDS).pingInterval(20,TimeUnit.SECONDS).build();
    private final Handler main=new Handler(Looper.getMainLooper());private final SharedPreferences prefs;private final Listener listener;
    private WebSocket socket;private String code="",token="";private boolean closed=true;private int generation=0;
    public static final String BASE="https://xq.nanpo.cc";
    public RoomClient(Context context,Listener listener){prefs=context.getSharedPreferences("rooms",0);this.listener=listener;}
    public String code(){return code;}public String lastCode(){return prefs.getString("last","");}
    public static String parseCode(String raw){String s=raw.trim();if(s.matches("[0-9]{6}"))return s;try{String q=android.net.Uri.parse(s).getQueryParameter("room");if(q!=null&&q.matches("[0-9]{6}"))return q;}catch(Exception ignored){}throw new IllegalArgumentException("请输入六位数字房间码或完整邀请链接");}
    public void create(GameState session){close();closed=false;int gen=++generation;post("/api/rooms",session.json(),gen);}
    public void join(String raw){String parsed=parseCode(raw);close();closed=false;code=parsed;token=prefs.getString("seat-"+code,"");int gen=++generation;post("/api/rooms/"+code+"/join",GameState.obj("token",token),gen);}
    private void post(String path,JSONObject body,int gen){listener.status("正在进入房间…",false);http.newCall(new Request.Builder().url(BASE+path).post(RequestBody.create(body.toString(),MediaType.get("application/json"))).build()).enqueue(new Callback(){public void onFailure(Call c,IOException e){main.post(()->{if(gen==generation)listener.status("连接失败："+e.getMessage(),false);});}public void onResponse(Call c,Response r){try(r){String text=r.body()==null?"{}":r.body().string();JSONObject data=new JSONObject(text);if(!r.isSuccessful()||data.has("error"))throw new IOException(data.optString("error","房间请求失败"));main.post(()->{if(gen!=generation||closed)return;code=data.optString("code");token=data.optString("token");prefs.edit().putString("seat-"+code,token).putString("last",code).apply();connect();});}catch(Exception e){main.post(()->{if(gen==generation)listener.status(e.getMessage(),false);});}}});}
    private void connect(){if(closed)return;socket=http.newWebSocket(new Request.Builder().url(BASE.replace("https:","wss:")+"/api/rooms/"+code+"/socket").header("Sec-WebSocket-Protocol","yijian-room-v1, token."+token).build(),this);}
    @Override public void onOpen(WebSocket ws,Response r){main.post(()->{if(ws==socket)listener.status("好友房间已连接",true);});}
    @Override public void onMessage(WebSocket ws,String text){if(text.equals("pong"))return;try{JSONObject data=new JSONObject(text);main.post(()->{if(ws!=socket||closed)return;switch(data.optString("type")){case "sync":listener.snapshot(data);break;case "signal":listener.signal(data.optJSONObject("signal"));break;case "error":listener.status(data.optString("message"),true);}});}catch(JSONException ignored){}}
    @Override public void onFailure(WebSocket ws,Throwable t,Response r){disconnected(ws,0,"网络中断，正在重连…");}
    @Override public void onClosing(WebSocket ws,int status,String reason){ws.close(status,reason);disconnected(ws,status,reason);}
    private void disconnected(WebSocket ws,int status,String message){main.post(()->{if(ws!=socket||closed)return;socket=null;listener.status(message,false);if(status==4001||status==4004){closed=true;return;}int gen=generation;main.postDelayed(()->{if(!closed&&gen==generation)connect();},3000);});}
    public void send(JSONObject data){if(socket==null||!socket.send(data.toString()))listener.status("房间未连接，请稍候重试",false);}
    public JSONObject command(GameState state,String type){return GameState.obj("type",type,"id",state.id,"ply",state.moves.size(),"before",state.rules().fen());}
    public void move(GameState state,String uci){JSONObject data=command(state,"move");try{data.put("uci",uci).put("after",state.rules().play(uci).fen());send(data);}catch(JSONException e){throw new IllegalArgumentException(e);}}
    public void request(GameState state,String action){JSONObject data=command(state,"request");try{data.put("token",java.util.UUID.randomUUID().toString()).put("action",action);send(data);}catch(JSONException ignored){}}
    public void reply(GameState state,String token,boolean accepted){JSONObject data=command(state,"reply");try{data.put("token",token).put("accepted",accepted);send(data);}catch(JSONException ignored){}}
    public void close(){closed=true;generation++;if(socket!=null)socket.close(1000,"离开房间");socket=null;}
    public void forgetLast(){prefs.edit().remove("last").apply();close();}
}
