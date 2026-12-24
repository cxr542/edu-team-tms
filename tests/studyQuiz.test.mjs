import { describe, expect, it } from 'vitest';
import { cleanQuestions, grade, neededCorrect, publicQuiz } from '../src/utils/studyQuiz.js';
import { coverage, percentOf } from '../src/utils/studyCompletion.js';
import { statusOf } from '../src/utils/studyStore.js';

const choice = (answer = 0) => ({ type: 'choice', text: '문제', options: ['a', 'b', 'c', 'd'], answer });
const ox = (answer = 0) => ({ type: 'ox', text: '맞나', options: ['O', 'X'], answer });

describe('quiz questions', () => {
  it('needs 80% of the questions, rounded up', () => {
    expect([1, 3, 4, 5].map(neededCorrect)).toEqual([1, 3, 4, 4]);
  });

  it('trims text and fixes the OX options', () => {
    expect(cleanQuestions([{ type: 'ox', text: ' 맞나 ', answer: 1, options: ['x'] }]))
      .toEqual([{ type: 'ox', text: '맞나', options: ['O', 'X'], answer: 1 }]);
    expect(cleanQuestions([{ ...choice(3), options: [' a', 'b ', 'c', 'd'], extra: 1 }])).toEqual([choice(3)]);
  });

  it('rejects questions outside the rules', () => {
    const bad = [
      [], Array(6).fill(ox()), 'nope', [null],
      [{ ...ox(), text: ' ' }], [{ ...ox(), text: 'a'.repeat(501) }],
      [{ ...choice(), options: ['a', 'b', 'c'] }], [{ ...choice(), options: ['a', 'b', 'c', ' '] }],
      [{ ...choice(), options: ['a', 'b', 'c', 'd'.repeat(201)] }],
      [choice(4)], [ox(2)], [choice(0.5)], [choice('0')], [{ ...ox(), type: 'essay' }],
    ];
    for (const input of bad) expect(() => cleanQuestions(input), JSON.stringify(input)?.slice(0, 60)).toThrow();
  });

  it('grades and reports only the wrong positions', () => {
    const questions = [choice(0), choice(0), choice(0), choice(0), ox(0)];
    expect(grade(questions, [0, 0, 0, 0, 1])).toEqual({ score: 4, total: 5, needed: 4, passed: true, wrong: [4] });
    expect(grade(questions, [1, 1, 0, 0, 0]).passed).toBe(false);
  });

  it('never exposes answers in the public copy', () => {
    const copy = publicQuiz({ id: 'l', version: 'v', questions: [choice(2), ox(1)], review: true });
    expect(Object.keys(copy)).toEqual(['version', 'questions']);
    expect(JSON.stringify(copy)).not.toContain('answer');
  });
});

describe('progress with a quiz', () => {
  const full = { read: [1, 2, 3] };
  it('stays short of complete until the quiz is passed', () => {
    expect(coverage(full, 3, true)).toBe(0.99);
    expect(coverage(full, 3)).toBe(1);
    expect(coverage({ ...full, quiz: { passed: true } }, 3, true)).toBe(1);
    expect(coverage({ done: true }, 3, true)).toBe(1);
  });

  it('says the quiz is what is left', () => {
    expect(statusOf(full, 3, true)).toBe('퀴즈 남음');
    expect(statusOf({ read: [1] }, 3, true)).toBe('진행 중 33%');
    expect(statusOf({ done: true }, 3, true)).toBe('완료');
    expect(statusOf(undefined, 3, true)).toBe('시작 전');
  });

  it('does not round an unfinished average up to 100', () => {
    expect(percentOf([1, 1, 1, 1, 0.99])).toBe(99);
    expect(percentOf([1, 1])).toBe(100);
    expect(percentOf([0.5])).toBe(50);
    expect(percentOf([])).toBe(0);
  });
});
