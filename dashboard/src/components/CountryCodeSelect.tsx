import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Globe, Search } from 'lucide-react';
import {
  COUNTRY_CODES,
  getCountryByIso,
  getLocalizedCountryName,
  type CountryCodeOption,
} from '../utils/countryCodes';
import './CountryCodeSelect.css';

export interface CountryCodeSelectProps {
  /** Selected ISO 3166-1 alpha-2 country code (e.g. 'IN', 'US'), or '' for no prefix. */
  value: string;
  onChange: (iso: string) => void;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  /** Allow choosing an empty "No prefix" option for typing full international numbers. Default true. */
  allowNone?: boolean;
  /** Compact trigger styling for tighter layouts (e.g. New Chat, Group Info). */
  compact?: boolean;
}


interface CountryCodeLabels {
  countryCode: string;
  none: string;
  autoShort: string;
  searchPlaceholder: string;
  noMatch: string;
  autoPrefix: (code: string) => string;
}

const LABELS: Record<string, CountryCodeLabels> = {
  en: {
    countryCode: 'Country code',
    none: 'None (full number)',
    autoShort: 'Auto',
    searchPlaceholder: 'Search country or code...',
    noMatch: 'No matching country',
    autoPrefix: c => `Auto-prefix +${c} for 10-digit numbers`,
  },
  ar: {
    countryCode: 'رمز الدولة',
    none: 'بدون بادئة (الرقم الكامل)',
    autoShort: 'تلقائي',
    searchPlaceholder: 'ابحث عن الدولة أو الرمز...',
    noMatch: 'لا توجد دولة مطابقة',
    autoPrefix: c => `إضافة البادئة +${c} تلقائيًا للأرقام المكوّنة من 10 خانات`,
  },
  de: {
    countryCode: 'Ländervorwahl',
    none: 'Keine (vollständige Nummer)',
    autoShort: 'Auto',
    searchPlaceholder: 'Land oder Vorwahl suchen...',
    noMatch: 'Kein passendes Land',
    autoPrefix: c => `+${c} bei 10-stelligen Nummern automatisch voranstellen`,
  },
  es: {
    countryCode: 'Código de país',
    none: 'Ninguno (número completo)',
    autoShort: 'Auto',
    searchPlaceholder: 'Buscar país o código...',
    noMatch: 'Ningún país coincide',
    autoPrefix: c => `Añadir automáticamente el prefijo +${c} a los números de 10 dígitos`,
  },
  fr: {
    countryCode: 'Indicatif pays',
    none: 'Aucun (numéro complet)',
    autoShort: 'Auto',
    searchPlaceholder: 'Rechercher un pays ou un indicatif...',
    noMatch: 'Aucun pays correspondant',
    autoPrefix: c => `Préfixer automatiquement par +${c} les numéros à 10 chiffres`,
  },
  he: {
    countryCode: 'קידומת מדינה',
    none: 'ללא (מספר מלא)',
    autoShort: 'אוטו',
    searchPlaceholder: 'חפש מדינה או קידומת...',
    noMatch: 'לא נמצאה מדינה תואמת',
    autoPrefix: c => `הוספה אוטומטית של הקידומת +${c} למספרים בני 10 ספרות`,
  },
  hi: {
    countryCode: 'देश कोड',
    none: 'कोई नहीं (पूरा नंबर)',
    autoShort: 'ऑटो',
    searchPlaceholder: 'देश या कोड खोजें...',
    noMatch: 'कोई देश नहीं मिला',
    autoPrefix: c => `10 अंकों वाले नंबरों में अपने आप +${c} जोड़ें`,
  },
  id: {
    countryCode: 'Kode negara',
    none: 'Tanpa awalan (nomor lengkap)',
    autoShort: 'Otomatis',
    searchPlaceholder: 'Cari negara atau kode...',
    noMatch: 'Tidak ada negara yang cocok',
    autoPrefix: c => `Tambahkan awalan +${c} otomatis untuk nomor 10 digit`,
  },
  it: {
    countryCode: 'Prefisso internazionale',
    none: 'Nessuno (numero completo)',
    autoShort: 'Auto',
    searchPlaceholder: 'Cerca paese o prefisso...',
    noMatch: 'Nessun paese corrispondente',
    autoPrefix: c => `Aggiungi automaticamente il prefisso +${c} ai numeri di 10 cifre`,
  },
  ko: {
    countryCode: '국가 코드',
    none: '없음 (전체 번호)',
    autoShort: '자동',
    searchPlaceholder: '국가 또는 코드 검색...',
    noMatch: '일치하는 국가 없음',
    autoPrefix: c => `10자리 번호 앞에 +${c} 자동 추가`,
  },
  'pt-BR': {
    countryCode: 'Código do país',
    none: 'Nenhum (número completo)',
    autoShort: 'Auto',
    searchPlaceholder: 'Buscar país ou código...',
    noMatch: 'Nenhum país encontrado',
    autoPrefix: c => `Adicionar automaticamente o prefixo +${c} a números de 10 dígitos`,
  },
  te: {
    countryCode: 'దేశం కోడ్',
    none: 'ఏదీ లేదు (పూర్తి నంబర్)',
    autoShort: 'ఆటో',
    searchPlaceholder: 'దేశం లేదా కోడ్ శోధించండి...',
    noMatch: 'సరిపోయే దేశం లేదు',
    autoPrefix: c => `10 అంకెల నంబర్లకు స్వయంచాలకంగా +${c} జోడించండి`,
  },
  tr: {
    countryCode: 'Ülke kodu',
    none: 'Yok (tam numara)',
    autoShort: 'Oto',
    searchPlaceholder: 'Ülke veya kod ara...',
    noMatch: 'Eşleşen ülke yok',
    autoPrefix: c => `10 basamaklı numaraların başına otomatik olarak +${c} ekle`,
  },
  'zh-CN': {
    countryCode: '国家/地区代码',
    none: '无（完整号码）',
    autoShort: '自动',
    searchPlaceholder: '搜索国家/地区或代码...',
    noMatch: '没有匹配的国家/地区',
    autoPrefix: c => `为 10 位号码自动添加前缀 +${c}`,
  },
  'zh-HK': {
    countryCode: '國家/地區代碼',
    none: '無（完整號碼）',
    autoShort: '自動',
    searchPlaceholder: '搜尋國家/地區或代碼...',
    noMatch: '沒有符合的國家/地區',
    autoPrefix: c => `為 10 位號碼自動加上前綴 +${c}`,
  },
};

export function getCountryCodeLabels(locale?: string): CountryCodeLabels {
  if (!locale) return LABELS.en;
  if (LABELS[locale]) return LABELS[locale];
  const base = locale.split('-')[0];
  return LABELS[base] ?? LABELS.en;
}

interface DropdownItem {
  iso: string;
  dialCode: string;
  label: string;
  flag: string;
  searchText: string;
}

export function CountryCodeSelect({
  value,
  onChange,
  disabled = false,
  id,
  ariaLabel,
  allowNone = true,
  compact = false,
}: CountryCodeSelectProps) {
  const { t, i18n } = useTranslation();
  const listId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const locale = i18n.resolvedLanguage || i18n.language || 'en';
  const labels = getCountryCodeLabels(locale);
  const resolvedAriaLabel = ariaLabel || labels.countryCode;

  const allItems = useMemo<DropdownItem[]>(() => {
    const countries = COUNTRY_CODES.map((c: CountryCodeOption) => {
      const localized = getLocalizedCountryName(c, locale);
      return {
        iso: c.iso,
        dialCode: c.dialCode,
        label: localized,
        flag: c.flag,
        searchText: `${localized} ${c.name} ${c.iso} +${c.dialCode} ${c.dialCode}`.toLowerCase(),
      };
    }).sort((a, b) => a.label.localeCompare(b.label, locale));

    if (!allowNone) return countries;
    const noneLabel = labels.none;
    return [
      {
        iso: '',
        dialCode: '',
        label: noneLabel,
        flag: '',
        searchText: `${noneLabel} none manual full international`.toLowerCase(),
      },
      ...countries,
    ];
  }, [locale, allowNone, labels.none]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allItems;
    const qNoPlus = q.startsWith('+') ? q.slice(1) : q;
    return allItems.filter(item => item.searchText.includes(q) || (qNoPlus && item.dialCode.startsWith(qNoPlus)));
  }, [allItems, search]);

  const selectedCountry = getCountryByIso(value);
  const selectedSummary = selectedCountry
    ? `${getLocalizedCountryName(selectedCountry, locale)} (+${selectedCountry.dialCode})`
    : labels.none;

  const close = useCallback((returnFocus = true) => {
    setIsOpen(false);
    setSearch('');
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const open = useCallback(() => {
    if (disabled) return;
    setIsOpen(true);
    setSearch('');
    const idx = allItems.findIndex(item => item.iso === value);
    setFocusedIndex(idx >= 0 ? idx : 0);
  }, [disabled, allItems, value]);

  const selectItem = useCallback(
    (iso: string) => {
      onChange(iso);
      close(true);
    },
    [onChange, close],
  );

  // Focus the search input when opened.
  useEffect(() => {
    if (!isOpen) return;
    const raf = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [isOpen]);

  // Close on outside click.
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        close(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, close]);

  // Keep focused option scrolled into view.
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLButtonElement>(`[data-index="${focusedIndex}"]`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [isOpen, focusedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
      return;
    }

    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        close(true);
        break;
      case 'ArrowDown':
        e.preventDefault();
        setFocusedIndex(prev => (filteredItems.length ? (prev + 1) % filteredItems.length : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setFocusedIndex(prev =>
          filteredItems.length ? (prev - 1 + filteredItems.length) % filteredItems.length : 0,
        );
        break;
      case 'Home':
        if (document.activeElement !== searchRef.current) {
          e.preventDefault();
          setFocusedIndex(0);
        }
        break;
      case 'End':
        if (document.activeElement !== searchRef.current) {
          e.preventDefault();
          setFocusedIndex(Math.max(0, filteredItems.length - 1));
        }
        break;
      case 'Enter':
        e.preventDefault();
        if (filteredItems[focusedIndex]) {
          selectItem(filteredItems[focusedIndex].iso);
        }
        break;
      case 'Tab':
        close(false);
        break;
    }
  };

  return (
    <div
      className={`country-code-select ${compact ? 'compact' : ''}`}
      ref={containerRef}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="country-code-trigger"
        disabled={disabled}
        onClick={() => (isOpen ? close(true) : open())}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-label={t('common.joinedName', { first: resolvedAriaLabel, second: selectedSummary })}
      >
        {selectedCountry ? (
          <>
            <span className="country-code-flag" aria-hidden="true">
              {selectedCountry.flag}
            </span>
            <bdi dir="ltr" className="country-code-dial">
              +{selectedCountry.dialCode}
            </bdi>
          </>
        ) : (
          <>
            <Globe size={15} className="country-code-globe" aria-hidden="true" />
            <span className="country-code-dial">{labels.autoShort}</span>
          </>
        )}
        <ChevronDown size={14} className={`country-code-chevron ${isOpen ? 'open' : ''}`} aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="country-code-popover" role="dialog" aria-label={resolvedAriaLabel}>
          <div className="country-code-search-wrap">
            <Search size={14} className="country-code-search-icon" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              className="country-code-search"
              placeholder={labels.searchPlaceholder}
              aria-label={labels.searchPlaceholder}
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setFocusedIndex(0);
              }}
            />
          </div>
          <div id={listId} className="country-code-list" ref={listRef} role="listbox" aria-label={resolvedAriaLabel}>
            {filteredItems.length === 0 ? (
              <div className="country-code-empty">{labels.noMatch}</div>
            ) : (
              filteredItems.map((item, idx) => {
                const isSelected = item.iso === value;
                return (
                  <button
                    key={item.iso || '__none__'}
                    type="button"
                    data-index={idx}
                    role="option"
                    aria-selected={isSelected}
                    className={`country-code-option ${isSelected ? 'selected' : ''} ${idx === focusedIndex ? 'focused' : ''}`}
                    onClick={() => selectItem(item.iso)}
                    onMouseEnter={() => setFocusedIndex(idx)}
                    tabIndex={-1}
                  >
                    <span className="country-code-option-flag" aria-hidden="true">
                      {item.flag || <Globe size={14} />}
                    </span>
                    <span className="country-code-option-name">{item.label}</span>
                    {item.dialCode && (
                      <bdi dir="ltr" className="country-code-option-dial">
                        +{item.dialCode}
                      </bdi>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default CountryCodeSelect;
