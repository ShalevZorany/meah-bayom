export type QuestionText = {
  prompt: string;
  options: string[];
  correctIndex: number;
};

const elementSymbolQuestion =
  /(?:סמל|סימן|סימול).{0,35}(?:כימי|יסוד)|יסוד.{0,45}(?:הסמל|הסימן|הסימול|מיוצג)|(?:chemical symbol|symbol.{0,30}(?:element|periodic table)|element.{0,35}(?:represented by|symbol))/iu;

const atomicNumberQuestion =
  /המספר האטומי של היסוד|atomic number of (?:the element )?/iu;

const ACRONYM_FILLER_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

const ROMAN_NUMERALS = new Set([
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
  'XXI',
]);

export function cleanOptionLength(text: string): number {
  return [...text.normalize('NFC').replace(/[\u0591-\u05BD\u05BF-\u05C2\u05C4-\u05C5\u05C7]/gu, '').trim()].length;
}

function extractLatinWords(text: string): string[] {
  return text.match(/[A-Za-z]+/g) ?? [];
}

function optionMatchesAcronym(acronym: string, optionText: string): boolean {
  const ac = acronym.toUpperCase();
  // Exclude occurrences where the acronym itself appears verbatim as a standalone token
  // (e.g. "Shadow DOM" or "בקשת PUT... PATCH..." are NOT spelling out an acronym expansion).
  const words = extractLatinWords(optionText).filter((w) => w.toUpperCase() !== ac);
  if (words.length < 2) return false;
  // Require at least 2 multi-letter English words (not single-letter tokens) to count as an English expansion
  const multiLetterWords = words.filter((w) => w.length >= 2);
  if (multiLetterWords.length < 2) return false;

  const allInitials = words.map((w) => w[0].toUpperCase()).join('');
  const contentWords = words.filter((w, idx) => idx === 0 || !ACRONYM_FILLER_WORDS.has(w.toLowerCase()));
  const contentInitials = contentWords.map((w) => w[0].toUpperCase()).join('');

  // Exact or prefix initials match (e.g. DNS -> Domain Name System, ACPI -> Advanced Configuration and Power Interface)
  if (
    allInitials === ac ||
    contentInitials === ac ||
    allInitials.includes(ac) ||
    contentInitials.includes(ac)
  ) {
    return true;
  }

  // CamelCase / partial-word acronym match (e.g. HTML -> HyperText Markup Language, JSON -> JavaScript Object Notation,
  // HTTP -> Hypertext Transfer Protocol, SSH -> Secure Shell, REST -> Representational State Transfer, XSS -> Cross-Site Scripting)
  const firstStartsWithAc = words[0][0].toUpperCase() === ac[0];
  const joinedUpper = contentWords.map((w) => w.toUpperCase()).join(' ');

  // Special case: X representing Cross (e.g. XSS -> Cross-Site Scripting)
  const normalizedAc = ac.startsWith('X') && contentWords[0].toUpperCase() === 'CROSS' ? 'C' + ac.slice(1) : ac;

  if (firstStartsWithAc || (ac.startsWith('X') && contentWords[0].toUpperCase() === 'CROSS')) {
    let cursor = 0;
    let matchedWordStarts = 0;
    let wIdx = 0;
    let posInWord = 0;

    for (let i = 0; i < normalizedAc.length; i++) {
      const ch = normalizedAc[i];
      let found = false;
      while (wIdx < contentWords.length) {
        const w = contentWords[wIdx].toUpperCase();
        const foundAt = w.indexOf(ch, posInWord);
        if (foundAt !== -1) {
          if (foundAt === 0) matchedWordStarts++;
          posInWord = foundAt + 1;
          found = true;
          break;
        }
        wIdx++;
        posInWord = 0;
      }
      if (!found) {
        cursor = -1;
        break;
      }
      cursor++;
    }

    if (cursor === normalizedAc.length && matchedWordStarts >= Math.min(2, contentWords.length)) {
      return true;
    }
  }

  // Also check if camelCase capitals inside multi-letter words match (e.g. HyperText Markup Language -> HTML)
  const camelCaps = multiLetterWords.map((w) => w.match(/[A-Z]/g)?.join('') ?? '').join('');
  if (camelCaps.length >= ac.length && camelCaps.includes(ac) && joinedUpper.length >= ac.length * 2) {
    return true;
  }

  return false;
}

/**
 * Detects English acronym questions where the correct option spells out English words
 * matching the acronym initials while fewer than all 3 distractors do — making the
 * answer trivial to spot by first letters alone.
 */
export function hasAcronymInitialsLeak({ prompt, options, correctIndex }: QuestionText): boolean {
  const correct = options[correctIndex];
  if (options.length !== 4 || correct === undefined) return false;

  const acronyms = Array.from(new Set(prompt.match(/\b[A-Z]{2,6}\b/g) ?? [])).filter(
    (ac) => !ROMAN_NUMERALS.has(ac)
  );
  if (acronyms.length === 0) return false;

  for (const ac of acronyms) {
    if (!optionMatchesAcronym(ac, correct)) continue;
    const distractorMatches = options.filter(
      (opt, idx) => idx !== correctIndex && optionMatchesAcronym(ac, opt)
    ).length;
    if (distractorMatches < 3) {
      return true;
    }
  }

  return false;
}

/**
 * Detects questions where answer lengths are visually unbalanced enough to reveal
 * the correct option (or make one option stand out sharply from the rest).
 */
export function hasLengthOutlierCue({ options, correctIndex }: Pick<QuestionText, 'options' | 'correctIndex'>): boolean {
  const correct = options[correctIndex];
  if (options.length !== 4 || correct === undefined) return true;

  const lengths = options.map(cleanOptionLength);
  const correctLength = lengths[correctIndex];
  const distractorLengths = lengths.filter((_, idx) => idx !== correctIndex);
  const longestDistractor = Math.max(...distractorLengths);
  const shortestDistractor = Math.min(...distractorLengths);
  const avgDistractor = (distractorLengths[0] + distractorLengths[1] + distractorLengths[2]) / 3;
  const maxAll = Math.max(...lengths);
  const minAll = Math.min(...lengths);

  // 1) Correct answer noticeably longer than every distractor
  //    (allow natural short 2-word proper nouns <= 16 chars unless gap >= 11)
  if (
    (correctLength >= 17 && correctLength - longestDistractor >= 8 && correctLength >= longestDistractor * 1.32) ||
    (correctLength - longestDistractor >= 11 && correctLength >= longestDistractor * 1.45)
  ) {
    return true;
  }

  // 2) Correct answer noticeably longer than the average distractor
  if (correctLength - avgDistractor >= 11 && correctLength >= avgDistractor * 1.45) {
    return true;
  }

  // 3) Correct answer noticeably shorter than every distractor
  if (shortestDistractor - correctLength >= 11 && shortestDistractor >= correctLength * 1.65) {
    return true;
  }

  // 4) Any option wildly disproportionate to the shortest option
  if (maxAll - minAll >= 22 && maxAll >= minAll * 2.2) {
    return true;
  }

  return false;
}

/**
 * Detects when ONLY the correct option contains parenthetical text (e.g. translations/glosses)
 * while none of the distractors do.
 */
export function hasOnlyCorrectParenthetical({ options, correctIndex }: Pick<QuestionText, 'options' | 'correctIndex'>): boolean {
  const correct = options[correctIndex];
  if (options.length !== 4 || correct === undefined) return false;
  const hasParen = (s: string) => /\([^)]+\)/.test(s);
  if (!hasParen(correct)) return false;
  return options.filter((opt, idx) => idx !== correctIndex && hasParen(opt)).length === 0;
}

export function hasObviousAnswerCue(question: QuestionText): boolean {
  if (elementSymbolQuestion.test(question.prompt)) return true;
  if (atomicNumberQuestion.test(question.prompt)) return true;
  if (hasAcronymInitialsLeak(question)) return true;
  if (hasLengthOutlierCue(question)) return true;
  if (hasOnlyCorrectParenthetical(question)) return true;
  return false;
}

export function hasEnglishTranslation(row: {
  prompt_en?: string | null;
  options_en_json?: string | null;
}): boolean {
  if (typeof row.prompt_en !== 'string' || row.prompt_en.trim().length === 0) return false;
  if (typeof row.options_en_json !== 'string' || row.options_en_json.trim().length === 0) return false;
  try {
    const parsed = JSON.parse(row.options_en_json) as unknown;
    return (
      Array.isArray(parsed) &&
      parsed.length === 4 &&
      parsed.every((item) => typeof item === 'string' && item.trim().length > 0)
    );
  } catch {
    return false;
  }
}

export function eligibleQuestionRow(row: {
  prompt: string;
  options_json: string;
  correct_index: number;
  prompt_en: string | null;
  options_en_json: string | null;
}): boolean {
  const correctIndex = row.correct_index;
  if (hasObviousAnswerCue({ prompt: row.prompt, options: JSON.parse(row.options_json), correctIndex })) return false;
  return (
    !row.prompt_en ||
    !row.options_en_json ||
    !hasObviousAnswerCue({
      prompt: row.prompt_en,
      options: JSON.parse(row.options_en_json),
      correctIndex,
    })
  );
}
