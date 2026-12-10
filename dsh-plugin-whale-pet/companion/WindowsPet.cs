// Compiles with the system .NET Framework compiler on Windows 10/11.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

public class Strip {
    public string id, file, png;
    public int frames, frameMs, loops, storedFrames;
    public int[] frameOrder;
    public bool original;
    public Strip fallback;
}
public class Preferences { public int scale = 3; public bool bubbles = true, sound; }
public class Notice { public string id, kind; }
public class State { public int openRequest; public bool petClosed; public Strip[] packs; public Strip customPack; public string action; public Preferences preferences; public Notice notice; }

[ComImport, Guid("A5CD92FF-29BE-454C-8D04-D82879FB3F1B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVirtualDesktopManager {
    [PreserveSig] int IsWindowOnCurrentVirtualDesktop(IntPtr window, [MarshalAs(UnmanagedType.Bool)] out bool current);
    [PreserveSig] int GetWindowDesktopId(IntPtr window, out Guid desktop);
    [PreserveSig] int MoveWindowToDesktop(IntPtr window, ref Guid desktop);
}

class WindowsPet : Form {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential, Pack=1)] struct Blend { public byte op, flags, alpha, format; }
    delegate void WinEvent(IntPtr hook, uint type, IntPtr window, int obj, int child, uint thread, uint time);
    [DllImport("user32")] static extern IntPtr SetWinEventHook(uint first, uint last, IntPtr module, WinEvent callback, uint process, uint thread, uint flags);
    [DllImport("user32")] static extern bool UnhookWinEvent(IntPtr hook);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wp, IntPtr lp);
    [DllImport("user32")] static extern bool RegisterShellHookWindow(IntPtr window);
    [DllImport("user32")] static extern bool DeregisterShellHookWindow(IntPtr window);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern int RegisterWindowMessage(string message);
    [DllImport("shell32")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
    [DllImport("user32")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32")] static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32")] static extern bool SetProcessDPIAware();
    [DllImport("user32")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32")] static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr screen, ref Point pos, ref Size size, IntPtr src, ref Point origin, uint key, ref Blend blend, uint flags);
    [DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32")] static extern bool DeleteDC(IntPtr dc);

    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    readonly Dictionary<string, Strip> packs = new Dictionary<string, Strip>();
    readonly HashSet<Strip> failed = new HashSet<Strip>();
    List<IntPtr> surfaces = new List<IntPtr>();
    readonly System.Windows.Forms.Timer animation = new System.Windows.Forms.Timer();
    readonly WinEvent winEvent;
    readonly IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
    IntPtr foreground, foregroundHook, locationHook, desktopHook;
    IVirtualDesktopManager desktops;
    int shellMessage;
    bool pendingCheck, full, initialized, dragging, pressed;
    Preferences prefs = new Preferences();
    Notice notice;
    string action = "idle", interaction, painted;
    Strip active, custom;
    int frame, acknowledgedRequest;
    Point location, pressAt, pressLocation;
    bool petClosed;
    Rectangle closeBox;
    const uint Foreground = 3, LocationChange = 0x800B, DesktopSwitch = 0x20;
    const int margin = 32;

    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams {
        get {
            var p = base.CreateParams;
            p.ExStyle |= 0x80000 | 0x08000000 | 0x80; // layered, no activate, tool window
            return p;
        }
    }

    WindowsPet() {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        var area = Screen.PrimaryScreen.WorkingArea;
        location = new Point(area.Right - 240, area.Bottom - 240);
        using (var key = Registry.CurrentUser.OpenSubKey(@"Software\DSH\WhalePet")) {
            if (key != null) location = new Point((int)(key.GetValue("X") ?? location.X), (int)(key.GetValue("Y") ?? location.Y));
        }
        Location = location;
        var hwnd = Handle;
        try {
            desktops = (IVirtualDesktopManager)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("AA509086-5CA9-4C25-8F95-589D3C07B48A")));
        } catch (COMException) { }
        shellMessage = RegisterWindowMessage("SHELLHOOK");
        RegisterShellHookWindow(hwnd);
        winEvent = OnWinEvent;
        foregroundHook = SetWinEventHook(Foreground, Foreground, IntPtr.Zero, winEvent, 0, 0, 0);
        desktopHook = SetWinEventHook(DesktopSwitch, DesktopSwitch, IntPtr.Zero, winEvent, 0, 0, 0);
        animation.Tick += delegate { Advance(); };
        var reader = new Thread(ReadHost) { IsBackground = true };
        reader.Start();
    }

    void ReadHost() {
        try {
            string line;
            while ((line = Console.ReadLine()) != null) {
                var state = json.Deserialize<State>(line);
                // Back-pressure the reader while the UI applies a catalog change.
                Invoke((Action)(() => Apply(state)));
            }
        } catch (Exception e) { Console.Error.WriteLine(e.Message); }
        if (!IsDisposed && IsHandleCreated) BeginInvoke((Action)Application.ExitThread);
    }

    void Apply(State state) {
        if (state.packs != null) {
            packs.Clear();
            failed.Clear();
            foreach (var item in state.packs) packs[item.id] = item;
            painted = null;
        }
        if (custom != null && (state.customPack != null || custom.id != state.action)) failed.Remove(custom);
        if (state.customPack != null) {
            custom = state.customPack;
            painted = null;
        } else if (custom != null && custom.id != state.action) custom = null;
        prefs = state.preferences ?? prefs;
        notice = state.notice;
        action = state.action;
        if (!initialized || petClosed != state.petClosed) {
            petClosed = state.petClosed;
            initialized = true;
            if (petClosed) {
                Hide();
                ReleaseFrames();
                pressed = dragging = false;
                interaction = null;
                return;
            }
            RefreshVisibility(true);
        } else if (!full) RefreshFrames();
        if (!petClosed && state.openRequest > acknowledgedRequest && (full || (Visible && surfaces.Count > 0))) {
            acknowledgedRequest = state.openRequest;
            Console.WriteLine("ready " + acknowledgedRequest + (full ? " fullscreen" : " window"));
        }
    }

    void OnWinEvent(IntPtr hook, uint type, IntPtr hwnd, int obj, int child, uint thread, uint time) {
        if (type == LocationChange && (hwnd != foreground || (obj != 0 && obj != -4) || child != 0)) return;
        QueueCheck();
    }
    void QueueCheck() {
        if (pendingCheck || IsDisposed || !IsHandleCreated) return;
        pendingCheck = true;
        BeginInvoke((Action)(() => { pendingCheck = false; if (initialized) RefreshVisibility(false); }));
    }
    static bool IsFullscreen(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero || !IsWindowVisible(hwnd) || IsIconic(hwnd)) return false;
        var name = new StringBuilder(128);
        GetClassName(hwnd, name, name.Capacity);
        switch (name.ToString()) {
            case "Progman": case "WorkerW": case "Shell_TrayWnd": case "Shell_SecondaryTrayWnd":
            case "MultitaskingViewFrame": case "TaskSwitcherWnd": return false;
        }
        int notificationState;
        if (SHQueryUserNotificationState(out notificationState) == 0 && notificationState == 3)
            return true; // QUNS_RUNNING_D3D_FULL_SCREEN (exclusive Direct3D).
        // Compare the client area, excluding non-client borders and title bars.
        Rect r;
        if (!GetClientRect(hwnd, out r)) return false;
        var pt = Point.Empty;
        if (!ClientToScreen(hwnd, ref pt)) return false;
        var screen = Screen.FromHandle(hwnd).Bounds;
        return pt.X <= screen.Left && pt.Y <= screen.Top &&
            pt.X + r.right >= screen.Right && pt.Y + r.bottom >= screen.Bottom;
    }
    void RefreshVisibility(bool initial) {
        if (petClosed) return;
        var next = GetForegroundWindow();
        bool switched = next != foreground;
        if (switched) {
            if (locationHook != IntPtr.Zero) UnhookWinEvent(locationHook);
            foreground = next;
            uint pid = 0;
            uint tid = next == IntPtr.Zero ? 0 : GetWindowThreadProcessId(next, out pid);
            locationHook = tid == 0 ? IntPtr.Zero : SetWinEventHook(LocationChange, LocationChange, IntPtr.Zero, winEvent, pid, tid, 0);
        }
        bool hide = next != Handle && IsFullscreen(next);
        bool change = initial || hide != full;
        full = hide;
        if (hide) {
            if (change) {
                animation.Stop();
                Hide();
                ReleaseFrames();
                pressed = dragging = false;
                interaction = null;
            }
        } else {
            if (desktops != null && next != IntPtr.Zero) {
                bool current;
                Guid desktop;
                if (desktops.IsWindowOnCurrentVirtualDesktop(Handle, out current) == 0 && !current &&
                    desktops.GetWindowDesktopId(next, out desktop) == 0 && desktop != Guid.Empty)
                    desktops.MoveWindowToDesktop(Handle, ref desktop);
            }
            if (change || painted == null) RefreshFrames();
            if (surfaces.Count == 0) return;
            if (!Visible) Show();
            if (IsIconic(Handle)) ShowWindow(Handle, 4); // SW_SHOWNOACTIVATE
            if (change || switched || !IsWindowVisible(Handle))
                SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x53); // topmost, no move/size/activate
        }
        if (change) Console.WriteLine(hide ? "fullscreen" : "window");
    }
    void ReleaseFrames() {
        animation.Stop();
        DeleteFrames(surfaces);
        painted = null;
        active = null;
        frame = 0;
    }
    void Clamp() {
        var area = Screen.FromPoint(new Point(location.X + Width / 2, location.Y + Height / 2)).WorkingArea;
        location.X = Math.Max(area.Left, Math.Min(location.X, area.Right - Width));
        location.Y = Math.Max(area.Top, Math.Min(location.Y, area.Bottom - Height));
    }
    static void DeleteFrames(List<IntPtr> frames) {
        foreach (var handle in new HashSet<IntPtr>(frames)) DeleteObject(handle);
        frames.Clear();
    }

    void RefreshFrames() {
        if (petClosed || full) return;
        uint dpi = 96;
        try { dpi = GetDpiForWindow(Handle); } catch (EntryPointNotFoundException) { }
        int pixels = (int)Math.Round(64 * prefs.scale * (dpi == 0 ? 96 : dpi) / 96.0);
        if (SelectPlayableFrames(pixels)) return;

        // Nothing can be displayed on cold start. Closing releases the Host overlay.
        Console.Error.WriteLine("没有可播放的桌面伙伴动作，已回退到应用内显示。");
        Application.ExitThread();
    }

    bool SelectPlayableFrames(int pixels) {
        if (interaction != null) {
            if (TryAction(interaction, pixels)) return true;
            // A missing click clip must not mask subsequent work actions forever.
            interaction = null;
        }
        if (TryAction(action, pixels) || TryAction("idle", pixels)) return true;
        foreach (var strip in packs.Values)
            if (TryVariants(strip, pixels)) return true;

        // Keep the last successfully rendered frames across an invalid catalog update.
        closeBox = Rectangle.Empty;
        return surfaces.Count > 0;
    }

    bool TryAction(string id, int pixels) {
        Strip strip = null;
        if (custom != null && custom.id == id) strip = custom;
        else if (id != null) packs.TryGetValue(id, out strip);
        return strip != null && TryVariants(strip, pixels);
    }

    bool TryVariants(Strip strip, int pixels) {
        return TryFrames(strip, pixels) || (strip.fallback != null && TryFrames(strip.fallback, pixels));
    }

    bool TryFrames(Strip strip, int pixels) {
        if (failed.Contains(strip)) return false;
        string key = strip.id + "/" + pixels + "/" + (prefs.bubbles && notice != null ? notice.id : "");
        if (strip == active && painted == key) return true;

        var dimensions = new Size(Math.Max(pixels, 208 * pixels / (64 * prefs.scale)), pixels + margin);
        var next = new List<IntPtr>();
        Rectangle nextClose = Rectangle.Empty;
        try {
            using (Stream stream = strip.file != null ? (Stream)File.OpenRead(strip.file) : new MemoryStream(Convert.FromBase64String(strip.png)))
            using (var sheet = Image.FromStream(stream, false, true)) {
                int columns = strip.storedFrames > 0 ? strip.storedFrames : strip.frames;
                if (columns < 1 || sheet.Width % columns != 0 || sheet.Width / columns != sheet.Height ||
                    sheet.RawFormat.Guid != ImageFormat.Png.Guid)
                    throw new InvalidDataException("动作条格式或尺寸错误");
                int side = sheet.Height;
                int count = strip.frameOrder == null ? strip.frames : strip.frameOrder.Length;
                if (count == 0) throw new InvalidDataException("动作条没有帧");
                bool original = strip.original || strip.file != null && Path.GetFileName(strip.file).Contains("-original-");
                var prepared = new Dictionary<int, IntPtr>();
                for (int i = 0; i < count; i++) {
                    int index = strip.frameOrder == null ? i : strip.frameOrder[i];
                    if (index < 0 || index >= columns) throw new InvalidDataException("动作帧超出图像范围");
                    IntPtr handle;
                    if (!prepared.TryGetValue(index, out handle)) {
                        using (var bitmap = new Bitmap(dimensions.Width, dimensions.Height, PixelFormat.Format32bppPArgb))
                        {
                            using (var g = Graphics.FromImage(bitmap)) {
                                g.InterpolationMode = original ? InterpolationMode.HighQualityBilinear : InterpolationMode.NearestNeighbor;
                                g.DrawImage(sheet, new Rectangle((dimensions.Width-pixels)/2, margin, pixels, pixels),
                                    index * side, 0, side, side, GraphicsUnit.Pixel);
                                nextClose = DrawNotice(g, dimensions.Width);
                            }
                            ClearFaintPixels(bitmap);
                            handle = bitmap.GetHbitmap(Color.FromArgb(0));
                            prepared.Add(index, handle);
                        }
                    }
                    next.Add(handle);
                }
            }
        } catch (Exception e) {
            DeleteFrames(next);
            // GDI+ can report malformed images as OutOfMemoryException or ExternalException.
            if (!(e is IOException || e is InvalidDataException || e is UnauthorizedAccessException ||
                e is FormatException || e is ArgumentException || e is OutOfMemoryException || e is ExternalException)) throw;
            failed.Add(strip);
            Console.Error.WriteLine("跳过无法读取的动作 " + strip.id + "：" + e.Message);
            return false;
        }

        // Refresh the bitmaps without resetting the playback clock of the same strip.
        bool sameAnimation = strip == active;
        if (sameAnimation) DeleteFrames(surfaces);
        else ReleaseFrames();
        surfaces = next;
        active = strip;
        painted = key;
        closeBox = nextClose;
        Size = dimensions;
        Clamp();
        Present();
        if (!sameAnimation && surfaces.Count > 1) {
            animation.Interval = Math.Max(1, strip.frameMs);
            animation.Start();
        }
        return true;
    }

    // Windows layered windows pass clicks through only where alpha is exactly zero.
    static void ClearFaintPixels(Bitmap bitmap) {
        var bounds = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        var data = bitmap.LockBits(bounds, ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
        try {
            var row = new int[bitmap.Width];
            for (int y = 0; y < bitmap.Height; y++) {
                IntPtr start = IntPtr.Add(data.Scan0, y * data.Stride);
                Marshal.Copy(start, row, 0, row.Length);
                for (int x = 0; x < row.Length; x++)
                    if (((uint)row[x] >> 24) < 24) row[x] = 0;
                Marshal.Copy(row, 0, start, row.Length);
            }
        } finally { bitmap.UnlockBits(data); }
    }

    Rectangle DrawNotice(Graphics g, int windowWidth) {
        if (!prefs.bubbles || notice == null) return Rectangle.Empty;
        string label;
        switch (notice.kind) {
            case "searching-web": label = "正在搜索网页"; break;
            case "running-command": label = "正在执行命令"; break;
            case "writing-file": label = "正在写文件"; break;
            case "approval": label = "有操作需要审批"; break;
            case "question": label = "请到会话中选择或回复"; break;
            case "completed": label = "工作已完成"; break;
            case "blocked": label = "工作受阻"; break;
            case "tool-error": label = "工具执行出错"; break;
            default: label = "本轮执行遇到问题"; break;
        }
        bool dismissible = notice.kind == "completed" || notice.kind == "failed" || notice.kind == "blocked" || notice.kind == "tool-error";
        int width = Math.Min(windowWidth - 2, (int)Math.Ceiling(g.MeasureString(label, SystemFonts.MessageBoxFont).Width) + (dismissible ? 32 : 12));
        var box = new Rectangle((windowWidth-width)/2, 2, width, margin-5);
        g.FillRectangle(Brushes.AliceBlue, box);
        g.DrawRectangle(Pens.SlateGray, box);
        g.DrawString(label, SystemFonts.MessageBoxFont, Brushes.MidnightBlue, box.X+5, box.Y+5);
        if (dismissible) {
            var close = new Rectangle(box.Right-22, box.Y, 22, box.Height);
            g.DrawString("×", SystemFonts.MessageBoxFont, Brushes.MidnightBlue, close.X+4, box.Y+5);
            return close;
        }
        return Rectangle.Empty;
    }
    void Present() {
        if (full || surfaces.Count == 0) return;
        var old = SelectObject(dc, surfaces[frame % surfaces.Count]);
        var origin = Point.Empty;
        var dimensions = Size;
        var blend = new Blend { alpha = 255, format = 1 };
        UpdateLayeredWindow(Handle, IntPtr.Zero, ref location, ref dimensions, dc, ref origin, 0, ref blend, 2);
        SelectObject(dc, old);
    }
    void Advance() {
        if (full || surfaces.Count == 0) return;
        if (active.loops > 0 && frame + 1 >= active.loops * surfaces.Count) {
            animation.Stop();
            if (interaction == "interact_pet") { interaction = null; RefreshFrames(); }
            return;
        }
        frame = active.loops == 0 ? (frame + 1) % surfaces.Count : frame + 1;
        Present();
    }

    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Left) {
            if (notice != null && closeBox.Contains(e.Location)) { Console.WriteLine("dismiss " + notice.id); return; }
            pressed = Capture = true;
            pressAt = Cursor.Position;
            pressLocation = location;
        }
    }
    void SavePrefs() {
        Console.WriteLine("prefs " + new JavaScriptSerializer().Serialize(prefs));
        RefreshFrames();
    }
    protected override void OnMouseMove(MouseEventArgs e) {
        base.OnMouseMove(e);
        if (!pressed) return;
        var cursor = Cursor.Position;
        int dx = cursor.X-pressAt.X, dy = cursor.Y-pressAt.Y;
        if (!dragging && Math.Abs(dx)+Math.Abs(dy) < 5) return;
        if (!dragging) { Console.WriteLine("wake"); dragging = true; interaction = "interact_drag"; RefreshFrames(); }
        location = new Point(pressLocation.X+dx, pressLocation.Y+dy);
        Clamp();
        Present();
    }
    protected override void OnMouseUp(MouseEventArgs e) {
        base.OnMouseUp(e);
        if (e.Button == MouseButtons.Right) {
            var menu = new ContextMenuStrip();
            var resize = new ToolStripMenuItem("调整大小");
            var labels = new[] { "小 · 2×", "标准 · 3×", "大 · 4×" };
            for (int i = 0; i < labels.Length; i++) {
                int scale = i + 2;
                var item = new ToolStripMenuItem(labels[i]);
                item.Checked = prefs.scale == scale;
                item.Click += delegate {
                    if (prefs.scale == scale) return;
                    prefs.scale = scale;
                    SavePrefs();
                };
                resize.DropDownItems.Add(item);
            }
            menu.Items.Add(resize);
            ((ToolStripMenuItem)menu.Items.Add("工作提醒气泡", null, delegate { prefs.bubbles = !prefs.bubbles; SavePrefs(); })).Checked = prefs.bubbles;
            ((ToolStripMenuItem)menu.Items.Add("互动音效", null, delegate { prefs.sound = !prefs.sound; SavePrefs(); })).Checked = prefs.sound;
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("关闭桌面伙伴", null, delegate { Console.WriteLine("close-pet"); });
            menu.Closed += delegate {
                PostMessage(Handle, 0, IntPtr.Zero, IntPtr.Zero);
                menu.Dispose();
            };
            SetForegroundWindow(Handle);
            menu.Show(this, e.Location);
            return;
        }
        if (!pressed || e.Button != MouseButtons.Left) return;
        Console.WriteLine("wake");
        pressed = Capture = false;
        if (dragging) {
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\DSH\WhalePet")) {
                key.SetValue("X", location.X); key.SetValue("Y", location.Y);
            }
            interaction = null;
        } else {
            interaction = "interact_pet";
            if (prefs.sound) System.Media.SystemSounds.Asterisk.Play();
        }
        dragging = false;
        painted = null;
        RefreshFrames();
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x21) { m.Result = new IntPtr(3); return; } // MA_NOACTIVATE
        base.WndProc(ref m);
        if (initialized && shellMessage != 0 && m.Msg == shellMessage) {
            int code = m.WParam.ToInt32();
            if (code == 4 || code == 0x8004 || code == 0x35 || code == 0x36) QueueCheck();
        }
        if (initialized && (m.Msg == 0x7E || m.Msg == 0x1A || m.Msg == 0x02E0)) {
            painted = null;
            QueueCheck();
        }
    }
    protected override void Dispose(bool disposing) {
        if (disposing) {
            if (IsHandleCreated) DeregisterShellHookWindow(Handle);
            if (foregroundHook != IntPtr.Zero) UnhookWinEvent(foregroundHook);
            if (locationHook != IntPtr.Zero) UnhookWinEvent(locationHook);
            if (desktopHook != IntPtr.Zero) UnhookWinEvent(desktopHook);
            ReleaseFrames();
            animation.Dispose();
            DeleteDC(dc);
        }
        base.Dispose(disposing);
    }
    [STAThread] static void Main() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
        // winexe has inherited pipes but no attached console/code page.
        var utf8 = new UTF8Encoding(false);
        Console.SetIn(new StreamReader(Console.OpenStandardInput(), utf8));
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), utf8) { AutoFlush = true });
        using (var pet = new WindowsPet()) Application.Run();
    }
}
