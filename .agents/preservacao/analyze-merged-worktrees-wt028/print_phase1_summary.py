import json

with open(r'D:\Github\Birthub-360-backups\forensic_audit_worktrees_140.json', encoding='utf-8') as f:
    wts = json.load(f)

with open(r'D:\Github\Birthub-360-backups\forensic_audit_legacy_8.json', encoding='utf-8') as f:
    legacy = json.load(f)

print(f"Total worktrees audited: {len(wts)}")
with_mod = [w for w in wts if w['ModifiedCount'] > 0]
with_untracked = [w for w in wts if w['UntrackedCount'] > 0]
with_staged = [w for w in wts if w['StagedCount'] > 0]
with_stash = [w for w in wts if w['StashesCount'] > 0]
ahead_cand = [w for w in wts if w['CommitsAheadCandidate'] > 0]

print(f"Worktrees with modified files: {len(with_mod)}")
print(f"Worktrees with untracked files: {len(with_untracked)}")
print(f"Worktrees with staged files: {len(with_staged)}")
print(f"Worktrees with stashes: {len(with_stash)}")
print(f"Worktrees with unique commits ahead of candidate: {len(ahead_cand)}")

print("\n--- DETALHES DE ARQUIVOS NÃO COMMITADOS / UNTRACKED ---")
for w in with_untracked:
    print(f"Untracked em {w['RelPath']} ({w['UntrackedCount']} arquivos): {w['UntrackedSample']}")

for w in with_mod:
    print(f"Modified em {w['RelPath']} ({w['ModifiedCount']} arquivos): {w['ModifiedSample']}")

if ahead_cand:
    print("\n--- WORKTREES AHEAD OF CANDIDATE ---")
    for w in ahead_cand:
        print(f"{w['RelPath']}: {w['CommitsAheadCandidate']} commits ahead")
else:
    print("\nZERO worktrees com commits à frente da candidata! Todos os commits foram incorporados!")

print("\n--- INVENTÁRIO DAS 8 PASTAS LEGADAS ---")
for l in legacy:
    print(f"- {l['Name']} ({l['TotalFiles']} arquivos): Code={l['HasCode']}, Docs={l['HasDocs']}, Tests={l['HasTests']}, Visual={l['HasVisual']} -> {l['Diagnostico']}")
