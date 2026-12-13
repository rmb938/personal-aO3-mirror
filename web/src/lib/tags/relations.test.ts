import { describe, expect, it } from 'vitest';

import type { Tag, TagGroup, TagRef, TagType } from '#lib/api/api.gen.ts';

import { tagKind, tagRelations } from './relations.ts';

function ref(id: number, type: TagType): TagRef {
	return { id, name: `Fixture Tag ${String(id)}`, type };
}

function group(type: TagType, ids: number[], total = ids.length): TagGroup {
	return { type, total, tags: ids.map((id) => ref(id, type)) };
}

const bare: Tag = {
	id: 1,
	name: 'Fixture Fandom',
	type: 'Fandom',
	canonical: true,
	merger: null,
	parents: [],
	children: [],
	meta_tags: [],
	sub_tags: [],
	synonyms: [],
	works_count: 4,
	info_fetched_at: '2025-01-01T00:00:00Z',
	mirror_source_url: 'https://archiveofourown.org/tags/Fixture%20Fandom/works'
};

describe('tagRelations', () => {
	it('lists only the relations with tags, in AO3 order', () => {
		const tag: Tag = {
			...bare,
			children: [group('Character', [5])],
			sub_tags: [group('Fandom', [4])],
			meta_tags: [group('Fandom', [3])],
			synonyms: [group('Fandom', [2])],
			parents: [group('Media', [6])]
		};
		expect(tagRelations(tag).map((r) => r.heading)).toEqual([
			'Parent tags (more general)',
			'Tags with the same meaning',
			'Metatags',
			'Subtags',
			'Child tags (more specific)'
		]);
		expect(tagRelations(bare)).toEqual([]);
	});

	it("labels a group only when the relation mixes types or isn't the tag's type", () => {
		const tag: Tag = {
			...bare,
			synonyms: [group('Fandom', [2, 3])],
			parents: [group('Media', [6])],
			children: [group('Relationship', [7]), group('Character', [8, 9]), group('Freeform', [10])]
		};
		const [parents, synonyms, children] = tagRelations(tag);
		expect(parents?.groups.map((g) => g.label)).toEqual(['Media']);
		expect(synonyms?.groups.map((g) => g.label)).toEqual([undefined]);
		expect(children?.groups.map((g) => g.label)).toEqual(['Relationship', 'Characters', 'Additional Tag']);
	});

	it('counts the tags past the first ones the API sent', () => {
		const tag: Tag = { ...bare, children: [group('Character', [5, 6], 150)] };
		expect(tagRelations(tag)[0]?.groups[0]?.more).toBe(148);
		expect(tagRelations({ ...bare, children: [group('Character', [5])] })[0]?.groups[0]?.more).toBe(0);
	});
});

describe('tagKind', () => {
	it('names the category and whether the tag is canonical', () => {
		expect(tagKind(bare)).toBe("This tag belongs to the Fandom Category. It's a canonical tag.");
		expect(tagKind({ ...bare, type: 'Freeform', canonical: false })).toBe(
			"This tag belongs to the Additional Tags Category. It's not a canonical tag."
		);
	});

	it('says nothing of canonical for a synonym or an unread tag', () => {
		expect(tagKind({ ...bare, canonical: false, merger: ref(9, 'Fandom') })).toBe(
			'This tag belongs to the Fandom Category.'
		);
		expect(tagKind({ ...bare, type: 'Character', canonical: null })).toBe(
			'This tag belongs to the Character Category.'
		);
		expect(tagKind({ ...bare, type: 'Unknown', canonical: null })).toBe("This tag's category isn't known yet.");
	});
});
