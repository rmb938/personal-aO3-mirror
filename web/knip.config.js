// Unused files, exports and dependencies (`npm run knip`, part of `make ui-check`): the web UI's
// golangci-lint `unused` and `make deadcode`, as a hard check. Knip's plugins find the entry
// points (SvelteKit routes, Vite, Vitest, Playwright, ESLint, Stylelint, Prettier configs).
/** @type {import('knip').KnipConfig} */
export default {
	// SvelteKit 3 reads the param matchers from src/params.ts; Knip's plugin doesn't know it yet.
	entry: ['src/params.ts'],
	// svelte-check --tsgo runs its tsgo binary; nothing imports it.
	ignoreDependencies: ['@typescript/native'],
	// Generated (`make generate`): the client has every operation, used or not.
	ignoreIssues: {
		'src/lib/**/*.gen.ts': ['exports', 'types']
	}
};
