// The web UI's formatter, as gofmt is the Go code's: `make fmt` writes, `make ui-check` fails on
// any file it would change. The options match how the code was written before Prettier came in.
/** @type {import('prettier').Config} */
export default {
	useTabs: true,
	singleQuote: true,
	trailingComma: 'none',
	printWidth: 120,
	plugins: ['prettier-plugin-svelte']
};
