import os, hashlib, subprocess, shutil, stat

backup_dir = r'D:\Github\Birthub-360-backups\bundles_20261125'
os.makedirs(backup_dir, exist_ok=True)

bundle_path = os.path.join(backup_dir, 'birthub360_onda7_definitivo_20261125.bundle')
repo_path = r'D:\Github\Birthub-360-resgate-worktrees'

current_head = subprocess.check_output(['git', '-C', repo_path, 'rev-parse', 'HEAD'], text=True).strip()
print(f"Creating definitive bundle for HEAD {current_head} at: {bundle_path}")

# Create bundle containing integracao/onda-7, origin/main, and all refs
res = subprocess.run([
    'git', '-C', repo_path, 'bundle', 'create', bundle_path,
    'integracao/onda-7', 'origin/main', '--branches'
], capture_output=True, text=True)

if res.returncode != 0:
    print("Bundle creation error:", res.stderr)
else:
    file_size_mb = os.path.getsize(bundle_path) / (1024 * 1024)
    print(f"Definitive bundle created successfully! Size: {file_size_mb:.2f} MB")

    # Compute SHA-256
    sha256 = hashlib.sha256()
    with open(bundle_path, 'rb') as f:
        while chunk := f.read(8192 * 1024):
            sha256.update(chunk)
    digest = sha256.hexdigest()
    print(f"SHA-256 Checksum: {digest}")

    checksum_file = os.path.join(backup_dir, 'checksums_onda7_definitivo.sha256')
    with open(checksum_file, 'w', encoding='utf-8') as f:
        f.write(f"{digest}  birthub360_onda7_definitivo_20261125.bundle\n")
    print(f"Checksum saved to: {checksum_file}")

    # Test restoration in isolated sandbox
    test_dir = r'D:\Github\Birthub-360-backups\test_restore_onda7_verify'
    
    def remove_readonly(func, path, excinfo):
        os.chmod(path, stat.S_IWRITE)
        func(path)

    if os.path.exists(test_dir):
        shutil.rmtree(test_dir, onerror=remove_readonly)

    print(f"Testing restore into: {test_dir} with -c core.longpaths=true...")
    res_clone = subprocess.run([
        'git', 'clone', '-c', 'core.longpaths=true', bundle_path, '-b', 'integracao/onda-7', test_dir
    ], capture_output=True, text=True)

    if res_clone.returncode == 0:
        restored_head = subprocess.check_output(['git', '-C', test_dir, 'rev-parse', 'HEAD'], text=True).strip()
        print(f"Restored HEAD: {restored_head}")
        print(f"Expected HEAD: {current_head}")
        if restored_head == current_head:
            print("RESTORATION TEST PASSED: 100% BIT-FOR-BIT MATCH!")
        else:
            print("RESTORATION TEST FAILED: HEAD MISMATCH!")
        shutil.rmtree(test_dir, onerror=remove_readonly)
        print("Sandbox test directory cleaned up cleanly.")
    else:
        print("Clone error:", res_clone.stderr)
