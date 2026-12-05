import os, json, subprocess

stash_dir = r'D:\Github\Birthub-360-backups\preservacao_conteudos_exclusivos_20261125\stashes'
os.makedirs(stash_dir, exist_ok=True)

with open(r'D:\Github\Birthub-360-backups\forensic_audit_worktrees_140.json', encoding='utf-8') as f:
    wts = json.load(f)

total_stashes_dumped = 0

for w in wts:
    full_path = w['PathOriginal']
    rel_path = w['RelPath']
    if not os.path.exists(full_path):
        continue
    
    # resolve gitdir
    git_file = os.path.join(full_path, '.git')
    gitdir_to_use = None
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

    if gitdir_to_use and os.path.exists(gitdir_to_use):
        try:
            stashes = subprocess.check_output(['git', f'--git-dir={gitdir_to_use}', 'stash', 'list'], text=True, errors='ignore').splitlines()
            for s in stashes:
                if not s.strip():
                    continue
                stash_ref = s.split(':', 1)[0].strip()
                safe_name = rel_path.replace('\\', '_').replace('/', '_')
                ref_clean = stash_ref.replace('@{', '_').replace('}', '')
                patch_file = os.path.join(stash_dir, f"{safe_name}_{ref_clean}.patch")
                diff = subprocess.check_output(['git', f'--git-dir={gitdir_to_use}', 'stash', 'show', '-p', stash_ref], text=True, errors='ignore')
                with open(patch_file, 'w', encoding='utf-8') as pf:
                    pf.write(f"# Worktree: {full_path}\n# Stash: {s}\n\n" + diff)
                total_stashes_dumped += 1
        except Exception:
            pass

print(f"Total stash patches exported and preserved: {total_stashes_dumped}")
