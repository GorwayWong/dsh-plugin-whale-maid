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
    internal byte[] decoded;
    public int frames, frameMs, loops, storedFrames;
    public int[] durationsMs;
    public int[] frameOrder;
    public bool original;
    public Strip fallback;
}
public class Preferences {
    public int scale = 3;
    public bool bubbles = true, sound, focus;
    public long quietUntil;
    public string dock = "";
}
public class Mail : Notice { public string alias; public long at; }
public class Inbox { public Mail[] pending = new Mail[0], recent = new Mail[0]; public string reset; }
public class Notice { public string id, kind; }
public class State { public string trial; public int openRequest; public bool petClosed; public Strip[] packs; public Strip customPack; public string action; public Preferences preferences; public Notice notice; public Inbox inbox; }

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
    [DllImport("gdi32")] static extern bool BitBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, int op);
    FrameCache surfaces;
    readonly System.Windows.Forms.Timer displayChange = new System.Windows.Forms.Timer { Interval = 250 };
    readonly System.Windows.Forms.Timer rebound = new System.Windows.Forms.Timer { Interval = 30 };
    static readonly int[] bounce = { 0, 3, 4, 2, 0, -2, -1, 0 };
    int bounceIndex;
    readonly System.Windows.Forms.Timer animation = new System.Windows.Forms.Timer();
    readonly System.Diagnostics.Stopwatch playbackClock = new System.Diagnostics.Stopwatch();
    FrameTimeline timeline;
    readonly System.Windows.Forms.Timer gesture = new System.Windows.Forms.Timer { Interval = 1200 };
    string mailPose;
    readonly System.Windows.Forms.Timer fullscreenCheck = new System.Windows.Forms.Timer { Interval = 1000 };
    readonly ContextMenuStrip menu = new ContextMenuStrip();
    readonly WinEvent winEvent;
    readonly IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
    IntPtr foreground, foregroundHook, locationHook, desktopHook;
    IVirtualDesktopManager desktops;
    int shellMessage;
    bool pendingCheck, full, initialized, dragging, pressed;
    Preferences prefs = new Preferences { focus = true };
    Inbox inbox = new Inbox();
    readonly ContextMenuStrip mailMenu = new ContextMenuStrip();
    Rectangle mailBox;
    bool Docked { get { return prefs.dock == "left" || prefs.dock == "right"; } }
    static long Now { get { return (DateTime.UtcNow.Ticks - 621355968000000000L) / 10000; } }
    bool Quiet { get { return prefs.quietUntil > Now; } }
    bool HasMail { get { return prefs.bubbles && !Quiet && inbox.pending.Length > 0; } }
    string lastReset;
    Notice notice;
    string trial, lastTrial;
    bool presented;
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
        SetStyle(ControlStyles.Selectable, false);
        TopMost = true;
        ConfigureMenu();
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        var area = Screen.PrimaryScreen.WorkingArea;
        location = new Point(area.Right - 240, area.Bottom - 240);
        try {
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\DSH\WhalePet")) {
                if (key != null) {
                    object x = key.GetValue("X"), y = key.GetValue("Y");
                    if (x is int && y is int) location = new Point((int)x, (int)y);
                }
            }
        } catch (Exception e) { if (!PositionUnavailable(e)) throw; }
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
        displayChange.Tick += delegate {
            displayChange.Stop();
            if (!initialized || petClosed) return;
            Clamp();
            painted = null;
            QueueCheck();
        };
        rebound.Tick += delegate {
            if (++bounceIndex >= bounce.Length - 1 || full || petClosed || Docked || pressed) {
                rebound.Stop();
                bounceIndex = 0;
            }
            if (!petClosed) Present();
        };
        animation.Tick += delegate { Advance(); };
        gesture.Tick += delegate { gesture.Stop(); mailPose=null; RefreshFrames(); };
        // The shell can still report exclusive fullscreen during the foreground
        // event. It does not always send a second event when that state clears.
        fullscreenCheck.Tick += delegate { QueueCheck(); };
        var reader = new Thread(ReadHost) { IsBackground = true };
        reader.Start();
    }

    void ReadHost() {
        try {
            string line;
            while ((line = Console.ReadLine()) != null) {
                var state = json.Deserialize<State>(line);
                // Decode the pipe payload on its reader thread. Retain only the
                // compressed PNG, not a large UTF-16 base64 string as well.
                line = null;
                if (state.customPack != null && state.customPack.png != null) {
                    try { state.customPack.decoded = Convert.FromBase64String(state.customPack.png); }
                    catch (FormatException) { state.customPack.decoded = new byte[0]; }
                    state.customPack.png = null;
                }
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
        string previous = HasMail ? inbox.pending[0].id : null;
        prefs = state.preferences ?? prefs;
        if ((state.petClosed || Docked) && custom != null) {
            failed.Remove(custom);
            custom = null;
        }
        inbox = state.inbox ?? new Inbox();
        if (!HasMail || Docked) { gesture.Stop(); mailPose=null; }
        else if (previous!=inbox.pending[0].id) {
            mailPose=inbox.pending[0].kind=="approval" ? "wait_approval":"wait_reply";
            gesture.Stop();
            gesture.Start();
        }
        if (inbox.reset != null && inbox.reset != lastReset) {
            lastReset = inbox.reset;
            var area = Screen.PrimaryScreen.WorkingArea;
            location = new Point(area.Right - Math.Max(Width,240) - 24,area.Bottom - Math.Max(Height,240) - 24);
            painted = null;
            SavePosition();
        }
        if (mailMenu.Visible && mailMenu.Tag as string != MailRevision()) UpdateMailMenu();
        notice = state.notice;
        action = state.action;
        trial = state.trial;
        if (trial != null && trial != lastTrial) {
            ResetPlayback();
            painted = null;
        }
        if (!initialized || petClosed != state.petClosed) {
            petClosed = state.petClosed;
            initialized = true;
            if (petClosed) {
                fullscreenCheck.Stop();
                mailMenu.Close();
                menu.Close();
                Hide();
                ReleaseFrames();
                pressed = dragging = false;
                interaction = null;
                return;
            }
            RefreshVisibility(true);
        } else if (!full) RefreshFrames();
        ReportTrial();
        if (!petClosed && state.openRequest > acknowledgedRequest && (full || (Visible && surfaces != null))) {
            acknowledgedRequest = state.openRequest;
            Console.WriteLine("ready " + acknowledgedRequest + (full ? " fullscreen" : " window"));
        }
    }

    void OnWinEvent(IntPtr hook, uint type, IntPtr hwnd, int obj, int child, uint thread, uint time) {
        if (type == LocationChange && (hwnd != foreground || (obj != 0 && obj != -4) || child != 0)) return;
        QueueCheck();
    }
    void QueueCheck() {
        if (pendingCheck || petClosed || IsDisposed || Disposing || !IsHandleCreated) return;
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
        var petScreen = Screen.FromPoint(new Point(location.X + Width / 2, location.Y + Height / 2));
        bool hide = next != IntPtr.Zero && next != Handle &&
            Screen.FromHandle(next).DeviceName == petScreen.DeviceName && IsFullscreen(next);
        bool change = initial || hide != full;
        full = hide;
        fullscreenCheck.Enabled = hide;
        if (hide) {
            if (change) {
                menu.Close();
                mailMenu.Close();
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
            if (surfaces == null) return;
            if (!Visible) Show();
            if (IsIconic(Handle)) ShowWindow(Handle, 4); // SW_SHOWNOACTIVATE
            if (change || switched || !IsWindowVisible(Handle))
                SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, 0x53); // topmost, no move/size/activate
        }
        if (change) Console.WriteLine(hide ? "fullscreen" : "window");
    }
    void ResetPlayback() {
        animation.Stop();
        playbackClock.Reset();
        timeline = null;
        frame = 0;
    }
    void ReleaseFrames() {
        ResetPlayback();
        if (surfaces != null) surfaces.Dispose();
        surfaces = null;
        if (header != IntPtr.Zero) DeleteObject(header);
        header = IntPtr.Zero;
        painted = null;
        active = null;
    }
    void Clamp() {
        var center = new Point(location.X + Width / 2, location.Y + Height / 2);
        var area = Screen.FromPoint(dragging ? Cursor.Position : center).WorkingArea;
        location.X = Math.Max(area.Left, Math.Min(location.X, area.Right - Width));
        if (Docked && !dragging) location.X = prefs.dock == "left" ? area.Left : area.Right - Width;
        location.Y = Math.Max(area.Top, Math.Min(location.Y, area.Bottom - Height));
    }
    void ReportTrial() {
        if (trial == null || trial == lastTrial || full || !Visible || petClosed || Docked ||
            interaction != null || mailPose != null) return;
        lastTrial = trial;
        bool ok = presented && active != null && active.id == action;
        Console.WriteLine("trial " + trial + (ok ? " desktop" : " failed"));
    }
    void RefreshFrames() {
        if (petClosed || full) return;
        uint dpi = 96;
        try { dpi = GetDpiForWindow(Handle); } catch (EntryPointNotFoundException) { }
        int pixels = (int)Math.Round(64 * prefs.scale * (dpi == 0 ? 96 : dpi) / 96.0);
        if (SelectPlayableFrames(pixels)) { ReportTrial(); return; }

        // Nothing can be displayed on cold start. Closing releases the Host overlay.
        Console.Error.WriteLine("没有可播放的桌面伙伴动作，已回退到应用内显示。");
        Application.ExitThread();
    }

    bool SelectPlayableFrames(int pixels) {
        if (Docked) return TryFrames(tail, pixels);
        if (interaction != null) {
            if (TryAction(interaction, pixels)) return true;
            // A missing click clip must not mask subsequent work actions forever.
            interaction = null;
        }
        if (mailPose!=null && HasMail && TryAction(mailPose,pixels)) return true;
        if (TryAction(action, pixels) || TryAction("idle", pixels)) return true;
        foreach (var strip in packs.Values)
            if (TryVariants(strip, pixels)) return true;

        // Keep the last successfully rendered frames across an invalid catalog update.
        closeBox = Rectangle.Empty;
        return surfaces != null;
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

    static readonly Strip tail = new Strip { id = "tail" };
    // Timer callbacks may arrive late. Resolve the current pose directly, even
    // after several missed loops, instead of accumulating a delay on every tick.
    sealed class FrameTimeline {
        readonly long[] ends;
        readonly long period;
        readonly int loops;
        public int FirstDelay { get { return (int)ends[0]; } }

        public FrameTimeline(Strip strip, int count) {
            ends = new long[count];
            loops = strip.loops;
            var delays = strip.durationsMs;
            bool timed = delays != null && delays.Length == count;
            for (int i = 0; i < count; i++) {
                period += Math.Max(1, timed ? delays[i] : strip.frameMs);
                ends[i] = period;
            }
        }

        public int FrameAt(long elapsed, out int remaining) {
            if (loops > 0 && elapsed / period >= loops) {
                remaining = 0;
                return ends.Length - 1;
            }
            long position = elapsed % period;
            int index = 0;
            while (position >= ends[index]) index++;
            remaining = (int)(ends[index] - position);
            return index;
        }
    }

    // Only the active strip owns a decoder. Bound native pixels as well as the
    // number of handles. Repeated poses in a short clip share the same bitmap.
    sealed class FrameCache : IDisposable {
        const int Budget = 8 * 1024 * 1024;
        readonly Dictionary<int, IntPtr> frames = new Dictionary<int, IntPtr>();
        int replaceable, unique;
        readonly Strip strip;
        readonly int pixels, capacity;
        readonly bool original;
        readonly Size size;
        MemoryStream data;
        Image sheet;
        public readonly int Count;
        public readonly bool Tail;
        public int Resident { get { return frames.Count; } }

        public FrameCache(Strip source, int pixels, Size size, bool tail) {
            strip = source;
            this.pixels = pixels;
            this.size = size;
            Tail = tail;
            Count = tail ? 1 : strip.frameOrder == null ? strip.frames : strip.frameOrder.Length;
            long frameBytes = (long)size.Width * size.Height * 4;
            capacity = (int)Math.Max(1, Math.Min(48, Budget / frameBytes));
            original = strip.original || strip.file != null && Path.GetFileName(strip.file).Contains("-original-");
        }
        public void Prepare(WindowsPet owner, int start) {
            if (Tail) {
                using (var body = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppPArgb)) {
                    using (var g = Graphics.FromImage(body))
                        owner.DrawTail(g, size.Width, size.Height - size.Width);
                    ClearFaintPixels(body);
                    frames.Add(0, body.GetHbitmap(Color.FromArgb(0)));
                }
                return;
            }
            // Keep the stream alive for GDI+ without locking the installed file.
            data = new MemoryStream(strip.file != null ? File.ReadAllBytes(strip.file) : strip.decoded ?? Convert.FromBase64String(strip.png));
            sheet = Image.FromStream(data, false, true);
            int columns = strip.storedFrames > 0 ? strip.storedFrames : strip.frames;
            if (Count < 1 || columns < 1 || sheet.Width != sheet.Height * columns ||
                sheet.RawFormat.Guid != ImageFormat.Png.Guid)
                throw new InvalidDataException("动作条格式或尺寸错误");
            unique = Count;
            if (strip.frameOrder != null) {
                var poses = new HashSet<int>();
                foreach (int index in strip.frameOrder) {
                    if (index < 0 || index >= columns) throw new InvalidDataException("动作帧超出图像范围");
                    poses.Add(index);
                }
                unique = poses.Count;
            }
            if (Count <= 6 && unique <= capacity) {
                for (int i = 0; i < Count; i++) Get(i);
            } else Get(start);
        }
        public IntPtr Get(int position) {
            int index = Tail ? 0 : strip.frameOrder == null ? position : strip.frameOrder[position];
            IntPtr handle;
            if (frames.TryGetValue(index, out handle)) return handle;
            if (frames.Count >= capacity) {
                // FIFO misses every frame of a sequential loop larger than the
                // cache. Keep the first slots warm and stream through the last.
                DeleteObject(frames[replaceable]);
                frames.Remove(replaceable);
            }
            using (var bitmap = new Bitmap(size.Width, size.Height, PixelFormat.Format32bppPArgb)) {
                using (var g = Graphics.FromImage(bitmap)) {
                    g.InterpolationMode = original ? InterpolationMode.HighQualityBilinear : InterpolationMode.NearestNeighbor;
                    int side = sheet.Height;
                    g.DrawImage(sheet, new Rectangle((size.Width-pixels)/2, margin, pixels, pixels),
                                index * side, 0, side, side, GraphicsUnit.Pixel);
                }
                ClearFaintPixels(bitmap);
                handle = bitmap.GetHbitmap(Color.FromArgb(0));
            }
            frames.Add(index, handle);
            replaceable = index;
            if (frames.Count == unique) CloseSheet();
            return handle;
        }
        void CloseSheet() {
            if (sheet != null) sheet.Dispose();
            if (data != null) data.Dispose();
            sheet = null;
            data = null;
        }
        public void Dispose() {
            CloseSheet();
            foreach (var handle in frames.Values) DeleteObject(handle);
            frames.Clear();
        }
    }

    // The top margin is never occupied by the character. Replace that band
    // independently, including with transparent pixels when a notice expires.
    IntPtr header;
    readonly IntPtr headerDC = CreateCompatibleDC(IntPtr.Zero);
    void UpdateHeader(int width) {
        mailBox = closeBox = Rectangle.Empty;
        if (header == IntPtr.Zero && !HasMail && (Docked || notice == null)) return;
        IntPtr next = IntPtr.Zero;
        if (HasMail || !Docked) {
            using (var bitmap = new Bitmap(width, margin, PixelFormat.Format32bppPArgb)) {
                using (var g = Graphics.FromImage(bitmap)) {
                    if (HasMail) DrawSignal(g, width);
                    else closeBox = DrawNotice(g, width);
                }
                ClearFaintPixels(bitmap);
                next = bitmap.GetHbitmap(Color.FromArgb(0));
            }
        }
        if (header != IntPtr.Zero) DeleteObject(header);
        header = next;
    }

    static bool ImageFailure(Exception e) {
        return e is IOException || e is InvalidDataException || e is UnauthorizedAccessException ||
            e is FormatException || e is ArgumentException || e is OutOfMemoryException || e is ExternalException;
    }

    bool TryFrames(Strip strip, int pixels) {
        if (!Docked && failed.Contains(strip)) return false;
        string key = pixels + "/" + prefs.dock + "/" + prefs.bubbles + "/" + prefs.focus + "/" + Quiet + "/" +
            (HasMail ? inbox.pending[0].id + ":" + inbox.pending.Length : !Docked && notice != null ? notice.id : "");
        bool same = surfaces != null && surfaces.Tail == Docked && (Docked || strip == active);
        if (same && painted == key) return true;
        var dimensions = new Size(Math.Max(pixels, 208 * pixels / (64 * prefs.scale)), pixels + margin);
        if (Docked) {
            int unit = Math.Max(42, 44 * pixels / (64 * prefs.scale));
            dimensions = new Size(unit, unit + (HasMail ? margin : 0));
        }
        bool rebuild = !same || Size != dimensions;
        FrameCache next = null;
        try {
            if (rebuild) {
                next = new FrameCache(strip, pixels, dimensions, Docked);
                next.Prepare(this, same ? frame : 0);
            }
            UpdateHeader(dimensions.Width);
        } catch (Exception e) {
            if (next != null) next.Dispose();
            if (!ImageFailure(e)) throw;
            failed.Add(strip);
            Console.Error.WriteLine("跳过无法读取的动作 " + strip.id + "：" + e.Message);
            return false;
        }
        if (rebuild) {
            if (surfaces != null) surfaces.Dispose();
            surfaces = next;
            if (!same) ResetPlayback();
            active = Docked ? null : strip;
            Size = dimensions;
        }
        painted = key;
        Clamp();
        if (Location != location) Location = location;
        Present();
        if ((!same || (trial != null && trial != lastTrial)) && surfaces.Count > 1) {
            timeline = new FrameTimeline(active, surfaces.Count);
            animation.Interval = timeline.FirstDelay;
            playbackClock.Restart();
            animation.Start();
        }
        return true;
    }

    // Windows layered windows pass clicks through only where alpha is exactly zero.
    [ThreadStatic] static int[] alphaRow;
    static void ClearFaintPixels(Bitmap bitmap) {
        var bounds = new Rectangle(0, 0, bitmap.Width, bitmap.Height);
        var data = bitmap.LockBits(bounds, ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
        try {
            int width = bitmap.Width;
            if (alphaRow == null || alphaRow.Length < width) alphaRow = new int[width];
            var row = alphaRow;
            for (int y = 0; y < bitmap.Height; y++) {
                IntPtr start = IntPtr.Add(data.Scan0, y * data.Stride);
                Marshal.Copy(start, row, 0, width);
                for (int x = 0; x < width; x++)
                    if (((uint)row[x] >> 24) < 24) row[x] = 0;
                Marshal.Copy(row, 0, start, width);
            }
        } finally { bitmap.UnlockBits(data); }
    }

    void DrawTail(Graphics g,int size,int y) {
        var save = g.Save();
        g.TranslateTransform(0,y);
        g.ScaleTransform(size/44f,size/44f);
        g.FillEllipse(Brushes.AliceBlue,1,1,41,41);
        var points = new[] {new Point(4,9),new Point(17,12),new Point(22,20),new Point(28,11),
            new Point(39,8),new Point(35,20),new Point(26,24),new Point(26,35),new Point(19,35),
            new Point(18,25),new Point(8,20)};
        g.FillPolygon(Brushes.SkyBlue,points);
        g.DrawPolygon(Pens.MidnightBlue,points);
        g.Restore(save);
    }
    void DrawSignal(Graphics g,int width) {
        bool approval = inbox.pending[0].kind == "approval";
        int count = inbox.pending.Length;
        string label = count > 9 ? "9+" : count.ToString();
        if (!Docked) label = count == 1 ? (approval ? "待审批" : "待回复") : label+" 件等你";
        int w = Docked ? width : Math.Min(width, 40+(int)Math.Ceiling(g.MeasureString(label,SystemFonts.MessageBoxFont).Width));
        mailBox = new Rectangle((width-w)/2,0,w,margin-6);
        int x=mailBox.X+3, y=4;
        using (var path = new GraphicsPath()) {
            int l=mailBox.Left,r=mailBox.Right-1,b=mailBox.Bottom,c=width/2;
            path.AddArc(l,0,12,12,180,90);
            path.AddArc(r-12,0,12,12,270,90);
            path.AddArc(r-12,b-12,12,12,0,90);
            path.AddLines(new[]{new Point(c+5,b),new Point(c,b+5),new Point(c-5,b)});
            path.AddArc(l,b-12,12,12,90,90);
            path.CloseFigure();
            g.FillPath(Brushes.AliceBlue,path);
            g.DrawPath(Pens.SteelBlue,path);
        }
        if (approval) {
            g.FillRectangle(Brushes.Bisque,x+2,y,15,19);
            g.DrawRectangle(Pens.MidnightBlue,x+2,y,15,19);
            g.FillRectangle(Brushes.SteelBlue,x+5,y-2,9,5);
        } else {
            g.FillRectangle(Brushes.LightSkyBlue,x,y+5,19,13);
            g.DrawRectangle(Pens.MidnightBlue,x,y+5,19,13);
            g.DrawLines(Pens.MidnightBlue,new[]{new Point(x,y+5),new Point(x+10,y+12),new Point(x+19,y+5)});
        }
        g.DrawString(label,SystemFonts.MessageBoxFont,Brushes.MidnightBlue,x+21,Math.Max(0,(mailBox.Height-SystemFonts.MessageBoxFont.Height)/2));
    }
    Rectangle DrawNotice(Graphics g, int windowWidth) {
        if (!prefs.bubbles || Quiet || notice == null) return Rectangle.Empty;
        if (prefs.focus && notice.kind != "approval" && notice.kind != "question" &&
            notice.kind != "blocked" && notice.kind != "failed") return Rectangle.Empty;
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
        if (full || surfaces == null) return;
        var old = SelectObject(dc, surfaces.Get(frame));
        if (header != IntPtr.Zero) {
            var previous = SelectObject(headerDC, header);
            BitBlt(dc, 0, 0, Width, margin, headerDC, 0, 0, 0x00CC0020); // SRCCOPY
            SelectObject(headerDC, previous);
        }
        var origin = Point.Empty;
        var dimensions = Size;
        var blend = new Blend { alpha = 255, format = 1 };
        // Rebound is visual only. Never save the transient offsets as a dock position.
        var visual = location;
        if (bounceIndex != 0 && !Docked && !pressed) {
            var area = Screen.FromPoint(new Point(location.X + Width/2, location.Y + Height/2)).WorkingArea;
            visual.Y = Math.Max(area.Top, Math.Min(area.Bottom - Height,
                location.Y + bounce[bounceIndex] * Math.Max(1, (Height-margin)/192)));
        }
        presented = UpdateLayeredWindow(Handle, IntPtr.Zero, ref visual, ref dimensions, dc, ref origin, 0, ref blend, 2);
        SelectObject(dc, old);
    }
    void Advance() {
        if (!animation.Enabled || full || timeline == null) return;
        long elapsed = playbackClock.ElapsedMilliseconds;
        int remaining = RenderAt(elapsed);
        if (remaining > 0)
            animation.Interval = (int)Math.Max(1, remaining - (playbackClock.ElapsedMilliseconds - elapsed));
    }
    int RenderAt(long elapsed) {
        int remaining;
        int next = timeline.FrameAt(elapsed, out remaining);
        try {
            if (frame != next) {
                frame = next;
                Present();
            }
        }
        catch (Exception e) {
            if (!ImageFailure(e)) throw;
            failed.Add(active);
            ReleaseFrames();
            RefreshFrames();
            return 0;
        }
        if (remaining == 0) {
            animation.Stop();
            playbackClock.Stop();
            if (interaction == "interact_pet") { interaction = null; RefreshFrames(); }
        }
        return remaining;
    }

    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e);
        if (e.Button == MouseButtons.Left) {
            if (HasMail && mailBox.Contains(e.Location)) { OpenMail(); return; }
            if (Docked) { prefs.dock = ""; SavePrefs(); return; }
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
    // WinForms still reparents the dropdown after Closed returns. Keep one menu
    // for the form's lifetime, including when focus changes with a submenu open.
    string MailRevision() {
        var ids=new StringBuilder();
        foreach(var m in inbox.pending) ids.Append(m.id).Append(',');
        ids.Append('/');
        foreach(var m in inbox.recent) ids.Append(m.id).Append(',');
        return ids.ToString();
    }
    void UpdateMailMenu() {
        mailMenu.Tag=MailRevision();
        while (mailMenu.Items.Count > 0) {
            var old=mailMenu.Items[0];
            mailMenu.Items.RemoveAt(0);
            old.Dispose();
        }
        mailMenu.Items.Add("鲸鱼信箱 · "+inbox.pending.Length+" 件等你").Enabled=false;
        foreach(var list in new[]{inbox.pending,inbox.recent}) {
            if (list == inbox.recent && list.Length>0) {
                mailMenu.Items.Add(new ToolStripSeparator());
                mailMenu.Items.Add("最近结束").Enabled=false;
            }
            foreach(var m in list) {
                string id=m.id;
                string text=m.kind=="approval"?"待审批":m.kind=="question"?"待回复":
                    m.kind=="completed"?"已完成":m.kind=="blocked"?"受阻":"失败";
                string time=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(m.at).ToLocalTime().ToString("HH:mm");
                mailMenu.Items.Add(m.alias+"  "+text+"    "+time+"  ›",null,delegate { Console.WriteLine("navigate "+id); });
            }
        }
    }
    void OpenMail() {
        UpdateMailMenu();
        SetForegroundWindow(Handle);
        mailMenu.Show(Cursor.Position);
    }
    static bool PositionUnavailable(Exception error) {
        return error is System.Security.SecurityException || error is UnauthorizedAccessException || error is IOException;
    }
    void SavePosition() {
        try {
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\DSH\WhalePet")) {
                if (key == null) return;
                key.SetValue("X", location.X);
                key.SetValue("Y", location.Y);
            }
        } catch (Exception e) { if (!PositionUnavailable(e)) throw; }
    }
    void ConfigureMenu() {
        var resize = new ToolStripMenuItem("调整大小");
        var labels = new[] { "小 · 2×", "标准 · 3×", "大 · 4×" };
        for (int i = 0; i < labels.Length; i++) {
            int scale = i + 2;
            var item = new ToolStripMenuItem(labels[i]);
            item.Click += delegate {
                if (prefs.scale == scale) return;
                prefs.scale = scale;
                SavePrefs();
            };
            resize.DropDownItems.Add(item);
        }
        menu.Items.Add(resize);
        var inboxItem=menu.Items.Add("鲸鱼信箱",null,delegate { BeginInvoke((Action)OpenMail); });
        var rest=menu.Items.Add("安静 30 分钟",null,delegate { prefs.quietUntil=Quiet ? 0 : Now+1800000; SavePrefs(); });
        var dock=menu.Items.Add("贴边收起",null,delegate {
            var area=Screen.FromControl(this).WorkingArea;
            prefs.dock=Docked?"":location.X+Width/2<area.Left+area.Width/2?"left":"right";
            SavePrefs();
        });
        var focus=(ToolStripMenuItem)menu.Items.Add("专注模式",null,delegate {
            prefs.focus=!prefs.focus || !prefs.bubbles; prefs.bubbles=true; SavePrefs();
        });
        var bubbles = (ToolStripMenuItem)menu.Items.Add("工作提醒气泡", null, delegate { prefs.bubbles = !prefs.bubbles; SavePrefs(); });
        var sound = (ToolStripMenuItem)menu.Items.Add("互动音效", null, delegate { prefs.sound = !prefs.sound; SavePrefs(); });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("动作工坊",null,delegate { Console.WriteLine("navigate workshop"); });
        menu.Items.Add("桌宠设置",null,delegate { Console.WriteLine("navigate settings"); });
        menu.Items.Add("关闭桌面伙伴", null, delegate { Console.WriteLine("close-pet"); });
        menu.Opening += delegate {
            inboxItem.Text="鲸鱼信箱 · "+inbox.pending.Length;
            rest.Text=Quiet?"结束休息":"安静 30 分钟";
            dock.Text=Docked?"恢复显示":"贴边收起";
            focus.Checked=prefs.bubbles && prefs.focus;
            for (int i = 0; i < resize.DropDownItems.Count; i++)
                ((ToolStripMenuItem)resize.DropDownItems[i]).Checked = prefs.scale == i + 2;
            bubbles.Checked = prefs.bubbles;
            sound.Checked = prefs.sound;
        };
        menu.Closed += delegate {
            if (IsHandleCreated && !Disposing) PostMessage(Handle, 0, IntPtr.Zero, IntPtr.Zero);
        };
    }

    protected override void OnMouseUp(MouseEventArgs e) {
        base.OnMouseUp(e);
        if (e.Button == MouseButtons.Right) {
            SetForegroundWindow(Handle);
            menu.Show(this, e.Location);
            return;
        }
        if (!pressed || e.Button != MouseButtons.Left) return;
        Console.WriteLine("wake");
        pressed = Capture = false;
        if (dragging) {
            var area=Screen.FromPoint(Cursor.Position).WorkingArea;
            int threshold=Math.Max(16, (Height-margin)/(4*prefs.scale));
            prefs.dock=location.X-area.Left<=threshold?"left":area.Right-location.X-Width<=threshold?"right":"";
            if (!Docked && !Quiet && SystemInformation.IsMenuAnimationEnabled) {
                bounceIndex = 0;
                rebound.Start();
            }
            SavePosition();
            Console.WriteLine("prefs " + new JavaScriptSerializer().Serialize(prefs));
            interaction = null;
        } else {
            interaction = "interact_pet";
            if (prefs.sound && !Quiet) System.Media.SystemSounds.Asterisk.Play();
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
            displayChange.Stop();
            displayChange.Start();
        }
    }
    protected override void Dispose(bool disposing) {
        if (disposing && !IsDisposed) {
            initialized = false;
            displayChange.Dispose();
            rebound.Dispose();
            fullscreenCheck.Dispose();
            if (IsHandleCreated) DeregisterShellHookWindow(Handle);
            if (foregroundHook != IntPtr.Zero) UnhookWinEvent(foregroundHook);
            if (locationHook != IntPtr.Zero) UnhookWinEvent(locationHook);
            if (desktopHook != IntPtr.Zero) UnhookWinEvent(desktopHook);
            menu.Dispose();
            mailMenu.Dispose();
            ReleaseFrames();
            animation.Dispose();
            gesture.Dispose();
            DeleteDC(headerDC);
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
