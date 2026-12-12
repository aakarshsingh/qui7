import { describe, expect, it } from 'vitest';
import { COUNTRIES, findCountries } from '../../src/shared/countries';
import { SAMPLE_LIST } from '../../src/shared/sample';

describe('the countries a player may type', () => {
  it('are the 195, once each, with every one on the sample list spelled the same', () => {
    expect(new Set(COUNTRIES).size).toBe(195);
    expect(COUNTRIES).toHaveLength(195);
    for (const { answer } of SAMPLE_LIST) expect(COUNTRIES).toContain(answer);
  });

  it('are found by other names, without accents, the closest first', () => {
    expect(findCountries('usa')[0]).toBe('United States');
    expect(findCountries('turkey')).toEqual(['Türkiye']);
    expect(findCountries("cote d'ivoire")).toEqual(['Côte d’Ivoire']);
    expect(findCountries('niger')).toEqual(['Niger', 'Nigeria']);
    expect(findCountries('guinea')[0]).toBe('Guinea');
    expect(findCountries('  ')).toEqual([]);
    expect(findCountries('sampleshire')).toEqual([]);
  });
});
