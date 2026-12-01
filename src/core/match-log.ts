import type { Phrase, Source } from './types';
import { phraseKana, phraseLabel } from './phrase-dedupe';
import { normalizeRoman } from './romaji';

/** Bump whenever the duplicate rules in phrase-dedupe.ts change, so logs from
 * different rule sets can be compared after export. */
export const MATCH_LOGIC_VERSION = 1;
export const MAX_MATCH_LOGS = 5000;
export const MATCH_LOG_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_NEAR_MISSES = 5;
const MAX_TEXT_DISTANCE = 3;

export type MatchOutcome = 'new' | 'merged' | 'same-id';
/**
 * Why the incoming phrase was, or was not, treated as an existing keyword.
 * - same-id: the ID (or an ID already merged into a keyword) was saved again.
 * - text+reading: same normalized spelling and kana reading.
 * - roman-bridge: same spelling; one side has no reading and the roman agrees.
 * - no-same-text: no saved keyword has the same normalized spelling.
 * - reading-differs: same spelling exists, but with another reading.
 * - roman-differs: same spelling exists, but no known reading is shared with
 *   it, one side's reading is unknown, and no roman agrees.
 * - ambiguous-bridge: one side's reading is unknown and the roman agrees, but
 *   several readings of this spelling exist, so it cannot be attached.
 * - no-reading-key: neither a reading nor roman is available.
 */
export type MatchRule = 'same-id' | 'text+reading' | 'roman-bridge' | 'no-same-text' | 'reading-differs' | 'roman-differs' | 'ambiguous-bridge' | 'no-reading-key';
/** Saved keywords that were close to, but not, the chosen match. */
export type NearMissRelation =
  | 'same-text-diff-reading'    // 同じ表記・違う読み（同形異音語、またはふりがなの誤認識）
  | 'same-text-unknown-reading' // 同じ表記で、片方の読みが不明
  | 'same-reading-diff-text'    // 同じ読み・違う表記（同音異義語、または漢字の誤認識）
  | 'same-roman-diff-text'      // 同じローマ字・違う表記
  | 'text-edit-1';              // 表記が1文字だけ違う（OCRの誤認識の可能性）
const RELATION_ORDER: readonly NearMissRelation[] = ['same-text-diff-reading', 'same-text-unknown-reading', 'same-reading-diff-text', 'same-roman-diff-text', 'text-edit-1'];

export interface NearMiss {
  phraseId: string; text: string; reading: string; roman: string; verified: boolean;
  relation: NearMissRelation;
  /** Edit distance between the normalized spellings, when it is at most 3. */
  textDistance?: number;
}
export interface MatchLog {
  id: string; at: number; logicVersion: number; kind: 'match'; stage: 'save';
  input: { phraseId: string; text: string; reading: string; roman: string; source: Source; confidence: number; verified: boolean; tags?: string[] };
  /** The keys the duplicate rules actually compared. */
  normalized: { label: string; kana: string; roman: string };
  outcome: MatchOutcome; rule: MatchRule;
  /** The saved keyword this phrase now belongs to. */
  targetPhraseId: string;
  /** Number of saved keywords the phrase was compared with. */
  existingCount: number;
  nearMisses: NearMiss[];
}
export interface MatchLogExport {
  format: 'uchikomi-match-logs'; version: 1; exportedAt: number; logicVersion: number; logs: MatchLog[];
}

const ownsId = (row: Phrase, id: string) => row.id === id || !!row.seenSources?.some(source => source.id === id);

/** Bounded Levenshtein distance; returns max + 1 when the strings differ more. */
export function editDistance(a: string, b: string, max = MAX_TEXT_DISTANCE): number {
  const x = [...a], y = [...b];
  if (Math.abs(x.length - y.length) > max) return max + 1;
  let previous = Array.from({ length: y.length + 1 }, (_, index) => index);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= y.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      best = Math.min(best, current[j]);
    }
    if (best > max) return max + 1;
    previous = current;
  }
  return Math.min(previous[y.length], max + 1);
}

/**
 * Explain a savePhrase decision. `existing` are the saved keywords before the
 * save; `canonicalId` is the ID savePhrase actually returned, so the outcome is
 * always the real one and only the explanation is derived here.
 */
export function explainPhraseMatch(existing: readonly Phrase[], incoming: Phrase, canonicalId: string): Pick<MatchLog, 'normalized' | 'outcome' | 'rule' | 'targetPhraseId' | 'existingCount' | 'nearMisses'> {
  const label = phraseLabel(incoming.text), kana = phraseKana(incoming.reading), roman = normalizeRoman(incoming.roman);
  const normalized = { label, kana, roman };
  // The pre-save row for this ID is the input itself; the target is always the
  // row savePhrase actually returned, which may be another (older) keyword
  // when an edited spelling is consolidated again.
  const sameId = existing.find(row => ownsId(row, incoming.id));
  const target = existing.find(row => row.id === canonicalId) ?? existing.find(row => ownsId(row, canonicalId));
  let outcome: MatchOutcome, rule: MatchRule;
  if (sameId && sameId === target) { outcome = 'same-id'; rule = 'same-id'; }
  else if (canonicalId !== incoming.id) {
    outcome = 'merged';
    rule = kana && target && phraseKana(target.reading) === kana ? 'text+reading' : 'roman-bridge';
  } else {
    outcome = 'new';
    const sameText = existing.filter(row => row !== sameId && phraseLabel(row.text) === label);
    if (!kana && !roman) rule = 'no-reading-key';
    else if (!sameText.length) rule = 'no-same-text';
    else if (kana && sameText.some(row => phraseKana(row.reading))) rule = 'reading-differs';
    else rule = sameText.some(row => normalizeRoman(row.roman) === roman) ? 'ambiguous-bridge' : 'roman-differs';
  }
  const nearMisses: (NearMiss & { lastSeenAt: number })[] = [];
  for (const row of existing) {
    if (row === target || row === sameId) continue;
    const rowLabel = phraseLabel(row.text), rowKana = phraseKana(row.reading), rowRoman = normalizeRoman(row.roman);
    const distance = editDistance(label, rowLabel);
    let relation: NearMissRelation | undefined;
    if (rowLabel === label) relation = kana && rowKana ? (kana !== rowKana ? 'same-text-diff-reading' : undefined) : 'same-text-unknown-reading';
    else if (kana && kana === rowKana) relation = 'same-reading-diff-text';
    else if (roman && roman === rowRoman) relation = 'same-roman-diff-text';
    else if (distance === 1 && Math.min([...label].length, [...rowLabel].length) >= 2) relation = 'text-edit-1';
    if (!relation) continue;
    nearMisses.push({
      phraseId: row.id, text: row.text, reading: row.reading, roman: row.roman, verified: row.verified, relation,
      ...(distance <= MAX_TEXT_DISTANCE && { textDistance: distance }), lastSeenAt: row.lastSeenAt,
    });
  }
  nearMisses.sort((a, b) => RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation) ||
    (a.textDistance ?? MAX_TEXT_DISTANCE + 1) - (b.textDistance ?? MAX_TEXT_DISTANCE + 1) || b.lastSeenAt - a.lastSeenAt || a.phraseId.localeCompare(b.phraseId));
  return {
    normalized, outcome, rule, targetPhraseId: canonicalId, existingCount: existing.length,
    nearMisses: nearMisses.slice(0, MAX_NEAR_MISSES).map(({ lastSeenAt: _, ...miss }) => miss),
  };
}

let sequence = 0;
/** The 'at' index orders equal times by primary key, so the ID keeps the save
 * order within one millisecond instead of sorting by a random UUID. */
function matchLogId(at: number): string {
  sequence = (sequence + 1) % 1_000_000;
  return `${String(Math.max(0, Math.trunc(at))).padStart(15, '0')}-${String(sequence).padStart(6, '0')}-${crypto.randomUUID()}`;
}

export function buildMatchLog(existing: readonly Phrase[], incoming: Phrase, canonicalId: string, at = Date.now()): MatchLog {
  return {
    id: matchLogId(at), at, logicVersion: MATCH_LOGIC_VERSION, kind: 'match', stage: 'save',
    input: {
      phraseId: incoming.id, text: incoming.text, reading: incoming.reading, roman: incoming.roman, source: incoming.source,
      confidence: incoming.confidence, verified: incoming.verified, ...(incoming.tags && { tags: [...incoming.tags] }),
    },
    ...explainPhraseMatch(existing, incoming, canonicalId),
  };
}
