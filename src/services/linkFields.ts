import type { FieldValues, ItemType } from '../core/itemTypes';
import type { NoteStore } from './noteStore';

/** Link fields hold the path of the chosen item; properties need [[wiki links]] written from the note's location. */
export function withWikiLinks(
  type: ItemType,
  values: FieldValues,
  store: NoteStore,
  sourcePath: string,
): FieldValues {
  const result: FieldValues = { ...values };
  for (const field of type.fields) {
    const path = values[field.key];
    if (field.input !== 'link' || !path) continue;
    const file = store.file(path);
    result[field.key] = file ? store.wikiLink(file, sourcePath) : undefined;
  }
  return result;
}
