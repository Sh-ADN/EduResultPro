import React from 'react';
import type { ConsiderationCategory } from '../types/student';
import { Search, X, Check, ArrowDownWideNarrow, RotateCcw } from 'lucide-react';
import { clsx } from 'clsx';
import { toBengaliNum } from '../utils/bengali';

interface CategoryStatsStickyBarProps {
  stats: {
    all: number;
    merit: number;
    first_consideration: number;
    second_consideration: number;
    special_consideration: number;
    not_passed: number;
    pending: number;
  };
  activeFilter: ConsiderationCategory;
  onSelectFilter: (category: ConsiderationCategory) => void;
  selectedSection: string;
  onSectionChange: (section: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  isClass10?: boolean;
}

export default function CategoryStatsStickyBar({
  stats,
  activeFilter,
  onSelectFilter,
  selectedSection,
  onSectionChange,
  searchQuery,
  onSearchChange,
  isClass10 = false,
}: CategoryStatsStickyBarProps) {
  const isConsiderationFilterActive =
    activeFilter === 'merit' ||
    activeFilter === 'first_consideration' ||
    activeFilter === 'second_consideration' ||
    activeFilter === 'special_consideration' ||
    activeFilter === 'not_passed';

  const categoryCards = [
    {
      id: 'merit' as ConsiderationCategory,
      label: 'মেধাতালিকা',
      subtitle: 'মেধাতালিকা (০ ফেইল)',
      count: stats.merit,
      bengaliCount: toBengaliNum(stats.merit),
      bgColor: 'bg-emerald-100/90 dark:bg-emerald-950/80',
      borderColor: 'border-emerald-500 dark:border-emerald-600',
      textColor: 'text-emerald-950 dark:text-emerald-100',
      labelColor: 'text-emerald-950 dark:text-emerald-200',
      activeRing: 'ring-3 ring-emerald-600 ring-offset-2 dark:ring-offset-gray-900 shadow-md scale-[1.02]',
    },
    {
      id: 'first_consideration' as ConsiderationCategory,
      label: '১ম বিবেচনা',
      subtitle: '১ম বিবেচনা (১ ফেইল)',
      count: stats.first_consideration,
      bengaliCount: toBengaliNum(stats.first_consideration),
      bgColor: 'bg-sky-100/90 dark:bg-sky-950/80',
      borderColor: 'border-sky-500 dark:border-sky-600',
      textColor: 'text-sky-950 dark:text-sky-100',
      labelColor: 'text-sky-950 dark:text-sky-200',
      activeRing: 'ring-3 ring-sky-600 ring-offset-2 dark:ring-offset-gray-900 shadow-md scale-[1.02]',
    },
    {
      id: 'second_consideration' as ConsiderationCategory,
      label: '২য় বিবেচনা',
      subtitle: '২য় বিবেচনা (২ ফেইল)',
      count: stats.second_consideration,
      bengaliCount: toBengaliNum(stats.second_consideration),
      bgColor: 'bg-amber-100/90 dark:bg-amber-950/80',
      borderColor: 'border-amber-500 dark:border-amber-600',
      textColor: 'text-amber-950 dark:text-amber-100',
      labelColor: 'text-amber-950 dark:text-amber-200',
      activeRing: 'ring-3 ring-amber-600 ring-offset-2 dark:ring-offset-gray-900 shadow-md scale-[1.02]',
    },
    {
      id: 'special_consideration' as ConsiderationCategory,
      label: 'বিশেষ বিবেচনা',
      subtitle: 'বিশেষ বিবেচনা (≥৩ ফেইল)',
      count: stats.special_consideration,
      bengaliCount: toBengaliNum(stats.special_consideration),
      bgColor: 'bg-rose-100/90 dark:bg-rose-950/80',
      borderColor: 'border-rose-500 dark:border-rose-600',
      textColor: 'text-rose-950 dark:text-rose-100',
      labelColor: 'text-rose-950 dark:text-rose-200',
      activeRing: 'ring-3 ring-rose-600 ring-offset-2 dark:ring-offset-gray-900 shadow-md scale-[1.02]',
    },
  ];

  const handleCardClick = (id: ConsiderationCategory) => {
    if (activeFilter === id) {
      onSelectFilter('all');
    } else {
      onSelectFilter(id);
    }
  };

  return (
    <div
      className="sticky top-11 sm:top-12 z-20 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-md pb-1.5 pt-1 -mx-1 px-1 sm:mx-0 sm:px-0 transition-all duration-200 border-b-2 border-slate-300 dark:border-slate-700"
      role="region"
      aria-label="ফলাফলের সংক্ষিপ্ত হিসাব ও রোল খোঁজার প্যানেল"
    >
      {/* Top Row: Section Switcher + Quick Stats + Search Input */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          {/* Section Tabs */}
          <div className="flex items-center gap-1 bg-gray-200 dark:bg-gray-800 p-0.5 rounded-lg border border-gray-300 dark:border-gray-700">
            <button
              type="button"
              onClick={() => onSectionChange('A')}
              className={clsx(
                'min-h-[40px] px-3 py-1.5 text-xs font-black rounded-md transition-all duration-150 cursor-pointer',
                selectedSection === 'A'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white'
              )}
            >
              {isClass10 ? "শাখা 'ক'" : 'শাখা ক'}
            </button>
            <button
              type="button"
              onClick={() => onSectionChange('B')}
              className={clsx(
                'min-h-[40px] px-3 py-1.5 text-xs font-black rounded-md transition-all duration-150 cursor-pointer',
                selectedSection === 'B'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white'
              )}
            >
              {isClass10 ? "শাখা 'খ'" : 'শাখা খ'}
            </button>
          </div>

          {/* Quick info: Completed vs Pending */}
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-900 dark:text-gray-100">
            <span>
              মোট: <strong className="text-gray-950 dark:text-white font-black">{toBengaliNum(stats.all)}</strong>
            </span>
            <span className="text-gray-600 dark:text-gray-400">•</span>
            <button
              type="button"
              onClick={() => onSelectFilter(activeFilter === 'pending' ? 'all' : 'pending')}
              className={clsx(
                'min-h-[40px] px-2.5 py-1 rounded-md transition-colors cursor-pointer border',
                activeFilter === 'pending'
                  ? 'bg-slate-900 text-white font-black border-slate-950'
                  : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-slate-400 dark:border-slate-600 font-bold hover:bg-slate-100'
              )}
              title="অসম্পূর্ণ বা বাকি শিক্ষার্থীদের দেখতে ট্যাপ করুন"
            >
              বাকি: <strong>{toBengaliNum(stats.pending)}</strong>
            </button>
            {(stats.not_passed > 0 || activeFilter === 'not_passed') && (
              <button
                type="button"
                onClick={() => onSelectFilter(activeFilter === 'not_passed' ? 'all' : 'not_passed')}
                className={clsx(
                  'min-h-[40px] px-2.5 py-1 rounded-md transition-colors cursor-pointer border',
                  activeFilter === 'not_passed'
                    ? 'bg-rose-700 text-white font-black border-rose-800'
                    : 'bg-rose-50 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200 border-rose-300 dark:border-rose-700 font-bold hover:bg-rose-100'
                )}
                title="অনুত্তীর্ণ শিক্ষার্থীদের দেখতে ট্যাপ করুন"
              >
                অনুত্তীর্ণ: <strong>{toBengaliNum(stats.not_passed)}</strong>
              </button>
            )}
            {activeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectFilter('all')}
                className="min-h-[40px] flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline cursor-pointer px-1.5 font-extrabold"
              >
                <RotateCcw size={12} />
                সকল
              </button>
            )}
          </div>
        </div>

        {/* Compact Search Input */}
        <div className="relative flex-1 min-w-[170px] sm:max-w-xs">
          <label htmlFor="entry-search-roll" className="sr-only">
            রোল নম্বর দিয়ে খুঁজুন
          </label>
          <div className="relative flex items-center w-full rounded-lg border-2 border-gray-400 dark:border-gray-500 bg-white dark:bg-gray-800 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-300 dark:focus-within:ring-blue-800 transition-all">
            <Search
              className="absolute left-2.5 text-gray-700 dark:text-gray-300 pointer-events-none"
              size={15}
            />
            <input
              id="entry-search-roll"
              type="text"
              placeholder="রোল খুঁজুন..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full min-h-[40px] h-10 pl-8 pr-10 bg-transparent text-gray-950 dark:text-gray-50 placeholder:text-gray-600 dark:placeholder:text-gray-400 text-xs sm:text-sm font-bold rounded-lg"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="সার্চ মুছুন"
                className="absolute right-0.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-gray-600 hover:text-black dark:text-gray-300 dark:hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Compact 4 Consideration Category Cards */}
      <div
        className="grid grid-cols-4 gap-1.5 sm:gap-2"
        role="group"
        aria-label="ফলাফল ক্যাটাগরি ফিল্টার"
      >
        {categoryCards.map((card) => {
          const isSelected = activeFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handleCardClick(card.id)}
              aria-pressed={isSelected}
              aria-label={`${card.label}: ${toBengaliNum(card.count)} জন`}
              className={clsx(
                'relative flex flex-col sm:flex-row items-center justify-center sm:justify-between min-h-[44px] py-1.5 px-1.5 sm:px-3 rounded-xl border-2 transition-all duration-150 cursor-pointer select-none gap-0.5 sm:gap-2 shadow-xs',
                card.bgColor,
                card.borderColor,
                isSelected
                  ? 'ring-2 ring-blue-700 dark:ring-blue-400 shadow-sm scale-[1.01]'
                  : 'hover:brightness-95'
              )}
            >
              <span
                className={clsx(
                  'text-xs font-black leading-tight truncate max-w-full',
                  card.labelColor
                )}
              >
                {card.label}
              </span>
              <span
                className={clsx(
                  'text-xs sm:text-sm font-black tabular-nums shrink-0',
                  card.textColor
                )}
              >
                {card.bengaliCount}
              </span>
              {isSelected && (
                <Check size={12} className={card.textColor} strokeWidth={3} />
              )}
            </button>
          );
        })}
      </div>

      {/* Active Filter Notification Strip */}
      {isConsiderationFilterActive && (
        <div className="flex items-center justify-between text-xs mt-1 px-1 text-gray-700 dark:text-gray-300">
          <div className="flex items-center gap-1">
            <span className="font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1">
              <ArrowDownWideNarrow size={13} />
              {activeFilter === 'not_passed'
                ? 'অনুত্তীর্ণ'
                : categoryCards.find((c) => c.id === activeFilter)?.label}
              :
            </span>
            <span>মেধাক্রম অনুযায়ী সাজানো</span>
          </div>
          <button
            type="button"
            onClick={() => onSelectFilter('all')}
            className="min-h-[40px] px-2 text-red-600 hover:text-red-800 dark:text-red-400 font-semibold cursor-pointer"
          >
            মুছুন ✕
          </button>
        </div>
      )}
    </div>
  );
}
