import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOcrReading, type ObservedReading } from '../src/capture/ocr-reading';

const captured: ObservedReading = {
  japanese: 'タイムパラドックス', reading: 'たいむばらどっくす', roman: 'taimuparadokkusu',
  japaneseConfidence: 95, readingConfidence: 95, romanConfidence: 92,
};

test('tiny furigana disagreement can use independently observed kana title and matching full roman', () => {
  const result = resolveOcrReading(captured);
  assert.equal(result.reading, 'たいむぱらどっくす');
  assert.equal(result.observedReading, 'たいむばらどっくす');
  assert.equal(result.source, 'title');
  assert.equal(result.consistent, true);
  assert.equal(result.confidence, 95);
  assert.equal(result.roman, captured.roman);
  assert.equal(result.completedPrefix, undefined);
});

test('a consistent furigana reading takes precedence and retains its own confidence', () => {
  const result = resolveOcrReading({ ...captured, reading: 'たいむぱらどっくす', readingConfidence: 76 });
  assert.equal(result.source, 'reading');
  assert.equal(result.confidence, 76);
  assert.equal(result.consistent, true);
  assert.equal(result.roman, captured.roman);
  assert.equal(result.completedPrefix, undefined);
});

test('contradictory kana title cannot be auto-confirmed by a correct furigana alone', () => {
  const result = resolveOcrReading({ ...captured, japanese: 'タイムバパラドックス', reading: 'たいむぱらどっくす' });
  assert.equal(result.reading, 'たいむぱらどっくす');
  assert.equal(result.source, 'reading');
  assert.equal(result.consistent, false);
});

test('title fallback rejects low confidence, incomplete roman and a duplicated OCR glyph', () => {
  for (const patch of [
    { japaneseConfidence: 84 }, { romanConfidence: 87 }, { japaneseConfidence: NaN },
    { roman: 'taimuparadokku' }, { roman: 'taimuparadokkusux' },
    { japanese: 'タイムバパラドックス' },
  ]) {
    const result = resolveOcrReading({ ...captured, ...patch });
    assert.equal(result.consistent, false);
    assert.equal(result.source, 'unverified');
  }
});

test('kanji is never converted into an inferred reading from roman', () => {
  const result = resolveOcrReading({ ...captured, japanese: '引っ越しの準備', reading: 'ひっこしのじゅんびい', roman: 'hikkosinojunbi' });
  assert.equal(result.consistent, false);
  assert.equal(result.source, 'unverified');
  assert.equal(result.reading, 'ひっこしのじゅんびい');
});

test('a valid observed furigana allows kanji title and official alternate spelling', () => {
  const result = resolveOcrReading({ ...captured, japanese: '引っ越しの準備', reading: 'ひっこしのじゅんび', roman: 'hikkosinojunbi' });
  assert.equal(result.consistent, true);
  assert.equal(result.source, 'reading');
});

const partial: ObservedReading = {
  japanese: '埃でくしゃみ連発', reading: 'ほこりでくしゃみれんぱつ', roman: 'dekusyamirenpatu',
  japaneseConfidence: 95, readingConfidence: 83, romanConfidence: 92,
};

test('a matching roman suffix is completed from furigana and left for review', () => {
  const result = resolveOcrReading(partial);
  assert.deepEqual(result, {
    reading: partial.reading, observedReading: partial.reading, roman: 'hokoridekusyamirenpatu',
    completedPrefix: 'hokori', consistent: false, confidence: 83, source: 'reading',
  });
});

test('a completed roman spelling is limited to 160 characters', () => {
  const reading = 'か'.repeat(78) + 'すし';
  const observed = { ...partial, reading, roman: 'susi' };
  const atLimit = resolveOcrReading(observed);
  assert.equal(atLimit.roman, 'ka'.repeat(78) + observed.roman);
  assert.equal(atLimit.source, 'reading');

  const overLimit = resolveOcrReading({ ...observed, reading: 'あ' + reading });
  assert.equal(overLimit.roman, observed.roman);
  assert.equal(overLimit.completedPrefix, undefined);
  assert.equal(overLimit.consistent, false);
  assert.equal(overLimit.source, 'unverified');
});

test('an invalid furigana with a kanji title leaves the visible roman unverified', () => {
  const result = resolveOcrReading({ ...partial, reading: 'ほこりでくしゃみ連発' });
  assert.equal(result.source, 'unverified');
  assert.equal(result.consistent, false);
  assert.equal(result.roman, partial.roman);
  assert.equal(result.completedPrefix, undefined);
});

test('a kana title can complete a suffix only at sufficient title and roman confidence', () => {
  const observed = { ...captured, roman: 'paradokkusu', japaneseConfidence: 85, romanConfidence: 88 };
  assert.deepEqual(resolveOcrReading(observed), {
    reading: 'たいむぱらどっくす', observedReading: captured.reading, roman: captured.roman,
    completedPrefix: 'taimu', consistent: false, confidence: 85, source: 'title',
  });
  for (const patch of [{ japaneseConfidence: 84 }, { romanConfidence: 87 }]) {
    const result = resolveOcrReading({ ...observed, ...patch });
    assert.equal(result.source, 'unverified');
    assert.equal(result.roman, observed.roman);
    assert.equal(result.completedPrefix, undefined);
  }
});

test('a full kana title match takes precedence over a furigana suffix match', () => {
  const observed = { ...captured, japanese: 'シカク', reading: 'まるしかく', roman: 'sikaku' };
  for (const [japaneseConfidence, source] of [[85, 'title'], [84, 'unverified']] as const) {
    const result = resolveOcrReading({ ...observed, japaneseConfidence });
    assert.equal(result.source, source);
    assert.equal(result.roman, observed.roman);
    assert.equal(result.completedPrefix, undefined);
  }
});
