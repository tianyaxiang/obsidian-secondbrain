import { daysBetween, monthDayLabel, relativeLabel } from '../../core/dates';
import { contactDue, nextBirthday, type Birthday, type ContactDue } from '../../core/people';
import { t } from '../../i18n';
import type { PersonSummary } from '../../services/paraCatalog';
import { chip } from './ui';

/** "🎂 3 天后 · 36 岁": when the birthday is, and the age then if the year is known. */
export function birthdayLabel(birthday: Birthday, today: string): string {
  // A birthday further off is a day of the year, also when it falls in the next one.
  const when =
    birthday.days < 7 ? relativeLabel(birthday.date, today) : monthDayLabel(birthday.date);
  return birthday.age === undefined
    ? t('person.birthday', { when })
    : t('person.birthdayAge', { when, age: birthday.age });
}

/** "⏰ 已 45 天未联系" when a contact is due, otherwise when it will be. */
export function contactLabel(contact: ContactDue, today: string): string {
  if (contact.days > 0) return t('person.contactOn', { when: relativeLabel(contact.due, today) });
  return contact.last
    ? t('person.contactDue', { count: daysBetween(contact.last, today) })
    : t('person.contactNever');
}

/** A person's next birthday and when to get in touch, as chips; those coming up soon stand out. */
export function renderPersonDates(
  meta: HTMLElement,
  person: PersonSummary,
  today: string,
  soon: number,
): void {
  const birthday = nextBirthday(person.birthday, today);
  if (birthday)
    chip(meta, birthdayLabel(birthday, today), birthday.days <= soon ? 'accent' : 'default');
  const contact = contactDue(person.contactEvery, person.lastContact, today);
  if (contact) chip(meta, contactLabel(contact, today), contact.days <= 0 ? 'warning' : 'default');
}
