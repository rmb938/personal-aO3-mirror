// How a tag's page reads (docs/part4-ui.md stage 13c): what kind of tag it is and its related
// tags, in the order and with the headings of AO3's tag page (tags/show). Pure functions, so the
// wording is unit-tested.

import type { Tag, TagRef } from '#lib/api/api.gen.ts';
import { tagTypeLabel } from '#lib/work/meta.ts';

/** Related tags of one type, ready to show. */
interface RelatedGroup {
	/** The type's label, when the relation mixes types or its type isn't the tag's own. */
	label: string | undefined;
	tags: TagRef[];
	/** How many more there are than the API sent (it sends the first 100 of each type). */
	more: number;
}

/** One relation with tags in it ("Metatags"), its groups in AO3's tag type order. */
export interface Relation {
	heading: string;
	groups: RelatedGroup[];
}

/** The relations in the order AO3's tag page lists them, with its headings. */
const relations: readonly { key: 'parents' | 'synonyms' | 'meta_tags' | 'sub_tags' | 'children'; heading: string }[] = [
	{ key: 'parents', heading: 'Parent tags (more general)' },
	{ key: 'synonyms', heading: 'Tags with the same meaning' },
	{ key: 'meta_tags', heading: 'Metatags' },
	{ key: 'sub_tags', heading: 'Subtags' },
	{ key: 'children', heading: 'Child tags (more specific)' }
];

/**
 * The tag's relations that have tags, in AO3's order. A group is labelled with its type unless
 * it is the relation's only group and of the tag's own type (synonyms, meta and sub tags always
 * are), where the label would only repeat the tag's category.
 */
export function tagRelations(tag: Tag): Relation[] {
	return relations.flatMap(({ key, heading }) => {
		const groups = tag[key];
		if (groups.length === 0) {
			return [];
		}
		const labelled = groups.length > 1 || groups.some((g) => g.type !== tag.type);
		return [
			{
				heading,
				groups: groups.map((g) => ({
					label: labelled ? tagTypeLabel(g.type, g.total) : undefined,
					tags: g.tags,
					more: Math.max(0, g.total - g.tags.length)
				}))
			}
		];
	});
}

/**
 * What kind of tag it is, as the top of AO3's tag page says: its category, then whether it is
 * canonical. Nothing about canonical for a synonym (the page says what it is a synonym of) or a
 * tag whose AO3 page wasn't read.
 */
export function tagKind(tag: Pick<Tag, 'type' | 'canonical' | 'merger'>): string {
	const category =
		tag.type === 'Unknown'
			? "This tag's category isn't known yet."
			: `This tag belongs to the ${tagTypeLabel(tag.type, tag.type === 'Freeform' ? 2 : 1)} Category.`;
	if (tag.canonical === true) {
		return `${category} It's a canonical tag.`;
	}
	if (tag.canonical === false && tag.merger === null) {
		return `${category} It's not a canonical tag.`;
	}
	return category;
}
