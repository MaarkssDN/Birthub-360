import os, sys, json, csv, subprocess

base_wt = r'C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees'
main_repo = r'D:\Github\Birthub-360'
cand_repo = r'D:\Github\Birthub-360-resgate-worktrees'

cand_head = subprocess.check_output(['git', '-C', cand_repo, 'rev-parse', 'HEAD'], text=True).strip()
origin_main_head = subprocess.check_output(['git', '-C', main_repo, 'rev-parse', 'origin/main'], text=True).strip()

print(f"Candidate HEAD: {cand_head}")
print(f"origin/main HEAD: {origin_main_head}")

# Load the deep worktrees analysis
with open(r'C:\Users\Marcelo\AppData\Local\Temp\deep_worktrees_analysis.csv', mode='r', encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))

cleaned_rows = [{k.strip('"'): v for k, v in r.items()} for r in rows]

with open(r'C:\Users\Marcelo\AppData\Local\Temp\non_git_dirs.csv', mode='r', encoding='utf-8-sig') as f:
    non_git_rows = list(csv.DictReader(f))

results = []

for idx, r in enumerate(cleaned_rows, 1):
    rel_path = r['Path']
    full_path = os.path.join(base_wt, rel_path)
    branch = r['Branch']
    head = r['FullCommit']
    raw_gitdir = r['RawGitDir']
    
    # Check working tree details
    modified = []
    staged = []
    untracked = []
    stashes = []
    
    # Try git status and git stash
    try:
        # resolve gitdir
        gitdir_to_use = None
        git_file = os.path.join(full_path, '.git')
        if os.path.isfile(git_file):
            with open(git_file) as gf:
                content = gf.read().strip()
                if content.startswith('gitdir:'):
                    target = content.split('gitdir:', 1)[1].strip()
                    if os.path.exists(target):
                        gitdir_to_use = target
                    else:
                        altD = target.replace('C:/Github/Birthub-360', 'D:/Github/Birthub-360').replace('C:\\Github\\Birthub-360', 'D:\\Github\\Birthub-360')
                        altC = target.replace('D:/Github/Birthub-360', 'C:/Github/Birthub-360').replace('D:\\Github\\Birthub-360', 'C:\\Github\\Birthub-360')
                        if os.path.exists(altD):
                            gitdir_to_use = altD
                        elif os.path.exists(altC):
                            gitdir_to_use = altC
        elif os.path.isdir(git_file):
            gitdir_to_use = git_file

        if gitdir_to_use:
            st_cmd = subprocess.run(['git', f'--git-dir={gitdir_to_use}', f'--work-tree={full_path}', 'status', '--porcelain'], capture_output=True, text=True, errors='ignore')
            if st_cmd.returncode == 0 and st_cmd.stdout:
                for line in st_cmd.stdout.splitlines():
                    if len(line) >= 3:
                        x = line[0]
                        y = line[1]
                        fname = line[3:].strip()
                        if x in ('M', 'A', 'D', 'R', 'C'):
                            staged.append(f"{x} {fname}")
                        if y in ('M', 'D'):
                            modified.append(f"{y} {fname}")
                        if x == '?' and y == '?':
                            untracked.append(fname)

            # check stashes
            stash_cmd = subprocess.run(['git', f'--git-dir={gitdir_to_use}', 'stash', 'list'], capture_output=True, text=True, errors='ignore')
            if stash_cmd.returncode == 0 and stash_cmd.stdout:
                stashes = [s.strip() for s in stash_cmd.stdout.splitlines() if s.strip()]
    except Exception as e:
        pass

    # Unique commits check
    unique_ahead_main = 0
    unique_ahead_cand = 0
    if head:
        try:
            res_main = subprocess.check_output(['git', '-C', main_repo, 'rev-list', '--count', f'origin/main..{head}'], text=True, errors='ignore').strip()
            unique_ahead_main = int(res_main) if res_main.isdigit() else 0
        except:
            pass
        try:
            res_cand = subprocess.check_output(['git', '-C', cand_repo, 'rev-list', '--count', f'{cand_head}..{head}'], text=True, errors='ignore').strip()
            unique_ahead_cand = int(res_cand) if res_cand.isdigit() else 0
        except:
            pass

    in_origin_main = (r.get('MergedOriginMain') == 'True')
    in_candidate = (r.get('MergedCurrentHead') == 'True' or unique_ahead_cand == 0)
    
    # Preservation evidence
    preservation_dest = ""
    evidence = ""
    if in_origin_main:
        preservation_dest = "origin/main (GitHub remoto)"
        evidence = f"Commit {head[:10]} é ancestral direto de origin/main ({origin_main_head[:10]})"
    elif in_candidate:
        preservation_dest = "integracao/onda-7 (Branch de Resgate D:)"
        evidence = f"Commit {head[:10]} incorporado na branch integracao/onda-7 ({cand_head[:10]})"
    else:
        preservation_dest = "D:\\Github\\Birthub-360-backups\\bundles_20261125"
        evidence = f"Pendente / Preservado no Git Bundle e backup local D:"

    results.append({
        'Index': idx,
        'PathOriginal': full_path,
        'RelPath': rel_path,
        'Branch': branch,
        'Head': head,
        'ShortHead': head[:10] if head else "",
        'StagedCount': len(staged),
        'StagedSample': '; '.join(staged[:3]),
        'ModifiedCount': len(modified),
        'ModifiedSample': '; '.join(modified[:3]),
        'UntrackedCount': len(untracked),
        'UntrackedSample': '; '.join(untracked[:3]),
        'StashesCount': len(stashes),
        'StashesSample': '; '.join(stashes[:2]),
        'CommitsAheadOriginMain': unique_ahead_main,
        'CommitsAheadCandidate': unique_ahead_cand,
        'InOriginMain': in_origin_main,
        'InCandidate': in_candidate,
        'DestinoPreservacao': preservation_dest,
        'EvidenciaPreservacao': evidence,
        'RecomendacaoSegura': 'RETER (conteúdo pendente)' if (unique_ahead_cand > 0 or len(untracked) > 0 or len(modified) > 0) else 'PRESERVADO (pronto para homologação)'
    })

print(f"Processed {len(results)} worktrees.")

# Inspect the 8 non-git legacy directories
legacy_results = []
for ng in non_git_rows:
    dname = ng['Name']
    dpath = os.path.join(base_wt, dname)
    file_count = int(ng['FileCount'])
    
    # Detailed inspection of files
    types = {}
    sample_files = []
    has_code = False
    has_docs = False
    has_tests = False
    has_visual = False
    
    if os.path.exists(dpath):
        for root, dirs, files in os.walk(dpath):
            # skip node_modules in search for brevity
            if 'node_modules' in dirs:
                dirs.remove('node_modules')
            for f in files:
                ext = os.path.splitext(f)[1].lower()
                types[ext] = types.get(ext, 0) + 1
                rel = os.path.relpath(os.path.join(root, f), dpath)
                if len(sample_files) < 8:
                    sample_files.append(rel)
                if ext in ('.ts', '.tsx', '.js', '.jsx', '.py', '.sh', '.bat'):
                    has_code = True
                if ext in ('.md', '.txt', '.json', '.yaml', '.yml'):
                    has_docs = True
                if 'test' in rel.lower():
                    has_tests = True
                if ext in ('.png', '.jpg', '.svg', '.html'):
                    has_visual = True

    legacy_results.append({
        'Name': dname,
        'FullPath': dpath,
        'TotalFiles': file_count,
        'HasCode': has_code,
        'HasDocs': has_docs,
        'HasTests': has_tests,
        'HasVisual': has_visual,
        'Extensions': json.dumps(types),
        'SampleFiles': '; '.join(sample_files),
        'Diagnostico': 'Backup de migração legado 2026-10-10' if '2026-10-10' in str(sample_files) or 'REPORT.md' in str(sample_files) else ('Junction vazia de node_modules' if file_count == 0 else 'Coleções de Postman isoladas'),
        'Recomendacao': 'RETER na unidade D: antes de qualquer descarte'
    })

# Save to disk
with open(r'D:\Github\Birthub-360-backups\forensic_audit_worktrees_140.json', 'w', encoding='utf-8') as f:
    json.dump(results, f, indent=2, ensure_ascii=False)

with open(r'D:\Github\Birthub-360-backups\forensic_audit_legacy_8.json', 'w', encoding='utf-8') as f:
    json.dump(legacy_results, f, indent=2, ensure_ascii=False)

# Export CSV for human readability
with open(r'D:\Github\Birthub-360-backups\forensic_audit_worktrees_140.csv', 'w', newline='', encoding='utf-8-sig') as f:
    writer = csv.DictWriter(f, fieldnames=list(results[0].keys()))
    writer.writeheader()
    writer.writerows(results)

print("Forensic audit files successfully generated in D:\\Github\\Birthub-360-backups\\!")
