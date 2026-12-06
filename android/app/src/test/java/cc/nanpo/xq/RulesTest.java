package cc.nanpo.xq;
import org.junit.Test;
import org.json.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.Assert.*;
public class RulesTest {
    @Test public void crossCheckEveryMoveAgainstWebAndRoomServer()throws Exception{
        JSONArray fixtures=new JSONArray(new String(getClass().getResourceAsStream("/rules-fixtures.json").readAllBytes(),StandardCharsets.UTF_8));
        for(int i=0;i<fixtures.length();i++){JSONObject f=fixtures.getJSONObject(i);Rules r=new Rules(f.getString("kind").equals("xiangqi"),f.getString("fen"));List<String> legal=new ArrayList<>();for(Rules.Move move:r.legal())legal.add(r.uci(move));Collections.sort(legal);List<String> expected=new ArrayList<>();JSONArray moves=f.getJSONArray("legal");for(int j=0;j<moves.length();j++)expected.add(moves.getString(j));assertEquals("Legal moves fixture "+i+" "+r.fen(),expected,legal);assertEquals("FEN fixture "+i,f.getString("after"),r.play(f.getString("move")).fen());}
    }
    @Test public void notationAndSpecialMoves(){Rules x=new Rules(true,Rules.XIANGQI);for(Rules.Move m:x.legal())if(x.uci(m).equals("h2e2"))assertEquals("炮二平五",x.notation(m));Rules c=new Rules(false,Rules.CHESS);for(Rules.Move m:c.legal())if(c.uci(m).equals("e2e4"))assertEquals("e4",c.san(m));}
    @Test public void importedStateRoundTripsWithoutDroppingSeatOrHistory(){GameState s=GameState.create(true,"online",2,false);s.move("h2e2");GameState copy=GameState.parse(s.json());assertEquals(s.rules().fen(),copy.rules().fen());assertEquals("b",copy.player);assertEquals(s.id,copy.id);}
}
