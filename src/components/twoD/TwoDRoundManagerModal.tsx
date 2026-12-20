import React, { useState, useEffect } from 'react';
import {
  Calendar,
  Plus,
  Trash2,
  CheckCircle2,
  Lock,
  Unlock,
  AlertCircle,
  X,
  ArrowRight,
  Sparkles,
  Edit3
} from 'lucide-react';
import { useTwoDLottery } from '../../context/TwoDLotteryContext';
import { usePeriod } from '../../context/PeriodContext';
import { TwoDDrawRound } from '../../types';
import { getLocalDateString } from '../../utils/moneyUtils';
import { verifyOwnerPassword } from '../../utils/securityUtils';
import { TELEGRAM_STORAGE_KEYS } from '../../utils/backupUtils';

interface TwoDRoundManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TwoDRoundManagerModal: React.FC<TwoDRoundManagerModalProps> = ({ isOpen, onClose }) => {
  const {
    rounds,
    activeRoundId,
    setActiveRoundId,
    createRound,
    updateRound,
    clearWinningSettlement,
    deleteRound,
    vouchers,
    forwardSlips,
    settings
  } = useTwoDLottery();
  const { isPeriodClosed: checkPeriodClosed } = usePeriod();

  const isMyanmar = settings.language === 'my';

  const [dateStr, setDateStr] = useState(getLocalDateString());
  const [session, setSession] = useState<'morning' | 'evening'>('morning');
  const [multiplier, setMultiplier] = useState(String(settings.defaultMultiplier ?? ''));

  const [reopenTargetRound, setReopenTargetRound] = useState<TwoDDrawRound | null>(null);
  const [reopenPassword, setReopenPassword] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [closeTargetRound, setCloseTargetRound] = useState<TwoDDrawRound | null>(null);
  const [deleteTargetRound, setDeleteTargetRound] = useState<TwoDDrawRound | null>(null);
  const [roundActionError, setRoundActionError] = useState<string | null>(null);
  const [roundActionSuccess, setRoundActionSuccess] = useState<string | null>(null);

  // Inline Edit Round state (for unsettled rounds)
  const [editingRoundId, setEditingRoundId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDrawDate, setEditDrawDate] = useState('');
  const [editSession, setEditSession] = useState<'morning' | 'evening' | 'special'>('morning');
  const [editClosingTime, setEditClosingTime] = useState('12:00');
  const [editMultiplier, setEditMultiplier] = useState('');

  useEffect(() => {
    if (isOpen) {
      setDateStr(getLocalDateString());
      setMultiplier(String(settings.defaultMultiplier ?? ''));
    } else {
      setReopenTargetRound(null);
      setReopenPassword('');
      setReopenError(null);
      setCloseTargetRound(null);
      setDeleteTargetRound(null);
      setRoundActionError(null);
      setRoundActionSuccess(null);
      setEditingRoundId(null);
    }
  }, [isOpen, settings.defaultMultiplier]);

  if (!isOpen) return null;

  const activeRound = rounds.find(r => r.id === activeRoundId) || rounds[0];

  const handleStartEditRound = (round: TwoDDrawRound) => {
    if (round.status === 'settled') return;
    if (checkPeriodClosed('2D', round.drawDate)) {
      setRoundActionError('ဤပွဲစဉ်သည် ကာလပိတ်ပြီးဖြစ်သောကြောင့် ပြင်ဆင်၍ မရပါ');
      return;
    }
    setEditingRoundId(round.id);
    setEditName(round.name);
    setEditDrawDate(round.drawDate);
    setEditSession(round.session || 'morning');
    setEditClosingTime(round.closingTime || (round.session === 'evening' ? '16:25' : '12:00'));
    setEditMultiplier(String(round.multiplier ?? settings.defaultMultiplier ?? ''));
    setRoundActionError(null);
    setRoundActionSuccess(null);
  };

  const handleSaveEditRound = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoundId || !editName.trim() || !editDrawDate) {
      setRoundActionError(isMyanmar ? 'ပွဲစဉ်အမည်နှင့် ရက်စွဲ မှန်ကန်စွာ ဖြည့်ပါ' : 'Please enter valid round name and draw date');
      return;
    }
    const parsedMult = parseFloat(editMultiplier);
    if (isNaN(parsedMult) || parsedMult <= 0) {
      setRoundActionError(isMyanmar ? 'အလျော်ဆ မှန်ကန်စွာ ထည့်သွင်းပါ' : 'Please enter valid multiplier');
      return;
    }
    try {
      updateRound(editingRoundId, {
        name: editName.trim(),
        drawDate: editDrawDate,
        session: editSession,
        closingTime: editClosingTime || (editSession === 'evening' ? '16:25' : '12:00'),
        multiplier: parsedMult
      });
      setEditingRoundId(null);
      setRoundActionError(null);
      setRoundActionSuccess(isMyanmar ? 'ဇီးကွက် ပွဲစဉ်အချက်အလက်ကို ပြင်ဆင်သိမ်းဆည်းပြီးပါပြီ' : 'ဇီးကွက် Round updated successfully');
    } catch (err: any) {
      setRoundActionError(err?.message || 'ဇီးကွက် ပွဲစဉ် ပြင်ဆင်၍ မရပါ');
    }
  };

  const getCascadeCounts = (roundId: string) => {
    const roundVouchers = vouchers.filter(v => v.roundId === roundId);
    const vIds = new Set(roundVouchers.map(v => v.id));
    const vNos = new Set(roundVouchers.map(v => v.voucherNo).filter(Boolean));
    const fCount = forwardSlips.filter(f => f.roundId === roundId).length;
    let rCount = 0;
    try {
      const rawStored = localStorage.getItem('shwe_mingalar_copied_raw_texts');
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed)) {
          rCount = parsed.filter((c: any) => {
            if (!c || c.deletedAt) return false;
            const is2D = !c.category || c.category === '2d';
            return is2D && (c.roundId === roundId || (c.voucherNumber && (vNos.has(c.voucherNumber) || vIds.has(c.voucherNumber))) || (c.id && vIds.has(c.id)));
          }).length;
        }
      }
    } catch {
      // ignore
    }
    let tgCount = 0;
    try {
      const tgStored = localStorage.getItem(TELEGRAM_STORAGE_KEYS.ORDERS);
      if (tgStored) {
        const parsed = JSON.parse(tgStored);
        if (Array.isArray(parsed)) {
          tgCount = parsed.filter((o: any) =>
            (o.voucherId && vIds.has(o.voucherId)) ||
            ((!o.category || o.category === '2d') && o.notes && Array.from(vNos).some(no => no && String(o.notes).includes(no)))
          ).length;
        }
      }
    } catch {
      // ignore
    }
    return { vCount: roundVouchers.length, fCount, rCount, tgCount };
  };

  const handleRequestReopenSettled = (round: TwoDDrawRound) => {
    const closedPeriod = checkPeriodClosed('2D', round.drawDate);
    if (closedPeriod) return;
    setEditingRoundId(null);
    setCloseTargetRound(null);
    setDeleteTargetRound(null);
    setReopenTargetRound(round);
    setReopenPassword('');
    setReopenError(null);
  };

  const handleConfirmReopenWithPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTargetRound) return;
    if (!verifyOwnerPassword(reopenPassword)) {
      setReopenError('လျှို့ဝှက်နံပါတ် (Password) မှားယွင်းနေပါသည်!');
      return;
    }
    try {
      const targetId = reopenTargetRound.id;
      const targetName = reopenTargetRound.name;
      clearWinningSettlement(targetId);
      setActiveRoundId(targetId);
      setReopenTargetRound(null);
      setReopenPassword('');
      setReopenError(null);
      setRoundActionError(null);
      setRoundActionSuccess(`[${targetName}] ဇီးကွက် ပွဲစဉ်ကို ပြန်လည်ပြင်ဆင်ရန် ဖွင့်လှစ်ပြီး ထိပ်ဆုံးတွင် ပြသထားပါပြီ`);
    } catch (err: any) {
      setReopenError(err?.message || 'ပွဲစဉ်ပြန်ဖွင့်၍ မရပါ');
    }
  };

  const handleToggleRoundStatus = (round: TwoDDrawRound) => {
    if (round.status === 'settled') {
      handleRequestReopenSettled(round);
      return;
    }
    if (checkPeriodClosed('2D', round.drawDate)) {
      setRoundActionError('ဤပွဲစဉ်သည် ကာလပိတ်ပြီးဖြစ်သောကြောင့် အခြေအနေ ပြောင်းလဲ၍ မရပါ');
      return;
    }

    try {
      if (round.status === 'open') {
        setEditingRoundId(null);
        setReopenTargetRound(null);
        setDeleteTargetRound(null);
        setCloseTargetRound(round);
      } else {
        updateRound(round.id, { status: 'open', reopenedForEdit: true });
        setActiveRoundId(round.id);
        setCloseTargetRound(null);
        setDeleteTargetRound(null);
        setRoundActionError(null);
        setRoundActionSuccess(`[${round.name}] ဇီးကွက် ပွဲစဉ်ကို ပြန်လည်ဖွင့်လှစ်ပြီး ထိပ်ဆုံးတွင် ပြသထားပါပြီ`);
      }
    } catch (err: any) {
      setRoundActionError(err?.message || 'ဇီးကွက် ပွဲစဉ်အခြေအနေ ပြောင်းလဲ၍ မရပါ');
    }
  };

  const handleConfirmCloseRound = () => {
    if (!closeTargetRound) return;
    try {
      updateRound(closeTargetRound.id, { status: 'closed', reopenedForEdit: false });
      setRoundActionError(null);
      setRoundActionSuccess(`[${closeTargetRound.name}] ဇီးကွက် ပွဲစဉ်ကို ပိတ်သိမ်းပြီး ရက်စွဲအစဉ်အလိုက် စီစဉ်ပြီးပါပြီ`);
      setCloseTargetRound(null);
    } catch (err: any) {
      setRoundActionError(err?.message || 'ဇီးကွက် ပွဲစဉ် ပိတ်သိမ်း၍ မရပါ');
    }
  };

  const handleRequestDeleteRound = (round: TwoDDrawRound) => {
    if (checkPeriodClosed('2D', round.drawDate)) {
      setRoundActionError('ဤပွဲစဉ်သည် ကာလပိတ်ပြီးဖြစ်သောကြောင့် ဖျက်၍ မရပါ');
      return;
    }
    setEditingRoundId(null);
    setReopenTargetRound(null);
    setCloseTargetRound(null);
    setDeleteTargetRound(round);
    setRoundActionError(null);
  };

  const handleConfirmDeleteRound = () => {
    if (!deleteTargetRound) return;
    try {
      const deletedName = deleteTargetRound.name;
      deleteRound(deleteTargetRound.id);
      setDeleteTargetRound(null);
      setRoundActionError(null);
      setRoundActionSuccess(`[${deletedName}] ဇီးကွက် ပွဲစဉ်နှင့် ဆက်စပ်ဒေတာအားလုံးကို ဖျက်သိမ်းပြီးပါပြီ`);
    } catch (err: any) {
      setRoundActionError(err?.message || 'ဇီးကွက် ပွဲစဉ် ဖျက်သိမ်း၍ မရပါ');
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings.defaultMultiplier || settings.defaultMultiplier <= 0 || settings.defaultCommissionRate === undefined || settings.defaultCommissionRate < 0) {
      setRoundActionError(
        isMyanmar
          ? 'Settings တွင် ပေါက်ကြေးအဆ (Multiplier) နှင့် ကော်မရှင် (Commission) ကို ဦးစွာသတ်မှတ်ပေးရန် လိုအပ်ပါသည်။'
          : 'Please configure default multiplier and commission in settings first'
      );
      return;
    }

    if (!dateStr) {
      setRoundActionError(isMyanmar ? 'ပွဲစဉ်ရက်စွဲ ထည့်သွင်းပါ' : 'Please select a draw date');
      return;
    }

    const sessionName = session === 'morning' ? 'မနက် (12:01 PM)' : 'ညနေ (04:30 PM)';
    const name = `${dateStr} ${sessionName}`;
    const parsedMult = parseFloat(multiplier) || settings.defaultMultiplier;

    try {
      const existingSameSession = rounds.find(
        r => r.drawDate === dateStr && r.session === session && r.status !== 'settled'
      );
      if (existingSameSession) {
        updateRound(existingSameSession.id, {
          status: 'open',
          reopenedForEdit: true,
          multiplier: parsedMult
        });
        setActiveRoundId(existingSameSession.id);
      } else {
        createRound({
          name,
          drawDate: dateStr,
          session,
          closingTime: session === 'morning' ? '12:00' : '16:25',
          multiplier: parsedMult,
          status: 'open',
          commissionRate: settings.defaultCommissionRate
        });
      }
      setRoundActionError(null);
      onClose();
    } catch (err: any) {
      setRoundActionError(err?.message || 'ဇီးကွက် ပွဲစဉ်အသစ် ဖွင့်၍ မရပါ');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-5 border border-slate-200 animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
        
        {/* Header */}
        <div className="flex justify-between items-center border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold border border-teal-200 shadow-2xs">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">
                {isMyanmar ? 'ဇီးကွက် ပွဲစဉ်များ စီမံခန့်ခွဲခြင်း' : 'Manage ဇီးကွက် Draw Rounds'}
              </h3>
              <p className="text-xs text-slate-500">
                {isMyanmar ? 'လက်ရှိဖွင့်ထားသော ပွဲစဉ်ကြည့်ရှုခြင်း၊ ပွဲစဉ်ဖွင့်/ပိတ်ခြင်းနှင့် အသစ်စတင်ခြင်း' : 'View active round, toggle open/close status and create new rounds'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SECTION 1: Active Round Status Card */}
        {roundActionError && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{roundActionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setRoundActionError(null)}
              className="p-1 text-rose-500 hover:text-rose-800 cursor-pointer"
              aria-label="Close error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {roundActionSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{roundActionSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setRoundActionSuccess(null)}
              className="p-1 text-emerald-500 hover:text-emerald-800 cursor-pointer"
              aria-label="Close message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {activeRound && (() => {
          const activeClosedPeriod = checkPeriodClosed('2D', activeRound.drawDate);
          return (
            <div className={`p-4 rounded-2xl border-2 shadow-xs transition-all ${
              activeRound.status === 'open'
                ? 'bg-emerald-50/80 border-emerald-300 ring-2 ring-emerald-200/50'
                : activeRound.status === 'settled'
                ? 'bg-amber-50/80 border-amber-300 ring-2 ring-amber-200/50'
                : 'bg-rose-50/80 border-rose-300 ring-2 ring-rose-200/50'
            }`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    {isMyanmar ? 'လက်ရှိ ရွေးချယ်ထားသော ပွဲစဉ်:' : 'Active Selected Round:'}
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-base font-black text-slate-900">
                      {activeRound.name}
                    </h4>
                    {activeRound.status === 'open' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-emerald-600 text-white shadow-2xs">
                        <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                        {activeRound.reopenedForEdit
                          ? (isMyanmar ? 'ပြန်ဖွင့်ပြင်ဆင်ဆဲ' : 'Reopened')
                          : (isMyanmar ? 'ဖွင့်လှစ်ဆဲ' : 'Open')}
                      </span>
                    )}
                    {activeRound.status === 'closed' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-rose-600 text-white shadow-2xs">
                        <Lock className="w-3 h-3" />
                        {isMyanmar ? 'ပိတ်ပြီး' : 'Closed'}
                      </span>
                    )}
                    {activeRound.status === 'settled' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-600 text-white shadow-2xs">
                        <CheckCircle2 className="w-3 h-3" />
                        {isMyanmar ? `ပိတ်ပြီး — ပေါက်ဂဏန်း [${activeRound.winningNumber}]` : `Settled [${activeRound.winningNumber}]`}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-slate-600 pt-0.5 flex-wrap">
                    <span>ရက်စွဲ: {activeRound.drawDate}</span>
                    <span>ပိတ်ချိန်: {activeRound.closingTime}</span>
                    <span>ပေါက်ဆ: {activeRound.multiplier}x</span>
                  </div>
                </div>

                {/* Status & Edit Action Buttons for Active Round */}
                <div className="shrink-0 flex items-center gap-2 flex-wrap">
                  {activeClosedPeriod ? (
                    <div className="text-[11px] font-bold text-amber-800 bg-amber-100/80 px-3 py-1.5 rounded-xl border border-amber-300 flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" />
                      <span>ကာလပိတ်ပြီး (ပြင်၍မရပါ)</span>
                    </div>
                  ) : (
                    <>
                      {activeRound.status !== 'settled' && (
                        <button
                          type="button"
                          onClick={() => handleStartEditRound(activeRound)}
                          className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                          title="ပွဲစဉ်အမည်/ရက်စွဲ/အလျော်ဆ ပြင်ဆင်ရန်"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-teal-600" />
                          <span>{isMyanmar ? 'ပြန်ပြင်မည်' : 'Edit'}</span>
                        </button>
                      )}
                      {activeRound.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => handleToggleRoundStatus(activeRound)}
                          className="px-4 py-2 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                          title="လက်ရှိပွဲစဉ်အား ပိတ်သိမ်းရန်"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{isMyanmar ? 'ပွဲစဉ်ပိတ်မည်' : 'Close Round'}</span>
                        </button>
                      )}
                      {activeRound.status === 'closed' && (
                        <button
                          type="button"
                          onClick={() => handleToggleRoundStatus(activeRound)}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                          title="ဤပွဲစဉ်အား ပြန်လည်ဖွင့်လှစ်ရန်"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>{isMyanmar ? 'ပွဲစဉ်ပြန်ဖွင့်မည်' : 'Re-open Round'}</span>
                        </button>
                      )}
                      {activeRound.status === 'settled' && (
                        <button
                          type="button"
                          onClick={() => handleRequestReopenSettled(activeRound)}
                          className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition-all cursor-pointer"
                          title="ကာလမပိတ်သေးသမျှ ပိုင်ရှင် Password ဖြင့် ပြန်ဖွင့်ပြင်ဆင်ရန်"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>{isMyanmar ? 'ပြန်ဖွင့်ပြင်မည်' : 'Reopen / Edit'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRequestDeleteRound(activeRound)}
                        className="p-2 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-300 hover:border-rose-300 rounded-xl transition-all cursor-pointer shadow-2xs"
                        title="ဤပွဲစဉ်နှင့် ဆက်စပ်ဒေတာအားလုံး ဖျက်မည်"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Note banner when round is not open */}
              {activeRound.status !== 'open' && (
                <div className="mt-3 pt-2.5 border-t border-slate-200/60 flex items-start gap-2 text-xs text-slate-700">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {isMyanmar
                      ? 'လက်ရှိပွဲစဉ် ပိတ်ထားသောကြောင့် အရောင်းဘောက်စ်တွင် စမ်းသပ်ရိုက်နှိပ်နိုင်သော်လည်း နောက်ပွဲစဉ်အသစ် မဖွင့်မချင်း အရောင်းဘောင်ချာ/စာရင်းများ လုံးဝမှတ်တမ်းမယူပါခင်ဗျာ။'
                      : 'This round is closed or settled. New sales entries will not be recorded until a new round is opened.'}
                  </span>
                </div>
              )}
            </div>
          );
        })()}

        {/* Inline Edit Unsettled 2D Round Panel */}
        {editingRoundId && (
          <form onSubmit={handleSaveEditRound} className="bg-teal-50 border-2 border-teal-300 rounded-2xl p-4 space-y-3 animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                <Edit3 className="w-4 h-4 text-teal-600" />
                <span>{isMyanmar ? 'ဇီးကွက် ပွဲစဉ်အချက်အလက် ပြန်လည်ပြင်ဆင်ရန်' : 'Edit ဇီးကွက် Round Details'}</span>
              </span>
              <button
                type="button"
                onClick={() => setEditingRoundId(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">ပွဲစဉ်အမည်</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                  className="w-full bg-white border border-teal-200 focus:border-teal-500 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ရက်စွဲ</label>
                <input
                  type="date"
                  value={editDrawDate}
                  onChange={(e) => setEditDrawDate(e.target.value)}
                  required
                  className="w-full bg-white border border-teal-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">အချိန်ပိုင်း</label>
                <select
                  value={editSession}
                  onChange={(e) => setEditSession(e.target.value as 'morning' | 'evening' | 'special')}
                  className="w-full bg-white border border-teal-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none"
                >
                  <option value="morning">မနက် (12:01 PM)</option>
                  <option value="evening">ညနေ (04:30 PM)</option>
                  {editSession === 'special' && <option value="special">အထူး (Special)</option>}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ပိတ်ချိန်</label>
                <input
                  type="time"
                  value={editClosingTime}
                  onChange={(e) => setEditClosingTime(e.target.value)}
                  className="w-full bg-white border border-teal-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">အလျော်ဆ</label>
                <input
                  type="number"
                  value={editMultiplier}
                  onChange={(e) => setEditMultiplier(e.target.value)}
                  required
                  className="w-full bg-white border border-teal-200 focus:border-teal-500 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-900 outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRoundId(null)}
                className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                မလုပ်တော့ပါ
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                သိမ်းဆည်းမည်
              </button>
            </div>
          </form>
        )}

        {/* Inline Owner Password Prompt for Reopening a Settled 2D Round */}
        {reopenTargetRound && (
          <form onSubmit={handleConfirmReopenWithPassword} className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3 animate-in fade-in duration-150">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-xs">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                [{reopenTargetRound.name}] (ပေါက်ဂဏန်း: {reopenTargetRound.winningNumber}) အား ပြန်လည်ဖွင့်လှစ်ပြင်ဆင်ရန် ပိုင်ရှင် လျှို့ဝှက်နံပါတ် (Owner Password) ထည့်ပါ
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                placeholder="လျှို့ဝှက်နံပါတ် (Default: 123456)"
                value={reopenPassword}
                onChange={(e) => {
                  setReopenPassword(e.target.value);
                  setReopenError(null);
                }}
                autoFocus
                className="flex-1 bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 font-mono outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                ပြန်ဖွင့်မည်
              </button>
              <button
                type="button"
                onClick={() => {
                  setReopenTargetRound(null);
                  setReopenPassword('');
                  setReopenError(null);
                }}
                className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                ပိတ်မည်
              </button>
            </div>
            {reopenError && (
              <p className="text-xs text-rose-600 font-bold">⚠️ {reopenError}</p>
            )}
          </form>
        )}

        {/* Inline Close 2D Round Confirmation */}
        {closeTargetRound && (
          <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-4 space-y-3 animate-in fade-in duration-150">
            <div className="flex items-start gap-2 text-rose-950 text-xs font-bold">
              <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>
                [{closeTargetRound.name}] ဇီးကွက် ပွဲစဉ်ကို ပိတ်သိမ်းရန် သေချာပါသလား? (ပိတ်လိုက်သည်နှင့် ရက်စွဲစဉ်အလိုက် စာရင်းထဲသို့ ပြန်စီသွားပါမည်)
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseTargetRound(null)}
                className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs rounded-xl cursor-pointer"
              >
                မလုပ်တော့ပါ
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseRound}
                className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl cursor-pointer"
              >
                ပွဲစဉ်ပိတ်မည်
              </button>
            </div>
          </div>
        )}

        {/* Inline Delete 2D Round Confirmation */}
        {deleteTargetRound && (() => {
          const counts = getCascadeCounts(deleteTargetRound.id);
          return (
            <div className="bg-rose-50 border-2 border-rose-400 rounded-2xl p-4 space-y-3 animate-in fade-in duration-150">
              <div className="flex items-start gap-2 text-rose-950 text-xs font-bold">
                <Trash2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p>
                    [{deleteTargetRound.name}] ({deleteTargetRound.drawDate}) ဇီးကွက် ပွဲစဉ်တစ်ခုလုံးကို ဖျက်သိမ်းရန် သေချာပါသလား?
                  </p>
                  <p className="text-[11px] font-medium text-rose-800">
                    ဆက်စပ်ဒေတာအားလုံး (ဘောင်ချာ {counts.vCount} ခု၊ ဒိုင်လွှဲ {counts.fCount} ခု၊ မူရင်းစာသား {counts.rCount} ခု၊ Telegram {counts.tgCount} ခု နှင့် ပွဲစဉ်ကော်မရှင်များ) အကုန်ဖျက်သိမ်းပြီး စာရင်းချုပ်များ အလိုအလျောက် ပြန်လည်မှန်ကန်သွားပါမည်။
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTargetRound(null)}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs rounded-xl cursor-pointer"
                >
                  မဖျက်တော့ပါ
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteRound}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl cursor-pointer"
                >
                  ပွဲစဉ်နှင့် ဒေတာအားလုံး ဖျက်မည်
                </button>
              </div>
            </div>
          );
        })()}

        {/* SECTION 2: Create New Round Form */}
        <form onSubmit={handleCreate} className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-3.5">
          <div className="flex items-center gap-1.5 text-xs font-black text-slate-900 uppercase tracking-wider">
            <Plus className="w-4 h-4 text-teal-600" />
            <span>{isMyanmar ? 'နောက်ပွဲစဉ်အသစ် ဖွင့်လှစ်ရန်' : 'Open New Round'}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isMyanmar ? 'ရက်စွဲ' : 'Date'}
              </label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-bold text-slate-800 outline-none focus:border-teal-500 shadow-2xs"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {isMyanmar ? 'အချိန်ပိုင်း' : 'Session'}
              </label>
              <select
                value={session}
                onChange={(e) => setSession(e.target.value as any)}
                className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-bold text-slate-800 outline-none focus:border-teal-500 shadow-2xs cursor-pointer"
              >
                <option value="morning">မနက် (12:01 PM)</option>
                <option value="evening">ညနေ (04:30 PM)</option>
              </select>
            </div>
          </div>

          <div className="text-xs">
            <div className="flex items-center justify-between mb-1">
              <label className="block font-bold text-slate-700">
                {isMyanmar ? 'အလျော်ဆ' : 'Multiplier'}
              </label>
            </div>
            <input
              type="number"
              inputMode="numeric"
              pattern="[0-9]*"
              value={multiplier}
              onChange={(e) => {
                setMultiplier(e.target.value);
              }}
              onFocus={(e) => {
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              onClick={(e) => {
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              placeholder="80"
              className="w-full h-9 px-3 rounded-xl border border-slate-300 bg-white font-mono font-bold text-slate-800 outline-none focus:border-teal-500 shadow-2xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="submit"
              className="px-5 py-2.5 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isMyanmar ? 'နောက်ပွဲစဉ်အသစ် ဖွင့်မည်' : 'Open Round'}</span>
            </button>
          </div>
        </form>

        {/* SECTION 3: Existing Rounds List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-bold text-slate-600">
              {isMyanmar ? 'ရှိပြီးသား ပွဲစဉ်မှတ်တမ်းများ (ဖွင့်ဆဲအပေါ်ဆုံး • ပိတ်ပြီး နောက်ဆုံးရက်အလိုက်):' : 'All Draw Rounds (Open First • Latest Date First):'}
            </span>
            <span className="text-[11px] text-slate-500 font-bold">
              ဖွင့်ဆဲ {rounds.filter(r => r.status === 'open').length} • ပိတ်ပြီး {rounds.filter(r => r.status !== 'open').length}
            </span>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {rounds.map(r => {
              const isCurrent = r.id === activeRoundId;
              return (
                <div
                  key={r.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs transition-all ${
                    isCurrent
                      ? 'bg-teal-50/70 border-teal-300 ring-1 ring-teal-200'
                      : r.status === 'open'
                      ? 'bg-emerald-50/40 border-emerald-200 hover:border-emerald-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-900">{r.name}</span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 bg-teal-600 text-white font-black text-[10px] rounded-md">
                          လက်ရှိ (Active)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-500">
                        {r.status === 'settled' ? (
                          <span className="font-bold text-amber-700">
                            {isMyanmar ? `ပိတ်ပြီး — ပေါက်ဂဏန်း [${r.winningNumber}]` : `Settled [${r.winningNumber}]`}
                          </span>
                        ) : r.status === 'closed' ? (
                          <span className="font-bold text-rose-600">
                            {isMyanmar ? 'ပိတ်ပြီး' : 'Closed'}
                          </span>
                        ) : (
                          <span className="font-bold text-emerald-600">
                            {r.reopenedForEdit
                              ? (isMyanmar ? 'ပြန်ဖွင့်ပြင်ဆင်ဆဲ' : 'Reopened')
                              : (isMyanmar ? 'ဖွင့်လှစ်ဆဲ' : 'Open')}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        ({r.multiplier}x)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {(() => {
                      const closedPeriod = checkPeriodClosed('2D', r.drawDate);
                      if (closedPeriod) {
                        return (
                          <span className="px-2 py-1 bg-slate-100 text-slate-500 text-[10px] font-bold rounded-lg border border-slate-200 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            <span>ကာလပိတ်ပြီး</span>
                          </span>
                        );
                      }
                      return (
                        <>
                          {r.status !== 'settled' && (
                            <button
                              type="button"
                              onClick={() => handleStartEditRound(r)}
                              className="px-2 py-1 bg-slate-100 hover:bg-teal-50 hover:text-teal-700 text-slate-600 text-[11px] font-bold rounded-lg border border-slate-200 cursor-pointer inline-flex items-center gap-1"
                              title="ပွဲစဉ်အချက်အလက် ပြန်ပြင်မည်"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>ပြင်မည်</span>
                            </button>
                          )}
                          {r.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => handleToggleRoundStatus(r)}
                              className="px-2 py-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 text-[11px] font-bold rounded-lg border border-slate-200 cursor-pointer"
                              title="ပွဲစဉ်ပိတ်မည်"
                            >
                              ပိတ်မည်
                            </button>
                          )}
                          {r.status === 'closed' && (
                            <button
                              type="button"
                              onClick={() => handleToggleRoundStatus(r)}
                              className="px-2 py-1 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 text-slate-600 text-[11px] font-bold rounded-lg border border-slate-200 cursor-pointer"
                              title="ပွဲစဉ်ပြန်ဖွင့်မည်"
                            >
                              ပြန်ဖွင့်မည်
                            </button>
                          )}
                          {r.status === 'settled' && (
                            <button
                              type="button"
                              onClick={() => handleRequestReopenSettled(r)}
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold rounded-lg border border-amber-300 cursor-pointer"
                              title="ကာလမပိတ်သေးသမျှ Password ဖြင့် ပြန်ဖွင့်ပြင်ဆင်မည်"
                            >
                              ပြန်ဖွင့်ပြင်မည်
                            </button>
                          )}
                        </>
                      );
                    })()}

                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRoundId(r.id);
                          onClose();
                        }}
                        className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold rounded-lg border border-slate-200 flex items-center gap-1 cursor-pointer"
                      >
                        <span>ပြောင်းမည်</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}

                    {!checkPeriodClosed('2D', r.drawDate) && (
                      <button
                        type="button"
                        onClick={() => handleRequestDeleteRound(r)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer transition-colors"
                        title="ဖျက်မည်"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </div>
  );
};
