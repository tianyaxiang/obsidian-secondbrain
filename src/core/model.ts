import { t, type MessageKey } from '../i18n';

/**
 * The Second Brain model, after Thomas Frank's Ultimate Brain for Notion and the PARA method:
 * every item is a note in its kind's folder, and notes link to each other through properties.
 */

export type ItemKind = 'project' | 'goal' | 'area' | 'resource' | 'person' | 'note';
/** Every folder the brain keeps: the item kinds plus the inbox. */
export type BrainArea = ItemKind | 'inbox';

export const ITEM_KINDS: ItemKind[] = ['project', 'goal', 'area', 'resource', 'person', 'note'];
export const BRAIN_AREAS: BrainArea[] = ['inbox', ...ITEM_KINDS];

/** Kinds other notes link to through properties of the same name. */
export type LinkKind = Exclude<ItemKind, 'note'>;
export const RELATION_PROPERTIES: Record<LinkKind, string> = {
  project: 'project',
  goal: 'goal',
  area: 'area',
  resource: 'resource',
  person: 'person',
};

export function kindLabel(kind: BrainArea): string {
  return t(`kind.${kind}` as MessageKey);
}

/** Plural label for headings, e.g. "Projects". */
export function kindsLabel(kind: BrainArea): string {
  return t(`kinds.${kind}` as MessageKey);
}
