import os, csv, subprocess

base = r'C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees'
main_repo = r'D:\Github\Birthub-360'
cand_repo = r'D:\Github\Birthub-360-resgate-worktrees'

with open(r'C:\Users\Marcelo\AppData\Local\Temp\deep_worktrees_analysis.csv', mode='r', encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))

# clean keys
cleaned = []
for r in rows:
    c = {k.strip('"'): v for k, v in r.items()}
    cleaned.append(c)

print(f"Total worktree rows: {len(cleaned)}")

# Let us verify if each commit is in origin/main OR in candidate repo
cand_head = subprocess.check_output(['git', '-C', cand_repo, 'rev-parse', 'HEAD'], text=True).strip()
print('Candidate HEAD:', cand_head)

matrix = []
for r in cleaned:
    path = r['Path']
    branch = r['Branch']
    head = r['HeadCommit']
    full_head = r['FullCommit']
    uncommitted = r['UncommittedChanges']
    
    # Classification
    cat = 'Worktree Git'
    if 'onda' in path.lower() or 'squad' in path.lower():
        cat = 'Worktree de Esquadrao/Onda'
    elif 'handoff' in path.lower():
        cat = 'Worktree de Handoff/Governanca'
    elif 'backup' in path.lower():
        cat = 'Backup/Snapshot'
        
    in_origin_main = False
    in_candidate = False
    
    if full_head:
        # Check in origin/main
        res1 = subprocess.run(['git', '-C', main_repo, 'merge-base', '--is-ancestor', full_head, 'origin/main'])
        in_origin_main = (res1.returncode == 0)
        
        # Check in candidate
        res2 = subprocess.run(['git', '-C', cand_repo, 'merge-base', '--is-ancestor', full_head, cand_head])
        in_candidate = (res2.returncode == 0)
        
    preservation = 'NAO PRESERVADO'
    if in_origin_main:
        preservation = 'Preservado em origin/main'
    elif in_candidate:
        preservation = 'Preservado na branch de resgate'
    else:
        # Check if it was one of the onda4 or pos4 branches that were merged
        preservation = 'Verificar ramificacao upstream'
        
    status = 'Disponivel para limpeza futura' if (in_origin_main or in_candidate) and uncommitted in ('0', 'N/A') else 'RETER (conteudo ativo/exclusivo)'
    
    matrix.append({
        'Path': path,
        'Categoria': cat,
        'Branch': branch,
        'Head': head,
        'FullHead': full_head,
        'Uncommitted': uncommitted,
        'InOriginMain': in_origin_main,
        'InCandidate': in_candidate,
        'PreservationEvidence': preservation,
        'Status': status
    })

# Also include non-git directories
with open(r'C:\Users\Marcelo\AppData\Local\Temp\non_git_dirs.csv', mode='r', encoding='utf-8-sig') as f:
    non_git = list(csv.DictReader(f))

for ng in non_git:
    matrix.append({
        'Path': ng['Name'],
        'Categoria': 'Pasta Legada / Backup Estatico',
        'Branch': 'N/A',
        'Head': 'N/A',
        'FullHead': 'N/A',
        'Uncommitted': f"{ng['FileCount']} arquivos",
        'InOriginMain': False,
        'InCandidate': False,
        'PreservationEvidence': 'Historico 2026-10 (ja superseded pelas ondas de novembro)',
        'Status': 'RETER (aguardar homologacao completa)'
    })

with open(r'C:\Users\Marcelo\AppData\Local\Temp\matriz_140_worktrees.csv', mode='w', newline='', encoding='utf-8') as f:
    writer = csv.DictWriter(f, fieldnames=list(matrix[0].keys()))
    writer.writeheader()
    writer.writerows(matrix)

print(f"Matriz gerada com sucesso! Total de entradas: {len(matrix)}")
print(f"Preservados em origin/main ou candidata: {len([m for m in matrix if m['InOriginMain'] or m['InCandidate']])}")
print(f"Pendentes ou Reter: {len([m for m in matrix if not (m['InOriginMain'] or m['InCandidate'])])}")
