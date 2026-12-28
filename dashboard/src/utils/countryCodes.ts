import { normalizePhoneDigits, normalizePhoneText } from './phone';
import { flagOfRegion } from './phoneCountry';

export interface CountryCodeOption {
  /** ISO 3166-1 alpha-2 uppercase region code (e.g. 'IN', 'US', 'ID'). */
  iso: string;
  /** E.164 country calling code digits without leading '+' (e.g. '91', '1', '62'). */
  dialCode: string;
  /** English fallback country/territory name. */
  name: string;
  /** Regional-indicator flag emoji. */
  flag: string;
}

const RAW_COUNTRIES: ReadonlyArray<readonly [iso: string, dialCode: string, name: string]> = [
  ['AF', '93', 'Afghanistan'],
  ['AL', '355', 'Albania'],
  ['DZ', '213', 'Algeria'],
  ['AD', '376', 'Andorra'],
  ['AO', '244', 'Angola'],
  ['AG', '1', 'Antigua and Barbuda'],
  ['AR', '54', 'Argentina'],
  ['AM', '374', 'Armenia'],
  ['AW', '297', 'Aruba'],
  ['AU', '61', 'Australia'],
  ['AT', '43', 'Austria'],
  ['AZ', '994', 'Azerbaijan'],
  ['BS', '1', 'Bahamas'],
  ['BH', '973', 'Bahrain'],
  ['BD', '880', 'Bangladesh'],
  ['BB', '1', 'Barbados'],
  ['BY', '375', 'Belarus'],
  ['BE', '32', 'Belgium'],
  ['BZ', '501', 'Belize'],
  ['BJ', '229', 'Benin'],
  ['BT', '975', 'Bhutan'],
  ['BO', '591', 'Bolivia'],
  ['BA', '387', 'Bosnia and Herzegovina'],
  ['BW', '267', 'Botswana'],
  ['BR', '55', 'Brazil'],
  ['BN', '673', 'Brunei'],
  ['BG', '359', 'Bulgaria'],
  ['BF', '226', 'Burkina Faso'],
  ['BI', '257', 'Burundi'],
  ['KH', '855', 'Cambodia'],
  ['CM', '237', 'Cameroon'],
  ['CA', '1', 'Canada'],
  ['CV', '238', 'Cape Verde'],
  ['CF', '236', 'Central African Republic'],
  ['TD', '235', 'Chad'],
  ['CL', '56', 'Chile'],
  ['CN', '86', 'China'],
  ['CO', '57', 'Colombia'],
  ['KM', '269', 'Comoros'],
  ['CG', '242', 'Congo'],
  ['CD', '243', 'Congo (DRC)'],
  ['CR', '506', 'Costa Rica'],
  ['CI', '225', "Côte d'Ivoire"],
  ['HR', '385', 'Croatia'],
  ['CU', '53', 'Cuba'],
  ['CW', '599', 'Curaçao'],
  ['CY', '357', 'Cyprus'],
  ['CZ', '420', 'Czechia'],
  ['DK', '45', 'Denmark'],
  ['DJ', '253', 'Djibouti'],
  ['DM', '1', 'Dominica'],
  ['DO', '1', 'Dominican Republic'],
  ['EC', '593', 'Ecuador'],
  ['EG', '20', 'Egypt'],
  ['SV', '503', 'El Salvador'],
  ['GQ', '240', 'Equatorial Guinea'],
  ['ER', '291', 'Eritrea'],
  ['EE', '372', 'Estonia'],
  ['SZ', '268', 'Eswatini'],
  ['ET', '251', 'Ethiopia'],
  ['FJ', '679', 'Fiji'],
  ['FI', '358', 'Finland'],
  ['FR', '33', 'France'],
  ['GF', '594', 'French Guiana'],
  ['PF', '689', 'French Polynesia'],
  ['GA', '241', 'Gabon'],
  ['GM', '220', 'Gambia'],
  ['GE', '995', 'Georgia'],
  ['DE', '49', 'Germany'],
  ['GH', '233', 'Ghana'],
  ['GI', '350', 'Gibraltar'],
  ['GR', '30', 'Greece'],
  ['GL', '299', 'Greenland'],
  ['GD', '1', 'Grenada'],
  ['GP', '590', 'Guadeloupe'],
  ['GT', '502', 'Guatemala'],
  ['GN', '224', 'Guinea'],
  ['GW', '245', 'Guinea-Bissau'],
  ['GY', '592', 'Guyana'],
  ['HT', '509', 'Haiti'],
  ['HN', '504', 'Honduras'],
  ['HK', '852', 'Hong Kong'],
  ['HU', '36', 'Hungary'],
  ['IS', '354', 'Iceland'],
  ['IN', '91', 'India'],
  ['ID', '62', 'Indonesia'],
  ['IR', '98', 'Iran'],
  ['IQ', '964', 'Iraq'],
  ['IE', '353', 'Ireland'],
  ['IL', '972', 'Israel'],
  ['IT', '39', 'Italy'],
  ['JM', '1', 'Jamaica'],
  ['JP', '81', 'Japan'],
  ['JO', '962', 'Jordan'],
  ['KZ', '7', 'Kazakhstan'],
  ['KE', '254', 'Kenya'],
  ['KI', '686', 'Kiribati'],
  ['XK', '383', 'Kosovo'],
  ['KW', '965', 'Kuwait'],
  ['KG', '996', 'Kyrgyzstan'],
  ['LA', '856', 'Laos'],
  ['LV', '371', 'Latvia'],
  ['LB', '961', 'Lebanon'],
  ['LS', '266', 'Lesotho'],
  ['LR', '231', 'Liberia'],
  ['LY', '218', 'Libya'],
  ['LI', '423', 'Liechtenstein'],
  ['LT', '370', 'Lithuania'],
  ['LU', '352', 'Luxembourg'],
  ['MO', '853', 'Macao'],
  ['MG', '261', 'Madagascar'],
  ['MW', '265', 'Malawi'],
  ['MY', '60', 'Malaysia'],
  ['MV', '960', 'Maldives'],
  ['ML', '223', 'Mali'],
  ['MT', '356', 'Malta'],
  ['MH', '692', 'Marshall Islands'],
  ['MQ', '596', 'Martinique'],
  ['MR', '222', 'Mauritania'],
  ['MU', '230', 'Mauritius'],
  ['MX', '52', 'Mexico'],
  ['FM', '691', 'Micronesia'],
  ['MD', '373', 'Moldova'],
  ['MC', '377', 'Monaco'],
  ['MN', '976', 'Mongolia'],
  ['ME', '382', 'Montenegro'],
  ['MA', '212', 'Morocco'],
  ['MZ', '258', 'Mozambique'],
  ['MM', '95', 'Myanmar'],
  ['NA', '264', 'Namibia'],
  ['NR', '674', 'Nauru'],
  ['NP', '977', 'Nepal'],
  ['NL', '31', 'Netherlands'],
  ['NC', '687', 'New Caledonia'],
  ['NZ', '64', 'New Zealand'],
  ['NI', '505', 'Nicaragua'],
  ['NE', '227', 'Niger'],
  ['NG', '234', 'Nigeria'],
  ['KP', '850', 'North Korea'],
  ['MK', '389', 'North Macedonia'],
  ['NO', '47', 'Norway'],
  ['OM', '968', 'Oman'],
  ['PK', '92', 'Pakistan'],
  ['PW', '680', 'Palau'],
  ['PS', '970', 'Palestine'],
  ['PA', '507', 'Panama'],
  ['PG', '675', 'Papua New Guinea'],
  ['PY', '595', 'Paraguay'],
  ['PE', '51', 'Peru'],
  ['PH', '63', 'Philippines'],
  ['PL', '48', 'Poland'],
  ['PT', '351', 'Portugal'],
  ['PR', '1', 'Puerto Rico'],
  ['QA', '974', 'Qatar'],
  ['RE', '262', 'Réunion'],
  ['RO', '40', 'Romania'],
  ['RU', '7', 'Russia'],
  ['RW', '250', 'Rwanda'],
  ['KN', '1', 'Saint Kitts and Nevis'],
  ['LC', '1', 'Saint Lucia'],
  ['VC', '1', 'Saint Vincent and the Grenadines'],
  ['WS', '685', 'Samoa'],
  ['SM', '378', 'San Marino'],
  ['ST', '239', 'São Tomé and Príncipe'],
  ['SA', '966', 'Saudi Arabia'],
  ['SN', '221', 'Senegal'],
  ['RS', '381', 'Serbia'],
  ['SC', '248', 'Seychelles'],
  ['SL', '232', 'Sierra Leone'],
  ['SG', '65', 'Singapore'],
  ['SK', '421', 'Slovakia'],
  ['SI', '386', 'Slovenia'],
  ['SB', '677', 'Solomon Islands'],
  ['SO', '252', 'Somalia'],
  ['ZA', '27', 'South Africa'],
  ['KR', '82', 'South Korea'],
  ['SS', '211', 'South Sudan'],
  ['ES', '34', 'Spain'],
  ['LK', '94', 'Sri Lanka'],
  ['SD', '249', 'Sudan'],
  ['SR', '597', 'Suriname'],
  ['SE', '46', 'Sweden'],
  ['CH', '41', 'Switzerland'],
  ['SY', '963', 'Syria'],
  ['TW', '886', 'Taiwan'],
  ['TJ', '992', 'Tajikistan'],
  ['TZ', '255', 'Tanzania'],
  ['TH', '66', 'Thailand'],
  ['TL', '670', 'Timor-Leste'],
  ['TG', '228', 'Togo'],
  ['TO', '676', 'Tonga'],
  ['TT', '1', 'Trinidad and Tobago'],
  ['TN', '216', 'Tunisia'],
  ['TR', '90', 'Turkey'],
  ['TM', '993', 'Turkmenistan'],
  ['TV', '688', 'Tuvalu'],
  ['UG', '256', 'Uganda'],
  ['UA', '380', 'Ukraine'],
  ['AE', '971', 'United Arab Emirates'],
  ['GB', '44', 'United Kingdom'],
  ['US', '1', 'United States'],
  ['UY', '598', 'Uruguay'],
  ['UZ', '998', 'Uzbekistan'],
  ['VU', '678', 'Vanuatu'],
  ['VA', '379', 'Vatican City'],
  ['VE', '58', 'Venezuela'],
  ['VN', '84', 'Vietnam'],
  ['YE', '967', 'Yemen'],
  ['ZM', '260', 'Zambia'],
  ['ZW', '263', 'Zimbabwe'],
];

export const COUNTRY_CODES: readonly CountryCodeOption[] = RAW_COUNTRIES.map(([iso, dialCode, name]) => ({
  iso,
  dialCode,
  name,
  flag: flagOfRegion(iso),
}));

const COUNTRY_BY_ISO = new Map<string, CountryCodeOption>(COUNTRY_CODES.map(c => [c.iso, c]));

export function getCountryByIso(iso: string | null | undefined): CountryCodeOption | undefined {
  if (!iso) return undefined;
  return COUNTRY_BY_ISO.get(iso.toUpperCase());
}

export function getDialCodeForIso(iso: string | null | undefined): string {
  return getCountryByIso(iso)?.dialCode ?? '';
}

const displayNamesCache = new Map<string, Intl.DisplayNames | null>();

function getRegionDisplayNames(locale: string): Intl.DisplayNames | null {
  if (displayNamesCache.has(locale)) return displayNamesCache.get(locale) ?? null;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const dn = new Intl.DisplayNames([locale], { type: 'region' });
      displayNamesCache.set(locale, dn);
      return dn;
    }
  } catch {
    // Unsupported locale or runtime without Intl.DisplayNames
  }
  displayNamesCache.set(locale, null);
  return null;
}

/** Localizes a country's display name for the active dashboard language, falling back to English. */
export function getLocalizedCountryName(country: CountryCodeOption, locale?: string): string {
  if (!locale) return country.name;
  try {
    return getRegionDisplayNames(locale)?.of(country.iso) || country.name;
  } catch {
    return country.name;
  }
}

// Primary region fallback for language-only browser tags (e.g. 'hi', 'id', 'de').
const LANGUAGE_PRIMARY_REGION: Record<string, string> = {
  ar: 'SA',
  bn: 'BD',
  de: 'DE',
  es: 'ES',
  fr: 'FR',
  he: 'IL',
  hi: 'IN',
  id: 'ID',
  it: 'IT',
  ja: 'JP',
  ko: 'KR',
  ms: 'MY',
  nl: 'NL',
  pl: 'PL',
  pt: 'BR',
  ru: 'RU',
  te: 'IN',
  th: 'TH',
  tr: 'TR',
  uk: 'UA',
  vi: 'VN',
  zh: 'CN',
};

// Common IANA timezones → ISO region, used when browser language is regionless (e.g. 'en').
const TIMEZONE_TO_REGION: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Jakarta': 'ID',
  'Asia/Makassar': 'ID',
  'Asia/Jayapura': 'ID',
  'Asia/Singapore': 'SG',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Manila': 'PH',
  'Asia/Bangkok': 'TH',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Karachi': 'PK',
  'Asia/Dhaka': 'BD',
  'Asia/Colombo': 'LK',
  'Asia/Kathmandu': 'NP',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Shanghai': 'CN',
  'Asia/Hong_Kong': 'HK',
  'Asia/Taipei': 'TW',
  'Asia/Jerusalem': 'IL',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Amsterdam': 'NL',
  'Europe/Istanbul': 'TR',
  'Europe/Warsaw': 'PL',
  'Europe/Moscow': 'RU',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ',
  'Africa/Cairo': 'EG',
  'Africa/Lagos': 'NG',
  'Africa/Johannesburg': 'ZA',
  'Africa/Nairobi': 'KE',
};

function regionFromLocaleTag(tag: string): string | null {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Locale === 'function') {
      const region = new Intl.Locale(tag).region;
      if (region && COUNTRY_BY_ISO.has(region.toUpperCase())) {
        return region.toUpperCase();
      }
    }
  } catch {
    // Fall through to regex parsing
  }
  const match = tag.match(/[-_]([A-Za-z]{2})(?:[-_]|$)/);
  if (match) {
    const iso = match[1].toUpperCase();
    if (COUNTRY_BY_ISO.has(iso)) return iso;
  }
  return null;
}

/**
 * Auto-detects the default ISO country code from browser locale (`navigator.languages` / `navigator.language`)
 * and IANA timezone (helpful when browser language is regionless `'en'`). Falls back to `'US'`.
 */
export function detectDefaultCountryIso(
  locales?: readonly string[],
  timeZone?: string,
): string {
  const tags =
    locales ??
    (typeof navigator !== 'undefined'
      ? navigator.languages?.length
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : []
      : []);

  // 1. Prefer an explicit region subtag from browser languages (e.g. 'en-IN', 'pt-BR', 'id-ID').
  for (const tag of tags) {
    const region = regionFromLocaleTag(tag);
    if (region) return region;
  }

  // 2. If browser languages have no region subtag, check the IANA timezone (e.g. 'Asia/Kolkata' → 'IN').
  const tz =
    timeZone ??
    (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        return undefined;
      }
    })();
  if (tz && TIMEZONE_TO_REGION[tz] && COUNTRY_BY_ISO.has(TIMEZONE_TO_REGION[tz])) {
    return TIMEZONE_TO_REGION[tz];
  }

  // 3. Fall back to the primary region of the first language tag (e.g. 'hi' → 'IN', 'id' → 'ID').
  for (const tag of tags) {
    const lang = tag.split(/[-_]/)[0]?.toLowerCase();
    if (lang && LANGUAGE_PRIMARY_REGION[lang] && COUNTRY_BY_ISO.has(LANGUAGE_PRIMARY_REGION[lang])) {
      return LANGUAGE_PRIMARY_REGION[lang];
    }
  }

  return 'US';
}

/**
 * Combines a selected country dial code (e.g. '91') with a user-typed phone input into bare E.164 digits.
 *
 * - If the input already carries an international prefix (`+` or `00`), it is normalized as-is without
 *   prepending `dialCode` so pasted international numbers are never double-prefixed.
 * - If `dialCode` is empty (manual / no prefix mode), returns normalized digits as-is.
 * - Otherwise strips a single leading domestic trunk `0` before prepending `dialCode`.
 */
export function combineCountryCodeAndNumber(dialCode: string, rawInput: string): string {
  const normalized = normalizePhoneText(rawInput).trim();
  if (!normalized) return '';
  const digitsOnly = normalized.replace(/[^0-9]/g, '');
  if (!digitsOnly) return '';

  const isExplicitInternational = normalized.startsWith('+') || digitsOnly.startsWith('00');
  if (isExplicitInternational || !dialCode) {
    return normalizePhoneDigits(normalized);
  }

  // Strip a single leading domestic trunk '0' (e.g. '09876543210' → '9876543210').
  const localDigits = digitsOnly.length > 1 && digitsOnly.startsWith('0') ? digitsOnly.slice(1) : digitsOnly;
  return `${dialCode}${localDigits}`;
}
