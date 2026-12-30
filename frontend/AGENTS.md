<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## This repo - gotchas

- **React Compiler**: a `useCallback`/`useMemo` whose inferred deps differ from the declared ones fails lint/build (`react-hooks/preserve-manual-memoization`), typically handlers that only call setState. Make trivial handlers plain functions. For setState in effects see `docs/lessons/react-ts-patterns.md` §3.
- **Timestamps are KST.** Display via `lib/datetime.formatKst`/`formatKstShort`, never raw `toLocaleString()`/`getHours()` (browser tz).
- **The server is plain HTTP (insecure context)**: ids come from `genId()` (`@/lib/id`), copying from `copyText()` (`@/lib/clipboard`); `crypto.randomUUID`/`crypto.subtle`/`navigator.clipboard` are undefined there.
- In zsh, quote `--include` globs: `grep -rn foo src --include="*.tsx"`.
