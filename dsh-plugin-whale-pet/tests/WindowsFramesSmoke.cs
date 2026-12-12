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
    static object Field(Form pet, string name) {
        return typeof(WindowsPet).GetField(name, Private).GetValue(pet);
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
    static void Test(Form pet) {
        var type = typeof(WindowsPet);
        var render = type.GetMethod("TryFrames", Private);
        var advance = type.GetMethod("Advance", Private);
        var timer = (System.Windows.Forms.Timer)Field(pet,"animation");
        var prefs = (Preferences)Field(pet,"prefs");
        prefs.scale = 4;
        prefs.focus = false;
        var strip = new Strip {id="custom_plugin:demo", frames=48, frameMs=33, original=true};
        using (var bitmap = new Bitmap(48*170,170))
        using (var data = new MemoryStream()) {
            using (var g = Graphics.FromImage(bitmap)) g.Clear(Color.CornflowerBlue);
            bitmap.Save(data, ImageFormat.Png);
            strip.png = Convert.ToBase64String(data.ToArray());
        }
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
        for (int i=0; i<96; i++) advance.Invoke(pet,null);
        Console.WriteLine("96 advances: {0} ms, {1} cached frames",watch.ElapsedMilliseconds,Resident(cache));
        Check(Resident(cache)<=6 && (int)Field(pet,"frame")==0, "Unbounded playback cache or wrong loop");
        prefs.dock="right";
        render.Invoke(pet,args);
        Check(!timer.Enabled && Resident(cache)==0 && Resident(Field(pet,"surfaces"))==1, "Dock should be static");
        prefs.dock="";
        render.Invoke(pet,args);
        Check(timer.Enabled && Resident(Field(pet,"surfaces"))==1, "Animation did not resume");
        type.GetMethod("ReleaseFrames",Private).Invoke(pet,null);
        Check(!timer.Enabled && Field(pet,"surfaces")==null, "Frames not released");
        Console.WriteLine("PASS");
    }
}
