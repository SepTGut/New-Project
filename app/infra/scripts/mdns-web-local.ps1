param(
  [string]$Hostname = "web.local",
  [string]$InterfaceAlias = "Ethernet",
  [int]$TtlSeconds = 120
)

$ErrorActionPreference = "Continue"

function Get-AdapterIPv4 {
  param([string]$Alias)
  $addr = Get-NetIPAddress -InterfaceAlias $Alias -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "169.254.*" -and $_.IPAddress -notlike "127.*" } |
    Select-Object -First 1
  if (-not $addr) {
    $addr = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike "169.254.*" -and
        $_.IPAddress -notlike "127.*" -and
        $_.InterfaceAlias -notmatch "WSL|vEthernet|Tailscale|Loopback"
      } |
      Select-Object -First 1
  }
  if ($addr) { return [System.Net.IPAddress]::Parse($addr.IPAddress) }
  return $null
}

function Encode-DnsName {
  param([string]$Name)
  $bytes = New-Object System.Collections.Generic.List[byte]
  foreach ($label in ($Name.TrimEnd('.') -split '\.')) {
    $lb = [System.Text.Encoding]::ASCII.GetBytes($label)
    $bytes.Add([byte]$lb.Length)
    foreach ($b in $lb) { $bytes.Add($b) }
  }
  $bytes.Add(0)
  return ,($bytes.ToArray())
}

function Build-MdnsAResponse {
  param(
    [string]$Name,
    [System.Net.IPAddress]$Ip,
    [int]$Ttl,
    [uint16]$TransactionId = 0
  )
  $pkt = New-Object System.Collections.Generic.List[byte]
  # Header: ID, Flags (0x8400), QD=0, AN=1, NS=0, AR=0
  $pkt.Add([byte](($TransactionId -shr 8) -band 0xFF))
  $pkt.Add([byte]($TransactionId -band 0xFF))
  $pkt.AddRange([byte[]]@(0x84, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00))
  # Question/Answer Name
  $pkt.AddRange([byte[]](Encode-DnsName -Name $Name))
  # Type A (0x0001), Class IN + cache-flush (0x8001)
  $pkt.AddRange([byte[]]@(0x00, 0x01, 0x80, 0x01))
  # TTL (4 bytes big-endian)
  $pkt.Add([byte](($Ttl -shr 24) -band 0xFF))
  $pkt.Add([byte](($Ttl -shr 16) -band 0xFF))
  $pkt.Add([byte](($Ttl -shr 8) -band 0xFF))
  $pkt.Add([byte]($Ttl -band 0xFF))
  # RDLENGTH = 4 + RDATA
  $ipBytes = $Ip.GetAddressBytes()
  $pkt.AddRange([byte[]]@(0x00, 0x04))
  $pkt.AddRange([byte[]]$ipBytes)
  return ,($pkt.ToArray())
}

function Read-DnsName {
  param(
    [byte[]]$Buffer,
    [int]$Offset
  )
  $labels = New-Object System.Collections.Generic.List[string]
  $pos = $Offset
  $endPos = -1
  $jumps = 0
  while ($pos -lt $Buffer.Length -and $jumps -lt 16) {
    $len = [int]$Buffer[$pos]
    if ($len -eq 0) {
      if ($endPos -lt 0) { $endPos = $pos + 1 }
      return @{ Name = ($labels -join '.'); NextOffset = $endPos }
    }
    if (($len -band 0xC0) -eq 0xC0) {
      if ($pos + 1 -ge $Buffer.Length) { return $null }
      if ($endPos -lt 0) { $endPos = $pos + 2 }
      $ptr = (($len -band 0x3F) -shl 8) -bor [int]$Buffer[$pos + 1]
      $pos = $ptr
      $jumps++
      continue
    }
    $pos++
    if ($pos + $len -gt $Buffer.Length) { return $null }
    $labels.Add([System.Text.Encoding]::ASCII.GetString($Buffer, $pos, $len))
    $pos += $len
  }
  return $null
}

$mdnsGroup = [System.Net.IPAddress]::Parse("224.0.0.251")
$mcastEp = New-Object System.Net.IPEndPoint($mdnsGroup, 5353)
$targetName = $Hostname.TrimEnd('.').ToLowerInvariant()

$currentIp = Get-AdapterIPv4 -Alias $InterfaceAlias
if (-not $currentIp) {
  throw "Could not determine active LAN IPv4 address on adapter '$InterfaceAlias'"
}

$udp = New-Object System.Net.Sockets.UdpClient
$udp.ExclusiveAddressUse = $false
$udp.Client.SetSocketOption([System.Net.Sockets.SocketOptionLevel]::Socket, [System.Net.Sockets.SocketOptionName]::ReuseAddress, $true)
$udp.Client.Bind((New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 5353)))
$udp.JoinMulticastGroup($mdnsGroup, $currentIp)
$udp.Client.SetSocketOption([System.Net.Sockets.SocketOptionLevel]::IP, [System.Net.Sockets.SocketOptionName]::MulticastInterface, $currentIp.GetAddressBytes())
$udp.Client.ReceiveTimeout = 5000

# Unsolicited startup announcement
$announcePkt = Build-MdnsAResponse -Name $targetName -Ip $currentIp -Ttl $TtlSeconds
[void]$udp.Send($announcePkt, $announcePkt.Length, $mcastEp)

$lastIpCheck = [DateTime]::UtcNow

try {
  while ($true) {
    $now = [DateTime]::UtcNow
    if (($now - $lastIpCheck).TotalSeconds -ge 30) {
      $lastIpCheck = $now
      $nextIp = Get-AdapterIPv4 -Alias $InterfaceAlias
      if ($nextIp -and $nextIp.ToString() -ne $currentIp.ToString()) {
        try { $udp.DropMulticastGroup($mdnsGroup) } catch {}
        $currentIp = $nextIp
        $udp.JoinMulticastGroup($mdnsGroup, $currentIp)
        $udp.Client.SetSocketOption([System.Net.Sockets.SocketOptionLevel]::IP, [System.Net.Sockets.SocketOptionName]::MulticastInterface, $currentIp.GetAddressBytes())
        $announcePkt = Build-MdnsAResponse -Name $targetName -Ip $currentIp -Ttl $TtlSeconds
        [void]$udp.Send($announcePkt, $announcePkt.Length, $mcastEp)
      }
    }

    $remoteEp = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
    try {
      $buf = $udp.Receive([ref]$remoteEp)
    } catch [System.Net.Sockets.SocketException] {
      continue
    }

    if (-not $buf -or $buf.Length -lt 12) { continue }
    # Must be a DNS query (QR = 0)
    if (($buf[2] -band 0x80) -ne 0) { continue }

    $txId = [uint16]((([int]$buf[0]) -shl 8) -bor [int]$buf[1])
    $qdCount = (([int]$buf[4]) -shl 8) -bor [int]$buf[5]
    if ($qdCount -le 0 -or $qdCount -gt 32) { continue }

    $offset = 12
    for ($q = 0; $q -lt $qdCount; $q++) {
      $parsed = Read-DnsName -Buffer $buf -Offset $offset
      if (-not $parsed) { break }
      $offset = $parsed.NextOffset
      if ($offset + 4 -gt $buf.Length) { break }

      $qType = (([int]$buf[$offset]) -shl 8) -bor [int]$buf[$offset + 1]
      $qClass = (([int]$buf[$offset + 2]) -shl 8) -bor [int]$buf[$offset + 3]
      $offset += 4

      $wantsUnicast = ($qClass -band 0x8000) -ne 0
      $baseClass = $qClass -band 0x7FFF

      if ($parsed.Name.ToLowerInvariant() -eq $targetName -and ($qType -eq 1 -or $qType -eq 255) -and ($baseClass -eq 1 -or $baseClass -eq 255)) {
        $respMcast = Build-MdnsAResponse -Name $targetName -Ip $currentIp -Ttl $TtlSeconds -TransactionId 0
        [void]$udp.Send($respMcast, $respMcast.Length, $mcastEp)
        if ($wantsUnicast -or $remoteEp.Port -ne 5353) {
          $respUni = Build-MdnsAResponse -Name $targetName -Ip $currentIp -Ttl $TtlSeconds -TransactionId $txId
          [void]$udp.Send($respUni, $respUni.Length, $remoteEp)
        }
        break
      }
    }
  }
} finally {
  $udp.Close()
}
