package cc.nanpo.xq;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.*;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
@RunWith(AndroidJUnit4.class)
public class NativeSmokeTest {
    @Test public void bothNativeEnginesReturnLegalOfflineMoves()throws Exception{
        var context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        NativeEngine engine=new NativeEngine();for(boolean xq:new boolean[]{true,false}){GameState game=GameState.create(xq,"ai",1,true);String move=engine.search(context,game,false,s->{});assertNotNull(game.rules().play(move));}engine.stop();
    }
    @Test public void boardIsNativeAndRendersAtPhoneAndTabletSizes(){var instrumentation=InstrumentationRegistry.getInstrumentation();instrumentation.runOnMainSync(()->{BoardView board=new BoardView(instrumentation.getTargetContext());board.show(GameState.create(true,"local",1,true),0);for(int width:new int[]{360,800}){board.measure(android.view.View.MeasureSpec.makeMeasureSpec(width,1073741824),android.view.View.MeasureSpec.makeMeasureSpec(width*11/10,1073741824));board.layout(0,0,width,width*11/10);android.graphics.Bitmap bitmap=android.graphics.Bitmap.createBitmap(width,width*11/10,android.graphics.Bitmap.Config.ARGB_8888);board.draw(new android.graphics.Canvas(bitmap));assertNotEquals(0,bitmap.getPixel(width/2,width/2));bitmap.recycle();}assertTrue(board instanceof android.view.View);});}
}
