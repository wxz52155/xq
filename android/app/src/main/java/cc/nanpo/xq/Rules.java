package cc.nanpo.xq;

import java.util.*;

/** Pure Java rules. Coordinates and FEN are identical to the room server. */
public final class Rules {
    public static final String XIANGQI = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";
    public static final String CHESS = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    public final boolean xq;
    public final int cols, rows;
    public char[] board;
    public boolean white;
    public String castles;
    public int ep = -1, half, full;
    public record Move(int from, int to, char promotion) {
        public Move(int from,int to) { this(from,to,(char)0); }
    }
    public Rules(boolean xq,String fen) {
        this.xq=xq; cols=xq?9:8; rows=xq?10:8; board=new char[cols*rows];
        String[] parts=fen.trim().split("\\s+"); String[] ranks=parts[0].split("/");
        if(ranks.length!=rows)throw new IllegalArgumentException("棋谱行数不正确");
        for(int y=0;y<rows;y++){int x=0;for(char p:ranks[y].toCharArray()){if(Character.isDigit(p))x+=p-'0';else{if(x>=cols||"kqrbnacpKQRBNACP".indexOf(p)<0)throw new IllegalArgumentException("棋谱棋子不正确");board[(rows-1-y)*cols+x++]=p;}}if(x!=cols)throw new IllegalArgumentException("棋谱列数不正确");}
        white=parts[1].equals("w"); castles=parts[2]; ep=parts[3].equals("-")?-1:index(parts[3]); half=parts.length>4?Integer.parseInt(parts[4]):0;full=parts.length>5?Integer.parseInt(parts[5]):1;
    }
    private Rules(Rules p){xq=p.xq;cols=p.cols;rows=p.rows;board=p.board.clone();white=p.white;castles=p.castles;ep=p.ep;half=p.half;full=p.full;}
    public static boolean side(char p){return Character.isUpperCase(p);}
    public int index(String s){return (s.charAt(1)-'0'-(xq?0:1))*cols+s.charAt(0)-'a';}
    public String coord(int i){return ""+(char)('a'+i%cols)+(i/cols+(xq?0:1));}
    public String uci(Move m){return coord(m.from)+coord(m.to)+(m.promotion==0?"":m.promotion);}
    public String fen(){StringBuilder s=new StringBuilder();for(int y=rows-1;y>=0;y--){int empty=0;for(int x=0;x<cols;x++){char p=board[y*cols+x];if(p==0)empty++;else{if(empty>0)s.append(empty);empty=0;s.append(p);}}if(empty>0)s.append(empty);if(y>0)s.append('/');}return s+" "+(white?"w":"b")+" "+castles+" "+(ep<0?"-":coord(ep))+" "+half+" "+full;}
    boolean inside(int x,int y){return x>=0&&x<cols&&y>=0&&y<rows;}
    private boolean palace(boolean w,int x,int y){return x>=3&&x<=5&&(w?y>=0&&y<=2:y>=7&&y<=9);}
    private void add(List<Move> out,int from,int x,int y){if(!inside(x,y))return;int to=y*cols+x;char p=board[to];if(p!=0&&side(p)==side(board[from]))return;if(!xq&&Character.toLowerCase(board[from])=='p'&&(y==0||y==7)){for(char q:"qrbn".toCharArray())out.add(new Move(from,to,q));}else out.add(new Move(from,to));}
    private void slide(List<Move> out,int from,int dx,int dy,boolean cannon){int x=from%cols+dx,y=from/cols+dy,screens=0;while(inside(x,y)){int to=y*cols+x;char p=board[to];if(p==0){if(screens==0)add(out,from,x,y);}else if(!cannon){add(out,from,x,y);break;}else if(++screens==2){add(out,from,x,y);break;}x+=dx;y+=dy;}}
    private static final int[][] ORTH={{1,0},{-1,0},{0,1},{0,-1}}, DIAG={{1,1},{1,-1},{-1,1},{-1,-1}}, KNIGHT={{1,2},{-1,2},{1,-2},{-1,-2},{2,1},{2,-1},{-2,1},{-2,-1}};
    private List<Move> pseudo(boolean w,boolean attacks){List<Move> out=new ArrayList<>();for(int from=0;from<board.length;from++){char p=board[from];if(p==0||side(p)!=w)continue;int x=from%cols,y=from/cols;char type=Character.toLowerCase(p);
        if(type=='r'||type=='c'||type=='q')for(int[] d:ORTH)slide(out,from,d[0],d[1],xq&&type=='c');
        if(!xq&&(type=='b'||type=='q'))for(int[] d:DIAG)slide(out,from,d[0],d[1],false);
        if(type=='n')for(int[] d:KNIGHT){if(xq){int lx=x+(Math.abs(d[0])==2?Integer.signum(d[0]):0),ly=y+(Math.abs(d[1])==2?Integer.signum(d[1]):0);if(!inside(lx,ly)||board[ly*cols+lx]!=0)continue;}add(out,from,x+d[0],y+d[1]);}
        if(type=='k'){for(int[] d:ORTH)if(!xq||palace(w,x+d[0],y+d[1]))add(out,from,x+d[0],y+d[1]);if(!xq){for(int[] d:DIAG)add(out,from,x+d[0],y+d[1]);if(!attacks&&from==(w?4:60)&&!check(w)){for(boolean kingSide:new boolean[]{true,false}){char right=w?(kingSide?'K':'Q'):(kingSide?'k':'q');int rook=y*8+(kingSide?7:0),step=kingSide?1:-1;if(castles.indexOf(right)<0||board[rook]!=(w?'R':'r'))continue;boolean free=true;for(int q=from+step;q!=rook;q+=step)if(board[q]!=0)free=false;if(free&&!attacked(from+step,!w)&&!attacked(from+2*step,!w))out.add(new Move(from,from+2*step));}}}}
        if(xq&&type=='a')for(int[] d:DIAG)if(palace(w,x+d[0],y+d[1]))add(out,from,x+d[0],y+d[1]);
        if(xq&&type=='b')for(int[] d:DIAG){int tx=x+d[0]*2,ty=y+d[1]*2;if(inside(tx,ty)&&(w?ty<=4:ty>=5)&&board[(y+d[1])*cols+x+d[0]]==0)add(out,from,tx,ty);}
        if(type=='p'){int dir=w?1:-1;if(xq){add(out,from,x,y+dir);if(w?y>=5:y<=4){add(out,from,x-1,y);add(out,from,x+1,y);}}else{if(attacks){for(int dx:new int[]{-1,1})if(inside(x+dx,y+dir))out.add(new Move(from,(y+dir)*8+x+dx));}else{if(inside(x,y+dir)&&board[(y+dir)*8+x]==0){add(out,from,x,y+dir);if(y==(w?1:6)&&board[(y+2*dir)*8+x]==0)add(out,from,x,y+2*dir);}for(int dx:new int[]{-1,1})if(inside(x+dx,y+dir)){int to=(y+dir)*8+x+dx;if((board[to]!=0&&side(board[to])!=w)||(to==ep&&board[y*8+x+dx]==(w?'p':'P')))add(out,from,x+dx,y+dir);}}}}
    }return out;}
    public boolean attacked(int square,boolean by){for(Move m:pseudo(by,true))if(m.to==square)return true;return false;}
    public boolean check(boolean w){int king=-1,enemy=-1;for(int i=0;i<board.length;i++){if(board[i]==(w?'K':'k'))king=i;if(board[i]==(w?'k':'K'))enemy=i;}if(king<0)return true;if(xq&&enemy>=0&&king%9==enemy%9){boolean blocked=false;for(int n=Math.min(king,enemy)+9;n<Math.max(king,enemy);n+=9)if(board[n]!=0)blocked=true;if(!blocked)return true;}return attacked(king,!w);}
    public List<Move> legal(){List<Move> out=new ArrayList<>();for(Move m:pseudo(white,false)){if(Character.toLowerCase(board[m.to])=='k')continue;Rules next=apply(m,false);if(!next.check(white))out.add(m);}return out;}
    public Rules play(String uci){for(Move m:legal())if(uci(m).equals(uci))return apply(m,true);throw new IllegalArgumentException("这步棋不能走："+uci);}
    public Rules apply(Move m,boolean normalizeEp){Rules n=new Rules(this);char p=board[m.from],target=board[m.to];n.board[m.from]=0;n.board[m.to]=m.promotion==0?p:(white?Character.toUpperCase(m.promotion):m.promotion);n.ep=-1;
        if(!xq){if(Character.toLowerCase(p)=='p'&&m.to==ep&&target==0&&m.from%8!=m.to%8)n.board[m.from/8*8+m.to%8]=0;
            if(Character.toLowerCase(p)=='k'){if(Math.abs(m.to-m.from)==2){int rook=m.from/8*8+(m.to>m.from?7:0);n.board[m.to>m.from?m.from+1:m.from-1]=n.board[rook];n.board[rook]=0;}n.castles=n.castles.replace(white?"K":"k","").replace(white?"Q":"q","");}
            for(int sq:new int[]{0,7,56,63})if(m.from==sq||m.to==sq)n.castles=n.castles.replace(sq==0?"Q":sq==7?"K":sq==56?"q":"k","");
            if(Character.toLowerCase(p)=='p'&&Math.abs(m.to-m.from)==16)n.ep=(m.to+m.from)/2;
        }
        n.half=(target!=0||(!xq&&Character.toLowerCase(p)=='p'))?0:half+1;n.full=full+(white?0:1);n.white=!white;if(n.castles.isEmpty())n.castles="-";
        if(normalizeEp&&n.ep>=0){boolean valid=false;for(Move next:n.pseudo(n.white,false))if(next.to==n.ep&&Character.toLowerCase(n.board[next.from])=='p'&&!n.apply(next,false).check(n.white)){valid=true;break;}if(!valid)n.ep=-1;}
        return n;
    }
    public String label(char p){boolean w=side(p);String types=xq?"KABNRCP":"KQRBNP";String names=xq?(w?"帅仕相马车炮兵":"将士象馬車砲卒"):"王后车象马兵";int i=types.indexOf(Character.toUpperCase(p));return i<0?"?":names.substring(i,i+1);}
    public String notation(Move m){char p=board[m.from];if(!xq)return san(m);
        int fx=m.from%9,fy=m.from/9,tx=m.to%9,ty=m.to/9;String digits=white?"一二三四五六七八九":"123456789";String name=label(p),prefix="";List<Integer> same=new ArrayList<>();for(int i=0;i<board.length;i++)if(board[i]==p&&i%9==fx)same.add(i);if(same.size()>2)return uci(m);if(same.size()==2){same.sort(white?Comparator.reverseOrder():Comparator.naturalOrder());prefix=(same.get(0)==m.from?"前":"后");}String origin=""+digits.charAt((white?9-fx:fx+1)-1),destination=""+digits.charAt((white?9-tx:tx+1)-1);String start=prefix.isEmpty()?name+origin:prefix+name;return fy==ty?start+"平"+destination:start+((ty-fy)*(white?1:-1)>0?"进":"退")+("NABnab".indexOf(p)>=0?destination:""+digits.charAt(Math.abs(ty-fy)-1));
    }
    public String san(Move move){char piece=board[move.from];char type=Character.toLowerCase(piece);String notation;
        if(type=='k'&&Math.abs(move.to-move.from)==2)notation=move.to>move.from?"O-O":"O-O-O";
        else{boolean capture=board[move.to]!=0||(type=='p'&&move.to==ep);String prefix=type=='p'?(capture?""+(char)('a'+move.from%8):""):""+Character.toUpperCase(piece);if(type!='p'){List<Move> others=new ArrayList<>();for(Move candidate:legal())if(candidate.to==move.to&&candidate.from!=move.from&&board[candidate.from]==piece)others.add(candidate);if(!others.isEmpty()){boolean sameFile=false,sameRank=false;for(Move other:others){sameFile|=other.from%8==move.from%8;sameRank|=other.from/8==move.from/8;}prefix+=!sameFile?""+(char)('a'+move.from%8):!sameRank?""+(move.from/8+1):coord(move.from);}}notation=prefix+(capture?"x":"")+coord(move.to)+(move.promotion!=0?"="+Character.toUpperCase(move.promotion):"");}
        Rules next=apply(move,true);if(next.check(next.white))notation+=next.legal().isEmpty()?"#":"+";return notation;
    }
    public String terminal(){List<Move> moves=legal();if(moves.isEmpty())return xq?(white?"黑方获胜":"红方获胜")+(check(white)?" · 将死":" · 困毙"):check(white)?(white?"黑方获胜":"白方获胜")+" · 将死":"和棋 · 逼和";if(half>=(xq?120:100))return "和棋 · 无吃子回合上限";int nonKings=0;boolean material=false;for(char p:board)if(p!=0&&Character.toLowerCase(p)!='k'){nonKings++;if("pqrPQR".indexOf(p)>=0)material=true;}if(nonKings==0)return "和棋 · 子力不足";if(!xq&&!material&&nonKings==1)return "和棋 · 子力不足";return null;}
}
