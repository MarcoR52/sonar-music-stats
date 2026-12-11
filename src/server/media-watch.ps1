# Reads what Spotify is playing on this PC from the Windows media controls and prints it as one JSON line
# every 2 seconds. Sonar starts it; there is no need to run it by hand.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-WinRt($op, [Type]$type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }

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
      break
    }
  } catch { $out.error = $_.Exception.Message }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}
