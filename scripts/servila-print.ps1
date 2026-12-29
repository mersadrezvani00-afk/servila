# Windows GDI+ shapes Persian text before transport. No shell interpolation of ticket data.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$job = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())) | ConvertFrom-Json
$w = [int]$job.width
if ($w -notin @(384,512,576)) { throw 'Width' }
$font = [Drawing.Font]::new('Tahoma',23,[Drawing.FontStyle]::Regular,[Drawing.GraphicsUnit]::Pixel)
$format = [Drawing.StringFormat]::new([Drawing.StringFormatFlags]::DirectionRightToLeft)
$pages = [Collections.Generic.List[Drawing.Bitmap]]::new()
function New-TicketPage {
  $script:page = [Drawing.Bitmap]::new($w,960)
  $script:g = [Drawing.Graphics]::FromImage($page)
  $g.Clear([Drawing.Color]::White)
  $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $script:y = 4
}
function Complete-TicketPage {
  $g.Dispose()
  $pages.Add($page.Clone([Drawing.Rectangle]::new(0,0,$w,$y+4),$page.PixelFormat))
  $page.Dispose()
}
New-TicketPage
foreach ($line in $job.lines) {
  $row = ''
  foreach ($word in ($line -split '\s+')) {
    if (!$word) {continue}
    $next = ($row + ' ' + $word).Trim()
    if ($g.MeasureString($next,$font).Width -le $w-12) {$row=$next; continue}
    if ($row) {
      $g.DrawString($row,$font,[Drawing.Brushes]::Black,[Drawing.PointF]::new($w-6,$y),$format)
      $y+=36
      if ($y -gt 915) { Complete-TicketPage; New-TicketPage }
    }
    $row = ''
    foreach ($letter in $word.ToCharArray()) {
      if ($g.MeasureString(($row+$letter),$font).Width -gt $w-12) {
        $g.DrawString($row,$font,[Drawing.Brushes]::Black,[Drawing.PointF]::new($w-6,$y),$format)
        $y+=36
        if ($y -gt 915) { Complete-TicketPage; New-TicketPage }
        $row=''
      }
      $row+=$letter
    }
  }
  if ($row) {
    $g.DrawString($row,$font,[Drawing.Brushes]::Black,[Drawing.PointF]::new($w-6,$y),$format)
    $y+=36
    if ($y -gt 915) { Complete-TicketPage; New-TicketPage }
  }
}
if ($y -gt 4) { Complete-TicketPage } else { $g.Dispose(); $page.Dispose() }
if (!$pages.Count) {throw 'No ticket lines'}
if ($job.preview) {
  for ($i=0;$i -lt $pages.Count;$i++) { $pages[$i].Save(($job.preview+"-$i.png"),[Drawing.Imaging.ImageFormat]::Png) }
} elseif ($job.printer) {
  $doc=[Drawing.Printing.PrintDocument]::new()
  $doc.PrinterSettings.PrinterName=$job.printer
  if (!$doc.PrinterSettings.IsValid -or $doc.PrinterSettings.PrintToFile) {throw 'Invalid printer'}
  $doc.PrintController=[Drawing.Printing.StandardPrintController]::new()
  $script:index=0
  $doc.add_PrintPage({
    param($sender,$eventArgs)
    $bmp=$pages[$script:index]
    $area=$eventArgs.PageSettings.PrintableArea
    $scale=[math]::Min(100.0/203.0,[math]::Min($area.Width/$w,$area.Height/$bmp.Height))
    $eventArgs.Graphics.DrawImage($bmp,[single]0,[single]0,[single]($scale*$w),[single]($scale*$bmp.Height))
    $script:index++
    $eventArgs.HasMorePages=($script:index -lt $pages.Count)
  })
  $doc.Print()
  $doc.Dispose()
} else {
  $stream=[IO.MemoryStream]::new()
  $stream.WriteByte(27); $stream.WriteByte(64)
  foreach ($bmp in $pages) {
    $stride=[int]($w/8)
    for ($top=0;$top -lt $bmp.Height;$top+=128) {
      $h=[math]::Min(128,$bmp.Height-$top)
      $header=[byte[]]@(29,118,48,0,$stride,0,$h,0)
      $stream.Write($header,0,8)
      for ($rowIndex=$top;$rowIndex -lt ($top+$h);$rowIndex++) {
        $value=0
        for ($x=0;$x -lt $w;$x++) {
          $value=$value -shl 1
          if ($bmp.GetPixel($x,$rowIndex).R -lt 160) { $value++ }
          if (($x % 8) -eq 7) { $stream.WriteByte($value); $value=0 }
        }
      }
    }
  }
  $stream.WriteByte(10);$stream.WriteByte(10);$stream.WriteByte(10)
  [Console]::Write([Convert]::ToBase64String($stream.ToArray()))
  $stream.Dispose()
}
foreach ($bmp in $pages) { $bmp.Dispose() }
$font.Dispose();$format.Dispose()
