import { useLayoutEffect, useRef, useState } from 'react';
import type { ClientQuestion } from '../../shared/types';
import {
  getQuestionExplanation, getQuestionOptions, getQuestionPrompt, getQuestionSource, useLanguage,
} from '../lib/i18n';
import { missedQuestions } from '../lib/playSession';
import { Modal } from './Modal';
import { BackArrowIcon, NextArrowIcon } from './UiIcons';
import { VisualPrompt } from './VisualPrompt';

export function QuestionSource({ question }: { question: ClientQuestion }) {
  const { lang, isEn } = useLanguage();
  const source = getQuestionSource(question, lang);
  if (!source) return null;
  const label = isEn ? `Source: ${source}` : `מקור: ${source}`;
  return question.sourceUrl ? (
    <a className="feedback-source" href={question.sourceUrl} target="_blank" rel="noopener noreferrer">{label}</a>
  ) : (
    <span className="feedback-source">{label}</span>
  );
}

// Read only the answered questions already on the board, without starting a play session.
export function MistakeReview({ questions, round }: { questions: ClientQuestion[]; round?: number }) {
  const { lang, isEn } = useLanguage();
  const [activeId, setActiveId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const missed = missedQuestions(questions);
  const index = missed.findIndex(q => q.id === activeId);
  const question = missed[index];

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [activeId]);

  if (!missed.length) return null;
  const title = round
    ? (isEn ? `Round ${round} review` : `חזרה על טעויות בסבב ${round}`)
    : (isEn ? 'Review missed questions' : 'חזרה על טעויות היום');
  const close = () => setActiveId(null);
  const next = missed[index + 1];
  const options = question && getQuestionOptions(question, lang);

  return (
    <>
      <button type="button" className="btn btn-secondary btn-block review-open" data-testid="review-mistakes"
        onClick={() => setActiveId(missed[0].id)}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14" />
        </svg>
        <span>{title} ({missed.length})</span>
      </button>
      {question && (
        <Modal aria-label={title}>
          <div key={question.id} className="modal-sheet review-sheet" data-testid="mistake-sheet">
            <div className="review-header">
              <h2 className="modal-title">{title}</h2>
              <button type="button" className="icon-btn" data-modal-close onClick={close}
                aria-label={isEn ? 'Close review' : 'סגירת החזרה'}>✕</button>
            </div>
            <div className="review-content">
              <h3 className="review-question" ref={heading} tabIndex={-1} data-initial-focus>
                <span className="review-index tabular">
                  {isEn ? `Question ${question.order} · ${index + 1} of ${missed.length}`
                    : `שאלה ${question.order} · ${index + 1} מתוך ${missed.length} לחזרה`}
                </span>
                {getQuestionPrompt(question, lang)}
              </h3>
              <VisualPrompt visualType={question.visualType} visualPayload={question.visualPayload} />
              <div className="review-option missed" data-testid="review-chosen">
                {question.timedOut ? (isEn ? 'Time ran out before you answered' : 'הזמן נגמר לפני שבחרת תשובה') : (
                  <>
                    <strong>{isEn ? 'Your answer' : 'התשובה שבחרת'}</strong>
                    {question.selectedIndex !== undefined && options[question.selectedIndex]}
                  </>
                )}
              </div>
              <div className="review-option correct" data-testid="review-correct">
                <strong>{isEn ? 'Correct answer' : 'התשובה הנכונה'}</strong>
                {options[question.correctIndex]}
              </div>
              <p className="feedback-body">{getQuestionExplanation(question, lang)}</p>
              <div className="feedback-foot"><QuestionSource question={question} /></div>
            </div>
            <div className="review-actions">
              {index > 0 && (
                <button type="button" className="btn btn-secondary" data-testid="review-prev"
                  onClick={() => setActiveId(missed[index - 1].id)}>
                  <BackArrowIcon />{isEn ? 'Previous' : 'לקודמת'}
                </button>
              )}
              <button type="button" className="btn btn-primary" data-testid="review-next"
                onClick={next ? () => setActiveId(next.id) : close}>
                {next ? (isEn ? 'Next' : 'לבאה') : (isEn ? 'Done' : 'סיום החזרה')}
                {next && <NextArrowIcon />}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
