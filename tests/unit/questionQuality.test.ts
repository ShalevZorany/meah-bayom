import { describe, expect, it } from 'vitest';
import {
  hasAcronymInitialsLeak,
  hasLengthOutlierCue,
  hasObviousAnswerCue,
  hasOnlyCorrectParenthetical,
} from '../../shared/questionQuality';

describe('Question Quality Guards', () => {
  it('flags English acronym questions whose distractors do not match the acronym initials', () => {
    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה פירוש ראשי התיבות DNS בעולם המחשוב והרשת?',
        options: [
          'Domain Name System',
          'JSON Web Token',
          'Portable Document Format',
          'Secure Shell',
        ],
        correctIndex: 0,
      })
    ).toBe(true);

    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה פירוש ראשי התיבות HTTP בעולם המחשוב והרשת?',
        options: [
          'Uniform Resource Locator',
          'Hypertext Transfer Protocol',
          'Domain Name System',
          'Structured Query Language',
        ],
        correctIndex: 1,
      })
    ).toBe(true);

    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה פירוש ראשי התיבות ACPI בעולם המחשוב והרשת?',
        options: [
          'Advanced Configuration and Power Interface',
          'Software Development Kit',
          'Portable Document Format',
          'Secure Shell',
        ],
        correctIndex: 0,
      })
    ).toBe(true);

    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה מסמלות האותיות HB המודפסות על עיפרון רגיל?',
        options: [
          'דרגת קשיות וכהות בינונית - Hard ו-Black',
          'גודל העיפרון במילימטרים',
          'סוג העץ שממנו עשוי העיפרון',
          'ראשי תיבות של היצרן הגרמני',
        ],
        correctIndex: 0,
      })
    ).toBe(true);
  });

  it('allows fair acronym questions when all 4 options match the same initials', () => {
    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה פירוש ראשי התיבות DNS בעולם הרשת?',
        options: [
          'Domain Name System',
          'Dynamic Network Service',
          'Digital Node Server',
          'Data Naming Standard',
        ],
        correctIndex: 0,
      })
    ).toBe(false);

    expect(
      hasAcronymInitialsLeak({
        prompt: 'מה מייצגים ראשי התיבות ACID בעולם מסדי הנתונים?',
        options: [
          'Atomicity, Consistency, Isolation, Durability',
          'Availability, Concurrency, Integrity, Distribution',
          'Authentication, Caching, Isolation, Delivery',
          'Access, Control, Indexing, Data',
        ],
        correctIndex: 0,
      })
    ).toBe(false);
  });

  it('does not false-positive on normal questions containing uppercase tokens like NBA or IBM', () => {
    expect(
      hasAcronymInitialsLeak({
        prompt: 'איזה שחקן זכה בתואר ה-MVP של ה-NBA שלוש פעמים במדי דנבר נאגטס?',
        options: ['ניקולה יוקיץ׳', 'ג׳ואל אמביד', 'יאניס אנטטוקומפו', 'לוקה דונצ׳יץ׳'],
        correctIndex: 0,
      })
    ).toBe(false);
  });

  it('flags obvious length outliers while allowing balanced natural options', () => {
    expect(
      hasLengthOutlierCue({
        options: [
          'גלילי בצק מגולגלים עם שומן ומעט סוכר הנאפים כל הלילה בחום נמוך',
          'עוגת דבש מאודה בסיר',
          'לחם שטוח הנאפה בטאבון',
          'מאפה מטוגן במילוי גבינה',
        ],
        correctIndex: 0,
      })
    ).toBe(true);

    expect(
      hasLengthOutlierCue({
        options: ['22 ס"מ', '18 ס"מ', '26 ס"מ', '30 ס"מ'],
        correctIndex: 0,
      })
    ).toBe(false);

    expect(
      hasLengthOutlierCue({
        options: ['כריסטופר נולאן', 'קוונטין טרנטינו', 'סטיבן ספילברג', 'מרטין סקורסזה'],
        correctIndex: 0,
      })
    ).toBe(false);
  });

  it('flags questions where only the correct option contains parentheses', () => {
    expect(
      hasOnlyCorrectParenthetical({
        options: ['המטבח העות׳מאני (טורקיה ויוון)', 'המטבח ההונגרי', 'המטבח המרוקאי', 'המטבח ההודי'],
        correctIndex: 0,
      })
    ).toBe(true);
  });

  it('flags rote chemical symbol and atomic number questions', () => {
    expect(
      hasObviousAnswerCue({
        prompt: 'מהו המספר האטומי של היסוד זרחן (P)?',
        options: ['15', '13', '7', '20'],
        correctIndex: 0,
      })
    ).toBe(true);
  });
});
