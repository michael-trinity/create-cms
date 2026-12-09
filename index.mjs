#!/usr/bin/env node
// Starts a new site from the CMS, the way `npm create nuxt` starts a Nuxt app:
//
//   npx github:michael-trinity/create-cms my-site
//   npx github:michael-trinity/create-cms my-site --preset blog --modules forms,mcp --repo Trinity-GK/my-site
//
// It clones the CMS into a new folder, keeps the CMS as the `upstream` remote (fetch only, so a
// site's changes never go back by mistake), asks for a preset and the modules, makes the site's own
// private GitHub repository, installs the packages and runs the CMS's `npm run setup` (.env,
// modules, migrations).
//
// Options (each is asked for when left out):
//   --preset <name>       minimal, blog, site or everything
//   --modules <a,b>       exactly these modules (and what they require)
//   --repo <owner/name>   the site's GitHub repository; --no-github for none
//   --ref <branch|tag>    the CMS version to start from (default: main)

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as p from '@clack/prompts';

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

// Every question is asked here, in this process; the CMS's setup gets the answers as options. On
// Windows a child process started after this one has read the keyboard gets no key presses.
const interactive = Boolean(process.stdin.isTTY);

p.intro(' Create a site from the CMS ');

for (const tool of ['git', 'node', 'npm', 'cargo']) {
    if (spawnSync(`${tool} --version`, { shell: true, stdio: 'ignore' }).status !== 0) {
        stop(`${tool} isn't installed or isn't on PATH. See the CMS's docs/getting-started.md.`);
    }
}

let preset = option('preset');
if (preset !== undefined && !/^[a-z-]+$/.test(preset)) stop(`"${preset}" isn't a preset name.`);
let modules = option('modules');
if (modules !== undefined && !/^[a-z0-9_,]*$/.test(modules)) stop(`"${modules}" isn't a list of module names.`);

const name =
    positional[0] ??
    (interactive
        ? answer(
              await p.text({
                  message: 'Where should the new site go?',
                  placeholder: 'my-site',
                  defaultValue: 'my-site',
                  validate: (value) => (value && existsSync(resolve(value)) ? `${value} already exists.` : undefined),
              }),
          )
        : stop('Give the folder for the new site: npx github:michael-trinity/create-cms my-site'));
const dir = resolve(name);
if (existsSync(dir)) stop(`${dir} already exists.`);

const ref = option('ref');
await work('Cloning the CMS', `Cloned the CMS into ${name}`, async () => {
    await exec('git', ['clone', ...(ref ? ['--branch', ref] : []), CMS, dir]);
    await exec('git', ['remote', 'rename', 'origin', 'upstream'], dir);
    await exec('git', ['remote', 'set-url', '--push', 'upstream', 'DISABLED'], dir);
    if (ref && ref !== 'main') await exec('git', ['switch', '-c', 'main'], dir);
});

// The presets and modules come from the CMS just cloned, so they match its version.
const lib = (file) => import(pathToFileURL(join(dir, 'scripts', 'lib', file)).href);
const { PRESETS } = await lib('presets.mjs');
const { available, manifest } = await lib('modules.mjs');

if (modules === undefined && interactive) {
    preset ??= answer(
        await p.select({
            message: 'Which preset should the site start from?',
            initialValue: 'site',
            options: Object.entries(PRESETS).map(([value, { description }]) => ({
                value,
                label: value,
                hint: description,
            })),
        }),
    );
    if (!PRESETS[preset]) stop(`There's no preset "${preset}". Choose one of: ${Object.keys(PRESETS).join(', ')}.`);
    const all = available(dir);
    modules = answer(
        await p.multiselect({
            message: 'Which modules? You can add or remove them later too.',
            required: false,
            initialValues: PRESETS[preset].modules.includes('*') ? all : PRESETS[preset].modules,
            options: all.map((value) => {
                const { description, requires = [] } = manifest(dir, value);
                return {
                    value,
                    label: value,
                    hint: `${description}${requires.length ? ` Brings ${requires.join(', ')}.` : ''}`,
                };
            }),
        }),
    ).join(',');
}

let repo = option('repo');
if (repo === undefined && !flag('no-github') && interactive) {
    const make = answer(await p.confirm({ message: 'Make a private GitHub repository for the site?' }));
    if (make) {
        const owner = spawnSync('gh api user -q .login', { shell: true, encoding: 'utf8' }).stdout?.trim();
        repo = answer(
            await p.text({
                message: 'Its name, as owner/name',
                initialValue: owner ? `${owner}/${basename(dir)}` : '',
                validate: (value) => (/^[\w.-]+\/[\w.-]+$/.test(value ?? '') ? undefined : 'Use owner/name.'),
            }),
        );
    }
}
if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) stop(`"${repo}" isn't owner/name.`);
if (repo && spawnSync('gh auth status', { shell: true, stdio: 'ignore' }).status !== 0) {
    stop('Making the GitHub repository needs the GitHub CLI, signed in: gh auth login (or use --no-github).');
}

if (repo) {
    await work(`Making ${repo} on GitHub`, `Made https://github.com/${repo}`, () =>
        exec('gh', ['repo', 'create', repo, '--private', '--source', '.', '--remote', 'origin', '--push'], dir),
    );
}

await work('Installing packages', 'Installed packages', () => exec('npm', ['install', '--no-audit', '--no-fund'], dir));

const choices = [...(preset ? ['--preset', preset] : []), ...(modules !== undefined ? ['--modules', modules] : [])];
await work(
    'Setting up the site: building the CMS takes a few minutes the first time',
    'Set up the site: .env, modules and database',
    () => exec('npm', ['run', 'setup', ...(choices.length ? ['--', ...choices] : [])], dir),
);

p.note(
    [`cd ${name}`, 'cargo run -- user:create-admin', 'npm run dev'].join('\n'),
    'Next: your first admin, then the dev servers',
);
p.outro(
    `Site on http://127.0.0.1:8000, admin on http://localhost:8001/admin. CMS updates: git fetch upstream && git merge upstream/main.`,
);

/** The prompt's answer, or a clean exit when it was cancelled with Ctrl-C. */
function answer(value) {
    if (p.isCancel(value)) {
        p.cancel('Cancelled.');
        process.exit(130);
    }
    return value;
}

/** Runs `task` behind a spinner; on failure, shows the output it hid and stops. */
async function work(doing, done, task) {
    const spin = p.spinner();
    spin.start(doing);
    try {
        await task();
        spin.stop(done);
    } catch (error) {
        spin.error(`${doing}: failed`);
        if (error.output) p.log.message(error.output.trim().split('\n').slice(-40).join('\n'));
        stop(error.message);
    }
}

/** Runs a command, collecting its output for when it fails. */
function exec(command, commandArgs, cwd = process.cwd()) {
    return new Promise((done, failed) => {
        // npm is a .cmd script on Windows, which only starts through a shell, so it gets one command
        // line (its arguments here are fixed words). The rest run directly, so paths stay whole.
        const child =
            process.platform === 'win32' && command === 'npm'
                ? spawn([command, ...commandArgs].join(' '), { cwd, shell: true })
                : spawn(command, commandArgs, { cwd });
        let output = '';
        child.stdout?.on('data', (chunk) => (output += chunk));
        child.stderr?.on('data', (chunk) => (output += chunk));
        child.on('error', (error) => failed(Object.assign(error, { output })));
        child.on('close', (code) =>
            code === 0
                ? done(output)
                : failed(Object.assign(new Error(`${command} ${commandArgs.join(' ')} failed.`), { output })),
        );
    });
}

function stop(message) {
    p.cancel(message);
    process.exit(1);
}
