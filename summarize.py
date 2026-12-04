import csv

with open(r"C:\Users\Marcelo\AppData\Local\Temp\deep_worktrees_analysis.csv", mode="r", encoding="utf-8-sig") as f:
    reader = csv.DictReader(f)
    rows = list(reader)

with open(r"C:\Users\Marcelo\AppData\Local\Temp\non_git_dirs.csv", mode="r", encoding="utf-8-sig") as f:
    non_git = list(csv.DictReader(f))

# clean up keys
cleaned_rows = []
for r in rows:
    c = {k.strip('"'): v for k, v in r.items()}
    cleaned_rows.append(c)
rows = cleaned_rows

merged_origin_main = [r for r in rows if r.get('MergedOriginMain') == 'True']
pending_origin_main = [r for r in rows if r.get('MergedOriginMain') != 'True']
has_uncommitted = [r for r in rows if r.get('UncommittedChanges') not in ('0', 'N/A', '', None)]

print(f"Total worktrees with .git: {len(rows)}")
print(f"Merged into origin/main: {len(merged_origin_main)}")
print(f"PENDING relative to origin/main: {len(pending_origin_main)}")
print(f"With uncommitted changes: {len(has_uncommitted)}")

print("\n================== PENDING (NOT MERGED INTO ORIGIN/MAIN) ==================")
for i, r in enumerate(pending_origin_main, 1):
    print(f"{i:2d}. {r['Path']}")
    print(f"    Branch: {r['Branch']}")
    print(f"    Commit: {r['HeadCommit']}")
    print(f"    Uncommitted: {r['UncommittedChanges']}")
    print(f"    Sample: {r.get('UncommittedSample', '')}")
    print()

print("\n================== WORKTREES WITH UNCOMMITTED CHANGES ==================")
for i, r in enumerate(has_uncommitted, 1):
    print(f"{i:2d}. {r['Path']}")
    print(f"    Branch: {r['Branch']}")
    print(f"    MergedInMain: {r['MergedOriginMain']}")
    print(f"    Uncommitted count: {r['UncommittedChanges']}")
    print(f"    Sample: {r.get('UncommittedSample', '')}")
    print()

print("\n================== NON-GIT DIRECTORIES ==================")
for r in non_git:
    print(f"- {r['Name']}: {r['FileCount']} files")
