import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ChevronDown, Check, X, User } from 'lucide-react';

interface CustomerNameAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
  placeholder?: string;
  accent?: 'indigo' | 'teal';
  defaultResetValue?: string;
  isMyanmar?: boolean;
}

const GENERIC_NAMES = new Set(['အထွေထွေ', 'အထွေထွေ (General)', 'General']);

export const CustomerNameAutocomplete: React.FC<CustomerNameAutocompleteProps> = ({
  value,
  onChange,
  suggestions,
  placeholder = 'ဦးကျော် / မလှ',
  accent = 'indigo',
  defaultResetValue = '',
  isMyanmar = true
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [openUpward, setOpenUpward] = useState(false);

  const filteredSuggestions = useMemo(() => {
    const unique = Array.from(
      new Set(suggestions.map((s) => s.trim()).filter((s) => s && !GENERIC_NAMES.has(s)))
    );

    const query = value.trim();
    if (!isFiltering || !query || GENERIC_NAMES.has(query)) {
      return unique;
    }

    const qLower = query.toLowerCase();
    const startsWith: string[] = [];
    const contains: string[] = [];

    for (const name of unique) {
      const nLower = name.toLowerCase();
      if (nLower.startsWith(qLower)) {
        startsWith.push(name);
      } else if (nLower.includes(qLower)) {
        contains.push(name);
      }
    }

    return [...startsWith, ...contains];
  }, [suggestions, value, isFiltering]);

  const updateDirection = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const win = el.ownerDocument?.defaultView || window;
    const rect = el.getBoundingClientRect();
    const spaceBelow = win.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setOpenUpward(spaceBelow < 190 && spaceAbove > spaceBelow);
  }, []);

  // Attach outside-click listener on ownerDocument so Document Picture-in-Picture pop-up windows work properly
  useEffect(() => {
    if (!isOpen) return;
    const doc = containerRef.current?.ownerDocument || document;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setIsOpen(false);
        setIsFiltering(false);
        setHighlightedIndex(-1);
      }
    };

    doc.addEventListener('mousedown', handlePointerDown);
    doc.addEventListener('touchstart', handlePointerDown);
    return () => {
      doc.removeEventListener('mousedown', handlePointerDown);
      doc.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen]);

  const handleOpenAndSelectText = (selectText: boolean) => {
    updateDirection();
    setIsFiltering(false);
    setIsOpen(true);
    setHighlightedIndex(-1);
    if (selectText && inputRef.current) {
      const target = inputRef.current;
      target.select();
      setTimeout(() => {
        try {
          if (target.ownerDocument?.activeElement === target) {
            target.select();
          }
        } catch {
          // ignore
        }
      }, 20);
    }
  };

  const handleSelectName = (name: string) => {
    onChange(name);
    setIsOpen(false);
    setIsFiltering(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      if (filteredSuggestions.length > 0) {
        e.preventDefault();
        updateDirection();
        setIsOpen(true);
        setHighlightedIndex(0);
      }
      return;
    }

    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredSuggestions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredSuggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredSuggestions.length > 0) {
        setHighlightedIndex((prev) =>
          prev <= 0 ? filteredSuggestions.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter' && highlightedIndex >= 0 && filteredSuggestions[highlightedIndex]) {
      e.preventDefault();
      handleSelectName(filteredSuggestions[highlightedIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setIsFiltering(false);
      setHighlightedIndex(-1);
    }
  };

  const focusBorderClass =
    accent === 'teal'
      ? 'focus:border-teal-500'
      : 'focus:border-indigo-500';
  const activeItemClass =
    accent === 'teal'
      ? 'bg-teal-50 text-teal-900'
      : 'bg-indigo-50 text-indigo-900';
  const checkColorClass =
    accent === 'teal' ? 'text-teal-600' : 'text-indigo-600';

  const trimmedValue = value.trim();
  const showResetBtn = Boolean(trimmedValue && trimmedValue !== defaultResetValue);
  const canShowMenu = isOpen && (filteredSuggestions.length > 0 || (defaultResetValue && trimmedValue !== defaultResetValue));

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            updateDirection();
            setIsFiltering(true);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={() => handleOpenAndSelectText(true)}
          onClick={() => handleOpenAndSelectText(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={canShowMenu}
          aria-autocomplete="list"
          className={`w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl pl-3 pr-14 py-2 text-xs font-medium text-slate-900 outline-none ${focusBorderClass} transition-colors shadow-2xs`}
        />

        <div className="absolute right-1.5 flex items-center gap-0.5">
          {showResetBtn && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(defaultResetValue);
                setIsFiltering(false);
                updateDirection();
                setIsOpen(true);
                inputRef.current?.focus();
              }}
              aria-label={isMyanmar ? 'အမည်ရှင်းမည်' : 'Clear name'}
              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                setIsFiltering(false);
              } else {
                updateDirection();
                setIsFiltering(false);
                setIsOpen(true);
                inputRef.current?.focus();
              }
            }}
            aria-label={isMyanmar ? 'ထိုးသားအမည်များ ရွေးရန်' : 'Toggle customer list'}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {canShowMenu && (
        <div
          className={`absolute left-0 right-0 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden ${
            openUpward ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-bold text-slate-500">
            <span className="flex items-center gap-1">
              <User className="w-3 h-3 text-slate-400" />
              {isMyanmar ? `ထိုးသားအမည် ရွေးရန် (${filteredSuggestions.length})` : `Select Customer (${filteredSuggestions.length})`}
            </span>
            {defaultResetValue && trimmedValue !== defaultResetValue && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelectName(defaultResetValue)}
                className="text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer"
              >
                {defaultResetValue}
              </button>
            )}
          </div>

          <div className="max-h-48 overflow-y-auto py-1">
            {filteredSuggestions.map((name, idx) => {
              const isSelected = trimmedValue === name;
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={name}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectName(name)}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  className={`w-full text-left px-3 py-2 text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isHighlighted || isSelected
                      ? activeItemClass
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{name}</span>
                  {isSelected && <Check className={`w-3.5 h-3.5 shrink-0 ${checkColorClass}`} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
