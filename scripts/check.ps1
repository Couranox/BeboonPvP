$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$failures = New-Object System.Collections.Generic.List[string]

function Add-Failure([string]$msg) {
    $script:failures.Add($msg)
}

Write-Host "Running project checks in $root..."

# 1. Workspace Hygiene Check
$clutterPatterns = @('fix_*', 'patch_*', 'print_func*', 'scratch_*', '*.bak*', '*.patch', 'temp*')
$rootFiles = Get-ChildItem -Path $root -File
foreach ($f in $rootFiles) {
    foreach ($pat in $clutterPatterns) {
        if ($f.Name -like $pat) {
            Add-Failure "Hygiene: unexpected clutter file in project root: $($f.Name)"
        }
    }
}

# 2. HTML Asset Reference Check
$indexPath = Join-Path $root 'index.html'
if (-not (Test-Path $indexPath)) {
    Add-Failure "Missing index.html at $indexPath"
} else {
    $indexHtml = [System.IO.File]::ReadAllText($indexPath, $utf8NoBom)
    $assetMatches = [regex]::Matches($indexHtml, '<(?:script[^>]+src|link[^>]+rel=["'']stylesheet["''][^>]+href|link[^>]+href=["'']([^"'']+)["''][^>]+rel=["'']stylesheet["''])[^>]*>')
    $scriptMatches = [regex]::Matches($indexHtml, '<script[^>]+src=["'']([^"'']+)["'']')
    $styleMatches  = [regex]::Matches($indexHtml, '<link[^>]+rel=["'']stylesheet["''][^>]+href=["'']([^"'']+)["'']')
    $styleMatches2 = [regex]::Matches($indexHtml, '<link[^>]+href=["'']([^"'']+)["''][^>]+rel=["'']stylesheet["'']')

    $refs = New-Object System.Collections.Generic.List[string]
    foreach ($m in $scriptMatches) { $refs.Add($m.Groups[1].Value) }
    foreach ($m in $styleMatches)  { $refs.Add($m.Groups[1].Value) }
    foreach ($m in $styleMatches2) { $refs.Add($m.Groups[1].Value) }

    foreach ($ref in ($refs | Select-Object -Unique)) {
        if ($ref -match '^https?://') { continue }
        $cleanRel = ($ref -split '\?')[0] -replace '/', '\'
        $fullPath = Join-Path $root $cleanRel
        if (-not (Test-Path $fullPath)) {
            Add-Failure "HTML asset missing: $ref -> $fullPath"
        } elseif ((Get-Item $fullPath).Length -le 0) {
            Add-Failure "HTML asset empty: $ref -> $fullPath"
        }
    }
}

# 3. Audio Asset Check
$jsFiles = Get-ChildItem -Path (Join-Path $root 'js') -Filter '*.js' | Sort-Object Name
if ($jsFiles.Count -eq 0) {
    Add-Failure "No JS files found in js/"
}

foreach ($jsFile in $jsFiles) {
    $content = [System.IO.File]::ReadAllText($jsFile.FullName, $utf8NoBom)
    $mp3Matches = [regex]::Matches($content, '[''"](music/[^''"]+\.mp3)[''"]')
    foreach ($m in $mp3Matches) {
        $rel = $m.Groups[1].Value -replace '/', '\'
        $mp3Path = Join-Path $root $rel
        if (-not (Test-Path $mp3Path)) {
            Add-Failure "Missing audio asset referenced in $($jsFile.Name): $($m.Groups[1].Value)"
        }
    }
}

# 4. JS Delimiter & String/Template Balance Check
foreach ($jsFile in $jsFiles) {
    $text = [System.IO.File]::ReadAllText($jsFile.FullName, $utf8NoBom)
    $stack = New-Object System.Collections.Generic.Stack[object]
    $lineNum = 1
    $inLineComment = $false
    $inBlockComment = $false
    $quoteChar = [char]0
    $escaped = $false
    $len = $text.Length

    for ($i = 0; $i -lt $len; $i++) {
        $ch = $text[$i]
        $nxt = if ($i + 1 -lt $len) { $text[$i + 1] } else { [char]0 }

        if ($ch -eq "`n") {
            $lineNum++
            if ($inLineComment) {
                $inLineComment = $false
            }
            continue
        }

        if ($inLineComment) { continue }

        if ($inBlockComment) {
            if ($ch -eq '*' -and $nxt -eq '/') {
                $inBlockComment = $false
                $i++
            }
            continue
        }

        if ($quoteChar -ne [char]0) {
            if ($escaped) {
                $escaped = $false
            } elseif ($ch -eq '\') {
                $escaped = $true
            } elseif ($ch -eq $quoteChar) {
                $quoteChar = [char]0
            }
            continue
        }

        if ($ch -eq '/' -and $nxt -eq '/') {
            $inLineComment = $true
            $i++
            continue
        }
        if ($ch -eq '/' -and $nxt -eq '*') {
            $inBlockComment = $true
            $i++
            continue
        }

        if ($ch -eq '"' -or $ch -eq "'" -or $ch -eq '`') {
            $quoteChar = $ch
            $escaped = $false
            continue
        }

        if ($ch -eq '{' -or $ch -eq '[' -or $ch -eq '(') {
            $stack.Push(@{ Char = $ch; Line = $lineNum })
        } elseif ($ch -eq '}' -or $ch -eq ']' -or $ch -eq ')') {
            if ($stack.Count -eq 0) {
                Add-Failure "$($jsFile.Name): Extra closing '$ch' at line $lineNum"
                break
            }
            $top = $stack.Pop()
            $expected = switch ($top.Char) {
                '{' { '}' }
                '[' { ']' }
                '(' { ')' }
            }
            if ($ch -ne $expected) {
                Add-Failure "$($jsFile.Name): Mismatched '$ch' at line $lineNum (expected '$expected' for '$($top.Char)' from line $($top.Line))"
                break
            }
        }
    }

    if ($inBlockComment) {
        Add-Failure "$($jsFile.Name): Unclosed block comment at EOF"
    }
    if ($quoteChar -ne [char]0) {
        Add-Failure "$($jsFile.Name): Unclosed string/template ($quoteChar) at EOF"
    }
    if ($stack.Count -gt 0) {
        $unclosed = ($stack.ToArray() | ForEach-Object { "'$($_.Char)' at line $($_.Line)" }) -join ', '
        Add-Failure "$($jsFile.Name): Unclosed delimiter(s): $unclosed"
    }
}

# 5. DOM ID Cross-Check
if (Test-Path $indexPath) {
    $indexHtml = [System.IO.File]::ReadAllText($indexPath, $utf8NoBom)
    $htmlIds = New-Object System.Collections.Generic.HashSet[string]
    foreach ($m in [regex]::Matches($indexHtml, 'id=["'']([^"'']+)["'']')) {
        [void]$htmlIds.Add($m.Groups[1].Value)
    }

    $dynamicAllowlist = @('game-error-overlay', 'training-panel')
    foreach ($jsFile in $jsFiles) {
        $text = [System.IO.File]::ReadAllText($jsFile.FullName, $utf8NoBom)
        foreach ($m in [regex]::Matches($text, 'document\.getElementById\(\s*["'']([^"'']+)["'']\s*\)')) {
            $id = $m.Groups[1].Value
            if (-not $htmlIds.Contains($id) -and ($dynamicAllowlist -notcontains $id)) {
                Add-Failure "$($jsFile.Name): getElementById('$id') not found in index.html"
            }
        }
    }
}

# 6. Deterministic PRNG Check
foreach ($jsFile in $jsFiles) {
    $lines = [System.IO.File]::ReadAllLines($jsFile.FullName, $utf8NoBom)
    for ($ln = 0; $ln -lt $lines.Count; $ln++) {
        if ($lines[$ln] -match '\bMath\.random\b') {
            Add-Failure "$($jsFile.Name):$($ln + 1): Disallowed Math.random usage; use GameRNG instead"
        }
    }
}

if ($failures.Count -gt 0) {
    Write-Host "CHECKS FAILED ($($failures.Count) issue(s)):" -ForegroundColor Red
    foreach ($err in $failures) {
        Write-Host " - $err" -ForegroundColor Red
    }
    exit 1
}

Write-Host "ALL CHECKS PASSED" -ForegroundColor Green
exit 0
