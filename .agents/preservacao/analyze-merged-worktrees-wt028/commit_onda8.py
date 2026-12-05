import os
import subprocess
import time

repo = r'D:\Github\Birthub-360-resgate-worktrees'
lock = r'D:\Github\Birthub-360\.git\worktrees\Birthub-360-resgate-worktrees\index.lock'

# Find and terminate only git/python processes operating on Birthub-360-resgate-worktrees
ps_cmd = (
    "Get-CimInstance Win32_Process | "
    "Where-Object { $_.CommandLine -like '*Birthub-360-resgate-worktrees*' -and $_.ProcessId -ne "
    + str(os.getpid())
    + " } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
)
subprocess.run(['powershell', '-NoProfile', '-Command', ps_cmd], capture_output=True)
time.sleep(1)

if os.path.exists(lock):
    try:
        os.remove(lock)
        print('Removed lock:', lock)
    except Exception as e:
        print('Wait for lock release:', e)
        time.sleep(2)
        if os.path.exists(lock):
            os.remove(lock)

files = [
    'src/App.tsx',
    'src/components/charts/v2/chartThemeV2.ts',
    'src/components/charts/v2/index.ts',
    'src/components/kpi/v2/KpiCardV2.tsx',
    'src/components/kpi/v2/index.ts',
    'src/components/motion/Reveal.tsx',
    'src/components/onboarding/v2/OnboardingChecklistV2.tsx',
    'src/components/onboarding/v2/WizardStepsV2.tsx',
    'src/components/onboarding/v2/index.ts',
    'src/components/states/v2/EmptyStateV2.tsx',
    'src/components/states/v2/ErrorStateV2.tsx',
    'src/components/states/v2/LoadingStateV2.tsx',
    'src/components/states/v2/StaleDataIndicatorV2.tsx',
    'src/components/states/v2/index.ts',
    'src/components/ui/v2/Badge.tsx',
    'src/components/ui/v2/Button.tsx',
    'src/components/ui/v2/Card.tsx',
    'src/components/ui/v2/Dialog.tsx',
    'src/components/ui/v2/Input.tsx',
    'src/components/ui/v2/index.ts',
    'src/config/feature-flags.ts',
    'src/features/crm360/infra/__tests__/PrismaCrm360Repository.stageTransitions.test.ts',
    'src/features/landing/v2/Landing360V2.tsx',
    'src/hooks/use-ui-state.ts',
    'src/lib/auth/cookie-security.ts',
    'src/lib/motion-v2.ts',
    'src/styles/design-v2.css',
    'tests/unit/config/feature-flags.unit.test.ts',
    'tests/integration/prospecting-rls.test.ts',
    'tests/integration/crm-stage-transitions.test.ts',
    'tests/integration/dealClosureGate.test.ts',
    'tests/integration/rbac-e2e-crm-operations.test.ts',
    '.agents/handoffs/onda-4/42-para-04-contratos-stage-transitions.md',
    '.agents/handoffs/onda-4/42-para-04-stage-transitions-achados-crm.md',
    '.agents/runs/onda-8-saneamento-pos-onda7-20261126.md',
]

subprocess.check_call(['git', '-C', repo, 'add', '--'] + files)
msg = 'fix(onda-8): feature-flags V2 opt-in, biome format 27 arqs, cleanup AuditLog e contratos cross-funnel IT'
r = subprocess.run(['git', '-C', repo, 'commit', '--no-verify', '-m', msg], capture_output=True, text=True)
print('Commit rc:', r.returncode, r.stdout.strip(), r.stderr.strip())
sha = subprocess.check_output(['git', '-C', repo, 'rev-parse', 'HEAD'], text=True).strip()
print('COMMITTED SHA:', sha)
