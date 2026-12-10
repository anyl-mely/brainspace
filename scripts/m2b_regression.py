#!/usr/bin/env python3
"""Run M2-A/M2-B checks against isolated PostgreSQL; migrate only in explicit guarded mode."""
from __future__ import annotations
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parent.parent
ALLOWED = {'NODE_ENV', 'DATABASE_URL', 'MIGRATION_DATABASE_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'SESSION_TTL_DAYS'}


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, stderr=subprocess.DEVNULL)


def read_test_env(path, *, development=False):
    values = {}
    for number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        match = re.fullmatch(r'(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)', line)
        if not match:
            raise ValueError(f'Unsupported .env.test-db syntax at line {number}')
        key, value = match.groups()
        if key not in ALLOWED:
            continue
        if value[:1] in ('"', "'"):
            if len(value) < 2 or value[-1] != value[0]:
                raise ValueError(f'Unsupported quoted value for {key}')
            value = value[1:-1]
        else:
            value = re.split(r'\s+#', value, maxsplit=1)[0].strip()
        if key in values or '\x00' in value or '\r' in value or '\n' in value:
            raise ValueError(f'Invalid or repeated test setting: {key}')
        values[key] = value
    if not development and values.get('NODE_ENV') != 'test':
        raise ValueError('NODE_ENV must be test in .env.test-db')
    for key, user in [('DATABASE_URL', 'brainspace_app'), ('MIGRATION_DATABASE_URL', 'brainspace_migrator')]:
        try:
            u = urlsplit(values.get(key, ''))
            valid = (u.scheme in ('postgresql', 'postgres') and u.hostname == '127.0.0.1' and u.port == (15433 if development else 5434)
                     and u.path == ('/brainspace_dev' if development else '/brainspace_test') and unquote(u.username or '') == user
                     and bool(u.password) and not u.query and not u.fragment)
        except ValueError:
            valid = False
        if not valid:
            raise ValueError(f'Unsafe {key}: require exact local target with expected role, no URL options')
    return values


def fingerprint():
    names = sorted(set(git('ls-files', '-c', '-o', '--exclude-standard', '-z').decode('utf-8').split('\0')))
    h = hashlib.sha256()
    for name in names:
        p = ROOT / name
        # Only source, checked-in configuration, SQL, docs and package locks; never read .env or runtime uploads.
        if not name or any(part in ('node_modules', 'uploads', 'dist', 'coverage', '.git', 'generated') or part.startswith('.env') for part in Path(name).parts):
            continue
        if p.suffix.lower() not in {'.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.sql', '.prisma', '.md', '.yaml', '.yml', '.py', '.css', '.html'}:
            continue
        if p.is_symlink() or not p.is_file() or not p.resolve().is_relative_to(ROOT):
            continue
        h.update(name.encode('utf-8') + b'\0' + hashlib.sha256(p.read_bytes()).digest())
    return h.hexdigest()


def preflight():
    if git('rev-parse', '--show-toplevel').decode().strip().replace('\\', '/').casefold() != str(ROOT).replace('\\', '/').casefold():
        raise ValueError('Run in the BrainSpace repository')
    if git('branch', '--show-current').decode().strip() != 'milestone/m2-core-crud':
        raise ValueError('Expected milestone/m2-core-crud')
    env = read_test_env(ROOT / 'backend/.env.test-db')
    for part in ('backend', 'frontend'):
        manifest = json.loads((ROOT / part / 'package.json').read_text(encoding='utf-8'))
        scripts = manifest.get('scripts', {})
        required = ['format:check', 'lint', 'typecheck', 'test', 'build']
        if part == 'backend':
            required.append('db:validate')
        if not all(f'npm run {step}' in scripts.get('check', '') for step in required) or not re.match(r'^vitest\s+run(?:\s|$)', scripts.get('test', '')):
            raise ValueError(f'{part}: unexpected quality gate scripts')
        if not (ROOT / part / 'node_modules').is_dir() or not (ROOT / part / 'package-lock.json').is_file():
            raise ValueError(f'{part}: dependencies/lockfile missing; install reviewed dependencies first')
    for path in ('backend/tests/account.integration.test.ts', 'backend/tests/avatar-storage.test.ts', 'backend/tests/admin-audit.test.ts', 'backend/tests/course.integration.test.ts', 'backend/tests/course.policy.test.ts', 'frontend/src/features/course/CoursePublicPages.tsx', 'backend/prisma/migrations/20261208_m2b_course_moderation/migration.sql', 'backend/prisma/migrations/20261209_m2b_course_lifecycle_audit/migration.sql', 'frontend/src/features/account/ProfileExperience.test.tsx', 'frontend/src/features/account/AdminExperience.test.tsx', 'backend/prisma/migrations/20261208_m2a_admin_audit/migration.sql'):
        if not (ROOT / path).is_file():
            raise ValueError(f'Missing v4.5 baseline: {path}')
    npm = shutil.which('npm.cmd' if os.name == 'nt' else 'npm')
    if not npm or not shutil.which('node'):
        raise ValueError('Node/npm not available')
    print('Preflight PASS: branch, manifests, isolated DB URL and baseline files. Actual DB connectivity not verified yet.', flush=True)
    return npm, env


def run(npm, part, args, env):
    print(f'\n== {part}: npm {" ".join(args[:3])} ==', flush=True)
    try:
        return subprocess.run([npm, *args], cwd=ROOT / part, env=env, check=False).returncode
    except OSError:
        return -1


def integration_summary(path, minimum):
    data = json.loads(path.read_text(encoding='utf-8'))
    suites = data.get('testResults', [])
    assertions = [a for s in suites for a in s.get('assertionResults', [])]
    # The actual account suite currently has two or more tests. No skipped/todo or empty reports allowed.
    if not suites or len(assertions) < minimum or any(a.get('status') != 'passed' for a in assertions):
        raise ValueError('DB suite missing, failed or skipped tests')
    if data.get('numFailedTests', 0) or data.get('numPendingTests', 0) or data.get('numTodoTests', 0):
        raise ValueError('DB suite contains failed or skipped tests')
    return len(assertions)


def has_verified_test_evidence():
    head = git('rev-parse', 'HEAD').decode().strip()
    current = fingerprint()
    for path in ROOT.parent.glob('brainspace-m2b-v10-evidence-*/report.json'):
        try:
            result = json.loads(path.read_text(encoding='utf-8'))
            checks = result['checks']
            if (result.get('automatedGate') == 'PASS' and result.get('branch') == 'milestone/m2-core-crud'
                and result.get('head') == head and result.get('headUnchanged') is True and result.get('sourceUnchanged') is True
                and result.get('sourceSha256') == current and result.get('sourceSha256After') == current
                and set(checks) == {'backendQualityGate', 'frontendQualityGate', 'accountDbIntegration', 'courseDbIntegration'}
                and all(entry.get('status') == 'PASS' and entry.get('exitCode') == 0 for entry in checks.values())
                and checks['accountDbIntegration'].get('passedTests', 0) >= 2 and checks['courseDbIntegration'].get('passedTests', 0) >= 18):
                return True
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            continue
    return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--preflight', action='store_true')
    mode.add_argument('--run', action='store_true')
    mode.add_argument('--migrate-test', action='store_true')
    mode.add_argument('--migrate-dev', action='store_true')
    args = parser.parse_args()
    try:
        npm, settings = preflight()
    except (OSError, ValueError, subprocess.CalledProcessError):
        # Avoid echoing exceptions containing connection strings or environment values.
        print('BLOCKED: preflight failed. Check branch, .env.test-db target, dependencies and required files. Do not bypass DB guards.')
        return 2
    if args.preflight:
        return 0
    if args.migrate_test or args.migrate_dev:
        if args.migrate_dev and not has_verified_test_evidence():
            print('BLOCKED: run a passing unified regression against the current source before migrating development.')
            return 2
        try:
            settings = read_test_env(ROOT / 'backend/.env.local-db', development=True) if args.migrate_dev else settings
        except (OSError, ValueError):
            print('BLOCKED: invalid local development DB configuration. No database commands executed.')
            return 2
        env = {k:v for k,v in os.environ.items() if k not in ALLOWED}
        env.update(settings)
        env.update({'NODE_ENV': 'development' if args.migrate_dev else 'test', 'ALLOW_DEMO_SEED': '0', 'BRAINSPACE_RUN_DB_TESTS': '0'})
        print('Verified local database target: ' + ('brainspace_dev:15433' if args.migrate_dev else 'brainspace_test:5434'), flush=True)
        return run(npm, 'backend', ['run', 'db:deploy'], env) or run(npm, 'backend', ['run', 'db:grant-local'], env)
    env = os.environ.copy()
    for key in ALLOWED:
        env.pop(key, None)
    env.update(settings)
    env.update({'NODE_ENV': 'test', 'ALLOW_DEMO_SEED': '0', 'BRAINSPACE_RUN_DB_TESTS': '0'})
    report_dir = Path(tempfile.mkdtemp(prefix='brainspace-m2b-v10-evidence-', dir=ROOT.parent))
    report = {'startedAt': datetime.now(timezone.utc).isoformat(), 'branch': 'milestone/m2-core-crud',
              'head': git('rev-parse', 'HEAD').decode().strip(), 'dirty': bool(git('status', '--porcelain')), 'sourceSha256': fingerprint(),
              'environment': 'isolated local test database', 'checks': {}, 'manual': 'NOT RUN by this runner', 'ci': 'NOT RUN by this runner'}
    try:
        for part in ('backend', 'frontend'):
            # Backend receives the isolated test configuration. Frontend does not need DB credentials.
            child_env = env if part == 'backend' else {k:v for k,v in os.environ.items() if k not in ALLOWED}
            code = run(npm, part, ['run', 'check'], child_env)
            report['checks'][part + 'QualityGate'] = {'status': 'PASS' if code == 0 else 'FAIL', 'exitCode': code}
        for filename, key, minimum in [('account.integration.test.ts', 'accountDbIntegration', 2), ('course.integration.test.ts', 'courseDbIntegration', 18)]:
            if report['checks']['backendQualityGate']['status'] == 'PASS':
                with tempfile.TemporaryDirectory(prefix='brainspace-m2b-vitest-') as d:
                    result_file = Path(d) / 'result.json'
                    code = run(npm, 'backend', ['run', 'test', '--', 'tests/' + filename, '--reporter=default', '--reporter=json', '--outputFile', str(result_file)], {**env, 'BRAINSPACE_RUN_DB_TESTS': '1'})
                    entry = {'status': 'FAIL', 'exitCode': code}
                    if code == 0:
                        try:
                            entry.update(status='PASS', passedTests=integration_summary(result_file, minimum))
                        except (OSError, ValueError, TypeError, KeyError, AttributeError):
                            entry.update(status='BLOCKED', reason='Missing or incomplete executed-test evidence')
                    report['checks'][key] = entry
            else:
                report['checks'][key] = {'status': 'BLOCKED', 'reason': 'Backend quality gate failed'}
    except KeyboardInterrupt:
        report['interrupted'] = True
    finally:
        report['finishedAt'] = datetime.now(timezone.utc).isoformat()
        report['sourceSha256After'] = fingerprint()
        report['sourceUnchanged'] = report['sourceSha256'] == report['sourceSha256After']
        report['headUnchanged'] = report['head'] == git('rev-parse', 'HEAD').decode().strip()
        report['automatedGate'] = 'PASS' if len(report['checks']) == 4 and all(x['status'] == 'PASS' for x in report['checks'].values()) and report['sourceUnchanged'] and report['headUnchanged'] and not report.get('interrupted') else 'NOT PASSED'
        out = report_dir / 'report.json'
        out.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
        print('\n' + json.dumps(report, indent=2), flush=True)
        print(f'Evidence summary: {out}', flush=True)
    return 0 if report['automatedGate'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
