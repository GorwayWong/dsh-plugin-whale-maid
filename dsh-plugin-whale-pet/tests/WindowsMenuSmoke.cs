// Compile alongside companion\WindowsPet.cs with /main:WindowsMenuSmoke.
// Run from the package root. Use a separate non-interactive desktop for the menus.
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

class WindowsMenuSmoke {
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, uint flags, uint access, IntPtr sa);
    [DllImport("user32.dll", SetLastError=true)]
    static extern bool SetThreadDesktop(IntPtr desk);

    class HostPipe : TextReader {
        public readonly ManualResetEvent Eof = new ManualResetEvent(false);
        public Thread Reader;
        public override string ReadLine() {
            Reader = Thread.CurrentThread;
            Eof.WaitOne();
            return null;
        }
    }

    static void Main() {
        var thread = new Thread(RunIsolated);
        thread.Start();
        thread.Join();
    }

    static void RunIsolated() {
        // Never switch the input desktop. The test process owns this handle until exit.
        var desk = CreateDesktop("WhaleMenuTest-" + Guid.NewGuid().ToString("N"),
            IntPtr.Zero, IntPtr.Zero, 0, 0xcf, IntPtr.Zero);
        if (desk == IntPtr.Zero || !SetThreadDesktop(desk)) {
            Console.Error.WriteLine("Test desktop unavailable: " + Marshal.GetLastWin32Error());
            Environment.ExitCode = 1;
            return;
        }
        try { Run(); }
        catch (Exception e) {
            Console.Error.WriteLine(e.GetType().Name + ": " + e.Message);
            Environment.ExitCode = 1;
        }
    }

    static void Run() {
        var pipe = new HostPipe();
        Console.SetIn(pipe);
        Application.ThreadException += delegate(object sender, ThreadExceptionEventArgs e) {
            Console.Error.WriteLine(e.Exception);
            Environment.ExitCode = 1;
        };
        var type = typeof(WindowsPet);
        const BindingFlags flags = BindingFlags.Instance | BindingFlags.NonPublic;
        using (var pet = (Form)Activator.CreateInstance(type, true)) {
            pet.BeginInvoke((Action)(() => {
                try { Exercise(pet, type, flags); }
                finally { pipe.Eof.Set(); }
            }));
            Application.Run();
        }
        if (pipe.Reader == null || !pipe.Reader.Join(3000)) throw new Exception("Reader did not exit");
        if (Environment.ExitCode == 0) Console.WriteLine("PASS: menu cycles, scale, inbox, docking, quiet mode");
    }

    static void Exercise(Form pet, Type type, BindingFlags flags) {
        var idle = new Strip { id = "idle", file = @"assets\builtin\idle\sheet.png", frames = 4, frameMs = 300 };
        var state = new State { action = "idle", packs = new[] { idle }, preferences = new Preferences() };
        type.GetMethod("Apply", flags).Invoke(pet, new object[] { state });
        if (!pet.Visible) throw new Exception("Run outside fullscreen");
        state.trial = "demo";
        state.packs = null;
        type.GetMethod("Apply", flags).Invoke(pet, new object[] { state });
        if ((string)type.GetField("lastTrial", flags).GetValue(pet) != "demo" ||
            !(bool)type.GetField("presented", flags).GetValue(pet)) throw new Exception("No first frame");
        state.trial = null;
        var menu = (ContextMenuStrip)type.GetField("menu", flags).GetValue(pet);
        var resize = (ToolStripMenuItem)menu.Items[0];
        for (int i = 0; i < 24; i++) {
            var left = new MouseEventArgs(MouseButtons.Left, 1, 64, 64, 0);
            type.GetMethod("OnMouseDown", flags).Invoke(pet, new object[] { left });
            type.GetMethod("OnMouseUp", flags).Invoke(pet, new object[] { left });
            var right = new MouseEventArgs(MouseButtons.Right, 1, 64, 64, 0);
            type.GetMethod("OnMouseUp", flags).Invoke(pet, new object[] { right });
            Application.DoEvents();
            if (!menu.Visible || !((ToolStripMenuItem)resize.DropDownItems[state.preferences.scale - 2]).Checked)
                throw new Exception("Menu state did not refresh");
            resize.ShowDropDown();
            Application.DoEvents();
            if (i % 2 == 0) {
                int target = (i / 2) % 3;
                resize.DropDownItems[target].PerformClick();
                if (state.preferences.scale != target + 2) throw new Exception("Resize failed");
            }
            menu.Close(ToolStripDropDownCloseReason.AppFocusChange);
            Application.DoEvents();
            if (menu.IsDisposed || menu.Visible || !pet.Visible || !pet.TopMost)
                throw new Exception("Pet did not survive menu dismissal");
        }
        state.inbox = new Inbox { pending = new [] {
            new Mail { id="one",alias="A",kind="approval" },new Mail { id="two",alias="B",kind="question" }
        } };
        state.preferences.dock="right";
        type.GetMethod("Apply", flags).Invoke(pet,new object[]{state});
        if(pet.Width>=128 || pet.Right!=Screen.FromControl(pet).WorkingArea.Right)throw new Exception("Dock failed "+pet.Bounds+" area "+Screen.FromControl(pet).WorkingArea+" origin "+type.GetField("location",flags).GetValue(pet));
        var box=(System.Drawing.Rectangle)type.GetField("mailBox",flags).GetValue(pet);
        if(box.IsEmpty) throw new Exception("Missing mailbox");
        type.GetMethod("OnMouseDown",flags).Invoke(pet,new object[]{new MouseEventArgs(MouseButtons.Left,1,box.X+3,box.Y+3,0)});
        Application.DoEvents();
        var inbox=(ContextMenuStrip)type.GetField("mailMenu",flags).GetValue(pet);
        if(!inbox.Visible || inbox.Items.Count!=3 || !inbox.Items[2].Text.StartsWith("B"))throw new Exception("Missing second request");
        inbox.Items[2].PerformClick();
        inbox.Close();
        state.preferences.quietUntil=long.MaxValue;
        type.GetMethod("Apply", flags).Invoke(pet,new object[]{state});
        if(!((System.Drawing.Rectangle)type.GetField("mailBox",flags).GetValue(pet)).IsEmpty) throw new Exception("Quiet leaked");
        state.preferences.dock="";
        state.preferences.quietUntil=0;
        type.GetMethod("Apply", flags).Invoke(pet,new object[]{state});
        if(pet.Width<128)throw new Exception("Restore failed");
    }
}
