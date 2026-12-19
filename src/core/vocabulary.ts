import type { Language } from '../i18n';

/** Words stored in notes. They are settings: a user's notes keep their own words whatever the interface language. */
export interface Vocabulary {
  /** Project statuses in the order a project moves through; also the columns of the project board. */
  projectStatuses: string[];
  activeStatus: string;
  doneStatus: string;
  noteTypes: string[];
  /** Heading of a project note under which processed tasks are filed. */
  tasksHeading: string;
  /** Heading of a goal note under which milestones added from the dashboard are written. */
  milestonesHeading: string;
  /** Tag of tasks parked for "someday / maybe". */
  somedayTag: string;
  /** Type of weekly review notes; also the start of their titles. */
  reviewNoteType: string;
  /** Types of monthly and yearly review notes, likewise. */
  monthlyReviewNoteType: string;
  yearlyReviewNoteType: string;
  /** Type of web pages clipped into the inbox with the Web Clipper template. */
  clipNoteType: string;
}

export const DEFAULT_VOCABULARY: Record<Language, Vocabulary> = {
  zh: {
    projectStatuses: ['计划中', '进行中', '暂停', '已完成'],
    activeStatus: '进行中',
    doneStatus: '已完成',
    noteTypes: ['笔记', '想法', '网页剪藏', '会议记录', '读书笔记', '日记', '问答'],
    tasksHeading: '任务',
    milestonesHeading: '里程碑',
    somedayTag: '#某天',
    reviewNoteType: '每周回顾',
    monthlyReviewNoteType: '月度回顾',
    yearlyReviewNoteType: '年度回顾',
    clipNoteType: '网页剪藏',
  },
  en: {
    projectStatuses: ['Planned', 'Doing', 'On Hold', 'Done'],
    activeStatus: 'Doing',
    doneStatus: 'Done',
    noteTypes: ['Note', 'Idea', 'Web Clip', 'Meeting', 'Book Notes', 'Journal', 'Q&A'],
    tasksHeading: 'Tasks',
    milestonesHeading: 'Milestones',
    somedayTag: '#someday',
    reviewNoteType: 'Weekly Review',
    monthlyReviewNoteType: 'Monthly Review',
    yearlyReviewNoteType: 'Annual Review',
    clipNoteType: 'Web Clip',
  },
};

export type StatusRole = 'planned' | 'active' | 'paused' | 'done';

// Wording typed by hand or kept from Ultimate Brain, in both languages.
const ROLE_WORDS: Record<StatusRole, string[]> = {
  planned: ['计划中', '计划', '未开始', 'planned', 'planning', 'not started', 'todo', 'to do'],
  active: ['进行中', '进行', '持续', 'doing', 'active', 'in progress', 'ongoing', 'started'],
  paused: ['暂停', '搁置', 'on hold', 'paused', 'hold', 'waiting'],
  done: ['已完成', '完成', '已达成', 'done', 'completed', 'complete', 'finished', 'achieved'],
};

/** The role a status plays, e.g. to colour it; statuses the user invented count as planned. */
export function statusRole(status: string, vocabulary: Vocabulary): StatusRole {
  if (status === vocabulary.activeStatus) return 'active';
  if (status === vocabulary.doneStatus) return 'done';
  return ROLE_WORDS.paused.includes(status.toLowerCase()) ? 'paused' : 'planned';
}

/** The vocabulary's status for a value found in a note; anything unrecognizable counts as active. */
export function normalizeStatus(value: unknown, vocabulary: Vocabulary): string {
  if (typeof value !== 'string' || !value.trim()) return vocabulary.activeStatus;
  const text = value.trim().toLowerCase();
  const own = vocabulary.projectStatuses.find((status) => status.toLowerCase() === text);
  if (own) return own;
  const role = (Object.keys(ROLE_WORDS) as StatusRole[]).find((name) =>
    ROLE_WORDS[name].includes(text),
  );
  if (role === 'done') return vocabulary.doneStatus;
  if (role && role !== 'active') {
    const match = vocabulary.projectStatuses.find((status) =>
      ROLE_WORDS[role].includes(status.toLowerCase()),
    );
    if (match) return match;
  }
  return vocabulary.activeStatus;
}

/** "#某天" from "某天" or "  #某天 "; empty stays empty. */
export function normalizeTag(value: unknown): string {
  const tag = typeof value === 'string' ? value.trim().replace(/\s+/g, '') : '';
  if (!tag || tag === '#') return '';
  return tag.startsWith('#') ? tag : `#${tag}`;
}

/** A clean list from settings text or an array: one entry per line, no blanks or duplicates. */
export function normalizeList(value: unknown, fallback: string[]): string[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/\r?\n|,/)
      : [];
  const list = [
    ...new Set(
      items
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
  return list.length ? list : [...fallback];
}

export function normalizeVocabulary(raw: unknown, fallback: Vocabulary): Vocabulary {
  const saved =
    raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const projectStatuses = normalizeList(saved.projectStatuses, fallback.projectStatuses);
  const pick = (value: unknown, preferred: string) =>
    typeof value === 'string' && projectStatuses.includes(value.trim())
      ? value.trim()
      : projectStatuses.includes(preferred)
        ? preferred
        : projectStatuses[0];
  const text = (value: unknown, fallbackText: string) =>
    typeof value === 'string' && value.trim() ? value.trim().replace(/^#+\s*/, '') : fallbackText;
  return {
    projectStatuses,
    activeStatus: pick(saved.activeStatus, fallback.activeStatus),
    doneStatus: pick(saved.doneStatus, fallback.doneStatus),
    noteTypes: normalizeList(saved.noteTypes, fallback.noteTypes),
    tasksHeading: text(saved.tasksHeading, fallback.tasksHeading),
    milestonesHeading: text(saved.milestonesHeading, fallback.milestonesHeading),
    somedayTag: normalizeTag(saved.somedayTag) || fallback.somedayTag,
    reviewNoteType: text(saved.reviewNoteType, fallback.reviewNoteType),
    monthlyReviewNoteType: text(saved.monthlyReviewNoteType, fallback.monthlyReviewNoteType),
    yearlyReviewNoteType: text(saved.yearlyReviewNoteType, fallback.yearlyReviewNoteType),
    clipNoteType: text(saved.clipNoteType, fallback.clipNoteType),
  };
}
