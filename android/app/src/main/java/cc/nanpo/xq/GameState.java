package cc.nanpo.xq;
import org.json.*;
import java.util.*;

public final class GameState {
    public String id=UUID.randomUUID().toString(),kind="xiangqi",mode="ai",player="w",initialFen=Rules.XIANGQI;
    public int level=1; public long createdAt=System.currentTimeMillis(),updatedAt=createdAt;
    public final List<String> moves=new ArrayList<>(); public JSONObject outcome;
    public static JSONObject obj(Object... pairs){JSONObject o=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)o.put((String)pairs[i],pairs[i+1]);}catch(JSONException e){throw new IllegalArgumentException(e);}return o;}
    public static GameState create(boolean xq,String mode,int level,boolean white){GameState s=new GameState();s.kind=xq?"xiangqi":"chess";s.initialFen=xq?Rules.XIANGQI:Rules.CHESS;s.mode=mode;s.level=level;s.player=white?"w":"b";return s;}
    public boolean xq(){return kind.equals("xiangqi");}public boolean ownWhite(){return player.equals("w");}
    public Rules rules(){return rules(moves.size());}public Rules rules(int ply){Rules r=new Rules(xq(),initialFen);for(int i=0;i<ply;i++)r=r.play(moves.get(i));return r;}
    public void move(String uci){rules().play(uci);moves.add(uci);outcome=null;updatedAt=System.currentTimeMillis();}
    public JSONObject json(){JSONObject o=obj("version",1,"id",id,"kind",kind,"mode",mode,"level",level,"player",player,"initialFen",initialFen,"moves",new JSONArray(moves),"createdAt",createdAt,"updatedAt",updatedAt);if(outcome!=null)try{o.put("outcome",outcome);}catch(JSONException ignored){}return o;}
    public GameState copy(){return parse(json());}
    public static GameState parse(JSONObject o){try{GameState s=new GameState();s.id=o.getString("id");s.kind=o.getString("kind");s.mode=o.getString("mode");s.player=o.getString("player");s.initialFen=o.getString("initialFen");s.level=o.getInt("level");s.createdAt=o.getLong("createdAt");s.updatedAt=o.getLong("updatedAt");if(o.optInt("version",0)!=1||!Arrays.asList("xiangqi","chess").contains(s.kind)||!Arrays.asList("ai","local","online").contains(s.mode)||!Arrays.asList("w","b").contains(s.player)||s.level<1||s.level>5||s.initialFen.length()>200)throw new IllegalArgumentException("棋谱格式不正确");JSONArray a=o.getJSONArray("moves");if(a.length()>2000)throw new IllegalArgumentException("棋谱过长");for(int i=0;i<a.length();i++)s.moves.add(a.getString(i));s.outcome=o.optJSONObject("outcome");s.rules();return s;}catch(JSONException e){throw new IllegalArgumentException("棋谱格式不正确",e);}}
    public List<String> notations(){List<String> out=new ArrayList<>();Rules r=new Rules(xq(),initialFen);for(String u:moves){Rules.Move move=null;for(Rules.Move m:r.legal())if(r.uci(m).equals(u)){move=m;break;}if(move==null)throw new IllegalArgumentException("棋谱走法不正确");out.add(r.notation(move));r=r.play(u);}return out;}
    private static String rUci(Rules r,Rules.Move m){return r.uci(m);}
    public String result(){if(outcome!=null){String winner=outcome.optString("winner","");return (winner.equals("w")?(xq()?"红方":"白方")+"获胜":winner.equals("b")?"黑方获胜":"和棋")+" · "+outcome.optString("reason");}Rules r=rules();String end=r.terminal();if(end!=null)return end;Map<String,List<Integer>> seen=new HashMap<>();List<Boolean> turns=new ArrayList<>(),checks=new ArrayList<>();Rules p=new Rules(xq(),initialFen);seen.computeIfAbsent(hash(p),k->new ArrayList<>()).add(0);for(int i=0;i<moves.size();i++){turns.add(p.white);p=p.play(moves.get(i));checks.add(p.check(p.white));seen.computeIfAbsent(hash(p),k->new ArrayList<>()).add(i+1);}List<Integer> repeats=seen.get(hash(p));if(repeats.size()>=3){if(xq()){int start=repeats.get(repeats.size()-3);List<Boolean> violators=new ArrayList<>();for(boolean white:new boolean[]{true,false}){boolean has=false,all=true;for(int i=start;i<turns.size();i++)if(turns.get(i)==white){has=true;all&=checks.get(i);}if(has&&all)violators.add(white);}if(violators.size()==1)return (violators.get(0)?"黑方":"红方")+"获胜 · 单方长将判负";}return "和棋 · 三次重复局面";}return null;}
    private static String hash(Rules r){String[] p=r.fen().split(" ");return r.xq?p[0]+" "+p[1]:p[0]+" "+p[1]+" "+p[2]+" "+p[3];}
}
