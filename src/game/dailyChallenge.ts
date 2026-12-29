import { ACADEMY_LESSONS } from './academy';
import type { AcademyLesson } from './types';

export interface DailyChallenge {
  dateKey: string; // YYYY-MM-DD (UTC)
  title: string;
  bonusXp: number;
  timeLimitSeconds: number;
  lesson: AcademyLesson;
}

/**
 * Deterministic daily tactical puzzle derived from the verified Academy library
 * using the UTC calendar date — requires no external API or mutable database state.
 */
export function getDailyChallenge(date = new Date()): DailyChallenge {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const dateKey = `${yyyy}-${mm}-${dd}`;

  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = (hash * 31 + dateKey.charCodeAt(i)) >>> 0;
  }

  const lesson = ACADEMY_LESSONS[hash % ACADEMY_LESSONS.length];
  return {
    dateKey,
    title: `Daily Tactical Puzzle · ${lesson.title}`,
    bonusXp: 80,
    timeLimitSeconds: 90,
    lesson,
  };
}
