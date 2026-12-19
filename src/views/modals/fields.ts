import { Setting } from 'obsidian';
import type { FieldOption, FieldValues, ItemField } from '../../core/itemTypes';
import type { LinkKind } from '../../core/model';
import { t } from '../../i18n';

export type LinkOptions = (kind: LinkKind) => FieldOption[];

type FieldRenderer = (
  setting: Setting,
  field: ItemField,
  value: string | undefined,
  onChange: (value: string) => void,
  links: LinkOptions,
) => void;

const asOption = (option: string | FieldOption): FieldOption =>
  typeof option === 'string' ? { value: option, label: option } : option;

/** The choices of a dropdown, keeping a value a note already has even when it is not one of them. */
function withValue(
  options: FieldOption[],
  value: string | undefined,
  label: string,
): FieldOption[] {
  return value && !options.some((option) => option.value === value)
    ? [...options, { value, label }]
    : options;
}

/** How each kind of field is edited. Add an entry to support a new input; the forms need no change. */
const FIELD_RENDERERS: Record<ItemField['input'], FieldRenderer> = {
  text: (setting, _field, value, onChange) => {
    setting.addText((text) => text.setValue(value ?? '').onChange(onChange));
  },
  date: (setting, _field, value, onChange) => {
    setting.addText((text) => {
      text.inputEl.type = 'date';
      text.setValue(value ?? '').onChange(onChange);
    });
  },
  select: (setting, field, value, onChange) => {
    setting.addDropdown((dropdown) => {
      for (const option of withValue((field.options ?? []).map(asOption), value, value ?? ''))
        dropdown.addOption(option.value, option.label);
      dropdown.setValue(value ?? '').onChange(onChange);
    });
  },
  link: (setting, field, value, onChange, links) => {
    setting.addDropdown((dropdown) => {
      dropdown.addOption('', field.emptyLabel ?? t('field.noLink'));
      // E.g. a link to an archived project, which is not offered for new links.
      const name = value?.slice(value.lastIndexOf('/') + 1).replace(/\.md$/i, '') ?? '';
      for (const option of withValue(links(field.linkKind ?? 'project'), value, name))
        dropdown.addOption(option.value, option.label);
      dropdown.setValue(value ?? '').onChange(onChange);
    });
  },
  toggle: (setting, _field, value, onChange) => {
    setting.addToggle((toggle) =>
      toggle.setValue(value === 'true').onChange((on) => onChange(on ? 'true' : '')),
    );
  },
};

/** Render fields as Obsidian setting rows and return a reader of their current values. */
export function renderFields(
  container: HTMLElement,
  fields: ItemField[],
  links: LinkOptions,
): () => FieldValues {
  const values: FieldValues = {};
  for (const field of fields) {
    const firstOption =
      field.input === 'select' && field.options?.length
        ? asOption(field.options[0]).value
        : undefined;
    values[field.key] = field.initial ?? firstOption;
    const setting = new Setting(container).setName(field.label);
    FIELD_RENDERERS[field.input](
      setting,
      field,
      values[field.key],
      (value) => {
        values[field.key] = value || undefined;
      },
      links,
    );
  }
  return () => ({ ...values });
}
