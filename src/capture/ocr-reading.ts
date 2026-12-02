import { completeTypedPrefix, createMatcher, normalizeRoman } from '../core/romaji';
import { normalizeReading, validReading } from './helpers';

const MAX_COMPLETED_ROMAN = 160;

export interface ObservedReading {
  japanese: string;
  reading: string;
  roman: string;
  japaneseConfidence: number;
  readingConfidence: number;
  romanConfidence: number;
}
export interface ResolvedReading {
  reading: string;
  observedReading: string;
  roman: string;
  completedPrefix?: string;
  consistent: boolean;
  confidence: number;
  source: 'reading' | 'title' | 'unverified';
}

function matchesRoman(reading: string, roman: string): boolean {
  if (!validReading(reading) || !roman) return false;
  // No fallback roman is supplied: unsupported kana must fail this cross-check,
  // rather than silently accepting the exact spelling we wanted to verify.
  const matcher = createMatcher(reading, '');
  for (const key of roman) if (!matcher.feed(key).accepted) return false;
  return matcher.complete;
}

/**
 * A kana-only title provides independent evidence if tiny furigana is misread.
 * A prefix restored from either reading requires review.
 */
export function resolveOcrReading(observed: ObservedReading): ResolvedReading {
  const reading = normalizeReading(observed.reading);
  const valid = validReading(reading);
  const titleReading = normalizeReading(observed.japanese);
  const titleHasReading = validReading(titleReading);
  const titleConsistent = titleHasReading && matchesRoman(titleReading, observed.roman);
  const titleConfident = Number.isFinite(observed.japaneseConfidence) && Number.isFinite(observed.romanConfidence) &&
    observed.japaneseConfidence >= 85 && observed.romanConfidence >= 88;
  if (valid && matchesRoman(reading, observed.roman)) {
    // A kana-only title can be checked too. Contradictory visible text remains
    // reviewable even when the smaller furigana happened to be recognized well.
    return { reading, observedReading: reading, roman: observed.roman, consistent: !titleHasReading || titleConsistent, confidence: observed.readingConfidence, source: 'reading' };
  }
  if (titleConfident && titleConsistent) {
    return { reading: titleReading, observedReading: reading, roman: observed.roman, consistent: true, confidence: observed.japaneseConfidence, source: 'title' };
  }
  if (!titleConsistent) {
    const fromReading = valid ? completeTypedPrefix(reading, observed.roman) : null;
    const fromTitle = !fromReading && titleHasReading && titleConfident ? completeTypedPrefix(titleReading, observed.roman) : null;
    const roman = fromReading ?? fromTitle;
    if (roman && roman.length <= MAX_COMPLETED_ROMAN) {
      return {
        reading: fromReading ? reading : titleReading,
        observedReading: reading,
        roman,
        completedPrefix: roman.slice(0, roman.length - normalizeRoman(observed.roman).length),
        consistent: false,
        confidence: fromReading ? observed.readingConfidence : observed.japaneseConfidence,
        source: fromReading ? 'reading' : 'title',
      };
    }
  }
  return { reading: valid ? reading : '', observedReading: reading, roman: observed.roman, consistent: false, confidence: observed.readingConfidence, source: 'unverified' };
}
