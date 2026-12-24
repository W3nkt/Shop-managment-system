# Touvang Shop: puts an Xprinter receipt printer on the shop's Wi-Fi, over its USB cable.
# It sends the same command as "Setting All" in Xprinter's own tool: a fixed address,
# the Wi-Fi's name and its password. The password goes only to the printer: it is not
# saved and not sent to the internet.
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class TouvangUsb {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, IntPtr inBuf, int inLen, byte[] outBuf, int outLen, out int got, IntPtr overlapped);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool WriteFile(SafeFileHandle h, byte[] data, int len, out int written, IntPtr overlapped);
  static SafeFileHandle Open(string path) { return CreateFile(path, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); }

  // What the printer says it is (its IEEE 1284 ID); null when it is not plugged in.
  public static string Id(string path) {
    using (var h = Open(path)) {
      if (h.IsInvalid) return null;
      var buf = new byte[1024];
      int got;
      if (!DeviceIoControl(h, 0x220034, IntPtr.Zero, 0, buf, buf.Length, out got, IntPtr.Zero) || got <= 2) return "";
      return Encoding.ASCII.GetString(buf, 2, got - 2).TrimEnd('\0');
    }
  }
  public static void Send(string path, byte[] data) {
    using (var h = Open(path)) {
      if (h.IsInvalid) throw new IOException("USB error " + Marshal.GetLastWin32Error());
      int n;
      if (!WriteFile(h, data, data.Length, out n, IntPtr.Zero) || n != data.Length) throw new IOException("USB error " + Marshal.GetLastWin32Error());
    }
  }
}
'@

# USB printers plugged in now. Known makers of office printers are left out: this
# command is only for receipt printers.
function Get-UsbPrinters {
  $class = '{28d78fad-5a12-11d1-ae5b-0000f803a8c2}'
  $office = 'VID_(04A9|03F0|04B8|04F9|043D|0482|04E8|0924|04DD|05CA|0A5F)'   # Canon, HP, Epson, Brother, Lexmark, Kyocera, Samsung, Xerox, Sharp, Ricoh, Zebra
  foreach ($k in @(Get-ChildItem "HKLM:\SYSTEM\CurrentControlSet\Control\DeviceClasses\$class" -ErrorAction SilentlyContinue)) {
    if ($k.PSChildName -match $office) { continue }
    $path = $k.PSChildName -replace '^##\?#', '\\?\'
    $id = [TouvangUsb]::Id($path)
    if ($null -eq $id) { continue }
    $maker = if ($id -match '(?:MFG|MANUFACTURER):([^;]*)') { $Matches[1].Trim() } else { '' }
    $model = if ($id -match '(?:MDL|MODEL):([^;]*)') { $Matches[1].Trim() } else { '' }
    $name = "$maker $model".Trim()
    if (-not $name) { $name = if ($path -match 'VID_\w+&PID_\w+') { "USB $($Matches[0])" } else { 'USB' } }
    [pscustomobject]@{ Name = $name; Path = $path }
  }
}

function ConvertTo-Bytes([string]$ip) {
  if ($ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { return $null }
  $n = @($ip.Split('.') | ForEach-Object { [int]$_ })
  if (@($n | Where-Object { $_ -gt 255 }).Count) { return $null }
  return , [byte[]]$n
}

# What is wrong with the settings, or $null: the printer's address must be a usable
# one on the same private network as the router.
function Test-Settings($ssid, $password, [int]$type, $ip, $mask, $gateway) {
  $a = ConvertTo-Bytes $ip; $m = ConvertTo-Bytes $mask; $g = ConvertTo-Bytes $gateway
  if (-not $a -or -not $m -or -not $g) { return 'address' }
  if ($ip -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)' -or $ip -eq $gateway) { return 'address' }
  $zeros = $true; $ones = $true
  for ($i = 0; $i -lt 4; $i++) {
    if (($a[$i] -band $m[$i]) -ne ($g[$i] -band $m[$i])) { return 'address' }
    $part = 255 - $m[$i]
    if ($a[$i] -band $part) { $zeros = $false }
    if (($a[$i] -band $part) -ne $part) { $ones = $false }
  }
  if ($zeros -or $ones) { return 'address' }
  $length = [Text.Encoding]::UTF8.GetByteCount($ssid)
  if ($length -lt 1 -or $length -gt 32) { return 'ssid' }
  if ($type -eq 0) { if ($password) { return 'password' } }
  elseif ($password -notmatch '^[\x20-\x7e]{8,63}$') { return 'password' }
  return $null
}

# 1F 1B 1F B4, address, mask, router, kind of security, name 00, password 00.
function New-WifiCommand($ssid, $password, [int]$type, $ip, $mask, $gateway) {
  $utf8 = [Text.Encoding]::UTF8
  return , [byte[]]((0x1f, 0x1b, 0x1f, 0xb4) + (ConvertTo-Bytes $ip) + (ConvertTo-Bytes $mask) + (ConvertTo-Bytes $gateway) +
    @($type) + $utf8.GetBytes($ssid) + @(0) + $utf8.GetBytes($password) + @(0))
}

# This computer's own network: its router and mask, and an address nobody answers on.
function Get-ShopNetwork {
  $c = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
    Sort-Object { $_.NetAdapter.PhysicalMediaType -notmatch '802.11' })[0]
  if (-not $c) { return $null }
  $own = @($c.IPv4Address)[0]
  $bits = ('1' * $own.PrefixLength).PadRight(32, '0')
  $mask = (0..3 | ForEach-Object { [Convert]::ToInt32($bits.Substring($_ * 8, 8), 2) }) -join '.'
  $gateway = @($c.IPv4DefaultGateway)[0].NextHop
  $wifi = ''
  if ($c.NetAdapter.PhysicalMediaType -match '802.11') {
    $wifi = [string]@(Get-NetConnectionProfile -InterfaceIndex $c.InterfaceIndex -ErrorAction SilentlyContinue)[0].Name
  }
  $free = ''
  $ping = New-Object Net.NetworkInformation.Ping
  foreach ($last in 200..230) {
    $try = ($own.IPAddress -replace '\d+$', '') + $last
    if ($try -eq $own.IPAddress -or (Test-Settings 'x' '' 0 $try $mask $gateway)) { continue }
    if ($ping.Send($try, 250).Status -ne 'Success') { $free = $try; break }
  }
  [pscustomobject]@{ Ssid = $wifi; Mask = $mask; Gateway = $gateway; Free = $free }
}

function Test-Printer($ip) {
  $tcp = New-Object Net.Sockets.TcpClient
  try { return $tcp.ConnectAsync($ip, 9100).Wait(1000) } catch { return $false } finally { $tcp.Close() }
}

# ---- window
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form -Property @{
  Text = 'Touvang Shop - Printer Wi-Fi'; ClientSize = '520,560'; StartPosition = 'CenterScreen'
  FormBorderStyle = 'FixedDialog'; MaximizeBox = $false; Font = (New-Object Drawing.Font 'Leelawadee UI', 10)
}
$script:y = 14
function Add-Row($label, $control) {
  $form.Controls.Add((New-Object Windows.Forms.Label -Property @{ Text = $label; Location = "20,$($script:y)"; Size = '480,22' }))
  $control.Location = "20,$($script:y + 23)"
  $control.Width = 480
  $form.Controls.Add($control)
  $script:y += 62
}
$printers = New-Object Windows.Forms.ComboBox -Property @{ DropDownStyle = 'DropDownList'; DisplayMember = 'Name' }
$ssid = New-Object Windows.Forms.TextBox
$password = New-Object Windows.Forms.TextBox
$security = New-Object Windows.Forms.ComboBox -Property @{ DropDownStyle = 'DropDownList' }
[void]$security.Items.AddRange(@('WPA2 (ທົ່ວໄປ / usual)', 'WPA / WPA2 mixed', 'ບໍ່ມີລະຫັດ / No password'))
$types = 6, 9, 0
$security.SelectedIndex = 0
$address = New-Object Windows.Forms.TextBox
Add-Row 'ເຄື່ອງພິມ (ສຽບສາຍ USB) / Printer (USB cable plugged in)' $printers
Add-Row 'ຊື່ Wi-Fi / Wi-Fi name' $ssid
Add-Row 'ລະຫັດ Wi-Fi / Wi-Fi password' $password
Add-Row 'ຄວາມປອດໄພ / Security' $security
Add-Row 'ທີ່ຢູ່ໃໝ່ຂອງເຄື່ອງພິມ / New printer address (IP)' $address
$status = New-Object Windows.Forms.Label -Property @{ Location = "20,$($script:y + 4)"; Size = '480,150' }
$again = New-Object Windows.Forms.Button -Property @{ Text = 'ຊອກໃໝ່ / Search again'; Location = '20,508'; Size = '200,38' }
$send = New-Object Windows.Forms.Button -Property @{ Text = 'ຕັ້ງ Wi-Fi / Set Wi-Fi'; Location = '300,508'; Size = '200,38' }
$form.Controls.AddRange(@($status, $again, $send))
$script:net = $null

function Show-Status($text, $color = 'Black') {
  $status.ForeColor = [Drawing.Color]::FromName($color)
  $status.Text = $text
  [Windows.Forms.Application]::DoEvents()
}

function Find-All {
  Show-Status 'ກຳລັງຊອກຫາ... / Searching...'
  $printers.Items.Clear()
  foreach ($p in @(Get-UsbPrinters)) { [void]$printers.Items.Add($p) }
  if ($printers.Items.Count) { $printers.SelectedIndex = 0 }
  $script:net = Get-ShopNetwork
  if ($script:net) {
    if (-not $ssid.Text) { $ssid.Text = $script:net.Ssid }
    if (-not $address.Text) { $address.Text = $script:net.Free }
  }
  if (-not $script:net) { Show-Status "ເຊື່ອມຄອມພິວເຕີນີ້ໃສ່ Wi-Fi ຂອງຮ້ານກ່ອນ.`nConnect this computer to the shop Wi-Fi first." 'Firebrick' }
  elseif (-not $printers.Items.Count) { Show-Status "ບໍ່ພົບເຄື່ອງພິມ. ສຽບສາຍ USB, ເປີດເຄື່ອງພິມ ແລ້ວແຕະ ຊອກໃໝ່.`nNo printer found. Plug in the USB cable, turn the printer on, then Search again." 'Firebrick' }
  else { Show-Status "ໃສ່ລະຫັດ Wi-Fi ແລ້ວແຕະ ຕັ້ງ Wi-Fi.`nType the Wi-Fi password, then Set Wi-Fi." }
}

$again.Add_Click({ try { Find-All } catch { Show-Status $_.Exception.Message 'Firebrick' } })
$send.Add_Click({
  $ip = $address.Text.Trim()
  $type = $types[$security.SelectedIndex]
  if (-not $script:net -or -not $printers.SelectedItem) { Find-All; return }
  $wrong = Test-Settings $ssid.Text $password.Text $type $ip $script:net.Mask $script:net.Gateway
  if ($wrong -eq 'ssid') { Show-Status "ໃສ່ຊື່ Wi-Fi.`nType the Wi-Fi name." 'Firebrick'; return }
  if ($wrong -eq 'password') { Show-Status "ລະຫັດ Wi-Fi ມີ 8 ຫາ 63 ຕົວ (ຖ້າບໍ່ມີລະຫັດ ໃຫ້ປະຫວ່າງໄວ້).`nThe Wi-Fi password has 8 to 63 characters (empty for no password)." 'Firebrick'; return }
  if ($wrong) { Show-Status "ທີ່ຢູ່ນີ້ໃຊ້ບໍ່ໄດ້. ຕ້ອງຢູ່ໃນເຄືອຂ່າຍດຽວກັບ $($script:net.Gateway).`nThis address does not fit the network of $($script:net.Gateway)." 'Firebrick'; return }
  $send.Enabled = $false
  $again.Enabled = $false
  try {
    [TouvangUsb]::Send($printers.SelectedItem.Path, (New-WifiCommand $ssid.Text $password.Text $type $ip $script:net.Mask $script:net.Gateway))
    # The vendor's guide: it beeps, is restarted, and joins 30 to 60 seconds later.
    $end = (Get-Date).AddSeconds(150)
    $joined = $false
    while (-not $joined -and (Get-Date) -lt $end -and $form.Visible) {
      $left = [int]($end - (Get-Date)).TotalSeconds
      Show-Status "ສົ່ງແລ້ວ. ດຽວນີ້ ປິດເຄື່ອງພິມ ແລ້ວເປີດຄືນ, ລໍຖ້າປະມານ 1 ນາທີ... ($left)`nSent. Now turn the printer off and on, and wait about 1 minute... ($left)" 'DarkBlue'
      $joined = Test-Printer $ip
      for ($i = 0; $i -lt 10 -and -not $joined; $i++) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 }
    }
    if ($joined) {
      try { [Windows.Forms.Clipboard]::SetText($ip) } catch {}
      Show-Status "ສຳເລັດ! ທີ່ຢູ່ຂອງເຄື່ອງພິມ: $ip (ສຳເນົາແລ້ວ)`nວາງໃສ່ໃນ ການຕັ້ງຄ່າ > ເຄື່ອງພິມໃບບິນ.`n`nDone! The printer's address is $ip (copied).`nPaste it in Settings > Receipt printer." 'DarkGreen'
    } else {
      Show-Status "ຍັງບໍ່ພົບເຄື່ອງພິມໃນ Wi-Fi. ກວດຊື່ ແລະ ລະຫັດ Wi-Fi ແລ້ວລອງໃໝ່.`nThe printer is not on the Wi-Fi yet. Check the name and password, or try the 2.4 GHz Wi-Fi or the other security choice, and try again." 'Firebrick'
    }
  } catch {
    Show-Status "ສົ່ງໃສ່ເຄື່ອງພິມບໍ່ໄດ້. ກວດສາຍ USB ແລ້ວລອງໃໝ່.`nCould not send to the printer. Check the USB cable and try again.`n$($_.Exception.Message)" 'Firebrick'
  } finally { $send.Enabled = $true; $again.Enabled = $true }
})
$form.Add_Shown({ $form.Activate(); try { Find-All } catch { Show-Status $_.Exception.Message 'Firebrick' }; $password.Focus() })
[void]$form.ShowDialog()
