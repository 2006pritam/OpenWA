import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COUNTRY_CODES,
  combineCountryCodeAndNumber,
  detectDefaultCountryIso,
  getCountryByIso,
  getDialCodeForIso,
} from './countryCodes.ts';

test('COUNTRY_CODES contains unique ISO codes with numeric dial codes and flags', () => {
  const seen = new Set<string>();
  for (const country of COUNTRY_CODES) {
    assert.match(country.iso, /^[A-Z]{2}$/);
    assert.match(country.dialCode, /^[0-9]{1,3}$/);
    assert.ok(country.name.length > 0);
    assert.ok(country.flag.length > 0);
    assert.ok(!seen.has(country.iso), `Duplicate ISO code: ${country.iso}`);
    seen.add(country.iso);
  }
  assert.equal(getDialCodeForIso('IN'), '91');
  assert.equal(getDialCodeForIso('us'), '1');
  assert.equal(getCountryByIso('ID')?.dialCode, '62');
  assert.equal(getDialCodeForIso(''), '');
});

test('detectDefaultCountryIso resolves region subtags, timezone fallback, and language fallback', () => {
  assert.equal(detectDefaultCountryIso(['en-IN'], 'UTC'), 'IN');
  assert.equal(detectDefaultCountryIso(['pt-BR', 'en-US'], 'UTC'), 'BR');
  assert.equal(detectDefaultCountryIso(['en'], 'Asia/Kolkata'), 'IN');
  assert.equal(detectDefaultCountryIso(['en'], 'Asia/Jakarta'), 'ID');
  assert.equal(detectDefaultCountryIso(['hi'], 'UTC'), 'IN');
  assert.equal(detectDefaultCountryIso([], 'UTC'), 'US');
});

test('combineCountryCodeAndNumber prepends selected dial code without double-prefixing international inputs', () => {
  assert.equal(combineCountryCodeAndNumber('91', '9876543210'), '919876543210');
  assert.equal(combineCountryCodeAndNumber('91', '09876543210'), '919876543210');
  assert.equal(combineCountryCodeAndNumber('91', '+62 812-3456-7890'), '6281234567890');
  assert.equal(combineCountryCodeAndNumber('91', '0044 7700 900123'), '447700900123');
  assert.equal(combineCountryCodeAndNumber('', '+91 98765 43210'), '919876543210');
  assert.equal(combineCountryCodeAndNumber('91', '   '), '');
});
