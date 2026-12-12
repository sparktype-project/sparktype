import { contrastRatio, normalizeHexColour } from '../colourValue';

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

describe('contrastRatio', () => {
  test('black on white is 21:1 and the order does not matter', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  });

  test('the same colour is 1:1', () => {
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  test('grey #767676 on white is just over the 4.5:1 line', () => {
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThan(4.5);
    expect(contrastRatio('#777777', '#ffffff')).toBeGreaterThan(4.4);
  });

  test('a colour that is not a hex colour has no ratio', () => {
    expect(contrastRatio('var(--x)', '#ffffff')).toBeNull();
  });
});
