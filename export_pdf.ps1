$inPath = "C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.docx"
$outPath = "C:\Users\padme\Downloads\AI_Project_Data_Taker_Report.pdf"

Write-Host "Opening Word COM to convert DOCX to PDF..."
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0

try {
    # Open as read-only to avoid modifying docx during export
    $doc = $word.Documents.Open($inPath, $false, $true)
    Write-Host "Exporting to PDF: $outPath..."
    # 17 = wdFormatPDF
    $doc.SaveAs([ref]$outPath, [ref]17)
    $doc.Close([ref]$false)
    Write-Host "PDF Export Succeeded!"
} catch {
    Write-Host "Conversion error: $_"
} finally {
    try {
        $word.Quit([ref]$false)
    } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    [System.GC]::WaitForPendingFinalizers()
}

if (Test-Path $outPath) {
    $size = (Get-Item $outPath).Length
    Write-Host "Verified PDF exists! File size: $size bytes"
} else {
    Write-Host "Warning: PDF was not found at $outPath"
}
