type QuestionText = {
  prompt: string;
  options: string[];
  correctIndex: number;
};

const elementSymbolQuestion =
  /(?:סמל|סימן|סימול).{0,35}(?:כימי|יסוד)|יסוד.{0,45}(?:הסמל|הסימן|הסימול|מיוצג)|(?:chemical symbol|symbol.{0,30}(?:element|periodic table)|element.{0,35}(?:represented by|symbol))/iu;

export function hasObviousAnswerCue({ prompt, options, correctIndex }: QuestionText): boolean {
  if (elementSymbolQuestion.test(prompt)) return true;
  const length = (text: string) =>
    [...text.normalize('NFC').replace(/[\u0591-\u05BD\u05BF-\u05C2\u05C4-\u05C5\u05C7]/gu, '').trim()].length;
  const correct = options[correctIndex];
  if (options.length !== 4 || correct === undefined) return true;
  const longestDistractor = Math.max(...options.filter((_, index) => index !== correctIndex).map(length));
  const correctLength = length(correct);
  return correctLength - longestDistractor >= 12 && correctLength >= longestDistractor * 1.8;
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
  return !row.prompt_en || !row.options_en_json || !hasObviousAnswerCue({
    prompt: row.prompt_en,
    options: JSON.parse(row.options_en_json),
    correctIndex,
  });
}
