// The Operator's docker bridge (resources/operator-bin/docker.exe).
//
// The Operator engine runs `docker ...` for its workspace and its browser. Its containers live in
// the Operator's own computer: a private WSL 2 guest with a Docker of its own, never Docker Desktop.
// This small program is the `docker` the engine finds on its PATH: it passes the call, unchanged,
// to that guest (`wsl.exe --distribution <guest> --user root --exec /usr/local/bin/operator-docker`).
// It refuses any guest name that is not the Operator's, hands its own input and output straight to
// the call (binary safe), opens no window, and takes the call down with it if it is stopped.
// Adapted from the upstream engine's wsl-docker_windows.go (Apache-2.0); built with the C# compiler
// that ships with Windows (scripts/build-operator-docker.mjs).
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

static class OperatorDocker
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO
    {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX; public int dwY; public int dwXSize; public int dwYSize; public int dwXCountChars; public int dwYCountChars;
        public int dwFillAttribute; public int dwFlags; public short wShowWindow; public short cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput; public IntPtr hStdOutput; public IntPtr hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public int dwProcessId; public int dwThreadId; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS { public ulong a; public ulong b; public ulong c; public ulong d; public ulong e; public ulong f; }
    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit; public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed;
    }

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, StringBuilder commandLine, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr environment, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, int length);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    const int STARTF_USESTDHANDLES = 0x100;
    const uint CREATE_NO_WINDOW = 0x08000000, CREATE_SUSPENDED = 0x4, CREATE_UNICODE_ENVIRONMENT = 0x400;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

    /** One argument, quoted the way the C runtime (and wsl.exe) reads a command line back. */
    static void Quote(StringBuilder line, string argument)
    {
        if (line.Length > 0) line.Append(' ');
        if (argument.Length > 0 && argument.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) { line.Append(argument); return; }
        line.Append('"');
        for (int i = 0; ; i++)
        {
            int slashes = 0;
            while (i < argument.Length && argument[i] == '\\') { i++; slashes++; }
            if (i == argument.Length) { line.Append('\\', slashes * 2); break; }
            if (argument[i] == '"') line.Append('\\', slashes * 2 + 1).Append('"');
            else line.Append('\\', slashes).Append(argument[i]);
        }
        line.Append('"');
    }

    static int Main(string[] args)
    {
        string guest = Environment.GetEnvironmentVariable("NOD_WSL_DISTRIBUTION") ?? "";
        if (!Regex.IsMatch(guest, "^ensemble-operator-[a-f0-9]{12}$")) return 64;
        string system = Environment.GetEnvironmentVariable("SYSTEMROOT") ?? "";
        if (!Path.IsPathRooted(system)) return 64;
        string wsl = Path.Combine(system, "System32", "wsl.exe");

        var line = new StringBuilder();
        Quote(line, wsl);
        foreach (string a in new[] { "--distribution", guest, "--user", "root", "--exec", "/usr/local/bin/operator-docker" }) Quote(line, a);
        foreach (string a in args) Quote(line, a);

        // The guest gets nothing of this computer's environment beyond what wsl.exe itself needs.
        var environment = new StringBuilder();
        foreach (string key in new[] { "SYSTEMROOT", "USERPROFILE", "LOCALAPPDATA", "TEMP", "TMP" })
        {
            string value = Environment.GetEnvironmentVariable(key);
            if (!string.IsNullOrEmpty(value)) environment.Append(key).Append('=').Append(value).Append('\0');
        }
        environment.Append("WSL_UTF8=1").Append('\0').Append('\0');
        IntPtr block = Marshal.StringToHGlobalUni(environment.ToString());

        var si = new STARTUPINFO();
        si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        si.dwFlags = STARTF_USESTDHANDLES;
        si.hStdInput = GetStdHandle(-10);
        si.hStdOutput = GetStdHandle(-11);
        si.hStdError = GetStdHandle(-12);
        PROCESS_INFORMATION pi;
        if (!CreateProcessW(wsl, line, IntPtr.Zero, IntPtr.Zero, true, CREATE_NO_WINDOW | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT, block, null, ref si, out pi)) return 127;

        // If this program is stopped (the engine stops a call that takes too long), the call goes with it.
        IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
        if (job != IntPtr.Zero)
        {
            var limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if (SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION)))) AssignProcessToJobObject(job, pi.hProcess);
        }
        ResumeThread(pi.hThread);
        WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
        uint code;
        return GetExitCodeProcess(pi.hProcess, out code) ? unchecked((int)code) : 127;
    }
}
