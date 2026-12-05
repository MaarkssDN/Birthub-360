$base = 'C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees'
$mainRepo = 'D:\Github\Birthub-360'

# Find all directories that contain a .git file or directory, recursively up to 3 levels
$allDirs = Get-ChildItem -Path $base -Recurse -Depth 3 -Directory
$worktreeDirs = @()

# First check top-level and recursive
foreach ($d in (Get-ChildItem -Path $base -Directory)) {
    $allDirsToCheck = @($d) + (Get-ChildItem -Path $d.FullName -Recurse -Depth 2 -Directory)
    foreach ($sub in $allDirsToCheck) {
        $gitPath = Join-Path $sub.FullName ".git"
        if (Test-Path $gitPath) {
            $worktreeDirs += $sub.FullName
        }
    }
}
$worktreeDirs = $worktreeDirs | Select-Object -Unique

Write-Output "Found $($worktreeDirs.Count) directories with .git"

$report = @()

foreach ($wtPath in $worktreeDirs) {
    $relPath = $wtPath.Substring($base.Length).TrimStart('\')
    $gitContent = (Get-Content (Join-Path $wtPath ".git") -Raw -ErrorAction SilentlyContinue)
    if ($gitContent) { $gitContent = $gitContent.Trim() }

    # Parse gitdir
    $targetGitDir = ""
    if ($gitContent -match '^gitdir:\s*(.+)$') {
        $targetGitDir = $matches[1].Trim()
    }

    # Check if targetGitDir exists on C: or on D:
    $resolvedGitDir = ""
    if (Test-Path $targetGitDir) {
        $resolvedGitDir = $targetGitDir
    } else {
        # Try replacing C:/Github/Birthub-360 with D:/Github/Birthub-360 or C:/Github_ORIGEM_TEMP_MIGRACAO
        $altD = $targetGitDir -replace '^[C|c]:/Github/Birthub-360', 'D:/Github/Birthub-360'
        $altC = $targetGitDir -replace '^[D|d]:/Github/Birthub-360', 'C:/Github/Birthub-360'
        if (Test-Path $altD) {
            $resolvedGitDir = $altD
        } elseif (Test-Path $altC) {
            $resolvedGitDir = $altC
        }
    }

    # If resolvedGitDir exists, read HEAD from it
    $branch = "UNKNOWN"
    $headCommit = ""
    if ($resolvedGitDir -and (Test-Path (Join-Path $resolvedGitDir "HEAD"))) {
        $headRef = (Get-Content (Join-Path $resolvedGitDir "HEAD") -Raw).Trim()
        if ($headRef -match '^ref:\s*(.+)$') {
            $branch = $matches[1]
            # Try to resolve commit from main repo or C: repo
            $refFileD = Join-Path $mainRepo (".git/" + $branch)
            $refFileC = Join-Path "C:/Github/Birthub-360" (".git/" + $branch)
            if (Test-Path $refFileD) {
                $headCommit = (Get-Content $refFileD -Raw).Trim()
            } elseif (Test-Path $refFileC) {
                $headCommit = (Get-Content $refFileC -Raw).Trim()
            } else {
                # Maybe in packed-refs
                $headCommit = (git -C $mainRepo rev-parse $branch 2>$null)
                if (-not $headCommit) {
                    $headCommit = (git -C "C:/Github/Birthub-360" rev-parse $branch 2>$null)
                }
            }
        } else {
            $headCommit = $headRef
            $branch = "DETACHED"
        }
    }

    # Also check git status using git command if possible
    # We can temporarily or directly run git with --git-dir and --work-tree
    $statusCount = "N/A"
    $statusSummary = ""
    if ($resolvedGitDir) {
        $st = (git --git-dir=$resolvedGitDir --work-tree=$wtPath status --porcelain 2>$null)
        if ($LASTEXITCODE -eq 0) {
            $statusCount = ($st | Measure-Object).Count
            if ($statusCount -gt 0) {
                $statusSummary = ($st | Select-Object -First 3) -join "; "
            }
        }
    }

    # Also check if headCommit is in D:\Github\Birthub-360 and if merged into origin/main or current HEAD
    $inMainRepo = $false
    $mergedOriginMain = $false
    $mergedCurrentHead = $false
    if ($headCommit) {
        $headCommit = $headCommit.Trim()
        git -C $mainRepo cat-file -e $headCommit 2>$null
        if ($LASTEXITCODE -eq 0) {
            $inMainRepo = $true
            git -C $mainRepo merge-base --is-ancestor $headCommit "origin/main" 2>$null
            if ($LASTEXITCODE -eq 0) { $mergedOriginMain = $true }
            
            git -C $mainRepo merge-base --is-ancestor $headCommit "HEAD" 2>$null
            if ($LASTEXITCODE -eq 0) { $mergedCurrentHead = $true }
        }
    }

    $report += [PSCustomObject]@{
        Path = $relPath
        Branch = $branch
        HeadCommit = if ($headCommit.Length -ge 10) { $headCommit.Substring(0, 10) } else { $headCommit }
        FullCommit = $headCommit
        GitDirExists = [bool]$resolvedGitDir
        RawGitDir = $targetGitDir
        UncommittedChanges = $statusCount
        UncommittedSample = $statusSummary
        InDRepo = $inMainRepo
        MergedOriginMain = $mergedOriginMain
        MergedCurrentHead = $mergedCurrentHead
    }
}

# Also find directories in C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees that do NOT have .git
$nonGitDirs = @()
foreach ($d in (Get-ChildItem -Path $base -Directory)) {
    $hasAnyGit = $false
    foreach ($w in $worktreeDirs) {
        if ($w.StartsWith($d.FullName)) {
            $hasAnyGit = $true
            break
        }
    }
    if (-not $hasAnyGit) {
        $fileCount = (Get-ChildItem -Path $d.FullName -Recurse -File | Measure-Object).Count
        $nonGitDirs += [PSCustomObject]@{
            Name = $d.Name
            FileCount = $fileCount
        }
    }
}

$report | Export-Csv -Path "$env:TEMP\deep_worktrees_analysis.csv" -NoTypeInformation -Encoding UTF8
$nonGitDirs | Export-Csv -Path "$env:TEMP\non_git_dirs.csv" -NoTypeInformation -Encoding UTF8

Write-Output "Deep analysis finished. Count: $($report.Count)"
Write-Output "Non-git dirs count: $($nonGitDirs.Count)"
