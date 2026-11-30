import os, hashlib, subprocess, shutil

backup_dir = r'D:\Github\Birthub-360-backups\bundles_20261125'
os.makedirs(backup_dir, exist_ok=True)

bundle_path = os.path.join(backup_dir, 'birthub360_resgate_branches.bundle')
repo_path = r'D:\Github\Birthub-360'

print(f"Creating Git bundle at: {bundle_path}")
# Create bundle using --branches
res = subprocess.run([
    'git', '-C', repo_path, 'bundle', 'create', bundle_path,
    'origin/main', 'integracao/resgate-worktrees-20261125', '--branches'
], capture_output=True, text=True)

if res.returncode != 0:
    print("Bundle error:", res.stderr)
else:
    print(res.stdout)
    file_size = os.path.getsize(bundle_path)
    print(f"Bundle created successfully! Size: {file_size / (1024*1024):.2f} MB")

    # Compute SHA-256
    sha256 = hashlib.sha256()
    with open(bundle_path, 'rb') as f:
        while chunk := f.read(8192*1024):
            sha256.update(chunk)
    digest = sha256.hexdigest()
    print(f"SHA-256 Checksum: {digest}")
    
    checksum_file = os.path.join(backup_dir, 'checksums.sha256')
    with open(checksum_file, 'w', encoding='utf-8') as f:
        f.write(f"{digest}  birthub360_resgate_branches.bundle\n")
    print(f"Checksum saved to: {checksum_file}")

    # Test restoration in isolated folder
    test_restore_dir = os.path.join(backup_dir, 'test_restore_isolated')
    if os.path.exists(test_restore_dir):
        shutil.rmtree(test_restore_dir)
        
    print(f"Testing restore into: {test_restore_dir}")
    res_clone = subprocess.run([
        'git', 'clone', bundle_path, '-b', 'integracao/resgate-worktrees-20261125', test_restore_dir
    ], capture_output=True, text=True)
    
    if res_clone.returncode == 0:
        restored_head = subprocess.check_output(['git', '-C', test_restore_dir, 'rev-parse', 'HEAD'], text=True).strip()
        expected_head = subprocess.check_output(['git', '-C', r'D:\Github\Birthub-360-resgate-worktrees', 'rev-parse', 'HEAD'], text=True).strip()
        print(f"Restored HEAD: {restored_head}")
        print(f"Expected HEAD: {expected_head}")
        if restored_head == expected_head:
            print("RESTORATION TEST PASSED: 100% MATCH!")
        else:
            print("RESTORATION TEST FAILED: HEAD MISMATCH!")
            
        # Clean up test directory
        shutil.rmtree(test_restore_dir)
        print("Test restore directory cleaned up successfully.")
    else:
        print("Clone from bundle failed:", res_clone.stderr)
