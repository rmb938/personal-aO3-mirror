// The web UI's CSS linter, for app.css and the components' <style> blocks (postcss-html reads
// those out of .svelte files). Layout is Prettier's; stylelint-config-standard has no layout rules.
/** @type {import('stylelint').Config} */
export default {
	extends: ['stylelint-config-standard', 'stylelint-config-html/svelte'],
	reportNeedlessDisables: true,
	reportInvalidScopeDisables: true,
	reportDescriptionlessDisables: true,
	rules: {
		// Svelte's escape from component scoping.
		'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global'] }],
		// Font family names in custom properties (--font-reading: Georgia, …) keep their case;
		// stylelint can't tell them from keywords there.
		'value-keyword-case': ['lower', { ignoreProperties: ['/^--font-/'] }]
	}
};
