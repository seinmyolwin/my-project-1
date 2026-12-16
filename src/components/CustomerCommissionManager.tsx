import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Trash2, Users, Building2, Percent, Search, ShieldCheck } from 'lucide-react';
import {
  COMMISSION_UPDATED_EVENT,
  CommissionBusinessMode,
  ScopedCommissionRates,
  getCustomerCommissionRatesByMode,
  setCustomerCommissionRates,
  getUplineCommissionRatesByMode,
  setUplineCommissionRates
} from '../utils/commissionUtils';

interface SavedMasterAgent {
  name: string;
  phone?: string;
  commissionRate?: number;
  commissionRatesByMode?: Partial<Record<CommissionBusinessMode, number>>;
}

interface CustomerCommissionManagerProps {
  defaultDownlineRates?: Partial<Record<CommissionBusinessMode, number>>;
  defaultUplineRates?: Partial<Record<CommissionBusinessMode, number>>;
  onUpdateDefaultRate?: (mode: CommissionBusinessMode, rateType: 'downline' | 'upline', rate: number) => void;
  initialBusinessMode?: CommissionBusinessMode;
  fullScreenHub?: boolean;
}

const BUSINESS_TABS: Array<{ id: CommissionBusinessMode; label: string }> = [
  { id: '3d', label: 'အိုးစည်လေး (3D)' },
  { id: '2d', label: 'ဇီးကွက် (2D)' },
  { id: 'football', label: 'ပစ်တိုင်းထောင် (Football)' }
];

export const CustomerCommissionManager: React.FC<CustomerCommissionManagerProps> = ({
  defaultDownlineRates,
  defaultUplineRates,
  onUpdateDefaultRate,
  initialBusinessMode = '3d',
  fullScreenHub = false
}) => {
  const [activeBusiness, setActiveBusiness] = useState<CommissionBusinessMode>(initialBusinessMode);
  const [activeTab, setActiveTab] = useState<'downline' | 'upline'>('downline');
  const [searchQuery, setSearchQuery] = useState('');
  const [downlineRatesByMode, setDownlineRatesByMode] = useState<ScopedCommissionRates>({
    '2d': {},
    '3d': {},
    'football': {}
  });
  const [uplineRatesByMode, setUplineRatesByMode] = useState<ScopedCommissionRates>({
    '2d': {},
    '3d': {},
    'football': {}
  });
  const [savedMasterAgents, setSavedMasterAgents] = useState<SavedMasterAgent[]>([]);
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [defaultRateSavedBadge, setDefaultRateSavedBadge] = useState(false);

  const loadAll = () => {
    setDownlineRatesByMode(getCustomerCommissionRatesByMode());
    setUplineRatesByMode(getUplineCommissionRatesByMode());
    try {
      const raw = localStorage.getItem('shwe_master_agents_list');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedMasterAgents(parsed);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
    const onUpdated = () => loadAll();
    window.addEventListener(COMMISSION_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onUpdated);
  }, []);

  const downlineRates = downlineRatesByMode[activeBusiness] || {};
  const uplineRates = uplineRatesByMode[activeBusiness] || {};
  const currentMap = activeTab === 'downline' ? downlineRates : uplineRates;

  const filteredEntries = useMemo(() => {
    const entries = Object.entries(currentMap);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(([entryName]) => entryName.toLowerCase().includes(q));
  }, [currentMap, searchQuery]);

  const handleAdd = () => {
    const trimmedName = name.trim();
    const parsedRate = parseFloat(rate);
    if (!trimmedName || isNaN(parsedRate) || parsedRate < 0) return;
    const clamped = Math.min(100, parsedRate);

    if (activeTab === 'downline') {
      const updated = { ...downlineRates, [trimmedName]: clamped };
      setCustomerCommissionRates(updated, activeBusiness);
      setDownlineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    } else {
      const updated = { ...uplineRates, [trimmedName]: clamped };
      setUplineCommissionRates(updated, activeBusiness);
      setUplineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    }
    setName('');
    setRate('');
  };

  const handleUpdateInline = (targetName: string, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const val = isNaN(parsed) || parsed < 0 ? 0 : Math.min(100, parsed);
    if (activeTab === 'downline') {
      const updated = { ...downlineRates, [targetName]: val };
      setCustomerCommissionRates(updated, activeBusiness);
      setDownlineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    } else {
      const updated = { ...uplineRates, [targetName]: val };
      setUplineCommissionRates(updated, activeBusiness);
      setUplineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    }
  };

  const handleRemove = (targetName: string) => {
    if (activeTab === 'downline') {
      const updated = { ...downlineRates };
      delete updated[targetName];
      setCustomerCommissionRates(updated, activeBusiness);
      setDownlineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    } else {
      const updated = { ...uplineRates };
      delete updated[targetName];
      setUplineCommissionRates(updated, activeBusiness);
      setUplineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
    }
  };

  const unaddedMasterAgents = useMemo(() => {
    return savedMasterAgents.filter(
      (a) => a.name && uplineRates[a.name.trim()] === undefined
    );
  }, [savedMasterAgents, uplineRates]);

  const handleQuickAddMasterAgent = (agent: SavedMasterAgent) => {
    const trimmed = agent.name.trim();
    if (!trimmed) return;
    const modeRate = agent.commissionRatesByMode?.[activeBusiness];
    const defaultRate =
      typeof modeRate === 'number' && modeRate >= 0
        ? modeRate
        : typeof agent.commissionRate === 'number' && agent.commissionRate >= 0
        ? agent.commissionRate
        : 12;
    const updated = { ...uplineRates, [trimmed]: defaultRate };
    setUplineCommissionRates(updated, activeBusiness);
    setUplineRatesByMode((prev) => ({ ...prev, [activeBusiness]: updated }));
  };

  const isDownline = activeTab === 'downline';
  const activeBusinessLabel = BUSINESS_TABS.find((b) => b.id === activeBusiness)?.label || '';
  const activeDefaultDownline = defaultDownlineRates?.[activeBusiness];
  const activeDefaultUpline = defaultUplineRates?.[activeBusiness];

  const handleDefaultRateChange = (rateType: 'downline' | 'upline', rawVal: string) => {
    if (!onUpdateDefaultRate) return;
    const parsed = parseFloat(rawVal);
    const nextVal = isNaN(parsed) || parsed < 0 ? 0 : Math.min(100, parsed);
    onUpdateDefaultRate(activeBusiness, rateType, nextVal);
    setDefaultRateSavedBadge(true);
    setTimeout(() => setDefaultRateSavedBadge(false), 1800);
  };

  return (
    <div className={`bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4 ${fullScreenHub ? 'p-4 sm:p-6' : 'p-3.5 sm:p-4'}`}>
      {/* Header + Downline/Upline Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
            isDownline ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'
          }`}>
            <Percent className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900">
              ထိုးသားကော် / အထက်ဒိုင်ကော် သတ်မှတ်ချက် (Single Source of Truth)
            </h3>
            <p className="text-[11px] text-slate-500">
              {isDownline
                ? `${activeBusinessLabel} — ဘောင်ချာရိုက်ချိန်နှင့် စာရင်းရှင်းချိန်တွင် အလိုအလျောက် ဆွဲယူတွက်ချက်မည့် ထိုးသား/အောက်လက်ကော်မရှင်`
                : `${activeBusinessLabel} — အထက်ဒိုင်တင်ချိန်နှင့် ရှင်းတမ်းထုတ်ချိန်တွင် အလိုအလျောက် ဆွဲယူတွက်ချက်မည့် အထက်ဒိုင်ကော်မရှင်`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
          <button
            type="button"
            onClick={() => { setActiveTab('downline'); setName(''); setRate(''); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              isDownline
                ? 'bg-amber-500 text-slate-950 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>ထိုးသားကော် ({Object.keys(downlineRates).length})</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('upline'); setName(''); setRate(''); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
              !isDownline
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>အထက်ဒိုင်ကော် ({Object.keys(uplineRates).length})</span>
          </button>
        </div>
      </div>

      {/* Business Mode Switcher (Strictly isolates 2D, 3D, Football rates) */}
      <div className="grid grid-cols-3 gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
        {BUSINESS_TABS.map((tab) => {
          const isActive = activeBusiness === tab.id;
          const count = Object.keys(
            (isDownline ? downlineRatesByMode[tab.id] : uplineRatesByMode[tab.id]) || {}
          ).length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setActiveBusiness(tab.id); setName(''); setRate(''); }}
              className={`py-2 px-3 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                isActive
                  ? tab.id === '2d'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : tab.id === '3d'
                    ? 'bg-indigo-700 text-white shadow-xs'
                    : 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Editable Default Fallback Rates Card (Single Source of Truth for Mode Defaults) */}
      {(typeof activeDefaultDownline === 'number' || typeof activeDefaultUpline === 'number') && (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-slate-700">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong className="text-slate-900">{activeBusinessLabel}</strong> — သီးသန့်အမည် မသတ်မှတ်ထားသူများတွင် အသုံးပြုမည့် မူလနှုန်းထားများ
              </span>
            </div>
            {defaultRateSavedBadge && (
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-lg">
                သိမ်းဆည်းပြီး ✓
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {typeof activeDefaultDownline === 'number' && (
              <div className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                isDownline ? 'bg-amber-50/80 border-amber-300' : 'bg-white border-slate-200'
              }`}>
                <div className="min-w-0">
                  <span className="font-black text-amber-950 block">မူလ ထိုးသားကော် (%)</span>
                  <span className="text-[10px] text-slate-500">ဖောက်သည်အား နုတ်ပေးရမည့်နှုန်း</span>
                </div>
                {onUpdateDefaultRate ? (
                  <div className="relative flex items-center shrink-0">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={activeDefaultDownline}
                      onChange={(e) => handleDefaultRateChange('downline', e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-20 bg-white border border-amber-300 focus:border-amber-500 rounded-lg px-2 py-1 pr-5 text-xs font-mono font-black text-right text-amber-950 outline-none"
                    />
                    <span className="absolute right-1.5 text-[10px] font-bold text-amber-700 pointer-events-none">%</span>
                  </div>
                ) : (
                  <span className="font-mono font-black px-2.5 py-0.5 rounded-lg bg-white border border-slate-300 text-slate-900">
                    {activeDefaultDownline}%
                  </span>
                )}
              </div>
            )}

            {typeof activeDefaultUpline === 'number' && (
              <div className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                !isDownline ? 'bg-indigo-50/80 border-indigo-300' : 'bg-white border-slate-200'
              }`}>
                <div className="min-w-0">
                  <span className="font-black text-indigo-950 block">မူလ အထက်ဒိုင်ကော် (%)</span>
                  <span className="text-[10px] text-slate-500">ဒိုင်ကြီးထံမှ ပြန်ရမည့်နှုန်း</span>
                </div>
                {onUpdateDefaultRate ? (
                  <div className="relative flex items-center shrink-0">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={activeDefaultUpline}
                      onChange={(e) => handleDefaultRateChange('upline', e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-20 bg-white border border-indigo-300 focus:border-indigo-500 rounded-lg px-2 py-1 pr-5 text-xs font-mono font-black text-right text-indigo-950 outline-none"
                    />
                    <span className="absolute right-1.5 text-[10px] font-bold text-indigo-700 pointer-events-none">%</span>
                  </div>
                ) : (
                  <span className="font-mono font-black px-2.5 py-0.5 rounded-lg bg-white border border-slate-300 text-slate-900">
                    {activeDefaultUpline}%
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Saved Master Agents Quick-Add Chips (Upline tab only) */}
      {!isDownline && unaddedMasterAgents.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 bg-indigo-50/70 border border-indigo-200 rounded-xl px-3 py-2.5 text-xs">
          <span className="font-bold text-indigo-900">မှတ်ထားသော ဒိုင်များ:</span>
          {unaddedMasterAgents.map((agent) => {
            const displayRate = agent.commissionRatesByMode?.[activeBusiness] ?? agent.commissionRate;
            return (
              <button
                key={agent.name}
                type="button"
                onClick={() => handleQuickAddMasterAgent(agent)}
                className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-900 border border-indigo-300 rounded-lg font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3 h-3 text-indigo-600" />
                <span>{agent.name}</span>
                {typeof displayRate === 'number' && (
                  <span className="font-mono text-indigo-600">({displayRate}%)</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Add Form + Search Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
        <div className="lg:col-span-8 flex gap-2">
          <input
            type="text"
            className="border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 flex-1 text-xs font-bold text-slate-900 outline-none bg-slate-50 focus:bg-white"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAdd(); } }}
            placeholder={
              isDownline
                ? `${activeBusinessLabel} — ထိုးသား / ဒိုင်ငယ် အမည်အသစ် ထည့်ရန်`
                : `${activeBusinessLabel} — အထက်ဒိုင်ကြီး အမည်အသစ် ထည့်ရန်`
            }
          />
          <div className="relative flex items-center">
            <input
              type="number"
              min="0"
              max="100"
              step="0.5"
              className="border border-slate-300 focus:border-indigo-500 rounded-xl px-2.5 py-2 pr-6 w-24 text-xs font-mono font-black text-right text-slate-900 outline-none bg-slate-50 focus:bg-white"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAdd(); } }}
              placeholder="12"
            />
            <span className="absolute right-2.5 text-[11px] font-bold text-slate-400 pointer-events-none">%</span>
          </div>
          <button
            type="button"
            onClick={handleAdd}
            className={`px-4 py-2 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
              isDownline ? 'bg-amber-600 hover:bg-amber-700' : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            <Plus size={15} />
            <span>ထည့်မည်</span>
          </button>
        </div>

        <div className="lg:col-span-4 relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="အမည်ဖြင့် ရှာဖွေရန်..."
            className="w-full border border-slate-200 focus:border-indigo-400 rounded-xl pl-8 pr-3 py-2 text-xs font-semibold text-slate-800 bg-slate-50 focus:bg-white outline-none"
          />
        </div>
      </div>

      {/* Existing Entries */}
      <div className={`grid gap-2 overflow-y-auto ${fullScreenHub ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 max-h-[480px]' : 'grid-cols-1 max-h-56'}`}>
        {filteredEntries.length === 0 ? (
          <div className="col-span-full text-center py-6 text-xs text-slate-400 font-bold bg-slate-50 rounded-xl border border-dashed border-slate-200">
            {Object.keys(currentMap).length === 0
              ? (isDownline
                ? `${activeBusinessLabel} အတွက် ထိုးသားကော် သီးသန့် သတ်မှတ်ထားသူ မရှိသေးပါ`
                : `${activeBusinessLabel} အတွက် အထက်ဒိုင်ကော် သီးသန့် သတ်မှတ်ထားသူ မရှိသေးပါ (Settings ပုံသေနှုန်းဖြင့် တွက်ပါမည်)`)
              : `"${searchQuery}" နှင့် ကိုက်ညီသော အမည် မတွေ့ပါ`}
          </div>
        ) : (
          filteredEntries.map(([entryName, entryRate]) => (
            <div
              key={`${activeBusiness}-${entryName}`}
              className="flex justify-between items-center bg-slate-50 hover:bg-white border border-slate-200 px-3 py-2.5 rounded-xl text-xs gap-2 transition-colors"
            >
              <span className="font-bold text-slate-800 truncate">{entryName}</span>
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={entryRate}
                    onChange={(e) => handleUpdateInline(entryName, e.target.value)}
                    className="w-16 bg-white border border-slate-300 focus:border-indigo-500 rounded-lg px-2 py-1 pr-5 text-xs font-mono font-black text-right text-slate-900 outline-none"
                  />
                  <span className="absolute right-1.5 text-[10px] font-bold text-slate-400 pointer-events-none">%</span>
                </div>
                <button
                  type="button"
                  className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                  onClick={() => handleRemove(entryName)}
                  title="ဖျက်မည်"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

