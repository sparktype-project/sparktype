import { normalizeHexColour } from '../colourValue';

describe('normalizeHexColour', () => {
  test.each([
    ['#0d6efd', '#0d6efd'],
    ['#0D6EFD', '#0d6efd'],
    ['0d6efd', '#0d6efd'],
    ['  #0d6efd  ', '#0d6efd'],
  ])('%s is %s', (typed, colour) => {
    expect(normalizeHexColour(typed)).toBe(colour);
  });

  test.each(['', '#', '#0d6', '#0d6ef', '#0d6efdd', '#gggggg', 'rgb(0,0,0)', 'blue', '##0d6efd'])(
    '%j is not a colour',
    (typed) => {
      expect(normalizeHexColour(typed)).toBeNull();
    },
  );
});
