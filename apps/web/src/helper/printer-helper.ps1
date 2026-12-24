# Touvang Shop printer helper (Windows).
# Asks the shop's system for receipts every 2 seconds and passes each one to the
# receipt printer: on this network (TCP port 9100), or on this computer's USB cable.
# It can do nothing else.
# To remove it: close its window, then delete the folder %LOCALAPPDATA%\TouvangPrinter
# and "Touvang Printer.cmd" in the Startup folder (Win+R, shell:startup).
$Url = '__URL__'
$Key = '__KEY__'
$Token = '__TOKEN__'

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
try { $Host.UI.RawUI.WindowTitle = 'Touvang Shop printer - keep this window open' } catch {}

function Write-Line($text, $color = 'Gray') {
  Write-Host ('{0:HH:mm:ss}  {1}' -f (Get-Date), $text) -ForegroundColor $color
}

# A printer on the USB cable, written to directly: no Windows printer driver to install.
$usbCode = @'
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;
public static class TouvangUsbPrint {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, IntPtr inBuf, int inLen, byte[] outBuf, int outLen, out int got, IntPtr overlapped);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(SafeFileHandle h, byte[] data, int len, out int written, IntPtr overlapped);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CancelIoEx(SafeFileHandle h, IntPtr overlapped);

  // Null when it printed, or why it did not.
  public static string Print(string path, byte[] data, int waitMs) {
    using (var h = CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return "unreachable";
      var s = new byte[1];
      int got;
      // The USB printer class status byte; bits that must be 0 show that it is a real one.
      if (DeviceIoControl(h, 0x220030, IntPtr.Zero, 0, s, 1, out got, IntPtr.Zero) && got == 1 && (s[0] & 0xC7) == 0 && (s[0] & 0x20) != 0) return "no_paper";
      for (int at = 0; at < data.Length; ) {
        var part = new byte[Math.Min(4096, data.Length - at)];
        Buffer.BlockCopy(data, at, part, 0, part.Length);
        int n = 0;
        // A printer that is stuck takes no more bytes, and the write would wait forever.
        using (new Timer(delegate { try { CancelIoEx(h, IntPtr.Zero); } catch (ObjectDisposedException) { } }, null, waitMs, 1000)) {
          if (!WriteFile(h, part, part.Length, out n, IntPtr.Zero) || n == 0) return "failed";
        }
        at += n;
      }
      return null;
    }
  }
}
'@

# USB printers plugged in now. Known makers of office printers are left out.
function Get-UsbPaths {
  $class = '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}'
  $office = 'VID_(04A9|03F0|04B8|04F9|043D|0482|04E8|0924|04DD|05CA|0A5F)'   # Canon, HP, Epson, Brother, Lexmark, Kyocera, Samsung, Xerox, Sharp, Ricoh, Zebra
  Get-ChildItem "HKLM:\SYSTEM\CurrentControlSet\Control\DeviceClasses\$class" -ErrorAction SilentlyContinue |
    Where-Object { $_.PSChildName -notmatch $office } | ForEach-Object { $_.PSChildName -replace '^##\?#', '\\?\' }
}

# Windows remembers printers that were unplugged: the first one that opens is the one.
function Send-Usb([byte[]]$bytes) {
  try {
    if (-not ('TouvangUsbPrint' -as [type])) { Add-Type -TypeDefinition $usbCode }
    foreach ($path in @(Get-UsbPaths)) {
      $why = [TouvangUsbPrint]::Print($path, $bytes, 15000)
      if ($why -ne 'unreachable') { if ($why) { return $why } else { return $null } }
    }
    return 'unreachable'
  } catch {
    Write-Line $_.Exception.Message 'Red'
    return 'failed'
  }
}

# The answer to a status question (DLE EOT n), or -1 when the printer gives none.
function Get-PrinterStatus($stream, [byte]$n) {
  try {
    $stream.Write([byte[]](0x10, 0x04, $n), 0, 3)
    return $stream.ReadByte()
  } catch { return -1 }
}

# Prints the bytes. Returns $null when they went through, or why they did not.
function Send-Receipt($address, [byte[]]$bytes) {
  if ($address -eq 'usb') { return Send-Usb $bytes }
  $tcp = New-Object Net.Sockets.TcpClient
  try {
    try {
      if (-not $tcp.ConnectAsync($address, 9100).Wait(5000)) { return 'unreachable' }
    } catch { return 'unreachable' }
    $tcp.SendTimeout = 30000
    $tcp.ReceiveTimeout = 700
    $stream = $tcp.GetStream()
    $offline = Get-PrinterStatus $stream 2
    if ($offline -ge 0) {
      # A valid answer always has these bits: anything else is not a status.
      if (($offline -band 0x93) -eq 0x12 -and ($offline -band 0x04)) { return 'cover_open' }
      $paper = Get-PrinterStatus $stream 4
      if ($paper -ge 0 -and ($paper -band 0x93) -eq 0x12 -and ($paper -band 0x60)) { return 'no_paper' }
    }
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
    Start-Sleep -Milliseconds 1000
    # Unread answers would make Windows reset the connection and cut the receipt short.
    while ($tcp.Available -gt 0) { [void]$stream.ReadByte() }
    return $null
  } catch {
    Write-Line $_.Exception.Message 'Red'
    return 'failed'
  } finally { $tcp.Close() }
}

# One helper at a time. A newly connected one waits for the old one to stop.
$mutex = New-Object Threading.Mutex($false, 'TouvangShopPrinter')
try { $mine = $mutex.WaitOne(20000) } catch [Threading.AbandonedMutexException] { $mine = $true }
if (-not $mine) { Write-Line 'The printer helper is already running in another window.' 'Yellow'; Start-Sleep 5; exit }

Write-Host ''
Write-Host '  Touvang Shop printer helper' -ForegroundColor Cyan
Write-Host '  Keep this window open (minimize it) and this computer on.'
Write-Host ''

$done = $null
$problem = $null
$online = $null
while ($true) {
  try {
    $body = @{ p_token = $Token; p_done = $done; p_error = $problem } | ConvertTo-Json -Compress
    $answer = Invoke-RestMethod -Method Post -Uri "$Url/rest/v1/rpc/printer_poll" -Headers @{ apikey = $Key } `
      -ContentType 'application/json' -Body $body -TimeoutSec 20
    $done = $null
    $problem = $null
    if ($answer.error -eq 'unpaired') {
      Write-Line 'This computer is no longer connected. Connect it again in Settings > Receipt printer.' 'Yellow'
      Start-Sleep 10
      exit
    }
    if ($online -ne $true) { Write-Line 'Connected. Waiting for receipts.' 'Green'; $online = $true }
    if ($answer.job) {
      $done = $answer.job.id
      $problem = Send-Receipt $answer.job.host ([Convert]::FromBase64String($answer.job.data))
      if ($problem) { Write-Line "Not printed: $problem ($($answer.job.host))" 'Red' } else { Write-Line 'Receipt printed.' 'Green' }
      continue
    }
    Start-Sleep 2
  } catch {
    if ($online -ne $false) { Write-Line "No connection to the shop's system. Trying again..." 'Yellow'; $online = $false }
    Start-Sleep 5
  }
}
