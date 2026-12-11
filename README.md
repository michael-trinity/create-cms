# create-cms

Starts a new site from [Crustalis](https://github.com/michael-trinity/crustalis), the CMS:

```sh
npx github:michael-trinity/create-cms my-site
```

It works like `npm create nuxt`, built on the same prompts ([@clack/prompts](https://github.com/bombshell-dev/clack)). It asks for anything you leave out: the folder, a preset, the modules (the preset's are ticked; space ticks or unticks, Enter confirms) and the GitHub repository. Then:

1. clones the CMS into `my-site`, keeping it as the `upstream` remote (fetch only);
2. makes the site's own private GitHub repository and pushes to it;
3. runs `npm install` and the CMS's `npm run setup`, which makes `.env`, installs the preset's modules and runs the migrations.

| Option | |
| --- | --- |
| `--preset <name>` | `minimal`, `blog`, `site` or `everything` |
| `--modules <a,b>` | Exactly these modules (and what they require), instead of choosing |
| `--repo <owner/name>` | The site's GitHub repository |
| `--no-github` | Don't make a GitHub repository |
| `--ref <branch or tag>` | The CMS version to start from, such as `v1.0.0` (default: `main`) |

You need git, Node 22.18+, Rust and, for the GitHub repository, the [GitHub CLI](https://cli.github.com/) signed in. The CMS repository is private, so your git must be able to read it (`gh auth setup-git`).

To take in CMS updates later: `git fetch upstream && git merge upstream/main`, then `npm run ci`.

Copyright © 2026 Trinity G.K. All rights reserved.
