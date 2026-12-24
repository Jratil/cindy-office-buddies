// The board of the workbench is a project of its own, Multica Workbench. The office is built with the commit of it that
// multica.json names, which this fetches into vendor/multica (not kept in Git).
//
//   node scripts/multica.mjs              fetches that commit, unless it is there already
//   node scripts/multica.mjs --pin v0.2.0   takes another one from now on: a tag, a branch or a commit
//
// MULTICA_FROM=<folder of a clone> fetches from there instead of from the address in multica.json.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const pinned = path.join(root, 'multica.json');
export const VENDOR = path.join(root, 'vendor', 'multica');

const git = (...args) => execFileSync('git', args, { cwd: VENDOR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const pin = () => JSON.parse(fs.readFileSync(pinned, 'utf8'));

/** What is wrong with vendor/multica, '' when it is the commit of multica.json and nothing else. */
export function problem({ commit } = pin()) {
  if (!fs.existsSync(path.join(VENDOR, '.git'))) return 'is not there';
  if (git('rev-parse', 'HEAD') !== commit) return `is not at ${commit.slice(0, 7)}`;
  return git('status', '--porcelain') ? 'has changes of its own' : '';
}

function fetch(ref) {
  const { repository } = pin(), from = process.env.MULTICA_FROM ? path.resolve(process.env.MULTICA_FROM) : repository;
  fs.mkdirSync(VENDOR, { recursive: true });
  if (!fs.existsSync(path.join(VENDOR, '.git'))) git('init', '--quiet');
  git('fetch', '--quiet', '--depth', '1', from, ref);
  if (git('status', '--porcelain')) throw new Error('vendor/multica has changes of its own: take them to its repository first');
  git('-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD');
  return git('rev-parse', 'HEAD');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [flag, ref] = process.argv.slice(2);
  try {
    if (flag === '--pin' && ref) {
      const commit = fetch(ref), { version } = JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8'));
      fs.writeFileSync(pinned, JSON.stringify({ ...pin(), version, commit }, null, 2) + '\n');
    } else if (flag) throw new Error('usage: node scripts/multica.mjs [--pin <tag, branch or commit>]');
    else if (problem()) fetch(pin().commit);
    const { version, commit } = pin(), still = problem();
    if (still) throw new Error(`vendor/multica ${still}`);
    console.log(`Multica Workbench ${version} (${commit.slice(0, 7)})`);
  } catch (error) {
    console.error(String(error.stderr || error.message).trim());
    process.exit(1);
  }
}
