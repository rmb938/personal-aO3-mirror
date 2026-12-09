import { describe, expect, it } from 'vitest';

import {
	getQueryCollectionWorksUrl,
	getQueryCreatorsUrl,
	getQueryCreatorWorksUrl,
	getQueryTagsUrl,
	getQueryTagWorksUrl,
	getQueryWorksUrl
} from './api.gen.ts';
import { queryParams } from './params.ts';

describe('queryParams', () => {
	it('writes page and per_page', () => {
		expect(queryParams({ page: 3, per_page: 20 })).toBe('page=3&per_page=20');
	});

	it('leaves out what is unset', () => {
		expect(queryParams({ per_page: 20 })).toBe('per_page=20');
		expect(queryParams({})).toBe('');
		expect(queryParams()).toBe('');
	});
});

// The generated QUERY URL builders use queryParams (orval.config.ts): without it, orval 8.52.0
// sent no page, so every QUERY list was stuck on page 1.
describe('QUERY operation URLs', () => {
	const paging = { page: 2, per_page: 20 };

	it.each([
		['queryWorks', getQueryWorksUrl(paging), '/api/v1/works?page=2&per_page=20'],
		['queryTags', getQueryTagsUrl(paging), '/api/v1/tags?page=2&per_page=20'],
		['queryTagWorks', getQueryTagWorksUrl(7, paging), '/api/v1/tags/7/works?page=2&per_page=20'],
		['queryCreators', getQueryCreatorsUrl(paging), '/api/v1/creators?page=2&per_page=20'],
		['queryCreatorWorks', getQueryCreatorWorksUrl(7, paging), '/api/v1/creators/7/works?page=2&per_page=20'],
		['queryCollectionWorks', getQueryCollectionWorksUrl(7, paging), '/api/v1/collections/7/works?page=2&per_page=20']
	])('%s keeps the paging', (_name, got, want) => {
		expect(got).toBe(want);
	});
});
