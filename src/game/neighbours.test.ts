import { expect, it } from 'vitest';
import { NEIGHBOURS } from './neighbours';
import { ALL_STATES } from './statesData';

it('covers every state with symmetric borders (Alaska and Hawaii are one-way)', () => {
  expect(Object.keys(NEIGHBOURS).sort()).toEqual(ALL_STATES.map((s) => s.id).sort());
  for (const [id, list] of Object.entries(NEIGHBOURS)) {
    if (id === 'AK' || id === 'HI') continue;
    for (const n of list) expect(NEIGHBOURS[n], `${n} should border ${id}`).toContain(id);
  }
});
