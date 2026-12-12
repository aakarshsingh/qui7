/**
 * Every country a player may type into the sample over on /rules: the UN's
 * members and its two observer states, with other names people use. Offering
 * them all, not only the ones near the top, gives nothing of the list away.
 * The names on the sample list are spelled as they are there (sample.ts).
 */
const ALSO: Record<string, readonly string[]> = {
  'United States': ['USA', 'US', 'America'],
  'United Kingdom': ['UK', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales'],
  'United Arab Emirates': ['UAE', 'Emirates'],
  'DR Congo': ['Democratic Republic of the Congo', 'Congo-Kinshasa', 'DRC', 'Zaire'],
  Congo: ['Republic of the Congo', 'Congo-Brazzaville'],
  Türkiye: ['Turkey', 'Turkiye'],
  Czechia: ['Czech Republic'],
  Myanmar: ['Burma'],
  Eswatini: ['Swaziland'],
  'Côte d’Ivoire': ['Ivory Coast', "Cote d'Ivoire"],
  'Cabo Verde': ['Cape Verde'],
  'Timor-Leste': ['East Timor'],
  Netherlands: ['Holland'],
  'North Macedonia': ['Macedonia'],
  'South Korea': ['Korea', 'Republic of Korea'],
  'North Korea': ['DPRK'],
  'Sri Lanka': ['Ceylon'],
  Iran: ['Persia'],
  'Vatican City': ['Holy See'],
};

const NAMES = [
  'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan',
  'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bhutan', 'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria', 'Burkina Faso', 'Burundi',
  'Cabo Verde', 'Cambodia', 'Cameroon', 'Canada', 'Central African Republic', 'Chad', 'Chile', 'China', 'Colombia', 'Comoros', 'Congo', 'Costa Rica', 'Côte d’Ivoire', 'Croatia', 'Cuba', 'Cyprus', 'Czechia',
  'DR Congo', 'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic',
  'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea', 'Eritrea', 'Estonia', 'Eswatini', 'Ethiopia',
  'Fiji', 'Finland', 'France', 'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Grenada', 'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana',
  'Haiti', 'Honduras', 'Hungary', 'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy',
  'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg',
  'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Mauritania', 'Mauritius', 'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia', 'Montenegro', 'Morocco', 'Mozambique', 'Myanmar',
  'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'North Korea', 'North Macedonia', 'Norway',
  'Oman', 'Pakistan', 'Palau', 'Palestine', 'Panama', 'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda',
  'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Vincent and the Grenadines', 'Samoa', 'San Marino', 'São Tomé and Príncipe', 'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Korea', 'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland', 'Syria',
  'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Türkiye', 'Turkmenistan', 'Tuvalu',
  'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'Uruguay', 'Uzbekistan', 'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe',
] as const;

export const COUNTRIES: readonly string[] = NAMES;

/** Lower case, with no accents or punctuation, so "cote d'ivoire" finds it. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const INDEX = NAMES.map((name) => ({ name, keys: [name, ...(ALSO[name] ?? [])].map(fold) }));

/** The countries a few typed letters could mean, the likeliest first: the whole name, then a name starting so, then a word in it. */
export function findCountries(typed: string, most = 6): string[] {
  const q = fold(typed);
  if (!q) return [];
  const score = (key: string) => (key === q ? 0 : key.startsWith(q) ? 1 : key.includes(` ${q}`) ? 2 : 9);
  return INDEX.map(({ name, keys }) => ({ name, at: Math.min(...keys.map(score)) }))
    .filter((c) => c.at < 9)
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name))
    .slice(0, most)
    .map((c) => c.name);
}
