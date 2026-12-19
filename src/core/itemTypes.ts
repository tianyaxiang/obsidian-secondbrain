import { t, type MessageKey } from '../i18n';
import type { FrontmatterValue } from './frontmatter';
import { kindLabel, type ItemKind, type LinkKind } from './model';
import type { Vocabulary } from './vocabulary';

export type FieldValues = Record<string, string | undefined>;

export interface FieldOption {
  value: string;
  label: string;
}

export interface ItemField {
  key: string;
  label: string;
  input: 'text' | 'date' | 'select' | 'link' | 'toggle';
  options?: readonly (string | FieldOption)[];
  /** For link fields: which items the user picks from, and the label of choosing none. */
  linkKind?: LinkKind;
  emptyLabel?: string;
  /** Initial value; toggles use 'true' for on. */
  initial?: string;
}

/**
 * A kind of item the user can create. To support a new kind, add a definition:
 * the creation form, the inbox processing and the creator read these definitions and need no change.
 */
export interface ItemType {
  kind: ItemKind;
  label: string;
  fields: ItemField[];
  /** Properties for the field values; link fields already hold [[wiki links]]. */
  properties(values: FieldValues): Record<string, FrontmatterValue>;
  /** Initial note body below the properties. */
  body(created: string): string;
}

const asList = (value?: string) => (value ? [value] : undefined);
const link = (key: LinkKind, label: string): ItemField => ({
  key,
  label,
  input: 'link',
  linkKind: key,
});

/** How often to keep in touch with a person, in days; none means no reminder. */
const CONTACT_INTERVALS: [number, MessageKey][] = [
  [0, 'contactEvery.never'],
  [7, 'contactEvery.week'],
  [14, 'contactEvery.twoWeeks'],
  [30, 'contactEvery.month'],
  [90, 'contactEvery.quarter'],
  [180, 'contactEvery.halfYear'],
  [365, 'contactEvery.year'],
];

export function createItemTypes(vocabulary: Vocabulary): Record<ItemKind, ItemType> {
  const status: ItemField = {
    key: 'status',
    label: t('field.status'),
    input: 'select',
    options: vocabulary.projectStatuses,
    initial: vocabulary.activeStatus,
  };
  const deadline: ItemField = { key: 'deadline', label: t('field.deadline'), input: 'date' };
  return {
    project: {
      kind: 'project',
      label: kindLabel('project'),
      fields: [status, deadline, link('area', t('field.area')), link('goal', t('field.goal'))],
      properties: (values) => ({
        status: values.status,
        deadline: values.deadline,
        area: asList(values.area),
        goal: asList(values.goal),
      }),
      body: (created) =>
        t('body.project', { date: created, tasksHeading: vocabulary.tasksHeading }),
    },
    goal: {
      kind: 'goal',
      label: kindLabel('goal'),
      fields: [status, deadline, link('area', t('field.area'))],
      properties: (values) => ({
        status: values.status,
        deadline: values.deadline,
        area: asList(values.area),
      }),
      body: (created) =>
        t('body.goal', { date: created, milestonesHeading: vocabulary.milestonesHeading }),
    },
    area: {
      kind: 'area',
      label: kindLabel('area'),
      fields: [],
      properties: () => ({}),
      body: () => t('body.topic', { hint: t('topic.areaHint') }),
    },
    resource: {
      kind: 'resource',
      label: kindLabel('resource'),
      fields: [],
      properties: () => ({}),
      body: () => t('body.topic', { hint: t('topic.resourceHint') }),
    },
    person: {
      kind: 'person',
      label: kindLabel('person'),
      fields: [
        { key: 'organization', label: t('field.organization'), input: 'text' },
        { key: 'role', label: t('field.role'), input: 'text' },
        { key: 'email', label: t('field.email'), input: 'text' },
        { key: 'birthday', label: t('field.birthday'), input: 'date' },
        {
          key: 'contact_every',
          label: t('field.contactEvery'),
          input: 'select',
          // "0" rather than empty: processing several notes at once uses empty for "keep as is".
          options: CONTACT_INTERVALS.map(([days, label]) => ({
            value: String(days),
            label: t(label),
          })),
          initial: '0',
        },
      ],
      properties: (values) => ({
        organization: values.organization,
        role: values.role,
        email: values.email,
        birthday: values.birthday,
        // A number of days, so Bases and other plugins can compute with it.
        contact_every: Number(values.contact_every) > 0 ? Number(values.contact_every) : undefined,
      }),
      body: () => t('body.person'),
    },
    note: {
      kind: 'note',
      label: kindLabel('note'),
      fields: [
        {
          key: 'type',
          label: t('field.type'),
          input: 'select',
          options: vocabulary.noteTypes,
          initial: vocabulary.noteTypes[0],
        },
        link('project', t('field.project')),
        link('area', t('field.linkedArea')),
        link('resource', t('field.resource')),
        link('person', t('field.person')),
        { key: 'source', label: t('field.source'), input: 'text' },
      ],
      properties: (values) => ({
        type: values.type,
        project: asList(values.project),
        area: asList(values.area),
        resource: asList(values.resource),
        person: asList(values.person),
        source: values.source,
      }),
      body: () => '\n',
    },
  };
}
