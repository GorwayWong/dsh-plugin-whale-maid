// Compile with WindowsPet.cs and /main:WindowsFramesSmoke. No visible window,
// registry writes or input simulation. Run from the package directory.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

class WindowsFramesSmoke {
    const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
    static object Field(object owner, string name) {
        return owner.GetType().GetField(name, Private).GetValue(owner);
    }
    static int Resident(object cache) {
        return (int)cache.GetType().GetProperty("Resident").GetValue(cache, null);
    }
    static void Check(bool ok, string reason) {
        if (!ok) throw new Exception(reason);
    }
    class Input : TextReader {
        public readonly ManualResetEvent Done = new ManualResetEvent(false);
        public override string ReadLine() { Done.WaitOne(); return null; }
    }
    [STAThread] static void Main() {
        var input = new Input();
        Console.SetIn(input);
        using (var pet = (Form)Activator.CreateInstance(typeof(WindowsPet), true)) {
            pet.BeginInvoke((Action)(() => {
                try { Test(pet); }
                catch (Exception e) { Console.Error.WriteLine(e); Environment.ExitCode = 1; }
                finally { input.Done.Set(); }
            }));
            Application.Run();
        }
    }
    static int RenderAt(Form pet, long elapsed) {
        return (int)typeof(WindowsPet).GetMethod("RenderAt", Private).Invoke(pet, new object[]{elapsed});
    }
    static Strip MakeStrip(int count, int side) {
        var strip = new Strip {id="custom_plugin:demo", frames=count, frameMs=33, original=true};
        using (var bitmap = new Bitmap(count*side,side))
        using (var data = new MemoryStream()) {
            using (var g = Graphics.FromImage(bitmap))
                for (int i=0; i<count; i++)
                    g.FillEllipse(Brushes.CornflowerBlue, i*side, i%4, side-5, side-5);
            bitmap.Save(data, ImageFormat.Png);
            strip.decoded = data.ToArray();
        }
        return strip;
    }
    static void Test(Form pet) {
        var type = typeof(WindowsPet);
        var render = type.GetMethod("TryFrames", Private);
        var timer = (System.Windows.Forms.Timer)Field(pet,"animation");
        var prefs = (Preferences)Field(pet,"prefs");
        prefs.scale = 4;
        prefs.focus = false;
        var strip = MakeStrip(48,170);
        var args = new object[]{strip,512};
        var watch = Stopwatch.StartNew();
        Check((bool)render.Invoke(pet,args), "Failed to prepare the first frame");
        Console.WriteLine("First frame: {0} ms",watch.ElapsedMilliseconds);
        var cache = Field(pet,"surfaces");
        Check(Resident(cache)==1 && timer.Enabled, "Long animation was pre-rendered");
        type.GetField("notice",Private).SetValue(pet,new Notice{id="notice",kind="failed"});
        watch.Restart();
        render.Invoke(pet,args);
        Console.WriteLine("Notice change: {0} ms",watch.ElapsedMilliseconds);
        Check(cache==Field(pet,"surfaces") && Resident(cache)==1, "Changing the notice rebuilt the body");
        Check(!((Rectangle)Field(pet,"closeBox")).IsEmpty,"Missing close button");
        type.GetField("notice",Private).SetValue(pet,null);
        render.Invoke(pet,args);
        Check(((Rectangle)Field(pet,"closeBox")).IsEmpty,"Old close button remained active");
        watch.Restart();
        for (int i=1; i<=96; i++) RenderAt(pet,i*33);
        Console.WriteLine("96 advances: {0} ms, {1} cached frames",watch.ElapsedMilliseconds,Resident(cache));
        int capacity = 8*1024*1024 / (pet.Width * pet.Height * 4);
        Check(Resident(cache)==capacity && (int)Field(pet,"frame")==0, "Wrong bitmap budget or loop");
        var handles = (System.Collections.Generic.Dictionary<int,IntPtr>)Field(cache,"frames");
        Check(handles.ContainsKey(0) && handles.ContainsKey(1) && handles.ContainsKey(47),
              "A long loop should reuse initial frames and replace only the streaming slot");
        prefs.dock="right";
        render.Invoke(pet,args);
        Check(!timer.Enabled && Resident(cache)==0 && Resident(Field(pet,"surfaces"))==1, "Dock should be static");
        prefs.dock="";
        render.Invoke(pet,args);
        Check(timer.Enabled && Resident(Field(pet,"surfaces"))==1, "Animation did not resume");
        Check(timer.Interval==33 && (int)Field(pet,"frame")==0, "Restore did not reset time");

        prefs.scale = 3;
        // Let the real WinForms message loop drive a short, finite strip. A late
        // tick may skip frames, but it must render the final pose and stop.
        var live = MakeStrip(8,64);
        live.loops = 1;
        Check((bool)render.Invoke(pet,new object[]{live,192}), "Real timer strip failed to load");
        var liveCache = Field(pet,"surfaces");
        Check(timer.Enabled && Resident(liveCache)==1 && (int)Field(pet,"frame")==0,
              "Real playback did not start at frame zero");
        watch.Restart();
        while (timer.Enabled && watch.ElapsedMilliseconds < 3000) {
            Application.DoEvents();
            Thread.Sleep(2);
        }
        var liveFrames = (System.Collections.Generic.Dictionary<int,IntPtr>)Field(liveCache,"frames");
        Check(!timer.Enabled && (int)Field(pet,"frame")==7 && liveFrames.ContainsKey(7),
              "WinForms timer did not render and stop on the last frame");
        Console.WriteLine("Real timer reached final frame in {0} ms",watch.ElapsedMilliseconds);

        var eight = MakeStrip(8,512);
        render.Invoke(pet,new object[]{eight,192});
        cache = Field(pet,"surfaces");
        Check(Resident(cache)==1, "Long clips must start lazily");
        for (int i=1; i<8; i++) RenderAt(pet,i*33);
        Check(Resident(cache)==8 && Field(cache,"sheet")==null && Field(cache,"data")==null,
              "A fitting loop should release the decoder after warming up");
        Check(RenderAt(pet,264L*100000000+68)==31 && (int)Field(pet,"frame")==2,
              "A late callback should jump directly to the time-matched pose");
        for (int i=3; i<=8; i++) RenderAt(pet,264L*100000000+i*33);
        Check(Resident(cache)==8 && (int)Field(pet,"frame")==0, "Warm loop lost frames");

        var timed = MakeStrip(2,64);
        timed.frameOrder = new[]{0,1,1,0};
        timed.durationsMs = new[]{40,100,50,70};
        timed.loops = 2;
        render.Invoke(pet,new object[]{timed,192});
        Check(Resident(cache)==0, "Action change leaked bitmaps");
        cache = Field(pet,"surfaces");
        Check(Resident(cache)==2 && Field(cache,"sheet")==null, "Duplicate poses were not shared");
        Check(timer.Interval==40 && RenderAt(pet,39)==1 && (int)Field(pet,"frame")==0, "Early tick");
        Check(RenderAt(pet,40)==100 && (int)Field(pet,"frame")==1, "Exact frame boundary");
        Check(RenderAt(pet,405)==45 && (int)Field(pet,"frame")==2, "Variable frame timing");
        Check(RenderAt(pet,520)==0 && !timer.Enabled && (int)Field(pet,"frame")==3,
              "Finite animation did not stop on the last frame");
        // Exercise Host updates without showing a window or switching desktops.
        type.GetField("initialized",Private).SetValue(pet,true);
        var apply = type.GetMethod("Apply",Private);
        var state = new State { action=timed.id, customPack=timed, trial="again", preferences=prefs };
        apply.Invoke(pet,new object[]{state});
        Check(timer.Enabled && timer.Interval==40 && (int)Field(pet,"frame")==0,
              "Replaying the same strip failed to restart timing");
        RenderAt(pet,145);
        var timeline = Field(pet,"timeline");
        state.customPack = null;
        state.trial = null;
        prefs.scale = 4;
        apply.Invoke(pet,new object[]{state});
        Check(timer.Enabled && Field(pet,"timeline")==timeline && (int)Field(pet,"frame")==2,
              "Changing scale reset the playback position");
        Check(RenderAt(pet,9999)==0 && !timer.Enabled && (int)Field(pet,"frame")==3,
              "Missed final callback left a finite clip playing");
        state.petClosed = true;
        apply.Invoke(pet,new object[]{state});
        Check(!timer.Enabled && Field(pet,"surfaces")==null && Field(pet,"timeline")==null,
              "Playback not released");
        Console.WriteLine("PASS");
    }
}
