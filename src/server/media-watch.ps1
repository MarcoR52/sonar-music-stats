# Reads what Spotify is playing on this PC from the Windows media controls and prints it as one JSON line
# every 2 seconds. Sonar starts it; there is no need to run it by hand.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-WinRt($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }

# Spotify shows here what plays on ANY device of the account (a tablet, a speaker). This tells whether the sound comes
# out of this PC: true, false, or nothing when Windows does not let it be known.
$canHear = $false
try {
  Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
public static class SonarAudio {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IDevices devices); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevices { [PreserveSig] int GetCount(out int n); [PreserveSig] int Item(int i, out IDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IDevice { [PreserveSig] int Activate(ref Guid id, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IManager { int unused1(); int unused2(); [PreserveSig] int GetSessionEnumerator(out ISessions sessions); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISessions { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out ISession session); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISession {
    [PreserveSig] int GetState(out int state);
    int unused1(); int unused2(); int unused3(); int unused4(); int unused5(); int unused6(); int unused7(); int unused8(); int unused9(); int unused10();
    [PreserveSig] int GetProcessId(out int pid);
  }
  // Has any Spotify process an active sound session in any output of this PC? Lowering the volume does not change it.
  public static bool SpotifyIsHeard() {
    IDevices devices; int count;
    if (((IDeviceEnumerator)new DeviceEnumerator()).EnumAudioEndpoints(0, 1, out devices) != 0) throw new Exception("no outputs");
    devices.GetCount(out count);
    for (int i = 0; i < count; i++) {
      IDevice device; object manager; ISessions sessions; int n;
      var id = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
      if (devices.Item(i, out device) != 0 || device.Activate(ref id, 23, IntPtr.Zero, out manager) != 0) continue;
      if (((IManager)manager).GetSessionEnumerator(out sessions) != 0) continue;
      sessions.GetCount(out n);
      for (int k = 0; k < n; k++) {
        ISession session; int state, pid;
        if (sessions.GetSession(k, out session) != 0 || session.GetState(out state) != 0 || state != 1) continue;
        session.GetProcessId(out pid);
        try { if (Process.GetProcessById(pid).ProcessName.ToLowerInvariant().Contains("spotify")) return true; } catch { }
      }
    }
    return false;
  }
}
'@
  $canHear = $true
} catch { }

$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$mgr = Wait-WinRt ($mgrType::RequestAsync()) $mgrType

while ($true) {
  # when Sonar is gone, this reader exits too
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  $out = @{ t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); playing = $null }
  try {
    foreach ($s in $mgr.GetSessions()) {
      if ($s.SourceAppUserModelId -notmatch 'Spotify') { continue }
      $p = Wait-WinRt ($s.TryGetMediaPropertiesAsync()) $propsType
      $tl = $s.GetTimelineProperties()
      $out.playing = @{
        title  = $p.Title; artist = $p.Artist; album = $p.AlbumTitle
        status = [string]$s.GetPlaybackInfo().PlaybackStatus
        pos    = [int64]$tl.Position.TotalMilliseconds; dur = [int64]$tl.EndTime.TotalMilliseconds
      }
      if ($canHear) { try { $out.playing.here = [SonarAudio]::SpotifyIsHeard() } catch { } }
      break
    }
  } catch { $out.error = $_.Exception.Message }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}
