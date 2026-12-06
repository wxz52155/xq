package cc.nanpo.xq;
import android.content.Context;
import java.io.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.Consumer;

/** Real Android ELF executable, packaged in nativeLibraryDir, never JavaScript/WASM. */
public final class NativeEngine {
    private volatile Process process;
    public synchronized void stop(){if(process!=null){process.destroy();process=null;}}
    public String search(Context context,GameState state,boolean hint,Consumer<String> progress) throws Exception {
        stop();String executable=context.getApplicationInfo().nativeLibraryDir+"/libfairy.so";
        if(!new File(executable).canExecute())throw new IOException("本机 AI 未包含在此构建中，请安装正式 APK");
        Process p=new ProcessBuilder(executable).redirectErrorStream(true).start();synchronized(this){process=p;}
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(p.getInputStream()));PrintWriter writer=new PrintWriter(p.getOutputStream(),true)){
            String protocol=state.xq()?"ucci":"uci";
            writer.println(protocol);readUntil(reader,protocol+"ok",progress);
            option(writer,state.xq(),"Threads","1");
            option(writer,state.xq(),"Hash","24");
            option(writer,state.xq(),"Use NNUE","false");
            int index=(hint?5:state.level)-1;int[] skill={0,3,8,15,20},depth={2,4,9,15,24},time={150,300,700,1500,3000};
            option(writer,state.xq(),"Skill Level",String.valueOf(skill[index]));writer.println("isready");readUntil(reader,"readyok",progress);
            writer.println("position fen "+state.initialFen+(state.moves.isEmpty()?"":" moves "+String.join(" ",state.moves)));
            writer.println("go depth "+depth[index]+" movetime "+time[index]);
            String best=readUntil(reader,"bestmove ",progress).split("\\s+")[1];
            Rules rules=state.rules();for(Rules.Move move:rules.legal())if(rules.uci(move).equals(best))return best;
            throw new IOException("AI 返回的走法未通过本地校验，请重试");
        }finally{p.destroy();synchronized(this){if(process==p)process=null;}}
    }
    private void option(PrintWriter writer,boolean ucci,String name,String value){
        writer.println(ucci?"setoption name "+name.replace(' ','_')+" "+value:"setoption name "+name+" value "+value);
    }
    private String readUntil(BufferedReader reader,String prefix,Consumer<String> progress)throws IOException{String line;while((line=reader.readLine())!=null){if(Thread.currentThread().isInterrupted())throw new CancellationException();if(line.startsWith("info depth "))progress.accept("AI 正在思考…");if(line.startsWith(prefix))return line;}throw new IOException("本地 AI 已停止");}
}
