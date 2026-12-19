import { addDays, dateFrom, dateParts, startOfWeek } from './dates';

const CHINESE_WEEKDAYS = '一二三四五六日天';
const ENGLISH_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * A date mentioned in a captured task. The text stays intact; only an explicit date or an
 * unambiguous phrase is recognized. Links and inline code are ignored.
 * "下周五" and "next Friday" mean Friday of the following calendar week.
 */
export function naturalDate(text: string, today: string): string | null {
  const body = text
    .replace(/`[^`]*`|\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)|https?:\/\/\S+/gi, ' ')
    .toLowerCase();
  const { year } = dateParts(today);
  const explicit = /(?:^|\s)(\d{4})-(\d{2})-(\d{2})(?=$|\s)/.exec(body);
  if (explicit) return dateFrom(Number(explicit[1]), Number(explicit[2]), Number(explicit[3]));

  const calendar = /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]/.exec(body);
  if (calendar) {
    const date = dateFrom(
      calendar[1] ? Number(calendar[1]) : year,
      Number(calendar[2]),
      Number(calendar[3]),
    );
    if (!date || calendar[1] || date >= today) return date;
    return dateFrom(year + 1, Number(calendar[2]), Number(calendar[3]));
  }

  const chineseWeek = /(下下|下|本|这)?(?:周|星期)([一二三四五六日天])/.exec(body);
  if (chineseWeek && !/每\s*$/.test(body.slice(0, chineseWeek.index))) {
    const day = Math.min(CHINESE_WEEKDAYS.indexOf(chineseWeek[2]), 6);
    const weeks = chineseWeek[1] === '下下' ? 2 : chineseWeek[1] === '下' ? 1 : 0;
    const date = addDays(startOfWeek(today), weeks * 7 + day);
    return !chineseWeek[1] && date < today ? addDays(date, 7) : date;
  }

  const englishWeek =
    /\b(next|this)?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.exec(body);
  if (englishWeek && !/every\s*$/.test(body.slice(0, englishWeek.index))) {
    const day = ENGLISH_WEEKDAYS.indexOf(englishWeek[2].slice(0, 3));
    const date = addDays(startOfWeek(today), (englishWeek[1] === 'next' ? 7 : 0) + day);
    return !englishWeek[1] && date < today ? addDays(date, 7) : date;
  }

  const phrases: [RegExp, () => string][] = [
    [/后天|\bday after tomorrow\b/, () => addDays(today, 2)],
    [/明天|\btomorrow\b/, () => addDays(today, 1)],
    [/今天|\btoday\b/, () => today],
    [/下下周/, () => addDays(startOfWeek(today), 14)],
    [/下周|\bnext week\b/, () => addDays(startOfWeek(today), 7)],
  ];
  return phrases.find(([pattern]) => pattern.test(body))?.[1]() ?? null;
}
