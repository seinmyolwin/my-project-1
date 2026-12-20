import React, { useState, useMemo, useEffect } from 'react';
import {
  Trophy,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  DollarSign,
  TrendingUp,
  TrendingDown,
  User,
  Phone,
  FileSpreadsheet,
  AlertCircle,
  Receipt,
  Percent,
  Star,
  Lock,
  Clock
} from 'lucide-react';
import { useTwoDLottery } from '../../context/TwoDLotteryContext';
import { usePeriod } from '../../context/PeriodContext';
import { formatAmount, convertMyanmarToEnglishDigits } from '../../utils/lotteryUtils';
import { verifyOwnerPassword } from '../../utils/securityUtils';
import { evaluateTwoDWinnings, normalizeTwoDMultiplier, parseExcelToRoundData2D } from '../../utils/twoDLotteryUtils';
import { getLocalDateString, safeRound } from '../../utils/moneyUtils';
import {
  SingleRoundFinancialBreakdown,
  calculateTwoDSingleRoundStatement
} from '../../utils/statementUtils';
import {
  COMMISSION_UPDATED_EVENT,
  getCustomerCommissionRates,
  getAllRoundCustomerCommissions,
  getUplineCommissionRates,
  getAllRoundUplineCommissions
} from '../../utils/commissionUtils';
import { CustomerCommissionPromptModal } from '../CustomerCommissionPromptModal';
import { triggerRibbonsCelebration } from '../../utils/audioUtils';

interface TwoDWinningPayoutViewProps {
  onOpenStatement?: () => void;
}

export const TwoDWinningPayoutView: React.FC<TwoDWinningPayoutViewProps> = ({ onOpenStatement }) => {
  const {
    settings,
    activeRound,
    activeRoundVouchers,
    activeRoundForwardSlips,
    aggregates,
    roundSummary,
    settleWinningNumber,
    clearWinningSettlement,
    exportToExcel,
    rounds,
    createRound,
    setActiveRoundId,
    importRoundWithVouchers
  } = useTwoDLottery();
  const { isPeriodClosed: checkPeriodClosed } = usePeriod();

  const isMyanmar = settings.language === 'my';

  const getDisplayMultiplier = (val?: number) => {
    const clean = normalizeTwoDMultiplier(val || activeRound?.multiplier || settings.defaultMultiplier);
    return String(clean);
  };

  const [winningInput, setWinningInput] = useState(activeRound?.winningNumber || '');
  const [multiplierInput, setMultiplierInput] = useState(() =>
    getDisplayMultiplier(activeRound?.multiplier)
  );
  const [multiplierHintNotice, setMultiplierHintNotice] = useState<string | null>(null);
  const [commissionRevision, setCommissionRevision] = useState(0);
  const [isCommissionPromptOpen, setIsCommissionPromptOpen] = useState(false);

  useEffect(() => {
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
  }, []);

  useEffect(() => {
    setWinningInput(activeRound?.winningNumber || '');
    setMultiplierInput(getDisplayMultiplier(activeRound?.multiplier));
  }, [activeRound?.id, activeRound?.winningNumber, activeRound?.multiplier, settings.defaultMultiplier]);

  const [sessionSwitchMsg, setSessionSwitchMsg] = useState<string | null>(null);

  const isMorning = activeRound?.session === 'morning' || activeRound?.name.includes('မနက်');

  const handleStartNextSession = () => {
    const today = getLocalDateString();
    const targetSession = isMorning ? 'evening' : 'morning';
    const targetName = isMorning
      ? `${today} ညနေပိုင်း (၀၄:၃၀)`
      : `${today} မနက်ပိုင်း (၁၂:၀၁)`;

    const existing = rounds.find(
      r => r.session === targetSession && r.drawDate === today && r.status === 'open'
    );

    try {
      if (existing) {
        setActiveRoundId(existing.id);
        setWinningInput('');
        setSessionSwitchMsg(`[${existing.name}] သို့ ကူးပြောင်းပြီးပါပြီ။ မနက်ပိုင်းစာရင်းများကို အပြီးသတ် သိမ်းဆည်းထားပြီး ညနေပိုင်းအတွက် စာရင်းအသစ် စတင်ပါပြီ။`);
      } else {
        const newRound = createRound({
          name: targetName,
          drawDate: today,
          session: targetSession,
          closingTime: isMorning ? '16:30' : '12:01',
          status: 'open',
          multiplier: settings.defaultMultiplier,
          commissionRate: settings.defaultCommissionRate
        });
        setActiveRoundId(newRound.id);
        setWinningInput('');
        setSessionSwitchMsg(`[${newRound.name}] ပွဲစဉ်အသစ် စတင်ဖွင့်လှစ်ပြီးပါပြီ။ ယခင်စာရင်းများကို သိမ်းဆည်းပြီး ညနေပိုင်းအတွက် စာရင်းအသစ် စတင်လက်ခံနိုင်ပါပြီ။`);
      }

      setTimeout(() => {
        setSessionSwitchMsg(null);
      }, 6000);
    } catch (err: any) {
      alert(err?.message || 'ဇီးကွက် ပွဲစဉ်အသစ် ဖွင့်လှစ်၍ မရပါ');
    }
  };

  // Settled 2D rounds history strictly for 2D
  const settled2DRounds = useMemo(() => {
    return rounds
      .filter(r => r.status === 'settled' || !!r.winningNumber)
      .sort((a, b) => new Date(b.drawDate).getTime() - new Date(a.drawDate).getTime());
  }, [rounds]);

  const isSettled = activeRound?.status === 'settled' && !!activeRound?.winningNumber;
  const isPeriodClosed = checkPeriodClosed('2D', activeRound?.drawDate || '');
  const canEditSettled = !isPeriodClosed;
  const isLockedSettled = isSettled && !canEditSettled;

  const [isTestingMode, setIsTestingMode] = useState(false);
  const [testedWinningNumber, setTestedWinningNumber] = useState('');
  const [isWinningConfirmed, setIsWinningConfirmed] = useState(false);
  const [confirmedWinningNumber, setConfirmedWinningNumber] = useState('');
  const [isEnteringPassword, setIsEnteringPassword] = useState(false);
  const [passwordPurpose, setPasswordPurpose] = useState<'settle' | 'reopen'>('settle');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [settledSuccessMsg, setSettledSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsEnteringPassword(false);
    setConfirmPassword('');
    setConfirmError(null);
    if (activeRound?.status === 'settled') {
      setIsTestingMode(false);
      setTestedWinningNumber('');
      setIsWinningConfirmed(false);
      setConfirmedWinningNumber('');
    }
  }, [activeRound?.status, activeRound?.id]);

  // Handle Try / Test Winning Number (No data saved!)
  const handleTryWinning = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isLockedSettled) return;
    const cleanNum = convertMyanmarToEnglishDigits(winningInput).replace(/\D/g, '').slice(0, 2);
    if (!cleanNum || cleanNum.length !== 2) {
      alert(isMyanmar ? 'ပေါက်ဂဏန်း (၀၀ မှ ၉၉) ဂဏန်း ၂ လုံး မှန်ကန်စွာ ရိုက်ထည့်ပါ' : 'Enter a valid 2-digit winning number (00-99)');
      return;
    }
    setWinningInput(cleanNum);
    setTestedWinningNumber(cleanNum);
    setIsTestingMode(true);
    setIsWinningConfirmed(false);
    setIsEnteringPassword(false);
    setConfirmError(null);
  };

  // Open password dialog for confirming official winning number
  const handleOpenConfirm = () => {
    if (isLockedSettled) {
      setConfirmError('ရှင်းတမ်းထဲတွင် ကာလပိတ်ပြီးဖြစ်သောကြောင့် ပြင်ဆင်၍ မရတော့ပါ');
      return;
    }
    const cleanNum = convertMyanmarToEnglishDigits(winningInput).replace(/\D/g, '').slice(0, 2);
    if (!cleanNum || cleanNum.length !== 2) {
      alert(isMyanmar ? 'ပေါက်ဂဏန်း (၀၀ မှ ၉၉) ဂဏန်း ၂ လုံး မှန်ကန်စွာ ရိုက်ထည့်ပါ' : 'Enter a valid 2-digit winning number (00-99)');
      return;
    }
    setWinningInput(cleanNum);
    setPasswordPurpose('settle');
    setIsEnteringPassword(true);
    setConfirmPassword('');
    setConfirmError(null);
  };

  // Open password dialog for reopening a settled round within 2 hours
  const handleOpenReopenConfirm = () => {
    if (!isSettled || !canEditSettled) return;
    setPasswordPurpose('reopen');
    setIsEnteringPassword(true);
    setConfirmPassword('');
    setConfirmError(null);
  };

  // Stage 1: Confirm winning number or reopen round with Owner Password
  const handleSettleWithPassword = (e: React.FormEvent) => {
    e.preventDefault();

    if (!verifyOwnerPassword(confirmPassword)) {
      setConfirmError('လျှို့ဝှက်နံပါတ် (Password) မှားယွင်းနေပါသည်!');
      return;
    }

    if (passwordPurpose === 'reopen') {
      try {
        clearWinningSettlement();
        setWinningInput('');
        setIsTestingMode(false);
        setTestedWinningNumber('');
        setIsWinningConfirmed(false);
        setConfirmedWinningNumber('');
        setIsEnteringPassword(false);
        setConfirmPassword('');
        setConfirmError(null);
        setSettledSuccessMsg('ပွဲစဉ်အား ပြန်လည်ပြင်ဆင်ရန် ဖွင့်လှစ်ပြီးပါပြီ (ရှင်းတမ်းထဲမှ ကာလပိတ် မနှိပ်မချင်း ပြင်ဆင်နိုင်ပါသည်)');
        setTimeout(() => setSettledSuccessMsg(null), 6000);
      } catch (err: any) {
        setConfirmError(err?.message || 'ပြန်လည်ဖွင့်လှစ်၍ မရပါ');
      }
      return;
    }

    const cleanNum = convertMyanmarToEnglishDigits(winningInput).replace(/\D/g, '').slice(0, 2);
    if (!cleanNum || cleanNum.length !== 2) {
      setConfirmError(isMyanmar ? 'ပေါက်ဂဏန်း ဂဏန်း ၂ လုံး မှန်ကန်စွာ ရိုက်ထည့်ပါ' : 'Enter a valid 2-digit number');
      return;
    }

    let rawMult = parseFloat(multiplierInput);
    const mult = !isNaN(rawMult) && rawMult > 0 ? normalizeTwoDMultiplier(rawMult) : normalizeTwoDMultiplier(settings.defaultMultiplier);

    // Settle directly in state and trigger celebratory ribbons
    try {
      settleWinningNumber(cleanNum, mult);
    } catch (err: any) {
      setConfirmError(err?.message || 'သိမ်းဆည်း၍ မရပါ');
      return;
    }
    window.dispatchEvent(new CustomEvent('shwe_2d_round_settled', { detail: { roundId: activeRound?.id } }));

    // Celebratory ribbons soaring into the air
    triggerRibbonsCelebration();

    // Set local confirmed state so results are displayed on screen for inspection
    setWinningInput(cleanNum);
    setConfirmedWinningNumber(cleanNum);
    setIsWinningConfirmed(true);
    setIsTestingMode(false);
    setTestedWinningNumber('');
    setIsEnteringPassword(false);
    setConfirmPassword('');
    setConfirmError(null);
    setSettledSuccessMsg(
      isSettled
        ? `ပေါက်မဲဂဏန်း [${cleanNum}] အား ပြင်ဆင်အတည်ပြုသိမ်းဆည်းပြီးပါပြီ!`
        : `ပေါက်မဲဂဏန်း [${cleanNum}] အား အောင်မြင်စွာ အတည်ပြုသိမ်းဆည်းပြီးပါပြီ!`
    );

    setTimeout(() => {
      setSettledSuccessMsg(null);
    }, 6000);
  };

  // Stage 2: Settle & Close Round (Auto-downloads Excel & persists settled status in DB)
  const handleCloseRound = () => {
    if (isSettled) {
      handleOpenConfirm();
      return;
    }

    const targetNum = confirmedWinningNumber || convertMyanmarToEnglishDigits(winningInput).replace(/\D/g, '').slice(0, 2);
    if (!targetNum || targetNum.length !== 2) {
      alert(isMyanmar ? 'ပေါက်ဂဏန်း (၀၀ မှ ၉၉) ဂဏန်း ၂ လုံး မှန်ကန်စွာ ရိုက်ထည့်ပါ' : 'Enter a valid 2-digit winning number (00-99)');
      return;
    }

    if (!multiplierInput || multiplierInput.trim() === '') {
      alert(isMyanmar ? 'ပေါက်ကြေးအဆ (Multiplier) ထည့်သွင်းပါ' : 'Please enter multiplier');
      return;
    }

    let rawMult = parseFloat(multiplierInput);
    if (isNaN(rawMult) || rawMult <= 0) {
      alert(isMyanmar ? 'ပေါက်ကြေးအဆ (Multiplier) မှန်ကန်စွာ ထည့်သွင်းပါ' : 'Please enter valid multiplier');
      return;
    }
    const mult = normalizeTwoDMultiplier(rawMult);

    // 1. Officially settle round status in context & localStorage FIRST
    try {
      settleWinningNumber(targetNum, mult);
    } catch (err: any) {
      alert(err?.message || 'ဇီးကွက် ပွဲစဉ်ပိတ်သိမ်း၍ မရပါ');
      return;
    }

    // Officially close and reset all forward operations for this round to a clean blank page
    window.dispatchEvent(new CustomEvent('shwe_2d_round_settled', { detail: { roundId: activeRound?.id } }));

    const settledRound = {
      ...activeRound!,
      status: 'settled' as const,
      winningNumber: targetNum,
      multiplier: mult,
      settledAt: new Date().toISOString()
    };
    const evalRes = evaluateTwoDWinnings(activeRoundVouchers, targetNum, mult);
    let totalSoldForWinNum = 0;
    activeRoundVouchers.forEach(v => {
      v.items.forEach(it => {
        if (String(it.number || '').trim().padStart(2, '0') === targetNum) totalSoldForWinNum += it.amount;
      });
    });
    let totalForwardedForWinNum = 0;
    activeRoundForwardSlips.forEach(f => {
      f.items.forEach(it => {
        if (String(it.number || '').trim().padStart(2, '0') === targetNum) totalForwardedForWinNum += it.amount;
      });
    });
    const totalPayout = mult > 0 ? totalSoldForWinNum * mult : 0;
    const masterPayout = mult > 0 ? totalForwardedForWinNum * mult : 0;
    const retainedAmount = Math.max(0, totalSoldForWinNum - totalForwardedForWinNum);
    const dealerPayout = mult > 0 ? retainedAmount * mult : 0;

    let totalSales = 0;
    let totalDiscount = 0;
    let netRevenue = 0;
    activeRoundVouchers.forEach(v => {
      totalSales += v.subtotal;
      totalDiscount += v.discountAmount;
      netRevenue += v.netPayable;
    });

    let totalForwarded = 0;
    let forwardedCommission = 0;
    activeRoundForwardSlips.forEach(f => {
      totalForwarded += f.totalAmount;
      forwardedCommission += f.commissionAmount;
    });

    const netPaid = totalForwarded - forwardedCommission;
    const netProfit = netRevenue - netPaid - totalPayout + masterPayout;

    const settledSummary = {
      totalSales,
      totalVouchers: activeRoundVouchers.length,
      totalDiscount,
      netRevenue,
      totalForwarded,
      forwardedCommission,
      totalPayout: evalRes.totalPayout,
      retainedPayout: dealerPayout,
      winningNumber: targetNum,
      totalWinnersCount: evalRes.totalWinnersCount,
      netProfit,
      isProfit: netProfit >= 0
    };

    // No auto Excel export per user instruction. User can manually download via "Excel ဒေါင်းမည်" button if needed.
    triggerRibbonsCelebration();

    setIsWinningConfirmed(false);
    setConfirmedWinningNumber('');
    setIsTestingMode(false);
    setSettledSuccessMsg(`ပွဲစဉ်ချုပ်အား အပြီးသတ်ပိတ်သိမ်းပြီး ပေါက်မဲစာရင်းကို အောင်မြင်စွာ အတည်ပြုပြီးပါပြီ!`);

    setTimeout(() => {
      setSettledSuccessMsg(null);
    }, 8000);
  };

  // The active winning number for evaluation:
  // 1. If testing mode, use tested number
  // 2. If Stage 1 confirmed, use confirmed winning number
  // 3. If settled, use settled number
  // 4. Otherwise use current input
  const activeEvalNumber = useMemo(() => {
    if (isTestingMode) return (testedWinningNumber || winningInput).trim();
    if (isWinningConfirmed && !isSettled) return confirmedWinningNumber || winningInput.trim();
    if (isSettled) return activeRound?.winningNumber || '';
    return winningInput.trim();
  }, [isTestingMode, testedWinningNumber, isWinningConfirmed, confirmedWinningNumber, winningInput, isSettled, activeRound?.winningNumber]);

  // Dynamic winning results calculated on-the-fly for testing/unsettled preview
  const twoDWinningResults = useMemo(() => {
    const cleanNum = activeEvalNumber.padStart(2, '0');
    if (!cleanNum || cleanNum.length !== 2 || isNaN(Number(cleanNum))) {
      return { settledVouchers: [], totalPayout: 0, totalWinnersCount: 0 };
    }
    const mult = normalizeTwoDMultiplier(parseFloat(multiplierInput) || activeRound?.multiplier || settings.defaultMultiplier);
    const evalRes = evaluateTwoDWinnings(activeRoundVouchers, cleanNum, mult);

    let totalSoldForNum = 0;
    activeRoundVouchers.forEach(v => {
      v.items.forEach(it => {
        if (String(it.number || '').trim().padStart(2, '0') === cleanNum) totalSoldForNum += it.amount;
      });
    });
    let totalForwardedForNum = 0;
    activeRoundForwardSlips.forEach(f => {
      f.items.forEach(it => {
        if (String(it.number || '').trim().padStart(2, '0') === cleanNum) totalForwardedForNum += it.amount;
      });
    });
    const retainedAmount = Math.max(0, totalSoldForNum - totalForwardedForNum);
    const dealerPayout = mult > 0 ? retainedAmount * mult : 0;

    return {
      settledVouchers: evalRes.settledVouchers,
      totalPayout: evalRes.totalPayout,
      totalWinnersCount: evalRes.totalWinnersCount
    };
  }, [activeRoundVouchers, activeRoundForwardSlips, activeEvalNumber, multiplierInput, activeRound?.multiplier, settings.defaultMultiplier]);

  const previewRoundSummary = useMemo(() => {
    const cleanEvalNum = activeEvalNumber ? activeEvalNumber.trim().padStart(2, '0') : '';
    const parsedMult = parseFloat(multiplierInput);
    const mult = normalizeTwoDMultiplier(
      !Number.isNaN(parsedMult)
        ? parsedMult
        : (typeof activeRound?.multiplier === 'number' ? activeRound.multiplier : settings.defaultMultiplier)
    );
    const stmt = calculateTwoDSingleRoundStatement({
      round: activeRound || null,
      vouchers: activeRoundVouchers,
      forwardSlips: activeRoundForwardSlips as any,
      winningNumber: cleanEvalNum && /^\d{2}$/.test(cleanEvalNum) ? cleanEvalNum : undefined,
      multiplier: mult,
      settings,
      globalRates: getCustomerCommissionRates('2d'),
      roundRates: getAllRoundCustomerCommissions(),
      uplineGlobalRates: getUplineCommissionRates('2d'),
      uplineRoundRates: getAllRoundUplineCommissions()
    });

    return {
      totalSales: stmt.turnover,
      totalVouchers: stmt.vouchersCount,
      totalDiscount: stmt.agentCommission,
      netRevenue: safeRound(stmt.turnover - stmt.agentCommission),
      totalForwarded: stmt.totalForwarded,
      forwardedCommission: stmt.forwardCommission,
      totalPayout: stmt.totalPayout,
      retainedPayout: stmt.retainedPayout,
      winningNumber: cleanEvalNum,
      totalWinnersCount: stmt.winnersCount,
      netProfit: stmt.netProfit,
      isProfit: stmt.isProfit
    };
  }, [activeRound, activeRoundVouchers, activeRoundForwardSlips, activeEvalNumber, multiplierInput, settings, commissionRevision]);

  const currentWinningNumber = (isTestingMode || (isWinningConfirmed && !isSettled))
    ? activeEvalNumber
    : (isSettled ? (activeRound?.winningNumber || '') : activeEvalNumber);

  const parsedCurrMult = parseFloat(multiplierInput);
  const currentMultiplier = normalizeTwoDMultiplier(
    isSettled && !isTestingMode
      ? (typeof activeRound?.multiplier === 'number' ? activeRound.multiplier : settings.defaultMultiplier)
      : (!Number.isNaN(parsedCurrMult)
          ? parsedCurrMult
          : (typeof activeRound?.multiplier === 'number' ? activeRound.multiplier : settings.defaultMultiplier))
  );

  const isShowingOnTheFly = isTestingMode || (isWinningConfirmed && !isSettled);

  const currentWinnersCount = isShowingOnTheFly ? previewRoundSummary.totalWinnersCount : roundSummary.totalWinnersCount;
  const currentTotalPayout = isShowingOnTheFly ? previewRoundSummary.totalPayout : roundSummary.totalPayout;
  const currentRetainedPayout = isShowingOnTheFly ? previewRoundSummary.retainedPayout : roundSummary.retainedPayout;
  const currentNetProfit = isShowingOnTheFly ? previewRoundSummary.netProfit : roundSummary.netProfit;
  const currentIsProfit = isShowingOnTheFly ? previewRoundSummary.isProfit : roundSummary.isProfit;

  // Winning items filtered from active vouchers on-the-fly or settled
  const normalizedCurrentWinNum = currentWinningNumber ? currentWinningNumber.trim().padStart(2, '0') : '';
  const hasValidWinNum = /^\d{2}$/.test(normalizedCurrentWinNum);

  const winningTickets = useMemo(() => {
    if (isShowingOnTheFly) {
      return twoDWinningResults.settledVouchers.filter(v => v.items.some(item => item.isWon));
    }
    if (hasValidWinNum) {
      return activeRoundVouchers.filter(v =>
        v.items.some(item => String(item.number || '').trim().padStart(2, '0') === normalizedCurrentWinNum)
      );
    }
    return activeRoundVouchers.filter(v => v.items.some(item => item.isWon));
  }, [isShowingOnTheFly, hasValidWinNum, normalizedCurrentWinNum, activeRoundVouchers, twoDWinningResults]);

  const maxStake = useMemo(() => {
    let max = 0;
    winningTickets.forEach(voucher => {
      const winItems = voucher.items.filter(i =>
        hasValidWinNum
          ? String(i.number || '').trim().padStart(2, '0') === normalizedCurrentWinNum
          : i.isWon
      );
      const totalStake = winItems.reduce((sum, i) => sum + i.amount, 0);
      if (totalStake > max) max = totalStake;
    });
    return max;
  }, [winningTickets, hasValidWinNum, normalizedCurrentWinNum]);

  // Single-Round Financial Statement Breakdown (Strictly isolated for this round)
  const singleRoundStatement: SingleRoundFinancialBreakdown = useMemo(() => {
    return calculateTwoDSingleRoundStatement({
      round: activeRound,
      vouchers: activeRoundVouchers,
      forwardSlips: activeRoundForwardSlips,
      winningNumber: currentWinningNumber,
      multiplier: currentMultiplier,
      settings,
      globalRates: getCustomerCommissionRates('2d'),
      roundRates: getAllRoundCustomerCommissions(),
      uplineGlobalRates: getUplineCommissionRates('2d'),
      uplineRoundRates: getAllRoundUplineCommissions()
    });
  }, [activeRound, activeRoundVouchers, activeRoundForwardSlips, currentWinningNumber, currentMultiplier, settings, commissionRevision]);

  return (
    <div className="max-w-7xl mx-auto p-3 sm:p-6 space-y-6">
      {/* Settle Form Card */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Trophy className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-slate-900">
                {isMyanmar ? 'ဇီးကွက် ပေါက်ဂဏန်း ထည့်သွင်းခြင်းနှင့် လျော်ကြေးရှင်းတမ်း' : 'Winning Result & Payout Settlement'}
              </h2>
              <span className="text-xs text-slate-500 font-medium">
                {activeRound?.name} ({activeRound?.session === 'morning' ? 'မနက် ၁၂:၀၁' : 'ညနေ ၀၄:၃၀'})
              </span>
            </div>
          </div>

          {isSettled && canEditSettled && (
            <button
              type="button"
              onClick={handleOpenReopenConfirm}
              className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isMyanmar ? 'ပေါက်ဂဏန်း ပြန်ဖွင့်/ပြင်မည်' : 'Reopen / Edit Result'}</span>
            </button>
          )}
          {isLockedSettled && (
            <div className="px-3.5 py-2 bg-slate-100 text-slate-600 border border-slate-200 text-xs font-bold rounded-xl flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>ကာလပိတ်ပြီး (ပြင်ဆင်၍မရပါ)</span>
            </div>
          )}
        </div>

        {/* Period-Open Edit Window / Reopened Banner */}
        {isSettled && canEditSettled && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span className="flex items-center gap-2 font-bold">
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                ရှင်းတမ်းထဲမှ ကာလပိတ် မနှိပ်သေးသမျှ ပေါက်ဂဏန်းပြင်ဆင်ခြင်း သို့မဟုတ် ပွဲစဉ်ပြန်ဖွင့်ခြင်းကို ပိုင်ရှင် Password ဖြင့် ပြုလုပ်နိုင်ပါသည်
              </span>
            </span>
            <span className="px-2.5 py-0.5 bg-amber-200/70 text-amber-950 font-black rounded-lg">
              ကာလမပိတ်သေး (ပြင်ဆင်နိုင်)
            </span>
          </div>
        )}
        {!isSettled && activeRound?.reopenedForEdit && (
          <div className="bg-sky-50 border border-sky-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
            <span className="flex items-center gap-2 font-bold">
              <RotateCcw className="w-4 h-4 text-sky-600 shrink-0" />
              <span>
                ပြန်လည်ပြင်ဆင်ရန် ဖွင့်လှစ်ထားသော ပွဲစဉ်ဖြစ်ပါသည် — စာရင်း/ဘောင်ချာများ ပြင်ဆင်ပြီးပါက ပေါက်ဂဏန်း ပြန်လည်အတည်ပြုပေးပါ
              </span>
            </span>
          </div>
        )}

        {/* Input Form */}
        <form onSubmit={handleTryWinning} className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
          <div className="sm:col-span-4">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-700">
                {isMyanmar ? 'ပေါက်ဂဏန်း (၀၀ မှ ၉၉)' : 'Winning Number (00-99)'}
              </label>
              {isTestingMode && (
                <span className="text-[11px] font-bold text-sky-600 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">
                  စမ်းသပ်နေဆဲ (Preview)
                </span>
              )}
            </div>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              disabled={isLockedSettled}
              placeholder="82"
              value={winningInput}
              onChange={(e) => {
                const val = convertMyanmarToEnglishDigits(e.target.value).replace(/\D/g, '').slice(0, 2);
                setWinningInput(val);
                if (isTestingMode) {
                  setTestedWinningNumber(val);
                }
              }}
              onFocus={(e) => {
                if (isLockedSettled) return;
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              onClick={(e) => {
                if (isLockedSettled) return;
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              className={`w-full h-14 px-4 text-center font-mono text-3xl font-black rounded-2xl border transition-all ${
                isLockedSettled
                  ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 bg-slate-50 focus:bg-white text-amber-950'
              }`}
            />
          </div>

          <div className="sm:col-span-4">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-bold text-slate-700">
                {isMyanmar ? 'ပေါက်ကြေးအဆ' : 'Multiplier'}
              </label>
            </div>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              disabled={isLockedSettled}
              value={multiplierInput}
              onChange={(e) => {
                const clean = convertMyanmarToEnglishDigits(e.target.value).replace(/\D/g, '');
                setMultiplierInput(clean);
                setMultiplierHintNotice(null);
              }}
              onFocus={(e) => {
                if (isLockedSettled) return;
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              onClick={(e) => {
                if (isLockedSettled) return;
                const target = e.currentTarget;
                target.select();
                setTimeout(() => target.select(), 20);
              }}
              className={`w-full h-14 px-4 text-right font-mono text-xl font-bold rounded-2xl border transition-all ${
                isLockedSettled
                  ? 'border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                  : 'border-slate-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 bg-slate-50 focus:bg-white'
              }`}
            />
            {multiplierHintNotice && (
              <p className="text-[11px] font-bold text-amber-800 bg-amber-50 p-2 rounded-xl border border-amber-200 mt-2 animate-in fade-in">
                💡 {multiplierHintNotice}
              </p>
            )}
          </div>

          <div className="sm:col-span-4 flex flex-col gap-1.5">
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isLockedSettled}
                onClick={handleTryWinning}
                className={`flex-1 h-14 ${
                  isLockedSettled
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    : isTestingMode
                    ? 'bg-sky-700 ring-2 ring-sky-400 shadow-md text-white cursor-pointer'
                    : 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer'
                } font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition-all`}
                title="ပေါက်မဲဂဏန်းကို အစမ်းတွက်ချက်ကြည့်မည် (ဒေတာမသိမ်းပါ)"
              >
                <Sparkles className="w-4 h-4 text-sky-200" />
                <span>{isTestingMode ? 'အစမ်းစစ်နေသည် (Preview)' : 'အစမ်းထည့်မည်'}</span>
              </button>
              <button
                type="button"
                disabled={isLockedSettled}
                onClick={handleOpenConfirm}
                className={`flex-1 h-14 ${
                  isLockedSettled
                    ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                    : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer'
                } font-bold text-xs rounded-2xl flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition-all`}
                title={isLockedSettled ? 'ပြင်ဆင်ခွင့် ပိတ်သွားပါပြီ' : 'ပေါက်မဲဂဏန်းကို လျှို့ဝှက်နံပါတ်ဖြင့် အတည်ပြုသိမ်းဆည်းမည်'}
              >
                {isLockedSettled ? <Lock className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-amber-200" />}
                <span>{isLockedSettled ? 'ပိတ်ပြီး (Locked)' : isSettled ? 'ပြင်ဆင်အတည်ပြုမည်' : 'အတည်ပြုမည်'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Password Prompt Area */}
        {isEnteringPassword && (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 space-y-3 animate-in fade-in slide-in-from-top-4 duration-150">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-xs">
              <AlertCircle className="w-4 h-4 text-amber-600 animate-bounce" />
              <span>
                {passwordPurpose === 'reopen'
                  ? `ပေါက်မဲ [${activeRound?.winningNumber}] အား ပယ်ဖျက်ပြီး ပွဲစဉ်ပြန်ဖွင့်ပြင်ဆင်ရန် ပိုင်ရှင် လျှို့ဝှက်နံပါတ် (Owner Password) ထည့်ပါ`
                  : isSettled
                  ? `ပေါက်မဲဂဏန်း [${winningInput}] သို့ ပြင်ဆင်အတည်ပြုရန် ပိုင်ရှင် လျှို့ဝှက်နံပါတ် (Owner Password) ထည့်ပါ`
                  : `ပေါက်မဲဂဏန်း [${winningInput}] အား အတည်ပြုသိမ်းဆည်းရန် ပိုင်ရှင် လျှို့ဝှက်နံပါတ် (Owner Password) ထည့်ပါ`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                placeholder="လျှို့ဝှက်နံပါတ် (Default: 123456)"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setConfirmError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSettleWithPassword(e);
                  }
                }}
                autoFocus
                className="flex-1 bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-3 py-2 outline-none font-bold text-slate-900 shadow-2xs font-mono"
              />
              <button
                type="button"
                onClick={handleSettleWithPassword}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer shadow-xs active:scale-95 transition-all flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{passwordPurpose === 'reopen' ? 'ပွဲစဉ်ပြန်ဖွင့်မည်' : 'အတည်ပြုသိမ်းဆည်းမည်'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEnteringPassword(false);
                  setConfirmPassword('');
                  setConfirmError(null);
                }}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
              >
                မလုပ်တော့ပါ
              </button>
            </div>
            {confirmError && (
              <p className="text-xs text-rose-600 font-bold animate-pulse flex items-center gap-1">
                ⚠️ {confirmError}
              </p>
            )}
          </div>
        )}

        {/* Success Confirmation Toast Banner */}
        {settledSuccessMsg && (
          <div className="bg-emerald-600 text-white rounded-2xl p-4 text-xs font-bold flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />
              <span>{settledSuccessMsg}</span>
            </div>
            <button onClick={() => setSettledSuccessMsg(null)} className="text-emerald-200 hover:text-white font-bold cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {/* Testing Preview Banner */}
        {isTestingMode && (
          <div className="bg-sky-50 border-2 border-sky-300 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in duration-200 mt-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-sky-100 text-sky-800 flex items-center justify-center font-bold font-sans shrink-0">
                🧪
              </div>
              <div>
                <h4 className="text-sm font-black text-sky-950">
                  ပေါက်ဂဏန်း [{currentWinningNumber}] ဖြင့် အစမ်းတွက်ချက် စစ်ဆေးနေပါသည်
                </h4>
                <p className="text-xs text-sky-800">
                  မှတ်တမ်းများကို သိမ်းဆည်းထားခြင်းမရှိပါ (ဒေတာမသိမ်းပါ)။ ဤပေါက်ဂဏန်းအား အတည်ယူရန် "အတည်ပြုမည်" ခလုတ်ကို နှိပ်ပြီး Password ပေးပါ။
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsTestingMode(false);
                  setTestedWinningNumber('');
                }}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                စမ်းသပ်မှု ပိတ်မည်
              </button>
              <button
                type="button"
                onClick={handleOpenConfirm}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>အတည်ပြုမည် (Password ဖြင့်)</span>
              </button>
            </div>
          </div>
        )}

        {/* Stage 1 Confirmed Banner (Awaiting Final Close & Excel Auto-Download) */}
        {isWinningConfirmed && !isSettled && (
          <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4 duration-200 mt-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold shrink-0">
                ✓
              </div>
              <div>
                <h4 className="text-sm font-black text-emerald-950">
                  ပေါက်မဲဂဏန်း [{confirmedWinningNumber}] အား စစ်ဆေးအတည်ပြုပြီးပါပြီ
                </h4>
                <p className="text-xs text-emerald-800">
                  ပွဲစဉ်ချုပ်အား အပြီးသတ်ပိတ်သိမ်းပြီး စာရင်းအတည်ပြုရန် အောက်ပါခလုတ်ကို နှိပ်ပါ။
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseRound}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer shrink-0 animate-bounce"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>ပွဲစဉ်ပိတ်သိမ်းပြီး အပြီးသတ်အတည်ပြုမည်</span>
            </button>
          </div>
        )}

        {/* Stage 2 Settled Confirmation Banner */}
        {isSettled && !isTestingMode && (
          <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in slide-in-from-top-4 duration-200 mt-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold shrink-0">
                ✓
              </div>
              <div>
                <h4 className="text-sm font-black text-emerald-950">
                  ပေါက်မဲ [{activeRound?.winningNumber}] တရားဝင် အတည်ပြုသိမ်းဆည်းပြီးပါပြီ
                </h4>
                <p className="text-xs text-emerald-800">
                  ပေါက်သူများနှင့် လျော်ကြေးများကို တွက်ချက်သိမ်းဆည်းထားပြီး ဖြစ်ပါသည်။ စာရင်းချုပ် Excel ဖိုင်အား လိုအပ်ပါက အောက်ပါခလုတ်ဖြင့် ထပ်မံထုတ်ယူနိုင်ပါသည်။
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={exportToExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel ပြန်ဒေါင်းမည်</span>
              </button>
              <label className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer">
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel မှ ပြန်သွင်းမည်</span>
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const res = await parseExcelToRoundData2D(file);
                      if (!res || res.vouchers.length === 0) {
                        alert(isMyanmar ? 'Excel ဖိုင်မှ ဒေတာဖတ်ရှု၍ မရပါ။ ဖိုင်ပုံစံ မှန်ကန်မှုရှိမရှိ စစ်ဆေးပါ။' : 'Failed to import Excel round data.');
                        return;
                      }
                      importRoundWithVouchers({
                        name: res.roundName,
                        drawDate: res.drawDate,
                        session: (res.session as any) || 'morning',
                        closingTime: res.closingTime,
                        status: res.winningNumber ? 'settled' : 'open',
                        multiplier: res.multiplier,
                        commissionRate: res.commissionRate,
                        winningNumber: res.winningNumber
                      }, res.vouchers);
                      alert(isMyanmar ? `[${res.roundName}] ပွဲစဉ်စာရင်းနှင့် ဘောင်ချာများကို Excel ဖိုင်မှ အောင်မြင်စွာ တင်သွင်းပြီးပါပြီ!` : `Successfully imported round and vouchers from Excel!`);
                    } catch (err: any) {
                      alert(err?.message || (isMyanmar ? 'Excel တင်သွင်းရာတွင် အမှားရှိနေပါသည်' : 'Failed to import Excel data'));
                    } finally {
                      e.target.value = '';
                    }
                  }}
                />
              </label>
              {onOpenStatement && (
                <button
                  type="button"
                  onClick={onOpenStatement}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4" />
                  <span>၂D ရှင်းတမ်း အပြည့်အစုံ</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Previous 2D Winning Draws Quick Strip (Strictly 2D only) */}
        {settled2DRounds.length > 0 && (
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 font-bold">
              <span className="flex items-center gap-1.5 text-teal-900">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>{isMyanmar ? 'ဇီးကွက် အရင်ပွဲစဉ်များ၏ ထွက်ပေါက်ဂဏန်း မှတ်တမ်းများ:' : 'Previous Winning Numbers:'}</span>
              </span>
              <span className="text-[11px] text-slate-400">
                {settled2DRounds.length} {isMyanmar ? 'ကြိမ် ပြီးဆုံး' : 'rounds'}
              </span>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {settled2DRounds.slice(0, 6).map((r) => {
                const isActive = r.id === activeRound?.id;
                const isMorning = r.session === 'morning' || r.name.includes('မနက်');
                const brake = r.winningNumber ? (parseInt(r.winningNumber[0], 10) + parseInt(r.winningNumber[1], 10)) % 10 : null;

                return (
                  <div
                    key={r.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs shrink-0 transition-all ${
                      isActive
                        ? 'bg-teal-50 border-teal-300 ring-2 ring-teal-200 shadow-xs'
                        : 'bg-slate-50 hover:bg-white border-slate-200'
                    }`}
                  >
                    <div className="text-left">
                      <span className="text-[10px] text-slate-500 block font-semibold flex items-center gap-1">
                        {isMorning ? 'မနက်' : 'ညနေ'} • {r.drawDate}
                      </span>
                      <span className="text-xs font-bold text-slate-800 block truncate max-w-[120px]">{r.name}</span>
                    </div>

                    <div className="font-mono text-base font-black px-2 py-0.5 rounded-lg bg-amber-400 text-amber-950 shadow-2xs border border-amber-300">
                      {r.winningNumber || '--'}
                    </div>

                    {brake !== null && (
                      <span className="text-[10px] font-bold text-teal-700 bg-teal-100 px-1.5 py-0.5 rounded">
                        {brake}B
                      </span>
                    )}

                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveRoundId(r.id);
                          if (r.winningNumber) setWinningInput(r.winningNumber);
                        }}
                        className="px-2 py-1 bg-white hover:bg-teal-600 hover:text-white border border-slate-300 text-slate-700 text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                        title="ဤပွဲစဉ်သို့ ကူးပြောင်းပြီး ပေါက်စာရင်းစစ်မည်"
                      >
                        {isMyanmar ? 'ဖွင့်စစ်မည်' : 'View'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Settlement Result Cards */}
      {(isTestingMode || isWinningConfirmed || isSettled) && currentWinningNumber && (
        <div className="space-y-6">
          {/* Prominent Next Session Launcher Banner */}
          {isSettled && !isTestingMode && (
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 sm:p-6 border border-indigo-900/60 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-2">
                  <Sparkles className="w-5 h-5 text-amber-400" />
                  <h3 className="text-base font-black text-white">
                    {isMorning
                      ? 'မနက်ပိုင်း စာရင်းချုပ် အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ'
                      : 'ညနေပိုင်း စာရင်းချုပ် အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ'}
                  </h3>
                </div>
                <p className="text-xs text-indigo-200 leading-relaxed">
                  ပေါက်ဂဏန်း [{currentWinningNumber}]၊ ရောင်းရငွေ၊ လျော်ကြေးစာရင်းအားလုံးကို မှတ်တမ်းထဲသို့ သိမ်းဆည်းထားပြီး ဖြစ်ပါသည်။
                </p>
              </div>

              <button
                type="button"
                onClick={handleStartNextSession}
                className="w-full sm:w-auto px-6 py-3.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm rounded-2xl flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all active:scale-95 shrink-0"
              >
                <span>
                  {isMorning
                    ? '🌆 ညနေပိုင်း (၀၄:၃၀) အတွက် အသစ်စတင်မည်'
                    : '☀️ မနက်ဖြန် မနက်ပိုင်း (၁၂:၀၁) အတွက် အသစ်စတင်မည်'}
                </span>
              </button>
            </div>
          )}

          {/* Active Round Isolated Financial Statement Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-4 sm:p-5 shadow-lg border border-indigo-500/30 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center text-teal-300 shrink-0">
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-white">
                    {activeRound?.name || 'လက်ရှိ ၂D ပွဲစဉ်'}
                  </h3>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                    isTestingMode 
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/40' 
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                  }`}>
                    {isTestingMode ? '🧪 အစမ်းတွက်ချက် စစ်ဆေးမှု (Preview)' : '✓ အတည်ပြုပြီး ရှင်းတမ်း'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-400 text-slate-950 font-mono">
                    ပေါက်ဂဏန်း: {currentWinningNumber || '--'} ({multiplierInput || currentMultiplier} ဆ)
                  </span>
                </div>
                <p className="text-xs text-indigo-200 mt-1 flex items-center gap-1.5 flex-wrap">
                  <span className="text-teal-300 font-bold">📌 ဤရှင်းတမ်းသည် ဤပွဲစဉ် ({activeRound?.session === 'morning' ? 'မနက် ၁၂:၀၁' : 'ညနေ ၀၄:၃၀'}) အတွက်သာ ဖြစ်ပြီး အခြားပွဲစဉ်များနှင့် ရောနှောခြင်းမရှိပါ။</span>
                  <span className="text-slate-400">• ဘောင်ချာ {singleRoundStatement.vouchersCount} စောင် • ပေါက်သူ {singleRoundStatement.winnersCount} ဦး</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => setIsCommissionPromptOpen(true)}
                className="px-3 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm transition-colors"
              >
                <Percent className="w-3.5 h-3.5" />
                <span>ထိုးသား / အထက်ဒိုင်ကော်</span>
              </button>
              <div className="text-right">
                <span className="text-[10px] text-slate-300 font-bold block uppercase tracking-wider">ဒိုင် အသားတင် ရလဒ်</span>
                <span className={`text-base sm:text-lg font-black font-mono px-3 py-1 rounded-xl border block ${
                  singleRoundStatement.isProfit
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                }`}>
                  {singleRoundStatement.isProfit ? '+' : '-'}{formatAmount(Math.abs(singleRoundStatement.netProfit), settings.currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Comprehensive 8-Step Formula Cards matching Header Financial Statement tab */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {/* 1. မူလထိုးကြေး */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 shadow-2xs hover:bg-white transition-all">
              <span className="text-[10px] font-black text-slate-500 block mb-0.5 uppercase tracking-wide">
                ၁။ မူလထိုးကြေး
              </span>
              <div className="text-sm font-black text-slate-900 font-mono">
                {formatAmount(singleRoundStatement.turnover, settings.currency)}
              </div>
              <span className="text-[9px] text-slate-400 block font-medium mt-0.5">
                ထိုးကြေး အားလုံးပေါင်း
              </span>
            </div>

            {/* 2. အထက်တင်ကြေး */}
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3 shadow-2xs hover:bg-indigo-50 transition-all">
              <span className="text-[10px] font-black text-indigo-900 block mb-0.5 uppercase tracking-wide">
                ၂။ အထက်တင်ကြေး
              </span>
              <div className="text-sm font-black text-indigo-950 font-mono">
                {formatAmount(singleRoundStatement.totalForwarded, settings.currency)}
              </div>
              <span className="text-[9px] text-indigo-600 block font-medium mt-0.5">
                ဒိုင်ကြီးဆီ လွှဲငွေ
              </span>
            </div>

            {/* 3. အောက်လက်ကော် */}
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3 shadow-2xs hover:bg-amber-50 transition-all">
              <span className="text-[10px] font-black text-amber-900 block mb-0.5 uppercase tracking-wide">
                ၃။ အောက်လက်ကော်
              </span>
              <div className="text-sm font-black text-amber-900 font-mono">
                -{formatAmount(singleRoundStatement.agentCommission, settings.currency)}
              </div>
              <span className="text-[9px] text-amber-700 block font-medium mt-0.5">
                ကိုယ်က ပေးရမည့်ငွေ
              </span>
            </div>

            {/* 4. အမှန်ရောင်းငွေ */}
            <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3 shadow-2xs hover:bg-sky-50/80 transition-all">
              <span className="text-[10px] font-black text-sky-900 block mb-0.5 uppercase tracking-wide">
                ၄။ အမှန်ရောင်းငွေ
              </span>
              <div className="text-sm font-black text-sky-950 font-mono">
                {formatAmount(singleRoundStatement.netSales, settings.currency)}
              </div>
              <span className="text-[9px] text-sky-700 block font-medium mt-0.5">
                ဒိုင်လက်ကျန်ရောင်းငွေ
              </span>
            </div>

            {/* 5. အထက်ပေါက်ကြေး */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 shadow-2xs hover:bg-emerald-50/80 transition-all">
              <span className="text-[10px] font-black text-emerald-900 block mb-0.5 uppercase tracking-wide">
                ၅။ အထက်ပေါက်ကြေး
              </span>
              <div className="text-sm font-black text-emerald-900 font-mono">
                +{formatAmount(singleRoundStatement.masterPayout, settings.currency)}
              </div>
              <span className="text-[9px] text-emerald-700 block font-medium mt-0.5">
                ဒိုင်ကြီး ပြန်လျော်ငွေ
              </span>
            </div>

            {/* 6. အထက်ကော်မရှင် */}
            <div className="bg-purple-50 border border-purple-200 rounded-2xl p-3 shadow-2xs hover:bg-purple-50/80 transition-all">
              <span className="text-[10px] font-black text-purple-900 block mb-0.5 uppercase tracking-wide">
                ၆။ အထက်ကော်မရှင်
              </span>
              <div className="text-sm font-black text-purple-900 font-mono">
                +{formatAmount(singleRoundStatement.forwardCommission, settings.currency)}
              </div>
              <span className="text-[9px] text-purple-700 block font-medium mt-0.5">
                ကိုယ်ရမည့် ကော်မရှင်ခ
              </span>
            </div>

            {/* 7. ပေးလျှော်ငွေ */}
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 shadow-2xs hover:bg-rose-50/80 transition-all">
              <span className="text-[10px] font-black text-rose-800 block mb-0.5 uppercase tracking-wide">
                ၇။ ပေးလျှော်ငွေ
              </span>
              <div className="text-sm font-black text-rose-800 font-mono">
                -{formatAmount(singleRoundStatement.totalPayout, settings.currency)}
              </div>
              <span className="text-[9px] text-rose-600 block font-medium mt-0.5">
                အောက်လက်ပေါက်ကြေး
              </span>
            </div>

            {/* 8. ဒိုင်အသားတင် အမြတ်/အရှုံး */}
            <div className={`rounded-2xl p-3 border shadow-2xs transition-all ${
              singleRoundStatement.isProfit ? 'bg-teal-50 border-teal-300' : 'bg-rose-100 border-rose-300'
            }`}>
              <span className={`text-[10px] font-black block mb-0.5 uppercase tracking-wide ${
                singleRoundStatement.isProfit ? 'text-teal-900' : 'text-rose-900'
              }`}>
                ၈။ အသားတင် {singleRoundStatement.isProfit ? 'အမြတ်' : 'အရှုံး'}
              </span>
              <div className={`text-sm font-black font-mono ${
                singleRoundStatement.isProfit ? 'text-teal-800' : 'text-rose-800'
              }`}>
                {singleRoundStatement.isProfit ? '+' : '-'}{formatAmount(Math.abs(singleRoundStatement.netProfit), settings.currency)}
              </div>
              <span className={`text-[9px] font-black block mt-0.5 ${
                singleRoundStatement.isProfit ? 'text-teal-700' : 'text-rose-700'
              }`}>
                {singleRoundStatement.isProfit ? 'အမြတ်' : 'အရှုံး'} ({singleRoundStatement.profitMargin}%)
              </span>
            </div>
          </div>

          {/* Single-Round Financial Statement Table Row (Matching Header tab format) */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
            <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between">
              <span className="font-black text-xs flex items-center gap-2">
                <Receipt className="w-3.5 h-3.5 text-teal-400" />
                <span>
                  ဤပွဲစဉ် စာရင်းရှင်းတမ်းဇယား (Header Tab ရှင်းတမ်း စံနှုန်းအတိုင်း)
                </span>
              </span>
              <span className="text-[10px] text-slate-300 font-bold">
                {activeRound?.drawDate || getLocalDateString()} • {activeRound?.session === 'morning' ? 'မနက် ၁၂:၀၁' : 'ညနေ ၀၄:၃၀'}
              </span>
            </div>
            <div className="overflow-x-auto whitespace-nowrap text-xs">
              <table className="w-full text-left">
                <thead className="bg-slate-100/90 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">ရက်စွဲ</th>
                    <th className="py-2.5 px-3">ပွဲစဉ်</th>
                    <th className="py-2.5 px-3 text-center">ပေါက်ဂဏန်း</th>
                    <th className="py-2.5 px-3 text-right">၁။ မူလထိုးကြေး</th>
                    <th className="py-2.5 px-3 text-right text-indigo-900">၂။ အထက်တင်ကြေး</th>
                    <th className="py-2.5 px-3 text-right text-amber-800">၃။ အောက်လက်ကော်</th>
                    <th className="py-2.5 px-3 text-right text-sky-900">၄။ အမှန်ရောင်းငွေ</th>
                    <th className="py-2.5 px-3 text-right text-emerald-800">၅။ အထက်ပေါက်ကြေး</th>
                    <th className="py-2.5 px-3 text-right text-purple-800">၆။ အထက်ကော်</th>
                    <th className="py-2.5 px-3 text-right text-rose-700">၇။ ပေးလျှော်ငွေ</th>
                    <th className="py-2.5 px-3 text-right font-black">၈။ ဒိုင်အသားတင်</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-800">
                      {activeRound?.drawDate || getLocalDateString()}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      <span className="px-1.5 py-0.5 text-[10px] font-black rounded bg-teal-100 text-teal-900 border border-teal-200 mr-1.5">
                        ဇီးကွက်
                      </span>
                      {activeRound?.name || '၂D ပွဲစဉ်'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono font-black text-amber-950 bg-amber-50">
                      <span className="bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md text-xs">
                        {currentWinningNumber || '--'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                      {formatAmount(singleRoundStatement.turnover, settings.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-indigo-900">
                      {singleRoundStatement.totalForwarded > 0 ? formatAmount(singleRoundStatement.totalForwarded, settings.currency) : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">
                      {singleRoundStatement.agentCommission > 0 ? `-${formatAmount(singleRoundStatement.agentCommission, settings.currency)}` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-950 bg-sky-50/50">
                      {formatAmount(singleRoundStatement.netSales, settings.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800 bg-emerald-50/40">
                      {singleRoundStatement.masterPayout > 0 ? `+${formatAmount(singleRoundStatement.masterPayout, settings.currency)}` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-purple-800 bg-purple-50/40">
                      {singleRoundStatement.forwardCommission > 0 ? `+${formatAmount(singleRoundStatement.forwardCommission, settings.currency)}` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700 bg-rose-50/40">
                      {singleRoundStatement.totalPayout > 0 ? `-${formatAmount(singleRoundStatement.totalPayout, settings.currency)}` : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-black">
                      <span className={`px-2 py-0.5 rounded-md font-mono text-xs ${
                        singleRoundStatement.isProfit
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-rose-100 text-rose-800 border border-rose-300'
                      }`}>
                        {singleRoundStatement.isProfit ? '+' : '-'}{formatAmount(Math.abs(singleRoundStatement.netProfit), settings.currency)}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Winning Tickets Table */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <span>{isMyanmar ? 'ပေါက်မဲရရှိသော ဘောင်ချာများ စာရင်း' : 'Winning Tickets List'}</span>
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-full">
                  {winningTickets.length}
                </span>
              </h3>

              <button
                type="button"
                onClick={exportToExcel}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isMyanmar ? 'Excel စာရင်းထုတ်' : 'Export Excel'}</span>
              </button>
            </div>

            {winningTickets.length === 0 ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <Trophy className="w-10 h-10 mx-auto stroke-1 text-slate-300" />
                <p className="text-sm font-medium">
                  {isMyanmar
                    ? `ပေါက်ဂဏန်း [${currentWinningNumber}] ကို ထိုးထားသူ မရှိပါ (ဒိုင်အပြည့်အဝ မြတ်ပါသည်)`
                    : 'No winning bets on this number.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-3">ဘောင်ချာအမှတ်</th>
                      <th className="p-3">ထိုးသူအမည်</th>
                      <th className="p-3">ဖုန်းနံပါတ်</th>
                      <th className="p-3 text-center">ပေါက်ဂဏန်း</th>
                      <th className="p-3 text-right">ထိုးကြေး</th>
                      <th className="p-3 text-right">အလျော်ငွေ (@{multiplierInput || currentMultiplier} ဆ)</th>
                      <th className="p-3 text-center">အခြေအနေ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {winningTickets.map(voucher => {
                      const winItems = voucher.items.filter(i =>
                        hasValidWinNum
                          ? String(i.number || '').trim().padStart(2, '0') === normalizedCurrentWinNum
                          : i.isWon
                      );
                      const totalWon = winItems.reduce((sum, i) => sum + (hasValidWinNum ? (i.amount * currentMultiplier) : (i.wonAmount || (i.amount * currentMultiplier))), 0);
                      const totalStake = winItems.reduce((sum, i) => sum + i.amount, 0);

                      return (
                        <tr key={voucher.id} className="hover:bg-amber-50/40 transition-colors">
                          <td className="p-3 font-bold text-slate-900 flex items-center gap-1">
                            {isSettled && !isTestingMode ? (
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 shrink-0" />
                            ) : (
                              totalStake === maxStake && maxStake > 0 && <span className="text-amber-500 text-lg leading-none">★</span>
                            )}
                            <span>{voucher.voucherNo}</span>
                          </td>
                          <td className="p-3 font-sans text-slate-800 font-bold">{voucher.customerName}</td>
                          <td className="p-3 text-slate-500">{voucher.customerPhone || '-'}</td>
                          <td className="p-3 text-center">
                            <span className="px-2.5 py-1 bg-amber-100 text-amber-900 font-black rounded-lg text-sm">
                              {currentWinningNumber}
                            </span>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-800">
                            {formatAmount(totalStake, settings.currency)}
                          </td>
                          <td className="p-3 text-right font-black text-rose-700 text-sm">
                            {formatAmount(totalWon, settings.currency)}
                          </td>
                          <td className="p-3 text-center">
                            <span className="px-2 py-0.5 bg-rose-100 text-rose-800 border border-rose-200 font-sans font-bold text-[11px] rounded-md">
                              {isMyanmar ? 'ရှင်းပေးရန်' : 'Payable'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <CustomerCommissionPromptModal
        isOpen={isCommissionPromptOpen}
        records={
          activeRound
            ? [{
                id: `2d-${activeRound.id}`,
                mode: '2d',
                name: activeRound.name,
                date: activeRound.drawDate,
                vouchersList: activeRoundVouchers,
                forwardList: activeRoundForwardSlips
              }]
            : []
        }
        currency={settings.currency}
        defaultFallbackRate={settings.defaultCustomerDiscount ?? 0}
        defaultUplineFallbackRate={settings.defaultCommissionRate ?? 0}
        title={`${activeRound?.name || 'ဇီးကွက် ပွဲစဉ်'} - ထိုးသား / အထက်ဒိုင်ကော် သတ်မှတ်ရန်`}
        onConfirm={() => {
          setCommissionRevision((r) => r + 1);
          setIsCommissionPromptOpen(false);
        }}
        onClose={() => setIsCommissionPromptOpen(false)}
      />
    </div>
  );
};
