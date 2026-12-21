# AGENTS.md

This is the canonical agent guidance for this repository. `CLAUDE.md` intentionally points here to avoid duplicate instructions drifting apart.

## Team Rules

<!-- team-rules:start -->
<!-- Generated from team-rules.md in the clidey workspace, the same in every repository. Don't edit between these markers; rules for this repository alone go after the end marker. -->
These apply in every clidey repository, for people and agents alike.

- **Commits:** ask once before the first commit. Once the user says yes, keep committing that work without asking again; push only when they've asked for it. Commit messages are one short subject line in the style of the repo's log, with no body.
- **No AI attribution, anywhere:** commits, PRs, issues, comments and releases carry no `Co-Authored-By:` for Claude, Codex or any other agent, and no "Generated with" lines.
- **External posts:** before posting anything outside this machine (GitHub issues, PRs, comments and reviews, advisory comments or edits, chat or email), show the user the exact text and wait for a yes.
- **Never, whatever the instruction:** publish packages or releases, push images, deploy to UAT or production, or change anything in production. Build images and run build scripts only locally, to test. Prepare the command and hand it to the user.
- **Cluster and cloud commands:** read-only `kubectl`, `helm` and `gcloud` commands run without asking. In UAT so do `kubectl` changes (`apply`, `patch`, `set`, `edit`, rollbacks, restarting a rollout, scaling, deleting pods, config maps and jobs, `exec`, `cp` and port-forwarding) and writes to a WhoDB organisation on UAT that delete nothing. Against production, only read-only commands, and only after showing the exact command and getting a yes. Anything else that writes, deletes or shows secret values (in UAT: other deletes, in the cluster or in an organisation, and changes to secrets or nodes), and anything that writes to a production WhoDB organisation, to Stripe or to the team's OpenDesign: show the exact command or call and wait for a yes. Stripe's MCP server is for the UAT test account only; never use it against the live account. Local stacks, disposable test organisations and e2e runs on this machine need no approval.
- **Branches and worktrees:** never create a branch or worktree, or switch branches, unless the user asked. If the work seems to need one, ask first; this is a required question.
- **Clean up after yourself:** put scratch files in `$TMPDIR`, not in the repos, and before you finish delete the scratch files, logs and build output you made. Keep verification output the user should look at, and say what you kept.
- **Untracked files:** ask before deleting untracked or gitignored files; they often hold secrets or local state.
- **pnpm only:** never npm, npx, yarn or bun.
- **Stay in the workspace:** use only the clones in the workspace; never read or run checkouts elsewhere, such as old ones in `~/Documents`.
- **The machine:** don't keep it awake or change power settings (`caffeinate`, `pmset`); recommend it to the user instead.
- **Agent replies:** lead with the answer or result. No preamble, no restating the question, no recap unless asked. Keep it short and explain only what isn't obvious; if you need something from the user, ask in one line.
- **Delegation:** Do the work in the current session. Launch subagents only when the user explicitly requests delegation or parallel agent work, or approves your proposal. If delegation or parallel agents would help, briefly explain what each agent would do and ask first. Continue without subagents if the user declines.
- **Clarify first:** before starting, ask about anything where a different answer would change the work: scope, behaviour, which repo or environment, or anything hard to undo. Ask all your questions at once, then wait. Don't ask what the code or docs already answer; for small choices that are easy to change later, pick one and say which in your reply.
- **Answers that raise questions:** if any of the user's answers to your questions is itself a question or a follow-up, answer it and wait. Don't start any of the work, including the parts they already answered, until every answer is settled and they're happy with it.
- **Stateful work:** when designing something with a state machine, lease, retry, queue or concurrent writer, offer to model-check the design first (a TLA+ spec checked with TLC), and do it only if the user says yes. When you change code that a spec under `specs/` covers, say so and offer to update and re-check the spec.
- **Work that grows with data:** when designing or changing something whose work grows with the amount of data (a backup, restore, import, export, migration, job, list or report), offer to check its cost first: what it holds in memory, how many statements it runs and which indexes they use, measured at the size it has to handle. Do it only if the user says yes. Where nothing bounds the size, don't read a whole file, response or table into memory, and don't page with `OFFSET`: stream, or page by key. Where something does bound it, say what in a comment on that line: `// bounded: <what limits the size>`.
- **Security review before "done":** after a commit or push, wait for its background security review to finish before telling the user the work is done or ready to build, release or deploy, and fix or answer what it finds first. For security-sensitive changes, review the diff yourself before committing.
<!-- team-rules:end -->

## Project

**Dory** (`@clidey/dory`) is a static documentation site generator published on npm. Users install it and run its CLI to build MDX sites configured by `dory.json`. It is a Preact app: `react`/`react-dom` are aliased to `preact/compat` (`tsconfig.app.json`, `vite.config.ts`) so React-ecosystem libraries and `@clidey/ux` work.

## Commands

Always use pnpm (never npm or yarn) for installs.

```bash
pnpm install
pnpm run dev            # Vite dev server
pnpm run build          # build:cli + tsc -b + build:docs + build:runtime
pnpm run build:cli      # compile bin/dory.ts -> bin/dist/ (tsconfig.bin.json)
pnpm run build:docs     # vite build + SSR build (vite.config.ssr.ts) + scripts/render-routes.mjs
pnpm run build:runtime  # embedded runtime (vite.config.runtime.ts) -> dist/runtime/
pnpm run build:server   # server bundle (vite.config.server.ts)
pnpm run build:embed    # embed loader + widget (vite.config.embed-loader.ts, vite.config.embed-widget.ts)
pnpm test               # check-trigger-children + vitest run
pnpm run test:runtime-parity   # full build + scripts/verify-runtime-parity.mjs
pnpm run publish        # build + npm publish
node bin/dist/dory.js help     # CLI command list (init, dev, check, build, preview, mcp, ...), after build:cli
```

## Rules and Gotchas

- `src/mdx/processor.ts` is the single source of truth for MDX compilation settings.
- Preact's Vite setup is `src/plugins/preact.ts` (JSX runtime, React aliases, hot reload, `preact/debug` in dev). Don't add `@preact/preset-vite` back: it bundles a prerender plugin Dory doesn't use, whose HTML and CSS-selector parsers every install then downloads.
- New MDX components are exported from `src/mdx/mdx.tsx`; `src/components/mdx-provider.tsx` passes that module to `MDXProvider`.
- Navigation and routes come from `docs/dory.json`; navigation changes go there.
- The CLI build (`bin/dory.ts`) stages the user's files into the package's own `docs/` directory with a verified backup and restore, then runs `build:docs`. A user project with its own top-level `docs/` directory is rejected.
- `src/components/store.ts` is plain exported mutable state, not a store library.
- Styling is Tailwind v4 through `@tailwindcss/vite` (no config file); theme CSS variables in `src/theme.scss` are set from `dory.json` colors. Check light and dark modes for UI changes.
- ux triggers: wrap interactive children in `@clidey/ux` triggers **without** `asChild` (ux >= 1.4.0 infers it for `Button`, `Badge`, and intrinsic `button`/`a`/`span`/`div`). Pass `asChild` only for non-ux elements that forward refs. Never slot a fragment, text, array, or conditional; `scripts/check-trigger-children.mjs` (deny list in `scripts/trigger-children.json`) enforces this in `pnpm test`.
- Supply-chain settings live in `pnpm-workspace.yaml` and `.npmrc`; `scripts/check-supply-chain.mjs` (Stop hook and CI) fails if one is relaxed.
- Commits use conventional prefixes: `feat(scope):`, `fix(scope):`, `chore(scope):`.

## Review Before Pushing

Before every push, show the user the code changes and, for documentation work,
a local preview. Wait for explicit approval after that review before running
`git push` or publishing/deploying documentation. Do not treat an earlier push
approval as approval for later changes.
