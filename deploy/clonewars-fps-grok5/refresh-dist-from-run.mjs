/**
 * Maintainer-only: rebuild client dist from the benchmark run output (does not modify the run folder).
 * Run from this directory before committing dist/ when the frozen run output changes.
 */
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = dirname(fileURLToPath(import.meta.url));
const runOutput = join(root, '../../runs/grok-5-beta/2027-01-01-task01-r1/output');

execSync('npm ci', { cwd: runOutput, stdio: 'inherit' });
execSync('npm run build', { cwd: runOutput, stdio: 'inherit' });

const srcDist = join(runOutput, 'client/dist');
const destDist = join(root, 'site');
rmSync(destDist, { recursive: true, force: true });
cpSync(srcDist, destDist, { recursive: true });
execSync('node postbuild-og.mjs', { cwd: root, stdio: 'inherit' });