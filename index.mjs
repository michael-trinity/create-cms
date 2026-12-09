#!/usr/bin/env node
// Starts a new site from the CMS:
//
//   npx github:michael-trinity/create-cms my-site
//   npx github:michael-trinity/create-cms my-site --preset blog --repo Trinity-GK/my-site
//
// It clones the CMS into a new folder, keeps the CMS as the `upstream` remote (fetch only, so a
// site's changes never go back by mistake), makes the site's own private GitHub repository, installs
// the packages and runs the CMS's `npm run setup` (.env, modules, migrations).
//
// Options:
//   --preset <name>   minimal, blog, site or everything (asked when left out, then every module
//                     is listed with the preset's ticked, to tick or untick with space)
//   --modules <a,b>   exactly these modules (and what they require) instead of choosing
//   --repo <owner/name>   the site's GitHub repository (asked when left out)
//   --no-github       don't make a GitHub repository
//   --ref <branch|tag>    the CMS version to start from (default: main)

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';

const CMS = 'https://github.com/michael-trinity/laravel-rust-cms.git';

const args = process.argv.slice(2);
const option = (name) => {
    const at = args.indexOf(`--${name}`);
    return at === -1 ? undefined : args[at + 1];
};
const flag = (name) => args.includes(`--${name}`);
const valued = new Set(['--preset', '--modules', '--repo', '--ref']);
const positional = args.filter((arg, index) => !arg.startsWith('--') && !valued.has(args[index - 1]));

if (flag('help') || flag('h')) {
    console.log(
        'Usage: npx github:michael-trinity/create-cms <folder> [--preset <name>] [--modules <a,b>] [--repo <owner/name>] [--no-github] [--ref <version>]',
    );
    process.exit(0);
}

const interactive = process.stdin.isTTY;
const prompt = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
const ask = async (question, fallback = '') => (prompt ? (await prompt.question(question)).trim() : fallback);

const name = positional[0] ?? (await ask('Folder for the new site: '));
if (!name) fail('Give the folder for the new site: npx github:michael-trinity/create-cms my-site');
const dir = resolve(name);
if (existsSync(dir)) fail(`${dir} already exists.`);

for (const tool of ['git', 'node', 'npm', 'cargo']) {
    if (spawnSync(`${tool} --version`, { shell: true, stdio: 'ignore' }).status !== 0) {
        fail(`${tool} isn't installed or isn't on PATH (see the CMS's docs/getting-started.md).`);
    }
}

const preset = option('preset');
if (preset && !/^[a-z-]+$/.test(preset)) fail(`"${preset}" isn't a preset name.`);
const modules = option('modules');
if (modules !== undefined && !/^[a-z0-9_,]*$/.test(modules)) fail(`"${modules}" isn't a list of module names.`);

let repo = option('repo');
if (!repo && !flag('no-github')) {
    repo = await ask('GitHub repository for the site, as owner/name (leave empty to skip): ');
}
if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) fail(`"${repo}" isn't owner/name.`);
if (repo && spawnSync('gh auth status', { shell: true, stdio: 'ignore' }).status !== 0) {
    fail('Making the GitHub repository needs the GitHub CLI, signed in: gh auth login (or pass --no-github).');
}
prompt?.close();

step(`Cloning the CMS into ${dir}`);
const ref = option('ref');
run('git', ['clone', ...(ref ? ['--branch', ref] : []), CMS, dir]);
run('git', ['remote', 'rename', 'origin', 'upstream'], dir);
run('git', ['remote', 'set-url', '--push', 'upstream', 'DISABLED'], dir);
if (ref && ref !== 'main') run('git', ['switch', '-c', 'main'], dir);

if (repo) {
    step(`Making ${repo} on GitHub`);
    run('gh', ['repo', 'create', repo, '--private', '--source', '.', '--remote', 'origin', '--push'], dir);
}

step('Installing packages');
run('npm', ['install', '--no-audit', '--no-fund'], dir);

step('Setting up the site (the first build of the CMS takes a few minutes)');
const choices = [...(preset ? ['--preset', preset] : []), ...(modules !== undefined ? ['--modules', modules] : [])];
run('npm', ['run', 'setup', ...(choices.length ? ['--', ...choices] : [])], dir);

console.log(`
The new site is in ${dir}: cd ${name}, then follow the steps above.
Updates from the CMS: git fetch upstream && git merge upstream/main, then npm run ci.
${repo ? `The site's repository: https://github.com/${repo}` : 'No GitHub repository yet: gh repo create <owner/name> --private --source . --push'}
`);

function step(title) {
    console.log(`\n== ${title}`);
}

function run(command, commandArgs, cwd = process.cwd()) {
    // npm is a .cmd script on Windows, which only starts through a shell, so it gets one command line
    // (its arguments here are fixed words). Everything else runs directly, so paths stay one argument.
    const result =
        process.platform === 'win32' && command === 'npm'
            ? spawnSync([command, ...commandArgs].join(' '), { cwd, stdio: 'inherit', shell: true })
            : spawnSync(command, commandArgs, { cwd, stdio: 'inherit' });
    if (result.status !== 0) fail(`${command} ${commandArgs.join(' ')} failed.`);
}

function fail(message) {
    console.error(`\n${message}`);
    process.exit(1);
}
