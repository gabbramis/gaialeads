import { expect, it } from 'vitest';
import { toCsv } from './csv';

it('escapes quotes, separators, newlines and formula prefixes', () => {
  const csv = toCsv(
    [{ a: 'x,y', b: 'say "hi"', c: '=SUM(A1)', d: null }],
    [
      { header: 'A', value: (r) => r.a },
      { header: 'B', value: (r) => r.b },
      { header: 'C', value: (r) => r.c },
      { header: 'D', value: (r) => r.d },
    ],
  );
  expect(csv).toBe('A,B,C,D\r\n"x,y","say ""hi""",\'=SUM(A1),\r\n');
});
