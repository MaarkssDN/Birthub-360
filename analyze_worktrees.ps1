$worktreesDir = 'C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees'
$mainRepo = 'D:\Github\Birthub-360'

$mainHead = (git -C $mainRepo rev-parse HEAD).Trim()
$originMain = (git -C $mainRepo rev-parse origin/main).Trim()

Write-Output "Main repo HEAD: $mainHead"
Write-Output "origin/main: $originMain"

$dirs = Get-ChildItem -Path $worktreesDir -Directory
$results = @()

foreach ($d in $dirs) {
    $path = $d.FullName
    $name = $d.Name
    
    $isGit = Test-Path (Join-Path $path ".git")
    if (-not $isGit) {
        $results += [PSCustomObject]@{
            Name = $name
            IsGit = $false
            Branch = "N/A"
            Head = "N/A"
            FullHead = "N/A"
            Uncommitted = "N/A"
            ExistsInMainRepo = $false
            MergedIntoOriginMain = $false
            MergedIntoCurrentHead = $false
            Notes = "No .git found"
        }
        continue
    }

    try {
        $branch = (git -C $path rev-parse --abbrev-ref HEAD 2>$null)
        if ($branch) { $branch = $branch.Trim() } else { $branch = "DETACHED" }
        
        $head = (git -C $path rev-parse HEAD 2>$null)
        if ($head) { $head = $head.Trim() } else { $head = "" }

        $status = (git -C $path status --porcelain 2>$null)
        $uncommittedCount = if ($status) { ($status | Measure-Object).Count } else { 0 }

        # Check if this commit exists in D:\Github\Birthub-360
        $existsInRepo = $false
        if ($head -ne "") {
            git -C $mainRepo cat-file -e $head 2>$null
            if ($LASTEXITCODE -eq 0) {
                $existsInRepo = $true
            }
        }

        # Check if merged into origin/main
        $mergedInOriginMain = $false
        if ($existsInRepo) {
            git -C $mainRepo merge-base --is-ancestor $head $originMain 2>$null
            if ($LASTEXITCODE -eq 0) { $mergedInOriginMain = $true }
        }

        # Check if merged into main repo HEAD
        $mergedInHead = $false
        if ($existsInRepo) {
            git -C $mainRepo merge-base --is-ancestor $head $mainHead 2>$null
            if ($LASTEXITCODE -eq 0) { $mergedInHead = $true }
        }

        $shortHead = if ($head.Length -ge 10) { $head.Substring(0, 10) } else { $head }

        $results += [PSCustomObject]@{
            Name = $name
            IsGit = $true
            Branch = $branch
            Head = $shortHead
            FullHead = $head
            Uncommitted = $uncommittedCount
            ExistsInMainRepo = $existsInRepo
            MergedIntoOriginMain = $mergedInOriginMain
            MergedIntoCurrentHead = $mergedInHead
            Notes = ""
        }
    } catch {
        $results += [PSCustomObject]@{
            Name = $name
            IsGit = $true
            Branch = "ERROR"
            Head = "ERROR"
            FullHead = "ERROR"
            Uncommitted = -1
            ExistsInMainRepo = $false
            MergedIntoOriginMain = $false
            MergedIntoCurrentHead = $false
            Notes = $_.Exception.Message
        }
    }
}

$results | Export-Csv -Path "$env:TEMP\worktrees_analysis.csv" -NoTypeInformation -Encoding UTF8
$results | Format-Table -Property Name, Branch, Head, Uncommitted, ExistsInMainRepo, MergedIntoOriginMain, MergedIntoCurrentHead -AutoSize
