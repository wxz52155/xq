package cc.nanpo.xq;
import android.content.Context;
import android.util.AtomicFile;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
public final class Store {
    private final AtomicFile file;
    public Store(Context context){file=new AtomicFile(new File(context.getFilesDir(),"games.json"));}
    public static byte[] read(InputStream in,int max)throws IOException{ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] block=new byte[16384];int n;while((n=in.read(block))!=-1){if(out.size()+n>max)throw new IOException("文件过大");out.write(block,0,n);}return out.toByteArray();}
    public synchronized List<GameState> list(){List<GameState> games=new ArrayList<>();try(var in=file.openRead()){JSONArray a=new JSONArray(new String(read(in,8*1024*1024),StandardCharsets.UTF_8));for(int i=0;i<a.length();i++)try{games.add(GameState.parse(a.getJSONObject(i)));}catch(Exception ignored){}}catch(Exception ignored){}return games;}
    public synchronized void save(GameState game)throws IOException{List<GameState> games=list();games.removeIf(g->g.id.equals(game.id));games.add(0,game.copy());JSONArray a=new JSONArray();for(int i=0;i<Math.min(150,games.size());i++)a.put(games.get(i).json());FileOutputStream out=null;try{out=file.startWrite();out.write(a.toString().getBytes(StandardCharsets.UTF_8));file.finishWrite(out);}catch(IOException e){if(out!=null)file.failWrite(out);throw e;}}
}
