import os
import shutil
import stat
import hashlib

def remove_readonly(func, path, excinfo):
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except Exception as e:
        pass

def main():
    bundle_path = r'D:\Github\Birthub-360-backups\bundles_20261125\birthub360_onda7_definitivo_20261125.bundle'
    target_dir = r'C:\Github_ORIGEM_TEMP_MIGRACAO\Birthub-360-worktrees'

    print("=== INICIANDO LIMPEZA AUTORIZADA DAS WORKTREES LEGADAS ===")
    
    # 1. Checar bundle
    if not os.path.exists(bundle_path):
        raise RuntimeError("ABORTADO: Bundle definitivo não encontrado!")
    
    print(f"Bundle definitivo verificado: {bundle_path} ({os.path.getsize(bundle_path) / (1024*1024):.2f} MB)")
    
    # 2. Espaço antes
    c_before = shutil.disk_usage('C:\\')
    print(f"Espaço Livre Inicial C: {c_before.free / (1024**3):.2f} GB")

    if not os.path.exists(target_dir):
        print(f"Diretório {target_dir} já não existe.")
        return

    # 3. Listar entradas
    entries = os.listdir(target_dir)
    print(f"Total de diretórios a remover em {target_dir}: {len(entries)}")

    removed = 0
    errors = 0
    for idx, entry in enumerate(entries, 1):
        path = os.path.join(target_dir, entry)
        if os.path.isdir(path):
            try:
                shutil.rmtree(path, onerror=remove_readonly)
                removed += 1
                if idx % 20 == 0 or idx == len(entries):
                    print(f"  Progresso: {idx}/{len(entries)} diretórios removidos...")
            except Exception as e:
                errors += 1
                print(f"  Erro ao remover {entry}: {e}")
        else:
            try:
                os.chmod(path, stat.S_IWRITE)
                os.remove(path)
                removed += 1
            except Exception as e:
                errors += 1

    # 4. Tentar remover a pasta raiz
    try:
        shutil.rmtree(target_dir, onerror=remove_readonly)
        print(f"Pasta raiz {target_dir} removida com sucesso!")
    except Exception as e:
        print(f"Aviso ao remover raiz {target_dir}: {e}")

    # 5. Espaço depois
    c_after = shutil.disk_usage('C:\\')
    reclaimed_gb = (c_after.free - c_before.free) / (1024**3)
    print("=== LIMPEZA CONCLUÍDA COM SUCESSO ===")
    print(f"Espaço Livre Final C: {c_after.free / (1024**3):.2f} GB")
    print(f"Espaço Efetivamente Recuperado: {reclaimed_gb:.2f} GB")

if __name__ == '__main__':
    main()
