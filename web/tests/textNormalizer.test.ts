import { describe, expect, it } from 'vitest';
import { searchKey } from '../src/core/common/textNormalizer';

describe('searchKey', () => {
  it('lowercases, strips accents, and trims', () => {
    expect(searchKey('  Canal+ Acción  ')).toBe('canal+ accion');
    expect(searchKey('Telecinco Ñandu Ü')).toBe('telecinco nandu u');
  });
});
