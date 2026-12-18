import { describe, it, expect } from 'vitest';
import { stripSourceBookLabels } from '~/src/helpers/Utility.js';

describe('stripSourceBookLabels (#320)', () => {
  it('preserves PHB lineage suffixes after commas', () => {
    expect(stripSourceBookLabels('Elf, High')).toBe('Elf, High');
    expect(stripSourceBookLabels('Elf, Wood')).toBe('Elf, Wood');
    expect(stripSourceBookLabels('Elf, Drow')).toBe('Elf, Drow');
    expect(stripSourceBookLabels('Tiefling, Abyssal')).toBe('Tiefling, Abyssal');
    expect(stripSourceBookLabels('Gnome, Forest')).toBe('Gnome, Forest');
  });

  it('strips bracketed and parenthetical source tags', () => {
    expect(stripSourceBookLabels('Human (TCR)')).toBe('Human');
    expect(stripSourceBookLabels('Human [GMO]')).toBe('Human');
    expect(stripSourceBookLabels('Fireball (PHB)')).toBe('Fireball');
  });

  it('normalizes whitespace and handles empty values', () => {
    expect(stripSourceBookLabels('  Elf, High  ')).toBe('Elf, High');
    expect(stripSourceBookLabels('Human  (TCR)  ')).toBe('Human');
    expect(stripSourceBookLabels('')).toBe('');
    expect(stripSourceBookLabels(null)).toBe('');
    expect(stripSourceBookLabels(undefined)).toBe('');
  });
});
