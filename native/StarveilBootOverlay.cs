using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using SD = System.Drawing;
using WF = System.Windows.Forms;
using SWM = System.Windows.Media;
using SWME = System.Windows.Media.Effects;
using SWC = System.Windows.Controls;

namespace StarveilBootOverlay
{
    internal static class Native
    {
        public const int GWL_EXSTYLE = -20;
        public const int GWLP_HWNDPARENT = -8;

        public const uint GW_HWNDPREV = 3;
        public const uint GW_OWNER = 4;
        public const uint GA_ROOT = 2;

        public const long WS_EX_TRANSPARENT = 0x20L;
        public const long WS_EX_TOOLWINDOW = 0x80L;
        public const long WS_EX_TOPMOST = 0x8L;
        public const long WS_EX_APPWINDOW = 0x40000L;
        public const long WS_EX_LAYERED = 0x80000L;
        public const long WS_EX_NOACTIVATE = 0x08000000L;

        public const int WS_CHILD = 0x40000000;
        public const int WS_VISIBLE = 0x10000000;

        public const uint LWA_ALPHA = 0x2;

        public const uint SWP_NOSIZE = 0x0001;
        public const uint SWP_NOMOVE = 0x0002;
        public const uint SWP_NOZORDER = 0x0004;
        public const uint SWP_NOACTIVATE = 0x0010;
        public const uint SWP_NOOWNERZORDER = 0x0200;

        public const int SW_HIDE = 0;
        public const int SW_SHOWNOACTIVATE = 4;

        public const int WM_MOUSEACTIVATE = 0x0021;
        public const int WM_LBUTTONDOWN = 0x0201;
        public const int MA_NOACTIVATE = 3;

        public const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        public const uint EVENT_SYSTEM_MINIMIZESTART = 0x0016;
        public const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
        public const uint EVENT_OBJECT_DESTROY = 0x8001;
        public const uint EVENT_OBJECT_SHOW = 0x8002;
        public const uint EVENT_OBJECT_HIDE = 0x8003;
        public const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;

        public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        public const int DWMWA_CLOAKED = 14;

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        public delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);
        public delegate void WinEventProc(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

        [DllImport("user32.dll")]
        public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsHungAppWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll")]
        public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
        private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongW")]
        private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

        public static IntPtr GetWindowLongPtrSafe(IntPtr hWnd, int nIndex)
        {
            if (IntPtr.Size == 8) return GetWindowLongPtr64(hWnd, nIndex);
            return new IntPtr(GetWindowLong32(hWnd, nIndex));
        }

        public static IntPtr SetWindowLongPtrSafe(IntPtr hWnd, int nIndex, IntPtr value)
        {
            if (IntPtr.Size == 8) return SetWindowLongPtr64(hWnd, nIndex, value);
            return new IntPtr(SetWindowLong32(hWnd, nIndex, value.ToInt32()));
        }

        [DllImport("user32.dll")]
        public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

        [DllImport("user32.dll")]
        public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        public static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventProc lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

        [DllImport("user32.dll")]
        public static extern bool UnhookWinEvent(IntPtr hWinEventHook);

        [DllImport("user32.dll")]
        public static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr lprcClip, MonitorEnumProc lpfnEnum, IntPtr dwData);

        [DllImport("user32.dll")]
        public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        [DllImport("user32.dll")]
        public static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);

        public const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        public const uint STILL_ACTIVE = 259;
        public const int ERROR_ACCESS_DENIED = 5;
        public const int QUNS_BUSY = 2;
        public const int QUNS_RUNNING_D3D_FULL_SCREEN = 3;
        public const int QUNS_PRESENTATION_MODE = 4;
        public const int VK_ESCAPE = 0x1B;

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern short GetAsyncKeyState(int vKey);

        public static bool IsEscapePressed()
        {
            return (GetAsyncKeyState(VK_ESCAPE) & 0x8000) != 0;
        }

        public static bool IsTargetForeground(IntPtr targetHwnd, IntPtr hostHwnd)
        {
            if (targetHwnd == IntPtr.Zero) return false;
            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            return fg == targetHwnd || fg == hostHwnd || GetAncestor(fg, GA_ROOT) == targetHwnd;
        }

        [DllImport("shell32.dll")]
        public static extern int SHQueryUserNotificationState(out int pquns);

        public static bool IsFullscreenOrPresentationActive()
        {
            try
            {
                int state;
                if (SHQueryUserNotificationState(out state) == 0)
                {
                    return state == QUNS_BUSY || state == QUNS_RUNNING_D3D_FULL_SCREEN || state == QUNS_PRESENTATION_MODE;
                }
            }
            catch
            {
            }
            return false;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref uint lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GetCurrentProcess();

        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern bool SetProcessWorkingSetSize(IntPtr hProcess, IntPtr dwMinimumWorkingSetSize, IntPtr dwMaximumWorkingSetSize);

        public static void TrimWorkingSet()
        {
            try
            {
                GC.Collect(GC.MaxGeneration, GCCollectionMode.Optimized, false);
                GC.WaitForPendingFinalizers();
                SetProcessWorkingSetSize(GetCurrentProcess(), new IntPtr(-1), new IntPtr(-1));
            }
            catch
            {
            }
        }

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        public static string TryGetProcessBaseName(uint pid)
        {
            if (pid == 0) return "";
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return "";
            try
            {
                StringBuilder sb = new StringBuilder(512);
                uint size = (uint)sb.Capacity;
                if (QueryFullProcessImageName(hProc, 0, sb, ref size) && size > 0)
                {
                    string fileName = Path.GetFileNameWithoutExtension(sb.ToString());
                    return fileName ?? "";
                }
                return "";
            }
            catch
            {
                return "";
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        public static bool IsProcessAlive(uint pid)
        {
            if (pid == 0) return false;
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero)
            {
                return Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED;
            }
            try
            {
                uint code;
                if (GetExitCodeProcess(hProc, out code))
                {
                    return code == STILL_ACTIVE;
                }
                return false;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }

        public static void EnablePerMonitorDpi()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                SetProcessDpiAwarenessContext(new IntPtr(-4));
            }
            catch
            {
                // Best effort on older Windows builds; manifest handles fallback.
            }
        }

        public static bool Bounds(IntPtr hwnd, out RECT rect)
        {
            if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out rect, Marshal.SizeOf(typeof(RECT))) == 0 &&
                rect.Right > rect.Left && rect.Bottom > rect.Top)
            {
                return true;
            }
            return GetWindowRect(hwnd, out rect);
        }

        public static bool Cloaked(IntPtr hwnd)
        {
            int cloaked = 0;
            return DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0;
        }

        public static bool FullyTransparent(IntPtr hwnd)
        {
            long ex = GetWindowLongPtrSafe(hwnd, GWL_EXSTYLE).ToInt64();
            if ((ex & WS_EX_LAYERED) == 0) return false;
            if ((ex & WS_EX_TRANSPARENT) != 0) return true;
            return false;
        }

        public static bool AllMonitorRects(List<RECT> list)
        {
            return EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr hMon, IntPtr hdc, ref RECT rc, IntPtr data)
            {
                MONITORINFO mi = new MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                if (GetMonitorInfo(hMon, ref mi))
                {
                    list.Add(mi.rcMonitor);
                }
                else
                {
                    list.Add(rc);
                }
                return true;
            }, IntPtr.Zero);
        }
    }

    internal sealed class AppProfile
    {
        public string Id;
        public string[] ProcessNames;
        public bool IgnoreSeparators;
        public bool RequireChromeClass;

        public bool MatchesProcess(string name)
        {
            if (string.IsNullOrEmpty(name)) return false;
            string clean = name.Trim().ToLowerInvariant();
            if (clean.EndsWith(".exe")) clean = clean.Substring(0, clean.Length - 4);
            if (IgnoreSeparators)
            {
                clean = clean.Replace("-", "").Replace("_", "").Replace(" ", "");
            }
            for (int i = 0; i < ProcessNames.Length; i++)
            {
                if (string.Equals(clean, ProcessNames[i], StringComparison.Ordinal)) return true;
            }
            return false;
        }
    }

    internal sealed class AppRuntimeOverride
    {
        public string VideoPath = "";
        public string WelcomeText = "";
        public string Backdrop = "global";
        public int BackdropOpacity;
        public int Speed = 0;
        public int Volume = -1;
        public bool UsePool = true;
    }

    internal sealed class CustomProfileEntry
    {
        public string Id = "";
        public string ProcessName = "";
        public bool Enabled = true;
    }

    internal sealed class RuntimeConfig
    {
        public bool Enabled;
        public Dictionary<string, bool> Apps = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, AppRuntimeOverride> AppConfigs = new Dictionary<string, AppRuntimeOverride>(StringComparer.OrdinalIgnoreCase);
        public List<CustomProfileEntry> CustomProfiles = new List<CustomProfileEntry>();
        public List<string> VideoPool = new List<string>();
        public string VideoPath = "";
        public bool RandomVideoEnabled = false;
        public bool PrimeOnLaunch, SmartFinish;
        public long ClientWaitUntil;
        public bool WaitingForClient(string appId, long nowMs)
        {
            return appId == "codex" && ClientWaitUntil > nowMs && ClientWaitUntil - nowMs <= 45000L;
        }
        public string FallbackVideo, AlternateVideo;
        public int CooldownSec;
        public string FitMode = "smart";
        public string WelcomePosition = "top";
        public bool WelcomeTitleEnabled = true;
        public int MaxDurationSec = 0;
        public bool QuietHoursEnabled = false;
        public int QuietStartHour = 23;
        public int QuietEndHour = 7;
        public bool KeepAmbientBackground;
        public bool AmbientSkipCodex = true;
        public int AmbientOpacity = 12;
        public string AmbientStyle = "vignette";
        public int ClipStart, ClipEnd, Speed = 100, FadeIn = 100, FadeOut = 650;
        public int Volume = 85;
        public bool Muted = false;
        public bool SkipFullscreen = true;
        public bool MuteOnMeeting = false;
        public bool PowerSaverPaused = false;
        public bool ProgressBar = false;
        public bool ClickToSkip = true;
        public string PreviewAppId = "";
        public long PreviewNonce = 0;

        public static bool ShouldContainForAspect(string fitMode, int width, int height)
        {
            if (string.Equals(fitMode, "contain", StringComparison.OrdinalIgnoreCase)) return true;
            if (string.Equals(fitMode, "cover", StringComparison.OrdinalIgnoreCase)) return false;
            if (width > 0 && height > 0)
            {
                double ratio = (double)width / (double)height;
                return ratio < 1.35 || ratio > 2.45;
            }
            return false;
        }

        public bool IsQuietHour(int hour)
        {
            if (!QuietHoursEnabled) return false;
            int h = Math.Max(0, Math.Min(23, hour));
            int s = Math.Max(0, Math.Min(23, QuietStartHour));
            int e = Math.Max(0, Math.Min(23, QuietEndHour));
            if (s == e) return true;
            if (s < e) return h >= s && h < e;
            return h >= s || h < e;
        }

        public bool IsQuietHourNow()
        {
            return IsQuietHour(DateTime.Now.Hour);
        }

        public bool IsAppEnabled(string id)
        {
            if (!Enabled || string.IsNullOrEmpty(id)) return false;
            bool val;
            if (Apps.TryGetValue(id, out val)) return val;
            for (int i = 0; i < CustomProfiles.Count; i++)
            {
                if (string.Equals(CustomProfiles[i].Id, id, StringComparison.OrdinalIgnoreCase))
                {
                    return CustomProfiles[i].Enabled;
                }
            }
            return false;
        }

        public string PickRandomPoolVideo(string lastVideo, Random rng, bool checkFileExists)
        {
            List<string> candidates = new List<string>();
            for (int i = 0; i < VideoPool.Count; i++)
            {
                string item = VideoPool[i];
                if (string.IsNullOrEmpty(item)) continue;
                if (checkFileExists && !File.Exists(item)) continue;
                bool dup = false;
                for (int j = 0; j < candidates.Count; j++)
                {
                    if (string.Equals(candidates[j], item, StringComparison.OrdinalIgnoreCase))
                    {
                        dup = true;
                        break;
                    }
                }
                if (!dup) candidates.Add(item);
            }
            if (candidates.Count == 0) return "";
            if (candidates.Count == 1) return candidates[0];
            List<string> nonRepeat = new List<string>();
            for (int i = 0; i < candidates.Count; i++)
            {
                if (!string.Equals(candidates[i], lastVideo, StringComparison.OrdinalIgnoreCase))
                {
                    nonRepeat.Add(candidates[i]);
                }
            }
            List<string> source = nonRepeat.Count > 0 ? nonRepeat : candidates;
            int idx = rng != null ? rng.Next(source.Count) : 0;
            return source[idx];
        }

        public string ResolveVideoPathForApp(string id, string lastRandomVideo, Random rng)
        {
            AppRuntimeOverride ov;
            if (!string.IsNullOrEmpty(id) && AppConfigs.TryGetValue(id, out ov))
            {
                if (!ov.UsePool && !string.IsNullOrEmpty(ov.VideoPath) && File.Exists(ov.VideoPath))
                {
                    return ov.VideoPath;
                }
            }
            if (RandomVideoEnabled && VideoPool.Count > 0)
            {
                string picked = PickRandomPoolVideo(lastRandomVideo, rng, true);
                if (!string.IsNullOrEmpty(picked)) return picked;
            }
            if (!string.IsNullOrEmpty(id) && AppConfigs.TryGetValue(id, out ov))
            {
                if (!string.IsNullOrEmpty(ov.VideoPath) && File.Exists(ov.VideoPath))
                {
                    return ov.VideoPath;
                }
            }
            return VideoPath ?? "";
        }

        public string ResolveVideoPathForApp(string id)
        {
            return ResolveVideoPathForApp(id, "", null);
        }

        public string ResolveWelcomeTextForApp(string id)
        {
            if (!WelcomeTitleEnabled || string.IsNullOrEmpty(id)) return "";
            AppRuntimeOverride ov;
            if (AppConfigs.TryGetValue(id, out ov) && !string.IsNullOrEmpty(ov.WelcomeText))
            {
                return ov.WelcomeText.Trim();
            }
            return "";
        }

        private static readonly HashSet<string> MeetingRecordingProcesses = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "wemeetapp",
            "voovmeeting",
            "zoom",
            "cpthost",
            "teams",
            "ms-teams",
            "webexmta",
            "ciscocollabhost",
            "atmgr",
            "obs64",
            "obs32",
            "streamlabs obs",
            "bdcam",
            "evcapture",
            "camrecorder",
            "ocam",
            "xsplit.core",
            "xsplit.broadcaster",
            "loom",
            "classin"
        };

        public static bool IsMeetingOrRecordingProcess(string procName)
        {
            if (string.IsNullOrEmpty(procName)) return false;
            string cleaned = procName.Trim();
            if (cleaned.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                cleaned = cleaned.Substring(0, cleaned.Length - 4);
            }
            return !string.IsNullOrEmpty(cleaned) && MeetingRecordingProcesses.Contains(cleaned);
        }

        public int ResolveEffectiveVolumeForApp(string id, bool quietOverride, bool meetingOverride)
        {
            if (Muted || quietOverride || meetingOverride) return 0;
            AppRuntimeOverride ov;
            if (!string.IsNullOrEmpty(id) && AppConfigs.TryGetValue(id, out ov) && ov.Volume >= 0)
            {
                return Math.Max(0, Math.Min(100, ov.Volume));
            }
            return Math.Max(0, Math.Min(100, Volume));
        }

        public int ResolveEffectiveVolumeForApp(string id, bool quietOverride)
        {
            return ResolveEffectiveVolumeForApp(id, quietOverride, false);
        }

        public static double Ease(double fraction)
        {
            double x = Math.Max(0, Math.Min(1, fraction));
            return x*x*(3-2*x);
        }

        public static double ComputeProgressFraction(double posSec, double durationSec, int maxDurationSec)
        {
            double effectiveEnd = durationSec;
            if (maxDurationSec >= 3 && (effectiveEnd <= 0.1 || maxDurationSec < effectiveEnd))
            {
                effectiveEnd = maxDurationSec;
            }
            if (effectiveEnd <= 0.1 || posSec <= 0.0) return 0.0;
            return Math.Max(0.0, Math.Min(1.0, posSec / effectiveEnd));
        }

        public static double ComputeSkipHintOpacity(double posSec, bool clickToSkip)
        {
            if (!clickToSkip || posSec < 0.35 || posSec >= 4.40) return 0.0;
            if (posSec < 0.85) return 0.78 * ((posSec - 0.35) / 0.50);
            if (posSec <= 3.40) return 0.78;
            return 0.78 * Math.Max(0.0, 1.0 - (posSec - 3.40) / 1.00);
        }

        public int ResolveEffectiveVolumeForApp(string id)
        {
            return ResolveEffectiveVolumeForApp(id, IsQuietHourNow());
        }

        public static RuntimeConfig ParseJson(string jsonText)
        {
            RuntimeConfig cfg = new RuntimeConfig();
            if (string.IsNullOrEmpty(jsonText)) return cfg;

            JavaScriptSerializer serializer = new JavaScriptSerializer();
            Dictionary<string, object> root = serializer.Deserialize<Dictionary<string, object>>(jsonText);
            if (root == null) return cfg;

            cfg.Enabled = GetBool(root, "enabled", false);
            cfg.VideoPath = GetString(root, "videoPath", "");
            cfg.SmartFinish = GetBool(root,"smartFinish",false);
            cfg.FallbackVideo = GetString(root,"fallbackVideo","");
            cfg.AlternateVideo = GetString(root,"alternateVideo","");
            cfg.PrimeOnLaunch = GetBool(root, "primeOnLaunch", false);
            cfg.ClientWaitUntil = GetLong(root, "clientWaitUntil", 0L);
            cfg.CooldownSec = Math.Max(0, Math.Min(86400, GetInt(root,"cooldownSec",0)));
            cfg.RandomVideoEnabled = GetBool(root, "randomVideoEnabled", false);
            string rawFit = GetString(root, "fitMode", "smart").Trim().ToLowerInvariant();
            cfg.FitMode = (rawFit == "smart" || rawFit == "cover" || rawFit == "contain") ? rawFit : "smart";
            string rawPos = GetString(root, "welcomePosition", "top").Trim().ToLowerInvariant();
            cfg.WelcomePosition = (rawPos == "top" || rawPos == "top-right" || rawPos == "bottom") ? rawPos : "top";
            cfg.WelcomeTitleEnabled = GetBool(root, "welcomeTitleEnabled", true);
            int maxDur = GetInt(root, "maxDurationSec", 0);
            cfg.MaxDurationSec = maxDur > 0 ? Math.Max(3, Math.Min(30, maxDur)) : 0;
            cfg.KeepAmbientBackground = GetBool(root, "keepAmbientBackground", false);
            cfg.AmbientSkipCodex = GetBool(root, "ambientSkipCodex", true);
            cfg.AmbientOpacity = Math.Max(5, Math.Min(40, GetInt(root, "ambientOpacity", 12)));
            string rawStyle = GetString(root, "ambientStyle", "vignette").Trim().ToLowerInvariant();
            cfg.AmbientStyle = (rawStyle == "uniform" || rawStyle == "dark-veil" || rawStyle == "vignette") ? rawStyle : "vignette";
            cfg.ClipStart = Math.Max(0, Math.Min(3600000, GetInt(root, "clipStart", 0)));
            cfg.ClipEnd = Math.Max(0, Math.Min(3600500, GetInt(root, "clipEnd", 0)));
            cfg.Speed = Math.Max(50, Math.Min(200, GetInt(root, "speed", 100)));
            cfg.FadeIn = Math.Max(0, Math.Min(2500, GetInt(root, "fadeIn", 100)));
            cfg.FadeOut = Math.Max(0, Math.Min(2500, GetInt(root, "fadeOut", 650)));
            cfg.Volume = Math.Max(0, Math.Min(100, GetInt(root, "volume", 85)));
            cfg.Muted = GetBool(root, "muted", false);
            cfg.SkipFullscreen = GetBool(root, "skipFullscreen", true);
            cfg.MuteOnMeeting = GetBool(root, "muteOnMeeting", false);
            cfg.PowerSaverPaused = GetBool(root, "powerSaverPaused", false);
            cfg.ProgressBar = GetBool(root, "progressBar", false);
            cfg.ClickToSkip = GetBool(root, "clickToSkip", true);

            object poolObj;
            if (root.TryGetValue("videoPool", out poolObj) && poolObj is IEnumerable)
            {
                foreach (object itemObj in (IEnumerable)poolObj)
                {
                    string vp = itemObj != null ? Convert.ToString(itemObj, CultureInfo.InvariantCulture).Trim() : "";
                    if (!string.IsNullOrEmpty(vp)) cfg.VideoPool.Add(vp);
                }
            }

            object quietObj;
            if (root.TryGetValue("quietHours", out quietObj) && quietObj is Dictionary<string, object>)
            {
                Dictionary<string, object> qDict = (Dictionary<string, object>)quietObj;
                cfg.QuietHoursEnabled = GetBool(qDict, "enabled", false);
                cfg.QuietStartHour = Math.Max(0, Math.Min(23, GetInt(qDict, "startHour", 23)));
                cfg.QuietEndHour = Math.Max(0, Math.Min(23, GetInt(qDict, "endHour", 7)));
            }

            object appsObj;
            if (root.TryGetValue("apps", out appsObj) && appsObj is Dictionary<string, object>)
            {
                Dictionary<string, object> appsDict = (Dictionary<string, object>)appsObj;
                foreach (KeyValuePair<string, object> kv in appsDict)
                {
                    if (kv.Value is bool)
                    {
                        cfg.Apps[kv.Key] = (bool)kv.Value;
                    }
                }
            }

            object appConfigsObj;
            if (root.TryGetValue("appConfigs", out appConfigsObj) && appConfigsObj is Dictionary<string, object>)
            {
                Dictionary<string, object> acDict = (Dictionary<string, object>)appConfigsObj;
                foreach (KeyValuePair<string, object> kv in acDict)
                {
                    Dictionary<string, object> entry = kv.Value as Dictionary<string, object>;
                    if (entry == null) continue;
                    AppRuntimeOverride ov = new AppRuntimeOverride();
                    ov.VideoPath = GetString(entry, "videoPath", "");
                    ov.WelcomeText = GetString(entry, "welcomeText", "");
                    ov.Backdrop = GetString(entry, "backdrop", "global");
                    ov.BackdropOpacity = GetInt(entry, "backdropOpacity", 0);
                    ov.Speed = Math.Max(50, Math.Min(200, GetInt(entry, "speed", cfg.Speed)));
                    int rawVol = GetInt(entry, "volume", -1);
                    ov.Volume = rawVol >= 0 ? Math.Max(0, Math.Min(100, rawVol)) : -1;
                    ov.UsePool = GetBool(entry, "usePool", string.IsNullOrEmpty(ov.VideoPath));
                    cfg.AppConfigs[kv.Key] = ov;
                }
            }

            object customProfilesObj;
            if (root.TryGetValue("customProfiles", out customProfilesObj) && customProfilesObj is IEnumerable)
            {
                foreach (object itemObj in (IEnumerable)customProfilesObj)
                {
                    Dictionary<string, object> pDict = itemObj as Dictionary<string, object>;
                    if (pDict == null) continue;
                    string pid = GetString(pDict, "id", "").Trim();
                    string pname = GetString(pDict, "processName", "").Trim();
                    if (string.IsNullOrEmpty(pid) || string.IsNullOrEmpty(pname)) continue;
                    CustomProfileEntry cp = new CustomProfileEntry();
                    cp.Id = pid;
                    cp.ProcessName = pname;
                    cp.Enabled = GetBool(pDict, "enabled", true);
                    cfg.CustomProfiles.Add(cp);
                }
            }

            object previewObj;
            if (root.TryGetValue("previewRequest", out previewObj) && previewObj is Dictionary<string, object>)
            {
                Dictionary<string, object> previewDict = (Dictionary<string, object>)previewObj;
                cfg.PreviewAppId = GetString(previewDict, "appId", "");
                cfg.PreviewNonce = GetLong(previewDict, "nonce", 0L);
            }

            return cfg;
        }

        private static bool GetBool(Dictionary<string, object> dict, string key, bool fallback)
        {
            object val;
            if (dict.TryGetValue(key, out val) && val is bool) return (bool)val;
            return fallback;
        }

        private static string GetString(Dictionary<string, object> dict, string key, string fallback)
        {
            object val;
            if (dict.TryGetValue(key, out val) && val != null) return Convert.ToString(val, CultureInfo.InvariantCulture);
            return fallback;
        }

        private static int GetInt(Dictionary<string, object> dict, string key, int fallback)
        {
            object val;
            if (!dict.TryGetValue(key, out val) || val == null) return fallback;
            try { return Convert.ToInt32(val, CultureInfo.InvariantCulture); }
            catch { return fallback; }
        }

        private static long GetLong(Dictionary<string, object> dict, string key, long fallback)
        {
            object val;
            if (!dict.TryGetValue(key, out val) || val == null) return fallback;
            try { return Convert.ToInt64(val, CultureInfo.InvariantCulture); }
            catch { return fallback; }
        }
    }

    internal sealed class HostForm : WF.Form
    {
        public bool ClickThrough = false;
        public Action OnLeftClick;

        public HostForm(string title)
        {
            Text = title;
            FormBorderStyle = WF.FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = WF.FormStartPosition.Manual;
            BackColor = SD.Color.Black;
            SetStyle(WF.ControlStyles.Selectable, false);
            Left = -32000;
            Top = -32000;
            Width = 10;
            Height = 10;
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override WF.CreateParams CreateParams
        {
            get
            {
                WF.CreateParams cp = base.CreateParams;
                cp.ExStyle |= unchecked((int)(Native.WS_EX_LAYERED | Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE));
                cp.ExStyle &= ~unchecked((int)Native.WS_EX_APPWINDOW);
                return cp;
            }
        }

        protected override void WndProc(ref WF.Message m)
        {
            if (m.Msg == Native.WM_MOUSEACTIVATE)
            {
                m.Result = new IntPtr(Native.MA_NOACTIVATE);
                return;
            }
            if (m.Msg == Native.WM_LBUTTONDOWN && !ClickThrough && OnLeftClick != null)
            {
                OnLeftClick();
                return;
            }
            base.WndProc(ref m);
        }
    }

    internal sealed class OverlaySession
    {
        private enum Phase
        {
            Intro,
            Revealed,
            Ending,
            Done
        }

        private readonly string appId;
        private readonly IntPtr targetHwnd;
        private readonly uint targetPid;
        private readonly Action<IntPtr> onClosedCallback;
        private readonly Action<string, string, long, string, bool, long[]> onEventCallback;
        private long firstProgress = -1, lastProgress, lastTick, longestTick, stalls, totalBuffer, waitStarted = -1;
        private double lastPosition = -1, resumedFadeLength;
        private bool stalled;

        private RuntimeConfig config;
        private string activeVideoPath;
        private bool triedFallback;
        private HostForm host;
        private HwndSource childSrc;
        private IntPtr hostH = IntPtr.Zero;
        private IntPtr childH = IntPtr.Zero;
        private SWC.Grid rootGrid;
        private SWC.MediaElement media;
        private static SWC.MediaElement warm;
        private static DateTime warmUntil;
        private static bool ready;
        private bool reused;
        private static void WarmOpened(object sender, RoutedEventArgs e) { if(sender==warm)ready=true; }
        public static void ReleaseWarm(bool force)
        {
            if(warm == null || (!force && DateTime.UtcNow < warmUntil)) return;
            warm.MediaOpened -= WarmOpened;
            try { warm.Close(); } catch {}
            warm = null; ready = false;
        }
        public static void Prime(RuntimeConfig cfg, string video)
        {
            ReleaseWarm(true);
            if(!cfg.Enabled || cfg.PowerSaverPaused || !File.Exists(video)) return;
            try {
                warm = new SWC.MediaElement();
                warm.LoadedBehavior = warm.UnloadedBehavior = SWC.MediaState.Manual;
                warm.Volume=0; warm.IsMuted=true; warm.ScrubbingEnabled=true;
                warmUntil=DateTime.UtcNow.AddSeconds(15);
                warm.MediaOpened+=WarmOpened;
                warm.Source=new Uri(video,UriKind.Absolute);
                warm.Play(); warm.Pause();
                warm.Position=TimeSpan.FromMilliseconds(cfg.ClipStart);
            } catch { ReleaseWarm(true); }
        }
        private SWC.Border ambientVeil;
        private SWC.Border welcomeContainer;
        private SWC.TextBlock welcomeLabel;
        private SWM.TranslateTransform welcomeTranslate;
        private SWC.Border skipHintContainer;
        private SWC.TextBlock skipHintLabel;
        private SWC.Border progressTrack;
        private SWC.Border progressFill;
        private DispatcherTimer tick;
        private readonly List<IntPtr> eventHooks = new List<IntPtr>();
        private Native.WinEventProc winEventDelegate;

        private Phase phase = Phase.Intro;
        private bool clickThrough = false;
        private bool escWasDown = false;
        private bool hidden = false;
        private bool occluded = false;
        private bool paused = false;
        private bool waitFrame = true;
        private bool introClosing = false;
        private bool introWasMuted = false;
        private readonly bool meetingMuted = false;
        private double introVolume;
        private readonly SWM.ScaleTransform progressScale = new SWM.ScaleTransform(0, 1);
        private bool eventLogged = false;
        private int lastSurfaceW = 0;
        private int lastSurfaceH = 0;
        private int styleFixes = 0;

        private readonly Stopwatch clock = Stopwatch.StartNew();
        private long nextCheckCoverMs = 0;
        private Native.RECT lastRect;
        private Native.RECT overlayBox;
        private double placedScale = 1.0;

        private double alpha = 0.0;
        private int appliedAlpha = -1;
        private double alphaFrom = 0.0;
        private double alphaTo = 0.0;
        private long alphaStartMs = -1;
        private double alphaDurSec = 0.0;
        private Action alphaDoneAction = null;

        private double volFrom = 0.0;
        private double volTo = 0.0;
        private long volStartMs = -1;
        private double volDurSec = 0.0;

        private double mediaDurationSec = 0.0;
        private double clipOffset, clipDuration, clipRate = 1.0;
        private bool clipReady;
        private long boundsChangedAt, handoffDeadline, nextProbe;
        private bool handoffStarted, holdFrame;

        private bool AwaitingClient()
        {
            long unixMs = DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond - 62135596800000L;
            return config.WaitingForClient(appId, unixMs);
        }

        private bool WindowSettled(long now)
        {
            return !hidden && !AwaitingClient() && now - boundsChangedAt >= 140 &&
                Native.IsWindowVisible(targetHwnd) && !Native.IsIconic(targetHwnd) &&
                !Native.Cloaked(targetHwnd) && !Native.FullyTransparent(targetHwnd) &&
                !Native.IsHungAppWindow(targetHwnd);
        }

        private void FinishIntro()
        {
            if (introClosing || handoffDeadline > 0) return;
            // MediaEnded can precede the last timer tick, especially for short fades.
            if (!handoffStarted) {
                holdFrame = !WindowSettled(clock.ElapsedMilliseconds);
                if (!holdFrame) { BeginTransitionToRevealedOrExit(0.16, false); return; }
            }
            if (!holdFrame) {
                // A late decoder tick can leave part of the overlay visible at EOF.
                double tail = Math.Min(0.22, FadeTime(config.FadeOut) * alpha);
                BeginTransitionToRevealedOrExit(Math.Max(0.016, tail), false);
                return;
            }
            media.Pause();
            media.Volume = 0;
            waitStarted = clock.ElapsedMilliseconds;
            handoffDeadline = waitStarted + (AwaitingClient() ? 1400 : 800);
            nextProbe = 0;
        }
        private double FadeTime(int ms) {
            double length = config.MaxDurationSec > 0 ? Math.Min(config.MaxDurationSec, clipDuration) : clipDuration;
            return Math.Max(0.01, Math.Min(ms / 1000.0, length > 0 ? length / 2 : 2.5));
        }
        private bool loopMode = false;

        public IntPtr TargetHwnd
        {
            get { return targetHwnd; }
        }

        public string AppId
        {
            get { return appId; }
        }

        public Action FirstVisible;
        public bool IsDone
        {
            get { return phase == Phase.Done; }
        }

        public OverlaySession(
            string appId,
            IntPtr targetHwnd,
            uint targetPid,
            RuntimeConfig initialConfig,
            string resolvedVideoPath,
            Action<IntPtr> onClosedCallback,
            Action<string, string, long, string, bool, long[]> onEventCallback,
            bool meetingMuted = false)
        {
            this.appId = appId;
            this.targetHwnd = targetHwnd;
            this.targetPid = targetPid;
            this.config = initialConfig;
            this.activeVideoPath = !string.IsNullOrEmpty(resolvedVideoPath) ? resolvedVideoPath : initialConfig.ResolveVideoPathForApp(appId);
            this.onClosedCallback = onClosedCallback;
            this.onEventCallback = onEventCallback;
            this.meetingMuted = meetingMuted;
            this.introWasMuted = (initialConfig.ResolveEffectiveVolumeForApp(appId, initialConfig.IsQuietHourNow(), meetingMuted) <= 0);

            CreateSurface();
            if (phase != Phase.Done)
            {
                HookTargetEvents();
                StartVideoPlayback();
                if (phase != Phase.Done) StartTimer();
            }
        }

        private double AmbientLevel(RuntimeConfig cfg)
        {
            AppRuntimeOverride ov;
            return cfg.AppConfigs.TryGetValue(appId, out ov) && ov.BackdropOpacity > 0 ? ov.BackdropOpacity : cfg.AmbientOpacity;
        }

        private bool WantsAmbientBackground(RuntimeConfig cfg)
        {
            if (cfg == null) return false;
            AppRuntimeOverride ov;
            if (cfg.AppConfigs.TryGetValue(appId, out ov) && ov.Backdrop != "global")
                return ov.Backdrop == "vignette" || ov.Backdrop == "uniform" || ov.Backdrop == "dark-veil";
            if (!cfg.KeepAmbientBackground) return false;
            if (string.Equals(appId, "codex", StringComparison.OrdinalIgnoreCase) && cfg.AmbientSkipCodex) return false;
            return true;
        }

        private void CreateSurface()
        {
            if (!Native.IsWindow(targetHwnd))
            {
                phase = Phase.Done;
                return;
            }

            Native.RECT initRect;
            int initX = -32000;
            int initY = -32000;
            int initW = 10;
            int initH = 10;
            if (Native.Bounds(targetHwnd, out initRect))
            {
                int rw = initRect.Right - initRect.Left;
                int rh = initRect.Bottom - initRect.Top;
                if (rw > 0 && rh > 0)
                {
                    initX = initRect.Left;
                    initY = initRect.Top;
                    initW = rw;
                    initH = rh;
                }
            }

            host = new HostForm("Starveil Boot Overlay");
            host.Left = initX;
            host.Top = initY;
            host.Width = initW;
            host.Height = initH;
            host.ClickThrough = clickThrough;
            host.OnLeftClick = delegate
            {
                if (config.ClickToSkip) SkipIntro();
            };

            rootGrid = new SWC.Grid();
            rootGrid.Background = SWM.Brushes.Black;
            rootGrid.ClipToBounds = true;
            rootGrid.UseLayoutRounding = true;
            rootGrid.SnapsToDevicePixels = true;
            SWM.RenderOptions.SetBitmapScalingMode(rootGrid, SWM.BitmapScalingMode.HighQuality);
            rootGrid.MouseLeftButtonDown += delegate(object sender, System.Windows.Input.MouseButtonEventArgs e)
            {
                if (phase == Phase.Intro && config.ClickToSkip)
                {
                    e.Handled = true;
                    SkipIntro();
                }
            };

            reused=ready && warm!=null && warm.Source!=null && DateTime.UtcNow<warmUntil &&
                string.Equals(activeVideoPath,warm.Source.LocalPath,StringComparison.OrdinalIgnoreCase);
            if(reused) {
                media=warm; warm=null; ready=false;
                media.MediaOpened-=WarmOpened;
            } else {
                ReleaseWarm(true);
                media = new SWC.MediaElement();
            }
            media.LoadedBehavior = SWC.MediaState.Manual;
            media.UnloadedBehavior = SWC.MediaState.Manual;
            SyncMediaStretch(initW, initH);
            media.UseLayoutRounding = true;
            media.SnapsToDevicePixels = true;
            SWM.RenderOptions.SetBitmapScalingMode(media, SWM.BitmapScalingMode.HighQuality);
            media.ScrubbingEnabled = true;
            media.IsHitTestVisible = false;
            media.Volume = 0.0;
            media.MediaOpened += OnMediaOpened;
            media.MediaEnded += OnMediaEnded;
            media.MediaFailed += OnMediaFailed;

            rootGrid.Children.Add(media);

            ambientVeil = new SWC.Border();
            ambientVeil.IsHitTestVisible = false;
            ambientVeil.Visibility = Visibility.Collapsed;
            rootGrid.Children.Add(ambientVeil);

            welcomeTranslate = new SWM.TranslateTransform(0.0, 10.0);
            welcomeLabel = new SWC.TextBlock();
            welcomeLabel.FontFamily = new SWM.FontFamily("Segoe UI Semibold, Microsoft YaHei UI, sans-serif");
            welcomeLabel.FontSize = 22.0;
            welcomeLabel.FontWeight = FontWeights.SemiBold;
            welcomeLabel.Foreground = new SWM.SolidColorBrush(SWM.Color.FromRgb(252, 245, 255));
            welcomeLabel.TextAlignment = TextAlignment.Center;
            welcomeLabel.TextTrimming = TextTrimming.CharacterEllipsis;
            welcomeLabel.IsHitTestVisible = false;
            SWME.DropShadowEffect dropShadow = new SWME.DropShadowEffect();
            dropShadow.Color = SWM.Color.FromRgb(20, 10, 36);
            dropShadow.BlurRadius = 12.0;
            dropShadow.ShadowDepth = 2.0;
            dropShadow.Opacity = 0.85;
            welcomeLabel.Effect = dropShadow;

            welcomeContainer = new SWC.Border();
            welcomeContainer.Padding = new Thickness(24, 8, 24, 8);
            welcomeContainer.CornerRadius = new CornerRadius(999);
            welcomeContainer.Background = new SWM.SolidColorBrush(SWM.Color.FromArgb(148, 20, 14, 36));
            welcomeContainer.BorderBrush = new SWM.SolidColorBrush(SWM.Color.FromArgb(145, 234, 192, 237));
            welcomeContainer.BorderThickness = new Thickness(1.0);
            welcomeContainer.IsHitTestVisible = false;
            welcomeContainer.Opacity = 0.0;
            welcomeContainer.RenderTransform = welcomeTranslate;
            welcomeContainer.Child = welcomeLabel;
            ApplyWelcomeLayout();
            SyncWelcomeOverlayText();
            rootGrid.Children.Add(welcomeContainer);

            skipHintLabel = new SWC.TextBlock();
            skipHintLabel.Text = "点击画面或按 Esc 跳过";
            skipHintLabel.FontFamily = new SWM.FontFamily("Segoe UI, Microsoft YaHei UI, sans-serif");
            skipHintLabel.FontSize = 12.0;
            skipHintLabel.Foreground = new SWM.SolidColorBrush(SWM.Color.FromArgb(235, 244, 232, 249));
            skipHintLabel.IsHitTestVisible = false;

            skipHintContainer = new SWC.Border();
            skipHintContainer.Padding = new Thickness(12, 5, 12, 5);
            skipHintContainer.CornerRadius = new CornerRadius(999);
            skipHintContainer.Background = new SWM.SolidColorBrush(SWM.Color.FromArgb(132, 16, 12, 28));
            skipHintContainer.BorderBrush = new SWM.SolidColorBrush(SWM.Color.FromArgb(100, 234, 192, 237));
            skipHintContainer.BorderThickness = new Thickness(1.0);
            skipHintContainer.HorizontalAlignment = HorizontalAlignment.Right;
            skipHintContainer.VerticalAlignment = VerticalAlignment.Bottom;
            skipHintContainer.Margin = new Thickness(0, 0, 22, 18);
            skipHintContainer.IsHitTestVisible = false;
            skipHintContainer.Opacity = 0.0;
            skipHintContainer.Child = skipHintLabel;
            SyncSkipHintVisibility();
            rootGrid.Children.Add(skipHintContainer);
            escWasDown = Native.IsEscapePressed();

            SWM.LinearGradientBrush barBrush = new SWM.LinearGradientBrush();
            barBrush.StartPoint = new Point(0, 0);
            barBrush.EndPoint = new Point(1, 0);
            barBrush.GradientStops.Add(new SWM.GradientStop(SWM.Color.FromRgb(244, 198, 238), 0.0));
            barBrush.GradientStops.Add(new SWM.GradientStop(SWM.Color.FromRgb(167, 216, 255), 1.0));

            progressFill = new SWC.Border();
            progressFill.HorizontalAlignment = HorizontalAlignment.Stretch;
            progressFill.VerticalAlignment = VerticalAlignment.Stretch;
            progressFill.RenderTransform = progressScale;
            progressFill.Background = barBrush;
            progressFill.IsHitTestVisible = false;

            progressTrack = new SWC.Border();
            progressTrack.Height = 2.5;
            progressTrack.HorizontalAlignment = HorizontalAlignment.Stretch;
            progressTrack.VerticalAlignment = VerticalAlignment.Bottom;
            progressTrack.Background = new SWM.SolidColorBrush(SWM.Color.FromArgb(46, 255, 255, 255));
            progressTrack.IsHitTestVisible = false;
            progressTrack.Opacity = 0.0;
            progressTrack.Child = progressFill;
            SyncProgressBarVisibility();
            rootGrid.Children.Add(progressTrack);

            hostH = host.Handle;
            Native.SetWindowLongPtrSafe(hostH, Native.GWLP_HWNDPARENT, targetHwnd);
            ApplyAlpha(true);

            HwndSourceParameters hp = new HwndSourceParameters("StarveilBootSurface");
            hp.ParentWindow = hostH;
            hp.WindowStyle = Native.WS_CHILD | Native.WS_VISIBLE;
            hp.PositionX = 0;
            hp.PositionY = 0;
            hp.Width = initW;
            hp.Height = initH;

            childSrc = new HwndSource(hp);
            childSrc.CompositionTarget.BackgroundColor = SWM.Colors.Black;
            childSrc.RootVisual = rootGrid;
            childSrc.AddHook(ChildWndProc);
            childH = childSrc.Handle;

            host.Show();
            EnsureOverlayStyle(true);
            Follow(true);
            StackAboveTarget();
        }

        private IntPtr ChildWndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
        {
            if (msg == Native.WM_MOUSEACTIVATE)
            {
                handled = true;
                return new IntPtr(Native.MA_NOACTIVATE);
            }
            return IntPtr.Zero;
        }

        private void SyncMediaStretch(int w, int h)
        {
            if (w > 0 && h > 0)
            {
                lastSurfaceW = w;
                lastSurfaceH = h;
            }
            if (media == null) return;
            string mode = config != null ? config.FitMode : "smart";
            int checkW = w > 0 ? w : lastSurfaceW;
            int checkH = h > 0 ? h : lastSurfaceH;
            media.Stretch = RuntimeConfig.ShouldContainForAspect(mode, checkW, checkH)
                ? SWM.Stretch.Uniform
                : SWM.Stretch.UniformToFill;
        }

        private void ApplyWelcomeLayout()
        {
            if (welcomeContainer == null) return;
            string pos = config != null ? config.WelcomePosition : "top";
            if (string.Equals(pos, "top-right", StringComparison.OrdinalIgnoreCase))
            {
                welcomeContainer.HorizontalAlignment = HorizontalAlignment.Right;
                welcomeContainer.VerticalAlignment = VerticalAlignment.Top;
                welcomeContainer.Margin = new Thickness(24, 34, 34, 0);
                return;
            }
            if (string.Equals(pos, "bottom", StringComparison.OrdinalIgnoreCase))
            {
                welcomeContainer.HorizontalAlignment = HorizontalAlignment.Center;
                welcomeContainer.VerticalAlignment = VerticalAlignment.Bottom;
                welcomeContainer.Margin = new Thickness(24, 0, 24, 38);
                return;
            }
            welcomeContainer.HorizontalAlignment = HorizontalAlignment.Center;
            welcomeContainer.VerticalAlignment = VerticalAlignment.Top;
            welcomeContainer.Margin = new Thickness(24, 34, 24, 0);
        }

        private void SyncWelcomeOverlayText()
        {
            if (welcomeContainer == null || welcomeLabel == null) return;
            string text = config != null ? config.ResolveWelcomeTextForApp(appId) : "";
            bool visible = (phase == Phase.Intro && !introClosing && !string.IsNullOrEmpty(text));
            welcomeLabel.Text = text;
            welcomeContainer.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
            if (!visible) welcomeContainer.Opacity = 0.0;
        }

        private void SyncSkipHintVisibility()
        {
            if (skipHintContainer == null) return;
            bool allow = (phase == Phase.Intro && !introClosing && config != null && config.ClickToSkip);
            if (!allow)
            {
                skipHintContainer.Opacity = 0.0;
                skipHintContainer.Visibility = Visibility.Collapsed;
            }
        }

        private void SyncProgressBarVisibility()
        {
            if (progressTrack == null) return;
            bool allow = (phase == Phase.Intro && !introClosing && config != null && config.ProgressBar);
            if (allow)
            {
                progressTrack.Visibility = Visibility.Visible;
                progressTrack.Opacity = 0.88;
            }
            else
            {
                progressTrack.Opacity = 0.0;
                progressTrack.Visibility = Visibility.Collapsed;
            }
        }

        private void StartVideoPlayback()
        {
            if (string.IsNullOrEmpty(activeVideoPath) || !File.Exists(activeVideoPath))
            {
                Teardown();
                return;
            }
            try
            {
                introVolume = config.ResolveEffectiveVolumeForApp(appId, config.IsQuietHourNow(), meetingMuted) / 100.0;
                media.IsMuted = introVolume <= 0;
                if(reused) {
                    media.Position=TimeSpan.Zero;
                    OnMediaOpened(media,null);
                } else {
                    media.Source = new Uri(activeVideoPath, UriKind.Absolute);
                    media.Position = TimeSpan.Zero;
                }
                if (!paused) media.Play();
            }
            catch
            {
                if (!TryFallback()) Teardown();
            }
        }

        private void OnMediaOpened(object sender, RoutedEventArgs e)
        {
            if (media != null && media.NaturalDuration.HasTimeSpan)
            {
                mediaDurationSec = media.NaturalDuration.TimeSpan.TotalSeconds;
                var ov = config.AppConfigs.ContainsKey(appId) ? config.AppConfigs[appId] : null;
                clipRate = (ov != null && ov.Speed > 0 ? ov.Speed : config.Speed) / 100.0;
                clipOffset = config.ClipStart / 1000.0;
                if (clipOffset + 0.5 > mediaDurationSec) clipOffset = 0;
                double end = config.ClipEnd / 1000.0;
                if (end < clipOffset + 0.5 || end > mediaDurationSec) end = mediaDurationSec;
                clipDuration = (end - clipOffset) / clipRate;
                media.SpeedRatio = clipRate;
                if (clipOffset > 0) media.Position = TimeSpan.FromSeconds(clipOffset);
            }
            // A media-open notification alone must not unmute the decoder.
            clipReady = media != null;
        }

        private void OnMediaEnded(object sender, RoutedEventArgs e)
        {
            if (phase == Phase.Done) return;
            if (loopMode && phase == Phase.Revealed && media != null)
            {
                try
                {
                    media.IsMuted = true;
                    media.Volume = 0.0;
                    media.Position = TimeSpan.Zero;
                    if (!paused) media.Play();
                }
                catch
                {
                    Teardown();
                }
                return;
            }
            if (phase == Phase.Intro)
            {
                FinishIntro();
                if (loopMode && media != null)
                {
                    media.IsMuted = true;
                    media.Position = TimeSpan.Zero;
                    if (!paused) media.Play();
                }
            }
        }

        private void SyncAmbientVeil()
        {
            if (ambientVeil == null) return;
            if (phase != Phase.Revealed || config == null)
            {
                ambientVeil.Visibility = Visibility.Collapsed;
                ambientVeil.Background = null;
                return;
            }
            string style = config.AmbientStyle ?? "vignette";
            AppRuntimeOverride ov;
            if (config.AppConfigs.TryGetValue(appId, out ov) && ov.Backdrop != "global") style = ov.Backdrop;
            if (string.Equals(style, "uniform", StringComparison.OrdinalIgnoreCase))
            {
                ambientVeil.Visibility = Visibility.Collapsed;
                ambientVeil.Background = null;
                return;
            }
            if (string.Equals(style, "dark-veil", StringComparison.OrdinalIgnoreCase))
            {
                ambientVeil.Background = new SWM.SolidColorBrush(SWM.Color.FromArgb(145, 10, 8, 18));
                ambientVeil.Visibility = Visibility.Visible;
                return;
            }
            SWM.RadialGradientBrush vignette = new SWM.RadialGradientBrush();
            vignette.Center = new Point(0.5, 0.5);
            vignette.GradientOrigin = new Point(0.5, 0.5);
            vignette.RadiusX = 0.72;
            vignette.RadiusY = 0.72;
            vignette.GradientStops.Add(new SWM.GradientStop(SWM.Color.FromArgb(170, 12, 9, 22), 0.0));
            vignette.GradientStops.Add(new SWM.GradientStop(SWM.Color.FromArgb(125, 12, 9, 22), 0.58));
            vignette.GradientStops.Add(new SWM.GradientStop(SWM.Color.FromArgb(18, 12, 9, 22), 1.0));
            ambientVeil.Background = vignette;
            ambientVeil.Visibility = Visibility.Visible;
        }

        private void RecordSessionEvent(string outcome)
        {
            if (eventLogged) return;
            eventLogged = true;
            if (onEventCallback != null)
            {
                string videoName = string.IsNullOrEmpty(activeVideoPath) ? "" : Path.GetFileName(activeVideoPath);
                long now = clock.ElapsedMilliseconds;
                onEventCallback(appId, videoName, now, outcome, introWasMuted,
                    new long[] { firstProgress, stalls, totalBuffer, longestTick, waitStarted < 0 ? 0 : now - waitStarted });
            }
        }

        private bool TryFallback()
        {
            if (triedFallback || firstProgress >= 0 || media == null || introClosing || phase != Phase.Intro) return false;
            triedFallback = true;
            string next = config.FallbackVideo;
            if (!File.Exists(next) || string.Equals(next,activeVideoPath,StringComparison.OrdinalIgnoreCase))
                next = config.AlternateVideo;
            if (!File.Exists(next) || string.Equals(next,activeVideoPath,StringComparison.OrdinalIgnoreCase)) return false;
            try {
                activeVideoPath = next;
                clipReady = false;
                lastProgress = clock.ElapsedMilliseconds;
                media.Volume = 0;
                media.Source = new Uri(next,UriKind.Absolute);
                media.Position = TimeSpan.Zero;
                if (!paused) media.Play();
                return true;
            } catch { return false; }
        }

        private void OnMediaFailed(object sender, ExceptionRoutedEventArgs e)
        {
            if (phase == Phase.Done || phase == Phase.Ending) return;
            if (TryFallback()) return;
            RecordSessionEvent("failed");
            if (firstProgress < 0 || appliedAlpha <= 0) { Teardown(); return; }
            phase = Phase.Ending;
            introClosing = true;
            volStartMs = -1;
            RampAlpha(0, 0.16, delegate { Teardown(); });
        }

        private void HookTargetEvents()
        {
            winEventDelegate = OnWinEvent;
            uint[][] ranges = new uint[][]
            {
                new uint[] { Native.EVENT_SYSTEM_MINIMIZESTART, Native.EVENT_SYSTEM_MINIMIZEEND },
                new uint[] { Native.EVENT_OBJECT_DESTROY, Native.EVENT_OBJECT_HIDE },
                new uint[] { Native.EVENT_OBJECT_LOCATIONCHANGE, Native.EVENT_OBJECT_LOCATIONCHANGE }
            };
            for (int i = 0; i < ranges.Length; i++)
            {
                IntPtr hk = Native.SetWinEventHook(
                    ranges[i][0],
                    ranges[i][1],
                    IntPtr.Zero,
                    winEventDelegate,
                    targetPid,
                    0,
                    Native.WINEVENT_OUTOFCONTEXT);
                if (hk != IntPtr.Zero) eventHooks.Add(hk);
            }
        }

        private void OnWinEvent(IntPtr hook, uint evType, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
        {
            if (phase == Phase.Done || hwnd != targetHwnd || idObject != 0) return;
            if (evType == Native.EVENT_OBJECT_DESTROY)
            {
                Teardown();
                return;
            }
            Follow(false);
        }

        private void StartTimer()
        {
            tick = new DispatcherTimer(DispatcherPriority.Render);
            tick.Interval = TimeSpan.FromMilliseconds(16);
            tick.Tick += delegate { Tick(); };
            tick.Start();
        }

        private void Tick()
        {
            if (phase == Phase.Done) return;
            Follow(false);
            if (phase == Phase.Done) return;
            EnsureOverlayStyle(false);

            long nowMs = clock.ElapsedMilliseconds;
            if (handoffDeadline > 0 && phase == Phase.Intro && !introClosing)
            {
                if (nowMs < nextProbe) return;
                nextProbe = nowMs + 32;
                if (nowMs < handoffDeadline && !WindowSettled(nowMs) &&
                    !(Native.IsEscapePressed() && Native.IsTargetForeground(targetHwnd, hostH))) return;
                BeginTransitionToRevealedOrExit(0.18, false);
                return;
            }
            if (phase == Phase.Intro && !introClosing && media != null)
            {
                // The media clock stops while buffering or paused. Use it for both ramps.
                double sourcePos = media.Position.TotalSeconds;
                double pos = Math.Max(0.0, (sourcePos - clipOffset) / clipRate);
                if (waitFrame && clipReady && sourcePos > clipOffset && !media.IsBuffering && !paused) {
                    waitFrame = false;
                    firstProgress = nowMs;
                    lastProgress = nowMs;
                }
                if (waitFrame && !paused && nowMs - lastProgress >= 5000) {
                    if (TryFallback()) return;
                    RecordSessionEvent("failed"); Teardown(); return;
                }
                if (!paused && !waitFrame) {
                    long gap = lastTick > 0 ? nowMs - lastTick : 0;
                    longestTick = Math.Max(longestTick, gap);
                    if (media.IsBuffering) totalBuffer += gap;
                    if (!media.IsBuffering && Math.Abs(sourcePos - lastPosition) > 0.001) {
                        lastPosition = sourcePos;
                        lastProgress = nowMs;
                        stalled = false;
                    } else if (nowMs - lastProgress >= 250 && !stalled) {
                        stalls++;
                        stalled = true;
                    }
                    if (nowMs - lastProgress > 4000) {
                        RecordSessionEvent("failed"); SkipIntro(); return;
                    }
                    lastTick = nowMs;
                }
                double effectiveEnd = clipDuration;
                if (config.MaxDurationSec >= 3 && (effectiveEnd <= 0 || config.MaxDurationSec < effectiveEnd))
                    effectiveEnd = config.MaxDurationSec;
                if (!waitFrame)
                {
                    if (config.SmartFinish && !paused && !handoffStarted && firstProgress >= 0 &&
                        nowMs-firstProgress >= 3000 && pos >= 3 && WindowSettled(nowMs) &&
                        (effectiveEnd <= 0 || effectiveEnd-pos > 0.6)) {
                        BeginTransitionToRevealedOrExit(0.45,false);
                        return;
                    }
                    double fadeIn = RuntimeConfig.Ease(pos / FadeTime(config.FadeIn));
                    double fadeOut = effectiveEnd > 0 ? RuntimeConfig.Ease((effectiveEnd - pos) / FadeTime(config.FadeOut)) : 1;
                    double floor = fadeOut < 1 && WantsAmbientBackground(config) ? Math.Max(0.05, Math.Min(0.40, AmbientLevel(config) / 100.0)) : 0;
                    if (!handoffStarted && fadeOut < 1) {
                        handoffStarted = true;
                        holdFrame = !WindowSettled(nowMs);
                    }
                    if (holdFrame && WindowSettled(nowMs) && effectiveEnd - pos > 0.18) {
                        holdFrame = false;
                        resumedFadeLength = effectiveEnd - pos;
                    }
                    double visualFade = resumedFadeLength > 0
                        ? RuntimeConfig.Ease((effectiveEnd - pos) / resumedFadeLength) : fadeOut;
                    SetAlpha(holdFrame ? fadeIn : fadeIn * (floor + (1 - floor) * visualFade));
                    double desired = introVolume * fadeIn * fadeOut;
                    if (Math.Abs(media.Volume - desired) > 0.00001) media.Volume = desired;
                }
                if (welcomeContainer != null && welcomeContainer.Visibility == Visibility.Visible)
                {
                    double wt = Math.Max(0.0, Math.Min(1.0, (pos - 0.15) / 0.60));
                    double ease = 1.0 - Math.Pow(1.0 - wt, 3.0);
                    welcomeContainer.Opacity = ease;
                    if (welcomeTranslate != null) welcomeTranslate.Y = (1.0 - ease) * 10.0;
                }

                if (skipHintContainer != null)
                {
                    double hintOp = RuntimeConfig.ComputeSkipHintOpacity(pos, config != null && config.ClickToSkip);
                    if (hintOp > 0.005)
                    {
                        skipHintContainer.Visibility = Visibility.Visible;
                        skipHintContainer.Opacity = hintOp;
                    }
                    else
                    {
                        skipHintContainer.Opacity = 0.0;
                        skipHintContainer.Visibility = Visibility.Collapsed;
                    }
                }

                if (progressTrack != null && progressFill != null)
                {
                    if (config != null && config.ProgressBar)
                    {
                        progressTrack.Visibility = Visibility.Visible;
                        progressTrack.Opacity = 0.88;
                        double frac = RuntimeConfig.ComputeProgressFraction(pos, clipDuration, config.MaxDurationSec);
                        progressScale.ScaleX = frac;
                    }
                    else
                    {
                        progressTrack.Opacity = 0.0;
                        progressTrack.Visibility = Visibility.Collapsed;
                    }
                }

                if (config != null && config.ClickToSkip)
                {
                    bool escDown = Native.IsEscapePressed();
                    if (escDown && !escWasDown && nowMs >= 220 && Native.IsTargetForeground(targetHwnd, hostH))
                    {
                        escWasDown = true;
                        SkipIntro();
                    }
                    else
                    {
                        escWasDown = escDown;
                    }
                }
                else
                {
                    escWasDown = false;
                }

                if (!introClosing && effectiveEnd > 0 && pos >= effectiveEnd)
                    FinishIntro();
            }
            else
            {
                if (welcomeContainer != null && welcomeContainer.Visibility == Visibility.Visible)
                {
                    double nextOp = Math.Max(0.0, welcomeContainer.Opacity - 0.14);
                    welcomeContainer.Opacity = nextOp;
                    if (nextOp <= 0.01) welcomeContainer.Visibility = Visibility.Collapsed;
                }
                if (skipHintContainer != null && skipHintContainer.Visibility == Visibility.Visible)
                {
                    double nextSkipOp = Math.Max(0.0, skipHintContainer.Opacity - 0.18);
                    skipHintContainer.Opacity = nextSkipOp;
                    if (nextSkipOp <= 0.01) skipHintContainer.Visibility = Visibility.Collapsed;
                }
                if (progressTrack != null && progressTrack.Visibility == Visibility.Visible)
                {
                    double nextBarOp = Math.Max(0.0, progressTrack.Opacity - 0.18);
                    progressTrack.Opacity = nextBarOp;
                    if (nextBarOp <= 0.01) progressTrack.Visibility = Visibility.Collapsed;
                }
            }

            if (phase == Phase.Revealed && nowMs >= nextCheckCoverMs)
            {
                nextCheckCoverMs = nowMs + 1000;
                CheckCover();
            }

            StepAlphaAnimation(nowMs);
            StepVolumeAnimation(nowMs);

            if (phase == Phase.Done) return;
            bool busy = (alphaStartMs >= 0) || (volStartMs >= 0) || phase == Phase.Intro || phase == Phase.Ending;
            TimeSpan want = TimeSpan.FromMilliseconds(busy ? 16 : 90);
            if (tick != null && tick.Interval != want) tick.Interval = want;
        }

        public void SkipIntro()
        {
            if (phase != Phase.Intro || introClosing) return;
            BeginTransitionToRevealedOrExit(0.18, true);
        }

        private void BeginTransitionToRevealedOrExit(double fadeSec, bool userSkipped)
        {
            if (introClosing || phase == Phase.Ending || phase == Phase.Done) return;
            introClosing = true;
            if (handoffDeadline > 0 && media != null && WantsAmbientBackground(config) && !paused) { media.Volume=0; media.Position=TimeSpan.Zero; media.Play(); }
            clickThrough = true;
            if (host != null) host.ClickThrough = true;
            EnsureOverlayStyle(true);
            if (rootGrid != null) rootGrid.Background = SWM.Brushes.Transparent;

            if (!userSkipped && media != null) media.Volume = 0.0;
            if (WantsAmbientBackground(config))
            {
                phase = Phase.Revealed;
                waitFrame = false;
                loopMode = true;
                if (media != null) media.SpeedRatio = 1.0;
                SyncAmbientVeil();
                RecordSessionEvent(userSkipped ? "skipped" : "ambient");
                double targetAlpha = Math.Max(0.05, Math.Min(0.40, AmbientLevel(config) / 100.0));
                RampVolume(0.0, fadeSec);
                RampAlpha(targetAlpha, fadeSec, null);
            }
            else
            {
                phase = Phase.Ending;
                loopMode = false;
                SyncAmbientVeil();
                RecordSessionEvent(userSkipped ? "skipped" : "completed");
                RampVolume(0.0, fadeSec);
                RampAlpha(0.0, fadeSec, delegate { Teardown(); });
            }
        }

        public void ApplyConfig(RuntimeConfig next)
        {
            if (next == null || phase == Phase.Done || phase == Phase.Ending) return;
            bool wasAmbient = WantsAmbientBackground(config);
            config = next;

            if (!next.IsAppEnabled(appId))
            {
                phase = Phase.Ending;
                SyncAmbientVeil();
                RampVolume(0.0, 0.25);
                RampAlpha(0.0, 0.25, delegate { Teardown(); });
                return;
            }

            if (phase == Phase.Intro && media != null)
            {
                volStartMs = -1;
                int effVol = next.ResolveEffectiveVolumeForApp(appId, next.IsQuietHourNow(), meetingMuted);
                introWasMuted = introWasMuted && (effVol <= 0);
                introVolume = effVol / 100.0;
                media.IsMuted = effVol == 0;
                SyncWelcomeOverlayText();
                SyncSkipHintVisibility();
                SyncProgressBarVisibility();
                ApplyWelcomeLayout();
                SyncMediaStretch(lastSurfaceW, lastSurfaceH);
            }
            else if (phase == Phase.Revealed)
            {
                if (!WantsAmbientBackground(next))
                {
                    phase = Phase.Ending;
                    loopMode = false;
                    SyncAmbientVeil();
                    RampAlpha(0.0, 0.35, delegate { Teardown(); });
                }
                else if (wasAmbient)
                {
                    SyncAmbientVeil();
                    SyncPlaybackState();
                    double targetAlpha = Math.Max(0.05, Math.Min(0.40, AmbientLevel(next) / 100.0));
                    RampAlpha(targetAlpha, 0.2, null);
                }
            }
        }

        private void Follow(bool force)
        {
            if (!Native.IsWindow(targetHwnd))
            {
                Teardown();
                return;
            }

            bool vis = Native.IsWindowVisible(targetHwnd) && !Native.IsIconic(targetHwnd) && !Native.Cloaked(targetHwnd);
            if (!vis)
            {
                if (!hidden)
                {
                    hidden = true;
                    ShowAll(false);
                    SyncPlaybackState();
                }
                return;
            }

            if (hidden)
            {
                hidden = false;
                boundsChangedAt = clock.ElapsedMilliseconds;
                ShowAll(true);
                force = true;
                nextCheckCoverMs = 0;
                SyncPlaybackState();
            }

            Native.RECT r;
            if (!Native.Bounds(targetHwnd, out r)) return;

            if (!SameRect(r, lastRect)) boundsChangedAt = clock.ElapsedMilliseconds;
            if (!force && overlayHValid() && overlayBox.Right > overlayBox.Left && SameRect(r, lastRect))
            {
                Native.RECT cur;
                double sc = CurrentScale();
                bool moved = Native.GetWindowRect(hostH, out cur) && !SameRect(cur, overlayBox);
                if (moved || Math.Abs(sc - placedScale) > 0.001)
                {
                    force = true;
                }
            }

            if (!force && SameRect(r, lastRect)) return;
            lastRect = r;
            overlayBox = r;

            int w = Math.Max(1, r.Right - r.Left);
            int h = Math.Max(1, r.Bottom - r.Top);
            SyncMediaStretch(w, h);
            uint f = Native.SWP_NOZORDER | Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER;
            if (hostH != IntPtr.Zero) Native.SetWindowPos(hostH, IntPtr.Zero, r.Left, r.Top, w, h, f);
            if (childH != IntPtr.Zero) Native.SetWindowPos(childH, IntPtr.Zero, 0, 0, w, h, f);

            SWM.Matrix m = (childSrc != null && childSrc.CompositionTarget != null)
                ? childSrc.CompositionTarget.TransformFromDevice
                : SWM.Matrix.Identity;
            placedScale = m.M11;
            if (rootGrid != null)
            {
                double logicalW = Math.Max(1, w * m.M11);
                rootGrid.Margin = new Thickness(0);
                rootGrid.Width = logicalW;
                rootGrid.Height = Math.Max(1, h * m.M22);
                if (welcomeLabel != null)
                {
                    welcomeLabel.FontSize = Math.Max(15.0, Math.Min(28.0, logicalW / 44.0));
                }
            }
        }

        private bool overlayHValid()
        {
            return hostH != IntPtr.Zero && Native.IsWindow(hostH);
        }

        private double CurrentScale()
        {
            return (childSrc != null && childSrc.CompositionTarget != null)
                ? childSrc.CompositionTarget.TransformFromDevice.M11
                : 1.0;
        }

        private static bool SameRect(Native.RECT a, Native.RECT b)
        {
            return a.Left == b.Left && a.Top == b.Top && a.Right == b.Right && a.Bottom == b.Bottom;
        }

        private void ShowAll(bool show)
        {
            int cmd = show ? Native.SW_SHOWNOACTIVATE : Native.SW_HIDE;
            if (hostH != IntPtr.Zero) Native.ShowWindow(hostH, cmd);
            if (show) StackAboveTarget();
        }

        private void StackAboveTarget()
        {
            if (hostH == IntPtr.Zero || !Native.IsWindow(targetHwnd)) return;
            IntPtr prev = Native.GetWindow(targetHwnd, Native.GW_HWNDPREV);
            if (prev == hostH) return;
            if (prev != IntPtr.Zero &&
                (Native.GetWindowLongPtrSafe(prev, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOPMOST) != 0 &&
                (Native.GetWindowLongPtrSafe(targetHwnd, Native.GWL_EXSTYLE).ToInt64() & Native.WS_EX_TOPMOST) == 0)
            {
                prev = IntPtr.Zero;
            }
            Native.SetWindowPos(hostH, prev, 0, 0, 0, 0,
                Native.SWP_NOMOVE | Native.SWP_NOSIZE | Native.SWP_NOACTIVATE | Native.SWP_NOOWNERZORDER);
        }

        private void EnsureOverlayStyle(bool always)
        {
            if (hostH == IntPtr.Zero) return;
            long ex = Native.GetWindowLongPtrSafe(hostH, Native.GWL_EXSTYLE).ToInt64();
            long want = (ex | Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE | Native.WS_EX_LAYERED) & ~Native.WS_EX_APPWINDOW;
            if (clickThrough) want |= Native.WS_EX_TRANSPARENT;
            else want &= ~Native.WS_EX_TRANSPARENT;

            if (want != ex && (styleFixes < 20 || (ex & Native.WS_EX_LAYERED) == 0 || always))
            {
                styleFixes++;
                Native.SetWindowLongPtrSafe(hostH, Native.GWL_EXSTYLE, new IntPtr(want));
                if ((ex & Native.WS_EX_LAYERED) == 0) ApplyAlpha(true);
            }
        }

        private void CheckCover()
        {
            if (hidden || hostH == IntPtr.Zero || phase != Phase.Revealed) return;
            Native.RECT box;
            if (!Native.Bounds(hostH, out box) || box.Right <= box.Left || box.Bottom <= box.Top) return;

            List<Native.RECT> monitors = new List<Native.RECT>();
            if (!Native.AllMonitorRects(monitors)) return;

            bool nowOccluded = false;
            using (SD.Region visible = new SD.Region(new SD.Rectangle(box.Left, box.Top, box.Right - box.Left, box.Bottom - box.Top)))
            {
                using (SD.Region screenArea = new SD.Region())
                {
                    screenArea.MakeEmpty();
                    for (int i = 0; i < monitors.Count; i++)
                    {
                        Native.RECT m = monitors[i];
                        screenArea.Union(new SD.Rectangle(m.Left, m.Top, m.Right - m.Left, m.Bottom - m.Top));
                    }
                    visible.Intersect(screenArea);
                }

                HashSet<IntPtr> seen = new HashSet<IntPtr>();
                IntPtr h = Native.GetWindow(hostH, Native.GW_HWNDPREV);
                while (h != IntPtr.Zero && seen.Add(h))
                {
                    if (Native.IsWindowVisible(h) && !Native.IsIconic(h) && !Native.Cloaked(h) && !Native.FullyTransparent(h))
                    {
                        Native.RECT r;
                        if (Native.Bounds(h, out r))
                        {
                            int left = Math.Max(box.Left, r.Left);
                            int top = Math.Max(box.Top, r.Top);
                            int right = Math.Min(box.Right, r.Right);
                            int bottom = Math.Min(box.Bottom, r.Bottom);
                            if (right > left && bottom > top)
                            {
                                visible.Exclude(new SD.Rectangle(left, top, right - left, bottom - top));
                            }
                        }
                    }
                    h = Native.GetWindow(h, Native.GW_HWNDPREV);
                }

                double remaining = 0;
                using (SD.Drawing2D.Matrix transform = new SD.Drawing2D.Matrix())
                {
                    SD.RectangleF[] scans = visible.GetRegionScans(transform);
                    for (int i = 0; i < scans.Length; i++) remaining += scans[i].Width * scans[i].Height;
                }
                double total = (double)(box.Right - box.Left) * (box.Bottom - box.Top);
                nowOccluded = remaining <= total * 0.10;
            }

            if (nowOccluded != occluded)
            {
                occluded = nowOccluded;
                SyncPlaybackState();
            }
        }

        private void SyncPlaybackState()
        {
            if (media == null || phase == Phase.Done) return;
            bool shouldPause = hidden || (phase == Phase.Revealed && (occluded || (config != null && config.PowerSaverPaused)));
            if (shouldPause == paused) return;
            paused = shouldPause;
            lastProgress = clock.ElapsedMilliseconds;
            lastTick = 0;
            stalled = false;
            try
            {
                if (paused) media.Pause();
                else media.Play();
            }
            catch
            {
            }
        }

        private void SetAlpha(double a)
        {
            alpha = Math.Max(0.0, Math.Min(1.0, a));
            ApplyAlpha(false);
        }

        private void ApplyAlpha(bool always)
        {
            if (hostH == IntPtr.Zero) return;
            int b = (int)Math.Round((waitFrame ? 0.0 : alpha) * 255.0);
            b = Math.Max(0, Math.Min(255, b));
            if (b == appliedAlpha && !always) return;
            appliedAlpha = b;
            if (!Native.SetLayeredWindowAttributes(hostH, 0, (byte)b, Native.LWA_ALPHA)) {
                appliedAlpha = -1;
                return;
            }
            if (b > 0 && firstProgress >= 0 && FirstVisible != null) {
                Action notify = FirstVisible;
                FirstVisible = null;
                notify();
            }
        }

        private void RampAlpha(double to, double seconds, Action then)
        {
            alphaFrom = alpha;
            alphaTo = to;
            alphaStartMs = clock.ElapsedMilliseconds;
            alphaDurSec = Math.Max(0.01, seconds);
            alphaDoneAction = then;
        }

        private void RampVolume(double to, double seconds)
        {
            if (media == null) return;
            volFrom = media.Volume;
            volTo = to;
            volStartMs = clock.ElapsedMilliseconds;
            volDurSec = Math.Max(0.01, seconds);
        }

        private void StepAlphaAnimation(long nowMs)
        {
            if (alphaStartMs < 0) return;
            double t = Math.Max(0.0, Math.Min(1.0, (nowMs - alphaStartMs) / 1000.0 / alphaDurSec));
            double k = RuntimeConfig.Ease(t);
            SetAlpha(alphaFrom + (alphaTo - alphaFrom) * (k*k*(3-2*k)));
            if (t >= 1.0)
            {
                alphaStartMs = -1;
                Action done = alphaDoneAction;
                alphaDoneAction = null;
                if (done != null) done();
            }
        }

        private void StepVolumeAnimation(long nowMs)
        {
            if (volStartMs < 0 || media == null) return;
            double t = Math.Max(0.0, Math.Min(1.0, (nowMs - volStartMs) / 1000.0 / volDurSec));
            double nextVol = Math.Max(0.0, Math.Min(1.0, volFrom + (volTo - volFrom) * RuntimeConfig.Ease(t)));
            media.Volume = nextVol;
            media.IsMuted = (nextVol <= 0.0001 && volTo <= 0.0001);
            if (t >= 1.0) volStartMs = -1;
        }

        public void Teardown()
        {
            if (phase == Phase.Done) return;
            phase = Phase.Done;

            if (tick != null)
            {
                tick.Stop();
                tick = null;
            }

            for (int i = 0; i < eventHooks.Count; i++)
            {
                if (eventHooks[i] != IntPtr.Zero) Native.UnhookWinEvent(eventHooks[i]);
            }
            eventHooks.Clear();

            if (media != null)
            {
                media.MediaOpened -= OnMediaOpened;
                media.MediaEnded -= OnMediaEnded;
                media.MediaFailed -= OnMediaFailed;
                try { media.Stop(); } catch { }
                try { media.Close(); } catch { }
                media = null;
            }

            ambientVeil = null;
            welcomeContainer = null;
            welcomeLabel = null;
            welcomeTranslate = null;
            skipHintContainer = null;
            skipHintLabel = null;
            progressTrack = null;
            progressFill = null;

            if (childSrc != null)
            {
                try { childSrc.RemoveHook(ChildWndProc); } catch { }
                try { childSrc.Dispose(); } catch { }
                childSrc = null;
            }
            childH = IntPtr.Zero;

            if (host != null)
            {
                try { host.Close(); } catch { }
                try { host.Dispose(); } catch { }
                host = null;
            }
            hostH = IntPtr.Zero;

            if (onClosedCallback != null)
            {
                onClosedCallback(targetHwnd);
            }
        }
    }

    internal sealed class DaemonHost
    {
        private static readonly AppProfile[] Profiles = new AppProfile[]
        {
            new AppProfile { Id = "codex", ProcessNames = new string[] { "chatgpt", "codex" }, IgnoreSeparators = false, RequireChromeClass = false },
            new AppProfile { Id = "gemini", ProcessNames = new string[] { "antigravity" }, IgnoreSeparators = false, RequireChromeClass = false },
            new AppProfile { Id = "deepseek", ProcessNames = new string[] { "deepseekharness" }, IgnoreSeparators = true, RequireChromeClass = false },
            new AppProfile { Id = "claude", ProcessNames = new string[] { "claude" }, IgnoreSeparators = false, RequireChromeClass = true }
        };

        private readonly string configPath;
        private readonly string logPath;
        private readonly int parentPid;
        private readonly Random rng = new Random();
        private string lastRandomVideo = "";
        private RuntimeConfig config = new RuntimeConfig();
        private DateTime lastConfigWriteUtc = DateTime.MinValue;
        private long lastPreviewNonce = 0;
        private bool initialScan = true;

        private readonly Dictionary<string,DateTime> lastIntro = new Dictionary<string,DateTime>();
        private readonly HashSet<uint> seenPids = new HashSet<uint>();
        private readonly Dictionary<uint, string> pidNameCache = new Dictionary<uint, string>();
        private readonly Dictionary<IntPtr, OverlaySession> sessions = new Dictionary<IntPtr, OverlaySession>();
        private readonly DispatcherTimer scanTimer;
        private DispatcherTimer trimTimer;

        private string plannedApp, plannedVideo;
        private DateTime plannedUntil;
        private bool Cooling(string id)
        {
            DateTime last, now = DateTime.UtcNow;
            return config.CooldownSec > 0 && lastIntro.TryGetValue(id, out last)
                && now >= last && (now-last).TotalSeconds < config.CooldownSec;
        }

        private string TakeVideo(string id)
        {
            if (plannedApp == id) {
                plannedApp = null;
                if (DateTime.UtcNow < plannedUntil && File.Exists(plannedVideo)) return plannedVideo;
            }
            return config.ResolveVideoPathForApp(id, lastRandomVideo, rng);
        }

        private void LoadCooldown()
        {
            try {
                string p = configPath + ".cooldown";
                if (!File.Exists(p) || new FileInfo(p).Length > 65536) return;
                var entries = new JavaScriptSerializer().Deserialize<Dictionary<string,long>>(File.ReadAllText(p));
                long now = DateTime.UtcNow.Ticks;
                foreach (var pair in entries)
                    if (pair.Value <= now && pair.Value > now - TimeSpan.TicksPerDay)
                        lastIntro[pair.Key] = new DateTime(pair.Value, DateTimeKind.Utc);
            } catch { lastIntro.Clear(); }
        }

        private void RecordIntro(string id)
        {
            lastIntro[id] = DateTime.UtcNow;
            if (config.CooldownSec <= 0) return;
            string p = configPath + ".cooldown";
            string tmp = p + "." + Guid.NewGuid().ToString("N");
            try {
                var entries = new Dictionary<string,long>();
                foreach (var pair in lastIntro)
                    if ((DateTime.UtcNow-pair.Value).TotalDays < 1) entries[pair.Key]=pair.Value.Ticks;
                File.WriteAllText(tmp,new JavaScriptSerializer().Serialize(entries));
                if(File.Exists(p)) File.Replace(tmp,p,null); else File.Move(tmp,p);
            } catch { try { File.Delete(tmp); } catch {} }
        }

        public DaemonHost(string configPath, int parentPid, string logPath)
        {
            this.configPath = configPath;
            this.parentPid = parentPid;
            this.logPath = logPath ?? "";

            LoadCooldown();
            ReloadConfig(true);

            scanTimer = new DispatcherTimer(DispatcherPriority.Background);
            scanTimer.Interval = TimeSpan.FromMilliseconds(320);
            scanTimer.Tick += delegate { Pulse(); };
            scanTimer.Start();
            Pulse();
        }

        private void Pulse()
        {
            if (IsParentExited())
            {
                ShutdownAll();
                WF.Application.ExitThread();
                return;
            }

            ReloadConfig(false);
            OverlaySession.ReleaseWarm(false);
            ScanWindows();
        }

        private bool IsParentExited()
        {
            if (parentPid <= 0) return false;
            try
            {
                using (Process proc = Process.GetProcessById(parentPid))
                {
                    return proc.HasExited;
                }
            }
            catch
            {
                return true;
            }
        }

        private void ReloadConfig(bool force)
        {
            if (string.IsNullOrEmpty(configPath) || !File.Exists(configPath)) return;
            try
            {
                DateTime mtime = File.GetLastWriteTimeUtc(configPath);
                if (!force && mtime == lastConfigWriteUtc) return;
                string raw = File.ReadAllText(configPath, Encoding.UTF8);
                RuntimeConfig next = RuntimeConfig.ParseJson(raw);
                lastConfigWriteUtc = mtime;
                config = next;
                plannedApp = null;
                bool preview = config.PreviewNonce > lastPreviewNonce && !string.IsNullOrEmpty(config.PreviewAppId);
                string targetApp = preview ? config.PreviewAppId : "codex";
                if (sessions.Count == 0 && config.PrimeOnLaunch && !config.PowerSaverPaused &&
                    (preview || (config.Enabled && config.IsAppEnabled(targetApp) && !Cooling(targetApp)))) {
                    plannedApp = targetApp;
                    plannedVideo = config.ResolveVideoPathForApp(targetApp, lastRandomVideo, rng);
                    plannedUntil = DateTime.UtcNow.AddSeconds(45);
                    OverlaySession.Prime(config, plannedVideo);
                } else OverlaySession.ReleaseWarm(true);
                List<OverlaySession> snapshot = new List<OverlaySession>(sessions.Values);
                for (int i = 0; i < snapshot.Count; i++)
                {
                    snapshot[i].ApplyConfig(next);
                }
            }
            catch
            {
                // Ignore transient write lock; next 320ms tick retries cleanly.
            }
        }

        private void ScanWindows()
        {
            // Prune done sessions
            List<IntPtr> deadKeys = new List<IntPtr>();
            foreach (KeyValuePair<IntPtr, OverlaySession> kv in sessions)
            {
                if (kv.Value.IsDone || !Native.IsWindow(kv.Key)) deadKeys.Add(kv.Key);
            }
            for (int i = 0; i < deadKeys.Count; i++)
            {
                sessions[deadKeys[i]].Teardown();
                sessions.Remove(deadKeys[i]);
            }
            if (deadKeys.Count > 0 && sessions.Count == 0)
            {
                ScheduleMemoryTrim();
            }

            // Release exited PIDs so relaunching triggers boot overlay again (no full Process.GetProcesses snapshot on idle ticks)
            List<uint> exited = new List<uint>();
            foreach (uint pid in seenPids)
            {
                if (!Native.IsProcessAlive(pid)) exited.Add(pid);
            }
            for (int i = 0; i < exited.Count; i++)
            {
                seenPids.Remove(exited[i]);
                pidNameCache.Remove(exited[i]);
            }

            if (pidNameCache.Count > 256)
            {
                List<uint> staleCache = new List<uint>();
                foreach (KeyValuePair<uint, string> kv in pidNameCache)
                {
                    if (!Native.IsProcessAlive(kv.Key)) staleCache.Add(kv.Key);
                }
                for (int i = 0; i < staleCache.Count; i++)
                {
                    pidNameCache.Remove(staleCache[i]);
                }
            }

            if (initialScan)
            {
                initialScan = false;
                Process[] initProcs = Process.GetProcesses();
                for (int i = 0; i < initProcs.Length; i++)
                {
                    Process p = initProcs[i];
                    try
                    {
                        uint pid = (uint)p.Id;
                        string pname = p.ProcessName;
                        pidNameCache[pid] = pname;
                        if (FindProfileForProcess(pname, config) != null)
                        {
                            seenPids.Add(pid);
                        }
                    }
                    catch
                    {
                    }
                    finally
                    {
                        p.Dispose();
                    }
                }
                // Fall through if an explicit previewRequest arrived on launch
                if (config.PreviewNonce <= 0) return;
            }

            // Collect eligible top-level visible main windows per profile (cheap window checks first)
            Dictionary<string, List<KeyValuePair<IntPtr, uint>>> candidatesByProfile =
                new Dictionary<string, List<KeyValuePair<IntPtr, uint>>>(StringComparer.OrdinalIgnoreCase);
            HashSet<string> minimizedProfiles = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            bool meetingActive = false;

            Native.EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (!Native.IsWindowVisible(hwnd) || Native.Cloaked(hwnd)) return true;
                bool isMinimized = Native.IsIconic(hwnd);
                if (Native.GetWindow(hwnd, Native.GW_OWNER) != IntPtr.Zero) return true;
                if (Native.GetAncestor(hwnd, Native.GA_ROOT) != hwnd) return true;

                if (!isMinimized)
                {
                    Native.RECT r;
                    if (!Native.Bounds(hwnd, out r)) return true;
                    if ((r.Right - r.Left) < 320 || (r.Bottom - r.Top) < 220) return true;
                }

                uint pid;
                Native.GetWindowThreadProcessId(hwnd, out pid);
                string procName;
                if (!pidNameCache.TryGetValue(pid, out procName))
                {
                    procName = Native.TryGetProcessBaseName(pid);
                    pidNameCache[pid] = procName;
                }
                if (string.IsNullOrEmpty(procName)) return true;
                if (!meetingActive && config.MuteOnMeeting && RuntimeConfig.IsMeetingOrRecordingProcess(procName))
                {
                    meetingActive = true;
                }

                AppProfile profile = FindProfileForProcess(procName, config);
                if (profile == null) return true;

                if (profile.RequireChromeClass)
                {
                    StringBuilder sb = new StringBuilder(64);
                    Native.GetClassName(hwnd, sb, sb.Capacity);
                    if (!string.Equals(sb.ToString(), "Chrome_WidgetWin_1", StringComparison.Ordinal)) return true;
                }

                if (isMinimized)
                {
                    minimizedProfiles.Add(profile.Id);
                    return true;
                }

                List<KeyValuePair<IntPtr, uint>> list;
                if (!candidatesByProfile.TryGetValue(profile.Id, out list))
                {
                    list = new List<KeyValuePair<IntPtr, uint>>();
                    candidatesByProfile[profile.Id] = list;
                }
                list.Add(new KeyValuePair<IntPtr, uint>(hwnd, pid));
                return true;
            }, IntPtr.Zero);

            // 1. Handle explicit on-demand preview request (can preview an already-open window)
            if (config.PreviewNonce > lastPreviewNonce && !string.IsNullOrEmpty(config.PreviewAppId))
            {
                lastPreviewNonce = config.PreviewNonce;
                List<KeyValuePair<IntPtr, uint>> previewList;
                if (candidatesByProfile.TryGetValue(config.PreviewAppId, out previewList) && previewList.Count > 0)
                {
                    string previewVid = TakeVideo(config.PreviewAppId);
                    if (!string.IsNullOrEmpty(previewVid) && File.Exists(previewVid))
                    {
                        KeyValuePair<IntPtr, uint> target = previewList[0];
                        seenPids.Add(target.Value);
                        StartSession(config.PreviewAppId, target.Key, target.Value, previewVid);
                    }
                    else
                    {
                        AppendOverlayEvent(config.PreviewAppId, "", 0, "preview_no_video", false);
                    }
                }
                else if (minimizedProfiles.Contains(config.PreviewAppId))
                {
                    AppendOverlayEvent(config.PreviewAppId, "", 0, "preview_minimized", false);
                }
                else
                {
                    AppendOverlayEvent(config.PreviewAppId, "", 0, "preview_not_running", false);
                }
            }

            if (!config.Enabled) return;

            // 2. Auto-attach to newly launched windows of enabled profiles (resolve video lazily to avoid idle File.Exists I/O)
            int fullscreenState = -1;
            List<AppProfile> allProfiles = GetAllProfiles(config);
            for (int i = 0; i < allProfiles.Count; i++)
            {
                AppProfile prof = allProfiles[i];
                if (!config.IsAppEnabled(prof.Id)) continue;

                List<KeyValuePair<IntPtr, uint>> hits;
                if (!candidatesByProfile.TryGetValue(prof.Id, out hits) || hits.Count == 0) continue;

                string appVid = null;
                for (int j = 0; j < hits.Count; j++)
                {
                    IntPtr hwnd = hits[j].Key;
                    uint pid = hits[j].Value;
                    if (seenPids.Contains(pid) || sessions.ContainsKey(hwnd)) continue;
                    if (config.SkipFullscreen)
                    {
                        if (fullscreenState < 0) fullscreenState = Native.IsFullscreenOrPresentationActive() ? 1 : 0;
                        if (fullscreenState == 1)
                        {
                            seenPids.Add(pid);
                            continue;
                        }
                    }
                    if (Cooling(prof.Id)) { seenPids.Add(pid); continue; }
                    if (appVid == null)
                    {
                        appVid = TakeVideo(prof.Id);
                    }
                    if (string.IsNullOrEmpty(appVid) || !File.Exists(appVid)) break;
                    seenPids.Add(pid);
                    StartSession(prof.Id, hwnd, pid, appVid, true, config.MuteOnMeeting && meetingActive);
                }
            }
        }

        private void CancelMemoryTrim()
        {
            if (trimTimer != null)
            {
                trimTimer.Stop();
                trimTimer = null;
            }
        }

        private void ScheduleMemoryTrim()
        {
            CancelMemoryTrim();
            trimTimer = new DispatcherTimer(DispatcherPriority.Background);
            trimTimer.Interval = TimeSpan.FromMilliseconds(1200);
            trimTimer.Tick += delegate
            {
                CancelMemoryTrim();
                if (sessions.Count == 0)
                {
                    Native.TrimWorkingSet();
                }
            };
            trimTimer.Start();
        }

        private void StartSession(string appId, IntPtr hwnd, uint pid, string resolvedVideoPath, bool automatic = false, bool meetingMuted = false)
        {
            CancelMemoryTrim();
            OverlaySession existing;
            if (sessions.TryGetValue(hwnd, out existing))
            {
                existing.Teardown();
                sessions.Remove(hwnd);
            }


            OverlaySession session = new OverlaySession(
                appId,
                hwnd,
                pid,
                config,
                resolvedVideoPath,
                delegate(IntPtr closedHwnd)
                {
                    sessions.Remove(closedHwnd);
                    if (sessions.Count == 0) ScheduleMemoryTrim();
                },
                delegate(string evAppId, string evVideo, long evDurationMs, string evOutcome, bool evMuted, long[] metrics)
                {
                    AppendOverlayEvent(evAppId, evVideo, evDurationMs, evOutcome, evMuted, metrics);
                },
                meetingMuted);
            if (!session.IsDone)
            {
                session.FirstVisible = delegate {
                    if (config.RandomVideoEnabled) lastRandomVideo = resolvedVideoPath;
                    if (automatic) RecordIntro(appId);
                };
                sessions[hwnd] = session;
            }
        }

        private void AppendOverlayEvent(string appId, string videoName, long durationMs, string outcome, bool muted, long[] metrics = null)
        {
            if (string.IsNullOrEmpty(logPath)) return;
            try
            {
                string dir = Path.GetDirectoryName(logPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

                JavaScriptSerializer serializer = new JavaScriptSerializer();
                Dictionary<string, object> row = new Dictionary<string, object>();
                row["ts"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                row["appId"] = appId ?? "";
                row["video"] = videoName ?? "";
                row["durationMs"] = Math.Max(0L, durationMs);
                row["outcome"] = outcome ?? "completed";
                row["muted"] = muted;
                if (metrics != null) row["timing"] = metrics;
                string line = serializer.Serialize(row);

                if (File.Exists(logPath) && new FileInfo(logPath).Length > 65536)
                {
                    string[] oldLines = File.ReadAllLines(logPath, Encoding.UTF8);
                    int keep = Math.Min(40, oldLines.Length);
                    List<string> trimmed = new List<string>();
                    for (int i = oldLines.Length - keep; i < oldLines.Length; i++)
                    {
                        if (!string.IsNullOrEmpty(oldLines[i])) trimmed.Add(oldLines[i]);
                    }
                    trimmed.Add(line);
                    File.WriteAllLines(logPath, trimmed.ToArray(), new UTF8Encoding(false));
                }
                else
                {
                    File.AppendAllText(logPath, line + "\n", new UTF8Encoding(false));
                }
            }
            catch
            {
                // Best effort diagnostics logging only.
            }
        }

        public static List<AppProfile> GetAllProfiles(RuntimeConfig cfg)
        {
            List<AppProfile> list = new List<AppProfile>(Profiles);
            if (cfg != null && cfg.CustomProfiles != null)
            {
                for (int i = 0; i < cfg.CustomProfiles.Count; i++)
                {
                    CustomProfileEntry cp = cfg.CustomProfiles[i];
                    if (string.IsNullOrEmpty(cp.Id) || string.IsNullOrEmpty(cp.ProcessName)) continue;
                    AppProfile prof = new AppProfile();
                    prof.Id = cp.Id;
                    prof.ProcessNames = new string[] { cp.ProcessName.ToLowerInvariant() };
                    prof.IgnoreSeparators = false;
                    prof.RequireChromeClass = false;
                    list.Add(prof);
                }
            }
            return list;
        }

        public static AppProfile FindProfileForProcess(string procName, RuntimeConfig cfg)
        {
            for (int i = 0; i < Profiles.Length; i++)
            {
                if (Profiles[i].MatchesProcess(procName)) return Profiles[i];
            }
            if (cfg != null && cfg.CustomProfiles != null)
            {
                for (int i = 0; i < cfg.CustomProfiles.Count; i++)
                {
                    CustomProfileEntry cp = cfg.CustomProfiles[i];
                    AppProfile prof = new AppProfile();
                    prof.Id = cp.Id;
                    prof.ProcessNames = new string[] { cp.ProcessName.ToLowerInvariant() };
                    prof.IgnoreSeparators = false;
                    prof.RequireChromeClass = false;
                    if (prof.MatchesProcess(procName)) return prof;
                }
            }
            return null;
        }

        public static AppProfile FindProfileForProcess(string procName)
        {
            return FindProfileForProcess(procName, null);
        }

        public void ShutdownAll()
        {
            OverlaySession.ReleaseWarm(true);
            CancelMemoryTrim();
            if (scanTimer != null) scanTimer.Stop();
            List<OverlaySession> copy = new List<OverlaySession>(sessions.Values);
            sessions.Clear();
            for (int i = 0; i < copy.Count; i++)
            {
                copy[i].Teardown();
            }
        }
    }

    internal static class Program
    {
        private static int RunSelfTest()
        {
            Native.EnablePerMonitorDpi();

            string sampleJson = "{\"enabled\":true,\"apps\":{\"codex\":true,\"gemini\":true,\"deepseek\":true,\"claude\":false},\"videoPath\":\"test.mp4\",\"randomVideoEnabled\":true,\"videoPool\":[\"v1.mp4\",\"v2.mp4\"],\"fitMode\":\"contain\",\"welcomePosition\":\"top-right\",\"welcomeTitleEnabled\":true,\"maxDurationSec\":6,\"quietHours\":{\"enabled\":true,\"startHour\":23,\"endHour\":7},\"appConfigs\":{\"codex\":{\"videoPath\":\"\",\"usePool\":true,\"welcomeText\":\"Welcome to GPT World\",\"volume\":42},\"custom-cursor\":{\"videoPath\":\"\",\"usePool\":true,\"welcomeText\":\"Welcome to Cursor World\",\"volume\":-1}},\"customProfiles\":[{\"id\":\"custom-cursor\",\"processName\":\"cursor\",\"enabled\":true}],\"keepAmbientBackground\":true,\"ambientSkipCodex\":true,\"ambientOpacity\":18,\"ambientStyle\":\"dark-veil\",\"volume\":85,\"clickToSkip\":true}";
            RuntimeConfig parsed = RuntimeConfig.ParseJson(sampleJson);
            if (!parsed.Enabled || !parsed.IsAppEnabled("codex") || !parsed.IsAppEnabled("gemini") || !parsed.IsAppEnabled("deepseek") || parsed.IsAppEnabled("claude") || !parsed.IsAppEnabled("custom-cursor"))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: config apps mismatch");
                return 2;
            }
            if (parsed.AmbientOpacity != 18 || !string.Equals(parsed.AmbientStyle, "dark-veil", StringComparison.Ordinal))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: opacity/ambientStyle mismatch");
                return 3;
            }
            if (!parsed.RandomVideoEnabled || parsed.VideoPool.Count != 2 || !string.Equals(parsed.PickRandomPoolVideo("v1.mp4", new Random(0), false), "v2.mp4", StringComparison.Ordinal))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: randomVideoPool non-repeat mismatch");
                return 7;
            }
            if (parsed.Volume != 85 || parsed.MaxDurationSec != 6 || !parsed.WelcomeTitleEnabled)
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: volume/maxDuration/welcome mismatch");
                return 3;
            }
            if (!parsed.IsQuietHour(23) || !parsed.IsQuietHour(2) || parsed.IsQuietHour(12))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: quietHours logic mismatch");
                return 5;
            }
            if (parsed.ResolveEffectiveVolumeForApp("codex", false) != 42 ||
                parsed.ResolveEffectiveVolumeForApp("codex", true) != 0 ||
                parsed.ResolveEffectiveVolumeForApp("custom-cursor", false) != 85 ||
                !string.Equals(parsed.ResolveWelcomeTextForApp("codex"), "Welcome to GPT World", StringComparison.Ordinal))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: per-app override mismatch");
                return 6;
            }

            string[][] cases = new string[][]
            {
                new string[] { "chatgpt", "codex" },
                new string[] { "Codex.exe", "codex" },
                new string[] { "Antigravity", "gemini" },
                new string[] { "DeepSeek-Harness", "deepseek" },
                new string[] { "deepseek_harness", "deepseek" },
                new string[] { "claude", "claude" },
                new string[] { "Cursor.exe", "custom-cursor" }
            };
            for (int i = 0; i < cases.Length; i++)
            {
                AppProfile match = DaemonHost.FindProfileForProcess(cases[i][0], parsed);
                if (match == null || !string.Equals(match.Id, cases[i][1], StringComparison.Ordinal))
                {
                    Console.Error.WriteLine("SELF_TEST_FAIL: process match failed for " + cases[i][0]);
                    return 4;
                }
            }

            uint selfPid = (uint)Process.GetCurrentProcess().Id;
            if (!Native.IsProcessAlive(selfPid))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: IsProcessAlive returned false for self");
                return 8;
            }
            string selfName = Native.TryGetProcessBaseName(selfPid);
            if (!string.Equals(selfName, "StarveilBootOverlay", StringComparison.OrdinalIgnoreCase))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: TryGetProcessBaseName mismatch: " + selfName);
                return 9;
            }

            if (!string.Equals(parsed.FitMode, "contain", StringComparison.Ordinal) ||
                !string.Equals(parsed.WelcomePosition, "top-right", StringComparison.Ordinal) ||
                RuntimeConfig.ShouldContainForAspect("smart", 1920, 1080) ||
                RuntimeConfig.ShouldContainForAspect("smart", 2560, 1600) ||
                !RuntimeConfig.ShouldContainForAspect("smart", 900, 1200) ||
                !RuntimeConfig.ShouldContainForAspect("smart", 3440, 1080) ||
                !RuntimeConfig.ShouldContainForAspect("contain", 1920, 1080) ||
                RuntimeConfig.ShouldContainForAspect("cover", 900, 1200))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: fitMode/welcomePosition mismatch");
                return 10;
            }

            if (RuntimeConfig.Ease(-1) != 0 || RuntimeConfig.Ease(0.5) != 0.5 ||
                RuntimeConfig.Ease(1.2) != 1 || RuntimeConfig.Ease(0.25) != 0.15625) return 18;
            RuntimeConfig gate = RuntimeConfig.ParseJson(@"{""clientWaitUntil"":1798500045000}");
            if (!gate.WaitingForClient("codex",1798500000000L) || gate.WaitingForClient("codex",1798500045000L) ||
                gate.WaitingForClient("other",1798500000000L) || gate.WaitingForClient("codex",0L)) return 28;
            gate.ClientWaitUntil = 0;
            if (gate.WaitingForClient("codex",1798500000100L)) return 29;
            RuntimeConfig testClip = RuntimeConfig.ParseJson(@"{""clipStart"":1000,""clipEnd"":7500,""speed"":125,""fadeOut"":350,""appConfigs"":{""codex"":{""speed"":75,""backdrop"":""uniform"",""backdropOpacity"":25}}}");
            if (testClip.ClipStart != 1000 || testClip.ClipEnd != 7500 || testClip.Speed != 125 || testClip.FadeOut != 350 ||
                testClip.AppConfigs["codex"].Speed != 75 || testClip.AppConfigs["codex"].BackdropOpacity != 25 ||
                testClip.AppConfigs["codex"].Backdrop != "uniform") return 17;
            RuntimeConfig mutedCfg = RuntimeConfig.ParseJson("{\"enabled\":true,\"muted\":true,\"skipFullscreen\":true,\"muteOnMeeting\":true,\"powerSaverPaused\":true,\"progressBar\":true,\"volume\":90,\"appConfigs\":{\"codex\":{\"volume\":55}}}");
            if (!mutedCfg.Muted || !mutedCfg.SkipFullscreen || !mutedCfg.MuteOnMeeting || !mutedCfg.PowerSaverPaused || !mutedCfg.ProgressBar || mutedCfg.ResolveEffectiveVolumeForApp("codex", false) != 0)
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: muted/skipFullscreen/muteOnMeeting/powerSaverPaused/progressBar mismatch");
                return 11;
            }
            if (mutedCfg.ResolveEffectiveVolumeForApp("codex", false, true) != 0 ||
                !RuntimeConfig.IsMeetingOrRecordingProcess("WeMeetApp.exe") ||
                !RuntimeConfig.IsMeetingOrRecordingProcess("obs64") ||
                RuntimeConfig.IsMeetingOrRecordingProcess("notepad"))
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: muteOnMeeting detection/volume mismatch");
                return 11;
            }
            if (Math.Abs(RuntimeConfig.ComputeProgressFraction(2.5, 10.0, 0) - 0.25) > 0.001 ||
                Math.Abs(RuntimeConfig.ComputeProgressFraction(3.0, 10.0, 6) - 0.50) > 0.001 ||
                RuntimeConfig.ComputeProgressFraction(12.0, 10.0, 0) != 1.0 ||
                RuntimeConfig.ComputeProgressFraction(1.0, 0.0, 0) != 0.0)
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: ComputeProgressFraction mismatch");
                return 12;
            }
            if (RuntimeConfig.ComputeSkipHintOpacity(0.1, true) != 0.0 ||
                RuntimeConfig.ComputeSkipHintOpacity(1.5, true) <= 0.7 ||
                RuntimeConfig.ComputeSkipHintOpacity(4.5, true) != 0.0 ||
                RuntimeConfig.ComputeSkipHintOpacity(1.5, false) != 0.0)
            {
                Console.Error.WriteLine("SELF_TEST_FAIL: ComputeSkipHintOpacity mismatch");
                return 11;
            }
            Native.IsFullscreenOrPresentationActive();
            Native.TrimWorkingSet();

            Console.WriteLine("STARVEIL_OVERLAY_SELF_TEST=OK");
            return 0;
        }

        [STAThread]
        public static int Main(string[] args)
        {
            string configPath = "";
            string logPath = "";
            int parentPid = 0;
            bool selfTest = false;

            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--self-test", StringComparison.OrdinalIgnoreCase))
                {
                    selfTest = true;
                }
                else if (string.Equals(args[i], "--config", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    configPath = args[++i];
                }
                else if (string.Equals(args[i], "--log", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    logPath = args[++i];
                }
                else if (string.Equals(args[i], "--parent-pid", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    int.TryParse(args[++i], out parentPid);
                }
            }

            if (selfTest) return RunSelfTest();
            if (string.IsNullOrEmpty(configPath)) return 1;

            Native.EnablePerMonitorDpi();
            WF.Application.EnableVisualStyles();

            DaemonHost daemon = new DaemonHost(configPath, parentPid, logPath);
            WF.Application.ApplicationExit += delegate { daemon.ShutdownAll(); };
            WF.Application.Run();
            return 0;
        }
    }
}
