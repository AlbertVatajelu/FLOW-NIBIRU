import { describe, expect, it } from 'vitest';
import { isParticipantPath } from './routes';

describe('adresele (15 a2)', () => {
  it('9. paginile de sub /p sunt pagini de participant', () => {
    for (const p of ['/p/harta', '/p/oferte', '/p/info', '/p/poveste']) {
      expect(isParticipantPath(p)).toBe(true);
    }
    for (const p of ['/poveste', '/pp', '/live', '/']) {
      expect(isParticipantPath(p)).toBe(false);
    }
  });
});
