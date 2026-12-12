import { mergeText } from '@/core/services/sync/merge/mergeText';

describe('mergeText', () => {
  it('merges non-overlapping edits cleanly', () => {
    const base = 'one\ntwo\nthree\nfour\nfive\n';
    const local = 'ONE\ntwo\nthree\nfour\nfive\n';
    const remote = 'one\ntwo\nthree\nfour\nFIVE\n';

    expect(mergeText(base, local, remote)).toEqual({
      text: 'ONE\ntwo\nthree\nfour\nFIVE\n',
      conflict: false,
    });
  });

  it('merges identical edits once', () => {
    const base = 'one\ntwo\nthree\n';
    const local = 'one\nTWO\nthree\n';
    const remote = 'one\nTWO\nthree\n';

    expect(mergeText(base, local, remote)).toEqual({
      text: 'one\nTWO\nthree\n',
      conflict: false,
    });
  });

  it('reports a conflict for overlapping different edits', () => {
    const base = 'one\ntwo\nthree\n';
    const local = 'one\nLOCAL\nthree\n';
    const remote = 'one\nREMOTE\nthree\n';

    expect(mergeText(base, local, remote).conflict).toBe(true);
  });

  it('reports a conflict when both sides add different content to an empty base', () => {
    const result = mergeText('', 'local\n', 'remote\n');

    expect(result.conflict).toBe(true);
  });

  it('merges the same addition to an empty base', () => {
    expect(mergeText('', 'added\n', 'added\n')).toEqual({ text: 'added\n', conflict: false });
  });

  it('merges a line deleted on one side and edited elsewhere on the other', () => {
    const base = 'one\ntwo\nthree\nfour\n';
    const local = 'one\nthree\nfour\n';
    const remote = 'one\ntwo\nthree\nFOUR\n';

    expect(mergeText(base, local, remote)).toEqual({
      text: 'one\nthree\nFOUR\n',
      conflict: false,
    });
  });

  it('preserves a trailing newline', () => {
    const result = mergeText('one\ntwo\n', 'ONE\ntwo\n', 'one\nTWO\n');
    expect(result.text.endsWith('\n')).toBe(true);
    expect(result.text).toBe('ONE\nTWO\n');
  });

  it('preserves the absence of a trailing newline', () => {
    const result = mergeText('one\ntwo', 'ONE\ntwo', 'one\nTWO');
    expect(result.text).toBe('ONE\nTWO');
    expect(result.text.endsWith('\n')).toBe(false);
  });

  it('takes one side unchanged as a whole', () => {
    expect(mergeText('a\nb\n', 'a\nb\n', 'a\nB\n')).toEqual({ text: 'a\nB\n', conflict: false });
    expect(mergeText('a\nb\n', 'A\nb\n', 'a\nb\n')).toEqual({ text: 'A\nb\n', conflict: false });
  });

  it('merges insertions at different positions', () => {
    const base = 'one\ntwo\n';
    const local = 'zero\none\ntwo\n';
    const remote = 'one\ntwo\nthree\n';

    expect(mergeText(base, local, remote)).toEqual({
      text: 'zero\none\ntwo\nthree\n',
      conflict: false,
    });
  });
});
