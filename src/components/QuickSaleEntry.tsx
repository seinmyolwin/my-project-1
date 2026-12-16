import React, { useState, useId, useRef, useEffect, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Receipt,
  FileText,
  AlertTriangle,
  Sparkles,
  Zap,
  RotateCcw,
  Check,
  Percent,
  User,
  Phone,
  Layers,
  ArrowRight,
  Camera,
  Upload,
  Ban,
  ShieldAlert,
  CheckCircle2,
  X,
  Edit3,
  Lock,
  Printer,
  Clock,
  Send,
  XCircle
} from 'lucide-react';
import { useLottery } from '../context/LotteryContext';
import { BetItem, VoucherItem, Voucher, ThreeDQuickButtonItem } from '../types';
import { DEFAULT_3D_CUSTOM_BUTTONS } from '../utils/storage';
import { getPermutations, parseQuickBetText, formatAmount, LOTTERY_PATTERNS, convertMyanmarToEnglishDigits } from '../utils/lotteryUtils';
import {
  saveRawClip,
  StagedRawSource,
  pruneStagedRawSources,
  retainStagedRawSources,
  buildClipPayloadFromStagedSources,
  compressImageForArchive
} from '../utils/rawClipsUtils';
import { getTelegramOrders } from '../utils/telegramIntegration';
import { InlinePhotoScanWorkspace } from './InlinePhotoScanWorkspace';
import { OverLimitConfirmModal, OverLimitItemInfo } from './OverLimitConfirmModal';
import { CustomerNameAutocomplete } from './CustomerNameAutocomplete';
import {
  getUplineCommission,
  resolveCustomerCommissionRate,
  getCustomerCommissionRates,
  getRoundCustomerCommissions,
  COMMISSION_UPDATED_EVENT
} from '../utils/commissionUtils';
import { safeRound } from '../utils/moneyUtils';
import {
  playTapSound,
  playAddSound,
  playSuccessSound,
  playWarningSound,
  playDeleteSound
} from '../utils/audioUtils';
import { generateUUID } from '../utils/restorePoints';
import {
  COMMAND_RULES_UPDATED_EVENT,
  textContainsCustomRule,
  applyCustomAliasRules
} from '../utils/commandRulesUtils';

interface QuickSaleEntryProps {
  onVoucherCreated: (voucher: Voucher) => void;
  onOpenForwardModal?: (num?: string, amt?: number) => void;
  onOpenRoundManager?: () => void;
  onOpenCommandRules?: () => void;
  onOpenRawClipsModal?: () => void;
  onOpenTelegramHub?: () => void;
  onOpenBlockedReserve?: () => void;
  externalCartBatch?: { nonce: number; items: any[] } | null;
  onExternalCartConsumed?: () => void;
}

export const QuickSaleEntry: React.FC<QuickSaleEntryProps> = ({
  onVoucherCreated,
  onOpenForwardModal,
  onOpenRoundManager,
  onOpenCommandRules,
  onOpenRawClipsModal,
  onOpenTelegramHub,
  onOpenBlockedReserve,
  externalCartBatch,
  onExternalCartConsumed
}) => {
  const {
    activeRound,
    settings,
    addVoucher,
    aggregates,
    limits,
    blockedNumbers,
    vouchers,
    isNumberBlocked,
    getNumberLimit,
    addForwardSlip,
    activeRoundBlockedBets,
    recordBlockedBets
  } = useLottery();

  const pendingBlockedStats = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const b of activeRoundBlockedBets) {
      if (b.status === 'pending') {
        count += 1;
        total += b.amount;
      }
    }
    return { count, total };
  }, [activeRoundBlockedBets]);

  const isMyanmar = settings.language === 'my';

  const rootRef = useRef<HTMLDivElement>(null);
  // Form State
  const [customerName, setCustomerName] = useState('အထွေထွေ');
  const [customerPhone, setCustomerPhone] = useState('');
  const [commissionRevision, setCommissionRevision] = useState(0);
  useEffect(() => {
    const onCommUpdated = () => setCommissionRevision((r) => r + 1);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
  }, []);

  const discountPercent = useMemo(() => {
    const defaultRate = typeof settings.defaultCustomerDiscount === 'number'
      ? settings.defaultCustomerDiscount
      : 0;
    return resolveCustomerCommissionRate({
      mode: '3d',
      roundKey: activeRound?.id ? `3d-${activeRound.id}` : undefined,
      customerName: customerName.trim() || 'အထွေထွေ',
      defaultRate
    }).rate;
  }, [activeRound?.id, customerName, settings.defaultCustomerDiscount, commissionRevision]);
  const [notes, setNotes] = useState('');

  // Single Item Input
  const [numberInput, setNumberInput] = useState('');
  const [amountInput, setAmountInput] = useState('0');
  const [isRumble, setIsRumble] = useState(false);

  // Staged Bet Items in current voucher (with localStorage draft checkpoint recovery)
  const [stagedItems, setStagedItems] = useState<BetItem[]>(() => {
    try {
      const saved = localStorage.getItem('pos_quick_sale_3d_draft_items');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  // Tracking unconfirmed/active draft items (Yellow) vs confirmed staged items (Green)
  const [latestDraftIds, setLatestDraftIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('pos_quick_sale_3d_draft_ids');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [confirmClearActive, setConfirmClearActive] = useState(false);
  const [stagedRawSources, setStagedRawSources] = useState<StagedRawSource[]>(() => {
    try {
      const saved = localStorage.getItem('pos_quick_sale_3d_draft_raw_sources');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Synchronize staged checkpoints to localStorage to protect against refresh / loss
  useEffect(() => {
    try {
      if (stagedItems.length > 0) {
        localStorage.setItem('pos_quick_sale_3d_draft_items', JSON.stringify(stagedItems));
        localStorage.setItem('pos_quick_sale_3d_draft_ids', JSON.stringify(latestDraftIds));
        localStorage.setItem('pos_quick_sale_3d_draft_raw_sources', JSON.stringify(stagedRawSources));
      } else {
        localStorage.removeItem('pos_quick_sale_3d_draft_items');
        localStorage.removeItem('pos_quick_sale_3d_draft_ids');
        localStorage.removeItem('pos_quick_sale_3d_draft_raw_sources');
      }
    } catch {
      // safe fallback for private browsing
    }
  }, [stagedItems, latestDraftIds, stagedRawSources]);

  // Real-time Telegram Order status counts (Pending vs Approved vs Rejected)
  const [telegramCounts, setTelegramCounts] = useState<{ pending: number; approved: number; rejected: number }>({
    pending: 0,
    approved: 0,
    rejected: 0
  });

  useEffect(() => {
    const updateTelegramStatus = () => {
      try {
        const orders = getTelegramOrders();
        const pending = orders.filter(o => o.status === 'pending_review').length;
        const approved = orders.filter(o => o.status === 'approved').length;
        const rejected = orders.filter(o => o.status === 'rejected').length;
        setTelegramCounts({ pending, approved, rejected });
      } catch {
        // ignore fallback
      }
    };
    updateTelegramStatus();
    const interval = setInterval(updateTelegramStatus, 3000);
    return () => clearInterval(interval);
  }, []);

  // Batch / Quick text mode toggle
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [rawBatchText, setRawBatchText] = useState('');
  const [batchErrors, setBatchErrors] = useState<string[]>([]);

  // Inline Photo Scan Workspace state (visible directly on bet entry screen)
  const [isPhotoWorkspaceOpen, setIsPhotoWorkspaceOpen] = useState(false);
  const [workspacePhotoSrc, setWorkspacePhotoSrc] = useState<string | null>(null);
  const [workspaceRawText, setWorkspaceRawText] = useState('');
  const [workspaceCustomerName, setWorkspaceCustomerName] = useState('');
  const [scanTriggerNonce, setScanTriggerNonce] = useState(0);
  const compressedWorkspacePhotoRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!workspacePhotoSrc) {
      compressedWorkspacePhotoRef.current = null;
      return;
    }
    compressImageForArchive(workspacePhotoSrc).then((compressed) => {
      if (!cancelled) {
        compressedWorkspacePhotoRef.current = compressed;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workspacePhotoSrc]);

  // Instant Ctrl+V image paste support right on the bet entry screen
  useEffect(() => {
    const handleGlobalImagePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const blob = items[i].getAsFile();
          if (blob) {
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = (ev) => {
              if (ev.target?.result) {
                setWorkspacePhotoSrc(ev.target.result as string);
                setIsPhotoWorkspaceOpen(true);
                setScanTriggerNonce((n) => n + 1);
              }
            };
            reader.readAsDataURL(blob);
          }
          return;
        }
      }
    };
    const targetWin = rootRef.current?.ownerDocument?.defaultView || window;
    targetWin.addEventListener('paste', handleGlobalImagePaste);
    return () => targetWin.removeEventListener('paste', handleGlobalImagePaste);
  }, []);

  // Over-limit Decision Modal state
  const [isOverLimitModalOpen, setIsOverLimitModalOpen] = useState(false);
  const [pendingOverLimitItems, setPendingOverLimitItems] = useState<OverLimitItemInfo[]>([]);
  const [isSavingVoucher, setIsSavingVoucher] = useState(false);
  const isSavingRef = useRef(false);
  const lastSubmitTimeRef = useRef<number>(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [rulesRevision, setRulesRevision] = useState(0);
  const lastConsumedExternalNonceRef = useRef<number>(0);

  useEffect(() => {
    const onRulesUpdated = () => setRulesRevision((r) => r + 1);
    window.addEventListener(COMMAND_RULES_UPDATED_EVENT, onRulesUpdated);
    return () => window.removeEventListener(COMMAND_RULES_UPDATED_EVENT, onRulesUpdated);
  }, []);

  // Floating Toast / Feedback notification
  const [toastNotification, setToastNotification] = useState<{
    type: 'error' | 'warning' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (toastNotification) {
      const timer = setTimeout(() => {
        setToastNotification(null);
      }, 6000);
      return () => clearTimeout(timer);
    }
  }, [toastNotification]);

  // Consume external cart items sent from CommandRulesModal
  useEffect(() => {
    if (
      !externalCartBatch ||
      externalCartBatch.nonce === lastConsumedExternalNonceRef.current ||
      !Array.isArray(externalCartBatch.items) ||
      externalCartBatch.items.length === 0
    ) {
      return;
    }
    lastConsumedExternalNonceRef.current = externalCartBatch.nonce;

    const allowedItems: BetItem[] = [];
    const blockedEntries: Array<{ number: string; amount: number; betType?: string; customerName?: string; source: 'command_rule'; originalInput?: string }> = [];

    externalCartBatch.items.forEach((rawIt: any) => {
      const cleanNum = convertMyanmarToEnglishDigits(String(rawIt?.number || ''))
        .replace(/\D/g, '')
        .padStart(3, '0')
        .slice(-3);
      const amt = Number(rawIt?.amount) || 0;
      if (!/^\d{3}$/.test(cleanNum) || amt <= 0) return;

      if (isNumberBlocked(cleanNum)) {
        blockedEntries.push({
          number: cleanNum,
          amount: amt,
          betType: rawIt?.betType || (rawIt?.isRumble ? 'rumble' : 'straight'),
          customerName: customerName.trim() || undefined,
          source: 'command_rule',
          originalInput: rawIt?.originalInput || cleanNum
        });
      } else {
        allowedItems.push({
          id: `item-${generateUUID()}`,
          number: cleanNum,
          amount: amt,
          isRumble: Boolean(rawIt?.isRumble),
          betType: rawIt?.betType || (rawIt?.isRumble ? 'rumble' : 'straight'),
          groupId: rawIt?.groupId,
          originalNumber: rawIt?.originalNumber,
          originalAmount: rawIt?.originalAmount,
          permutations: rawIt?.permutations,
          originalInput: rawIt?.originalInput || cleanNum
        });
      }
    });

    if (blockedEntries.length > 0) {
      recordBlockedBets(blockedEntries);
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: `ပိတ်ဂဏန်း [${Array.from(new Set(blockedEntries.map(b => b.number))).join(', ')}] များကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါသည်`
      });
    }

    if (allowedItems.length > 0) {
      const addedIds = allowedItems.map((i) => i.id);
      playAddSound();
      setStagedItems((prev) => [...prev, ...allowedItems]);
      setLatestDraftIds(addedIds);
      setStagedRawSources((prev) => [
        ...prev,
        {
          id: `src-${generateUUID()}`,
          source: 'batch_paste',
          rawText: allowedItems
            .map((it) => `${it.number}=${it.amount}${it.isRumble ? 'R' : ''}`)
            .join(', '),
          itemIds: addedIds
        }
      ]);
      setToastNotification({
        type: 'success',
        message: isMyanmar
          ? `လမ်းညွှန်မှ ဂဏန်း ${allowedItems.length} ကွက် ဘောင်ချာထဲ ထည့်သွင်းပြီးပါပြီ`
          : `Added ${allowedItems.length} bets from Command Rules`
      });
    }

    onExternalCartConsumed?.();
  }, [externalCartBatch, isNumberBlocked, isMyanmar, onExternalCartConsumed, recordBlockedBets]);

  const handleApplyInlineScannedText = async (
    editedText: string,
    fullImageSrc: string | null,
    detectedCustomer?: string
  ) => {
    const cleanText = editedText.trim();
    if (!cleanText) return;

    const { items, errors } = parseQuickBetText(cleanText);
    const allowedItems: BetItem[] = [];
    const blockedEntries: Array<{ number: string; amount: number; betType?: string; customerName?: string; source: 'ocr'; originalInput?: string }> = [];

    items.forEach(it => {
      if (isNumberBlocked(it.number)) {
        blockedEntries.push({
          number: it.number,
          amount: it.amount,
          betType: it.betType || (it.isRumble ? 'rumble' : 'straight'),
          customerName: detectedCustomer?.trim() || customerName.trim() || undefined,
          source: 'ocr',
          originalInput: it.originalInput
        });
      } else {
        allowedItems.push(it);
      }
    });

    if (blockedEntries.length > 0) {
      recordBlockedBets(blockedEntries);
      const uniqueBlocked = Array.from(new Set(blockedEntries.map(b => b.number)));
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: `ပိတ်ဂဏန်း [${uniqueBlocked.join(', ')}] များကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါသည်`
      });
    }

    if (allowedItems.length === 0) {
      playWarningSound();
      if (blockedEntries.length === 0) {
        setToastNotification({
          type: 'error',
          message: errors[0] || (isMyanmar ? 'ဖတ်ရှု၍ရသော 3D ဂဏန်းမတွေ့ပါ' : 'No valid 3D bets found')
        });
      }
      return;
    }

    const addedIds = allowedItems.map(i => i.id);
    playAddSound();
    setStagedItems(prev => [...prev, ...allowedItems]);
    setLatestDraftIds(addedIds);

    const compressedPhoto = fullImageSrc
      ? (compressedWorkspacePhotoRef.current || await compressImageForArchive(fullImageSrc))
      : undefined;

    setStagedRawSources(prev => [
      ...prev,
      {
        id: `src-${generateUUID()}`,
        source: compressedPhoto ? 'ocr' : 'batch_paste',
        rawText: cleanText,
        imageDataUrl: compressedPhoto,
        itemIds: addedIds
      }
    ]);

    if (
      detectedCustomer &&
      (!customerName || customerName === 'အထွေထွေ' || customerName === 'အထွေထွေ (General)')
    ) {
      setCustomerName(detectedCustomer);
    }

    setToastNotification({
      type: 'success',
      message: isMyanmar
        ? `ဂဏန်း ${allowedItems.length} ကွက် ဘောင်ချာထဲ ထည့်သွင်းပြီးပါပြီ (ဘောင်ချာအတည်ပြုပါက မူရင်းဓာတ်ပုံကို Archive ထဲသိမ်းပေးမည်)`
        : `Added ${allowedItems.length} bets to voucher cart`
    });
  };

  const numberInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  // Unique customer names list for auto-complete (recent vouchers + registered commission customers)
  const previousCustomers = useMemo(() => {
    const names = new Set<string>();
    const sortedVouchers = [...vouchers].sort((a, b) => {
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return tb - ta;
    });
    sortedVouchers.forEach((v) => {
      const c = (v.customerName || '').trim();
      if (c && c !== 'အထွေထွေ' && c !== 'အထွေထွေ (General)' && c !== 'General') {
        names.add(c);
      }
    });
    if (activeRound?.id) {
      Object.keys(getRoundCustomerCommissions(`3d-${activeRound.id}`)).forEach((c) => {
        const trimmed = c.trim();
        if (trimmed && trimmed !== 'အထွေထွေ' && trimmed !== 'အထွေထွေ (General)') {
          names.add(trimmed);
        }
      });
    }
    Object.keys(getCustomerCommissionRates('3d')).forEach((c) => {
      const trimmed = c.trim();
      if (trimmed && trimmed !== 'အထွေထွေ' && trimmed !== 'အထွေထွေ (General)') {
        names.add(trimmed);
      }
    });
    return Array.from(names);
  }, [vouchers, activeRound?.id, commissionRevision]);

  // Real-time preview of numbers from numberInput (matching 2D logic & user spec)
  const parsedPreviewNumbers = useMemo(() => {
    const rawInput = convertMyanmarToEnglishDigits(numberInput).trim();
    if (!rawInput) return [];

    const aliased3D = applyCustomAliasRules(rawInput, '3d');
    const isCustomOrCommand3D =
      textContainsCustomRule(rawInput, '3d') ||
      aliased3D !== rawInput ||
      /\d\s*(?:ဘရိတ်|ထိပ်|ပိတ်)/i.test(aliased3D) ||
      /\b\d\s*[bB]\s*\d+/.test(aliased3D) ||
      /\d{3}\s*(?:=+|:+|-+|\s)\s*\d{2,}\s*(?:-|\s)*\s*(?:\/|[rR@]|အာ)\s*\d+/.test(aliased3D) ||
      /\d{3}[.\s-]*\(\s*\d+\s*\)/.test(aliased3D) ||
      /\.\d{3}/.test(aliased3D) ||
      /===|--|==/.test(aliased3D) ||
      /(?:^|[\s\-.])(?:[rR]|အာ)\s*\d+/.test(aliased3D) ||
      (/\d/.test(aliased3D) && /[^\d\s.,;=:\-_/*+@()rRbBဒဲ့တဲ့တည့်အာပတ်လည်ဘရိတ်ထိပ်ပိတ်]/i.test(aliased3D));

    if (isCustomOrCommand3D) {
      const previewAmt = Math.max(1, parseInt(convertMyanmarToEnglishDigits(amountInput).trim(), 10) || 1);
      const parsedRes = parseQuickBetText(rawInput, previewAmt);
      if (parsedRes.items.length > 0) {
        return Array.from(new Set(parsedRes.items.map((it) => it.number)));
      }
    }

    const hasStraightKeyword = /ဒဲ့|တဲ့|တည့်/i.test(rawInput);
    const hasRInInput = /r|R|အာ|ပတ်လည်|ပတ်/i.test(rawInput);
    const hasR = !hasStraightKeyword && (isRumble || hasRInInput);
    const cleanForNumbers = rawInput.replace(/ဒဲ့|တဲ့|တည့်|အာ|ပတ်လည်|ပတ်|r|R/gi, ' ');
    const rawTokens = cleanForNumbers.replace(/[,;:=_\-/*+]/g, ' ').split(/\s+/).filter(Boolean);

    // If last token is 4+ digits (like 1000, 5000) and there are prior tokens, treat as amount
    if (rawTokens.length > 1) {
      const lastToken = rawTokens[rawTokens.length - 1];
      if (lastToken.length >= 4 && /^\d+$/.test(lastToken)) {
        rawTokens.pop();
      }
    }

    const valid3D = rawTokens.map(t => t.padStart(3, '0')).filter(n => /^\d{3}$/.test(n));

    if (hasR) {
      const list: string[] = [];
      valid3D.forEach(n => {
        const perms = getPermutations(n);
        perms.forEach(r => {
          if (!list.includes(r)) list.push(r);
        });
      });
      return list;
    }
    return valid3D;
  }, [numberInput, isRumble, amountInput, rulesRevision]);

  // Current number limit check
  const isInputBlocked = useMemo(() => {
    return parsedPreviewNumbers.length === 1 && isNumberBlocked(parsedPreviewNumbers[0]);
  }, [parsedPreviewNumbers, isNumberBlocked]);

  const currentNumberWarning = useMemo(() => {
    if (parsedPreviewNumbers.length !== 1) return null;
    const num = parsedPreviewNumbers[0];
    const agg = aggregates[num];
    const isBlocked = isNumberBlocked(num);
    const limit = getNumberLimit(num);
    const currentSold = agg ? agg.totalSold : 0;
    const amt = parseInt(amountInput, 10) || 0;
    const totalWillBe = currentSold + amt;

    if (isBlocked) {
      return {
        type: 'danger',
        message: `⛔ ဤဂဏန်း [${num}] သည် ဒိုင်ကာဂဏန်း ဖြစ်ပါသည်! ထိုးကြေးမည်မျှတက်လာစေကာမူ လုံးဝလက်မခံပါ!`
      };
    }
    if (limit > 0 && totalWillBe > limit) {
      return {
        type: 'warning',
        message: `⚠️ ဂဏန်း [${num}] သတ်မှတ်ထိုးကြေး ကျော်လွန်နေပါသည် (ရောင်းပြီး: ${formatAmount(currentSold, settings.currency)} / ဘရိတ်: ${formatAmount(limit, settings.currency)}) - ဘောင်ချာထုတ်ချိန်တွင် ဒိုင်ကြီးဆီ ဆက်တင်နိုင်ပါသည်`
      };
    }
    if (limit > 0 && (totalWillBe / limit) >= (settings.lowStockAlertPercentage / 100)) {
      return {
        type: 'warning',
        message: `ဂဏန်း [${num}] လက်ကျန်နည်းနေပါသည် (${Math.round((totalWillBe / limit) * 100)}% ရောင်းပြီး)`
      };
    }
    return null;
  }, [parsedPreviewNumbers, amountInput, aggregates, isNumberBlocked, getNumberLimit, settings]);

  // Permutation count preview
  const permPreview = useMemo(() => {
    return parsedPreviewNumbers;
  }, [parsedPreviewNumbers]);

  // Calculate Subtotal and Net
  const subtotal = useMemo(() => {
    return safeRound(stagedItems.reduce((acc, item) => acc + (Number(item.amount) || 0), 0));
  }, [stagedItems]);

  const discountAmount = useMemo(() => {
    if (discountPercent <= 0) return 0;
    return safeRound((subtotal * discountPercent) / 100);
  }, [subtotal, discountPercent]);

  const netPayable = Math.max(0, safeRound(subtotal - discountAmount));

  // Add Single or Multiple Bet Handler
  const handleAddBet = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    // 1. Debounce protection against double-click or accidental multi-tap
    const now = Date.now();
    if (now - lastSubmitTimeRef.current < 400 || isSubmitting) {
      return;
    }
    lastSubmitTimeRef.current = now;
    setIsSubmitting(true);
    setTimeout(() => setIsSubmitting(false), 400);

    const rawInput = convertMyanmarToEnglishDigits(numberInput).trim();
    if (!rawInput) {
      playWarningSound();
      numberInputRef.current?.focus();
      return;
    }

    // Support custom command rules and multi-syntax 3D commands directly in quick input
    const aliased3D = applyCustomAliasRules(rawInput, '3d');
    const isCustomOrCommand3D =
      textContainsCustomRule(rawInput, '3d') ||
      aliased3D !== rawInput ||
      /\d\s*(?:ဘရိတ်|ထိပ်|ပိတ်)/i.test(aliased3D) ||
      /\b\d\s*[bB]\s*\d+/.test(aliased3D) ||
      /\d{3}\s*(?:=+|:+|-+|\s)\s*\d{2,}\s*(?:-|\s)*\s*(?:\/|[rR@]|အာ)\s*\d+/.test(aliased3D) ||
      /\d{3}[.\s-]*\(\s*\d+\s*\)/.test(aliased3D) ||
      /\.\d{3}/.test(aliased3D) ||
      /===|--|==/.test(aliased3D) ||
      /(?:^|[\s\-.])(?:[rR]|အာ)\s*\d+/.test(aliased3D) ||
      (/\d/.test(aliased3D) && /[^\d\s.,;=:\-_/*+@()rRbBဒဲ့တဲ့တည့်အာပတ်လည်ဘရိတ်ထိပ်ပိတ်]/i.test(aliased3D));

    if (isCustomOrCommand3D) {
      const fallbackAmt = parseInt(convertMyanmarToEnglishDigits(amountInput).trim(), 10) || 0;
      const { items: parsedItems, errors: parsedErrors } = parseQuickBetText(rawInput, fallbackAmt);

      if (parsedItems.length > 0) {
        const allowedItems: BetItem[] = [];
        const blockedEntries: Array<{ number: string; amount: number; betType?: string; customerName?: string; source: 'manual'; originalInput?: string }> = [];
        parsedItems.forEach((it) => {
          if (isNumberBlocked(it.number)) {
            blockedEntries.push({
              number: it.number,
              amount: it.amount,
              betType: it.betType || (it.isRumble ? 'rumble' : 'straight'),
              customerName: customerName.trim() || undefined,
              source: 'manual',
              originalInput: rawInput
            });
          } else {
            allowedItems.push({
              ...it,
              id: `item-${generateUUID()}`
            });
          }
        });

        if (blockedEntries.length > 0) {
          recordBlockedBets(blockedEntries);
          playWarningSound();
          setToastNotification({
            type: 'warning',
            message: `ပိတ်ဂဏန်း [${Array.from(new Set(blockedEntries.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းခဲ့သည်`
          });
          if (allowedItems.length === 0) {
            setNumberInput('');
            setAmountInput('');
            setIsRumble(false);
            numberInputRef.current?.focus();
          }
        }

        if (allowedItems.length > 0) {
          playAddSound();
          const newIds = allowedItems.map((i) => i.id);
          const totalEnteredAmt = allowedItems.reduce((s, it) => s + it.amount, 0);
          setStagedItems((prev) => [...prev, ...allowedItems]);
          setLatestDraftIds(newIds);
          setStagedRawSources((prev) => [
            ...prev,
            {
              id: `src-${generateUUID()}`,
              source: 'manual',
              rawText: fallbackAmt > 0 ? `${rawInput}=${fallbackAmt}` : rawInput,
              itemIds: newIds
            }
          ]);
          setNumberInput('');
          setAmountInput('');
          setIsRumble(false);
          numberInputRef.current?.focus();
          setToastNotification({
            type: 'success',
            message: isMyanmar
              ? `ဂဏန်း [${allowedItems.length} ကွက်] ${formatAmount(totalEnteredAmt, settings.currency)} ထည့်ပြီးပါပြီ`
              : `Added ${allowedItems.length} items to voucher`
          });
        }
        return;
      }

      if (parsedErrors.length > 0) {
        playWarningSound();
        setToastNotification({
          type: 'warning',
          message: parsedErrors[0]
        });
        amountInputRef.current?.focus();
        return;
      }
    }

    const hasStraightKeyword = /ဒဲ့|တဲ့|တည့်/i.test(rawInput);
    const hasRInInput = /r|R|အာ|ပတ်လည်|ပတ်/i.test(rawInput);
    const effectiveRumble = hasStraightKeyword ? false : (isRumble || hasRInInput);

    const cleanForNumbers = rawInput.replace(/ဒဲ့|တဲ့|တည့်|အာ|ပတ်လည်|ပတ်|r|R/gi, ' ');
    const rawTokens = cleanForNumbers.replace(/[,;:=_\-/*+]/g, ' ').split(/\s+/).filter(Boolean);

    if (rawTokens.length === 0) {
      playWarningSound();
      numberInputRef.current?.focus();
      return;
    }

    let amount = parseInt(convertMyanmarToEnglishDigits(amountInput).trim(), 10);
    let usedInlineAmount = false;

    // Check inline amount
    if (isNaN(amount) || amount <= 0) {
      if (rawTokens.length > 1) {
        const lastToken = rawTokens[rawTokens.length - 1];
        const parsedLast = parseInt(lastToken, 10);
        if (!isNaN(parsedLast) && parsedLast > 0) {
          amount = parsedLast;
          rawTokens.pop();
          usedInlineAmount = true;
        }
      }
    } else {
      if (rawTokens.length > 1) {
        const lastToken = rawTokens[rawTokens.length - 1];
        if (lastToken.length >= 4 && /^\d+$/.test(lastToken)) {
          const parsedLast = parseInt(lastToken, 10);
          if (!isNaN(parsedLast) && parsedLast > 0) {
            amount = parsedLast;
            rawTokens.pop();
            usedInlineAmount = true;
          }
        }
      }
    }

    if (isNaN(amount) || amount <= 0) {
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: isMyanmar ? 'ထိုးကြေးငွေ ထည့်သွင်းပါ (ဥပမာ- ၁၀၀၀)' : 'Enter bet amount (e.g., 1000)'
      });
      amountInputRef.current?.focus();
      return;
    }

    const targetNumbers = rawTokens.map(t => t.padStart(3, '0')).filter(n => /^\d{3}$/.test(n));

    if (targetNumbers.length === 0) {
      playWarningSound();
      setToastNotification({
        type: 'error',
        message: isMyanmar ? 'ဂဏန်း (၃ လုံး) မှန်ကန်စွာ ထည့်သွင်းပါ' : 'Enter valid 3-digit numbers'
      });
      numberInputRef.current?.focus();
      return;
    }

    const newItems: BetItem[] = [];
    const blockedEntries: Array<{ number: string; amount: number; betType: string; customerName?: string; source: 'manual'; originalInput: string }> = [];

    targetNumbers.forEach(cleanNum => {
      if (!effectiveRumble) {
        if (isNumberBlocked(cleanNum)) {
          blockedEntries.push({
            number: cleanNum,
            amount,
            betType: 'straight',
            customerName: customerName.trim() || undefined,
            source: 'manual',
            originalInput: cleanNum
          });
        } else {
          newItems.push({
            id: `item-${generateUUID()}`,
            number: cleanNum,
            amount: amount,
            isRumble: false,
            betType: 'straight',
            originalInput: cleanNum
          });
        }
      } else {
        const perms = getPermutations(cleanNum);
        const groupId = `r3d-${generateUUID()}`;
        const seenBlockedPerm = new Set<string>();
        perms.forEach(p => {
          if (isNumberBlocked(p)) {
            if (!seenBlockedPerm.has(p)) {
              seenBlockedPerm.add(p);
              blockedEntries.push({
                number: p,
                amount,
                betType: 'rumble',
                customerName: customerName.trim() || undefined,
                source: 'manual',
                originalInput: `${cleanNum} R`
              });
            }
          } else {
            if (!newItems.some(item => item.number === p && item.groupId === groupId)) {
              newItems.push({
                id: `item-${generateUUID()}`,
                number: p,
                amount: amount,
                isRumble: true,
                betType: 'rumble',
                groupId,
                originalNumber: cleanNum,
                originalAmount: amount,
                permutations: perms,
                originalInput: `${cleanNum} R`
              });
            }
          }
        });
      }
    });

    if (blockedEntries.length > 0) {
      recordBlockedBets(blockedEntries);
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: `ပိတ်ဂဏန်း [${Array.from(new Set(blockedEntries.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းခဲ့သည်`
      });
      if (newItems.length === 0) {
        setNumberInput('');
        setIsRumble(false);
        numberInputRef.current?.focus();
      }
    }

    if (newItems.length > 0) {
      playAddSound();
      const newIds = newItems.map(i => i.id);
      const rSuffix = isRumble && !hasRInInput && !hasStraightKeyword ? ' R' : '';
      const manualTypedLine = usedInlineAmount
        ? `${rawInput}${rSuffix}`
        : `${rawInput}${rSuffix}=${amount}`;

      setStagedItems(prev => [...prev, ...newItems]);
      setLatestDraftIds(newIds);
      setStagedRawSources(prev => [
        ...prev,
        {
          id: `src-${generateUUID()}`,
          source: 'manual',
          rawText: manualTypedLine,
          itemIds: newIds
        }
      ]);
      
      const displayNum = targetNumbers.length === 1 ? targetNumbers[0] : `${targetNumbers[0]} (${targetNumbers.length} ကွက်)`;
      const typeName = effectiveRumble ? (isMyanmar ? 'ပတ်လည်' : 'R') : (isMyanmar ? 'ဒဲ့' : 'Direct');
      const totalEnteredAmt = amount * newItems.length;

      setNumberInput('');
      setAmountInput('');
      setIsRumble(false);
      numberInputRef.current?.focus();
      setToastNotification({
        type: 'success',
        message: isMyanmar
          ? `ဂဏန်း [${displayNum}] (${typeName}) ${formatAmount(totalEnteredAmt, settings.currency)} ထည့်ပြီးပါပြီ`
          : `Added ${newItems.length} items to voucher`
      });
    }
  };

  // ဒဲ့ (Straight / Direct Handler)
  const handleAddStraightClick = () => {
    playTapSound();
    setIsRumble(false);
    const cleanNum = convertMyanmarToEnglishDigits(numberInput).trim();
    if (cleanNum) {
      const cleanForNumbers = cleanNum.replace(/ဒဲ့|တဲ့|တည့်|အာ|ပတ်လည်|ပတ်|r|R/gi, ' ');
      const rawTokens = cleanForNumbers.replace(/[,;:=_\-/*+]/g, ' ').split(/\s+/).filter(Boolean);
      const targetNumbers = rawTokens.map(t => t.padStart(3, '0')).filter(n => /^\d{3}$/.test(n));
      if (targetNumbers.length > 0) {
        setNumberInput(targetNumbers.join(' '));
        amountInputRef.current?.focus();
        setToastNotification({
          type: 'success',
          message: isMyanmar ? `ဒဲ့ [${targetNumbers.join(' ')}] (${targetNumbers.length} ကွက်) ဂဏန်းကွက်ထဲ ထည့်သွင်းပြီးပါပြီ။ ထိုးကြေးထည့်ပါ` : `Direct: ${targetNumbers.length} numbers selected.`
        });
      } else {
        amountInputRef.current?.focus();
        setToastNotification({
          type: 'success',
          message: isMyanmar ? 'ဒဲ့ (တိုက်ရိုက်) ရွေးထားပါသည်' : 'Direct selected'
        });
      }
    } else {
      numberInputRef.current?.focus();
      setToastNotification({
        type: 'warning',
        message: isMyanmar ? 'ဒဲ့ (တိုက်ရိုက်) အတွက် ဂဏန်း ရိုက်ထည့်ပါ' : 'Enter number for direct bet'
      });
    }
  };

  // ပတ်လည် / အာ (Rumble / Permutations) Handler
  const handleAddRumbleClick = () => {
    playTapSound();
    const cleanNum = convertMyanmarToEnglishDigits(numberInput).trim();
    if (!cleanNum) {
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: isMyanmar ? 'အာ (R) အတွက် ဂဏန်း ရိုက်ထည့်ပါ (ဥပမာ- ၁၂၃)' : 'Enter number to reverse (e.g. 123)'
      });
      numberInputRef.current?.focus();
      return;
    }

    const cleanForNumbers = cleanNum.replace(/ဒဲ့|တဲ့|တည့်|အာ|ပတ်လည်|ပတ်|r|R/gi, ' ');
    const rawTokens = cleanForNumbers.replace(/[,;:=_\-/*+]/g, ' ').split(/\s+/).filter(Boolean);
    const targetNumbers = rawTokens.map(t => t.padStart(3, '0')).filter(n => /^\d{3}$/.test(n));

    if (targetNumbers.length === 0) {
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: isMyanmar ? 'အာ (R) အတွက် ၃ လုံးဂဏန်း (၀၀၀ မှ ၉၉၉) မှန်ကန်စွာ ထည့်ပါ' : 'Enter valid 3-digit number (000-999)'
      });
      numberInputRef.current?.focus();
      return;
    }

    const reversedList: string[] = [];
    targetNumbers.forEach(n => {
      const perms = getPermutations(n);
      perms.forEach(p => {
        if (!reversedList.includes(p)) {
          reversedList.push(p);
        }
      });
    });

    setNumberInput(reversedList.join(' '));
    setIsRumble(false);
    amountInputRef.current?.focus();
    setToastNotification({
      type: 'success',
      message: isMyanmar
        ? `အာ [${reversedList.join(' ')}] (${reversedList.length} ကွက်) ဂဏန်းကွက်ထဲ ထည့်သွင်းပြီးပါပြီ။ ထိုးကြေးထည့်ပါ`
        : `Rumble: [${reversedList.join(' ')}] (${reversedList.length} numbers). Enter amount.`
    });
  };

  // Preset Patterns (အပူး, ပါဝါ, နက္ခတ်, ညီကို: fills numbers into number box matching 2D)
  const handleAddPatternPreset = (numbers: string[], label: string) => {
    playTapSound();
    setNumberInput(numbers.join(', '));
    setIsRumble(false);
    amountInputRef.current?.focus();
    setToastNotification({
      type: 'success',
      message: isMyanmar
        ? `[${label}] (${numbers.length} ကွက်) ရွေးချယ်ပြီးပါပြီ။ ထိုးကြေးထည့်ပြီး 'ထည့်မည်' ကိုနှိပ်ပါ`
        : `Selected [${label}] (${numbers.length} numbers). Enter amount and tap Add.`
    });
  };

  // Dynamic 3D Quick Action Buttons configured by the owner in Settings
  const active3DButtons = useMemo(() => {
    const list = settings.custom3DButtons && settings.custom3DButtons.length > 0
      ? settings.custom3DButtons
      : DEFAULT_3D_CUSTOM_BUTTONS;
    return list.filter(b => b.isEnabled);
  }, [settings.custom3DButtons]);

  const handleCustomButtonClick = (btn: ThreeDQuickButtonItem) => {
    if (btn.actionType === 'straight') {
      handleAddStraightClick();
    } else if (btn.actionType === 'rumble') {
      handleAddRumbleClick();
    } else if (btn.actionType === 'preset_list') {
      handleAddPatternPreset(btn.customNumbers || [], btn.label);
    }
  };

  // Edit Single Draft Item (fills input form and removes only that single item)
  const handleEditItem = (item: BetItem) => {
    playTapSound();
    const origNum = item.number;
    const origAmt = item.amount;
    const isR = false;

    setNumberInput(origNum);
    setAmountInput(String(origAmt));
    setIsRumble(isR);

    const itemsToRemove = new Set([item.id]);

    setStagedItems(prev => prev.filter(i => !itemsToRemove.has(i.id)));
    setLatestDraftIds(prev => prev.filter(id => !itemsToRemove.has(id)));
    setStagedRawSources(prev => pruneStagedRawSources(prev, itemsToRemove));

    numberInputRef.current?.focus();
    setToastNotification({
      type: 'warning',
      message: `ဂဏန်း [${origNum}] အား ပြင်ဆင်ရန် အောက်ပါအကွက်တွင် ဖြည့်သွင်းထားပါသည်`
    });
  };

  // Restart / Rollback from a specific Checkpoint item (Rule #9, #10)
  // Keeps all items before this index, populates input controls with this item's data, and cleans up subsequent items.
  const handleRestartFromCheckpoint = (index: number, item: BetItem) => {
    const removedCount = stagedItems.length - index;
    if (removedCount > 1) {
      const ok = window.confirm(
        isMyanmar
          ? `သတိပြုရန်: "ပြန်စ" ကို နှိပ်ပါက ဤဂဏန်း [${item.number}] နှင့် ၎င်းအောက်ရှိ ဂဏန်း ${removedCount - 1} ကွက် (စုစုပေါင်း ${removedCount} ကွက်) အားလုံး ပျက်သွားပါမည်။\n\n(ဤဂဏန်း တစ်ခုတည်းကိုသာ ဖျက်လိုပါက အမှိုက်ပုံး 🗑️ ခလုတ်ကို နှိပ်ပါ)\n\nဆက်လက်လုပ်ဆောင်မည်လား?`
          : `Warning: Restarting from here will remove [${item.number}] and all ${removedCount - 1} items below it (${removedCount} items total). To delete only one item, use the Trash icon. Continue?`
      );
      if (!ok) return;
    }
    playTapSound();
    const preservedItems = stagedItems.slice(0, index);

    setStagedItems(preservedItems);
    setStagedRawSources(prev => retainStagedRawSources(prev, new Set(preservedItems.map(i => i.id))));
    setLatestDraftIds([]);
    setNumberInput(item.originalNumber || item.number);
    setAmountInput(String(item.originalAmount || item.amount));
    setIsRumble(item.isRumble || false);
    numberInputRef.current?.focus();
    setToastNotification({
      type: 'warning',
      message: `ဂဏန်း [${item.originalNumber || item.number}] မှ ပြန်လည်စတင်ရန် Input Box ထဲ ပြန်ထည့်ပေးထားပြီး ယခင် Checkpoint အထိ အပြည့်အဝ ထိန်းသိမ်းထားပါသည်`
    });
  };

  // Remove Single Item (deletes only the clicked item, never deletes items below or sibling items)
  const handleRemoveItem = (id: string) => {
    const target = stagedItems.find(i => i.id === id);
    if (!target) return;

    playDeleteSound();

    const itemsToRemove = new Set([id]);
    setStagedItems(prev => prev.filter(item => !itemsToRemove.has(item.id)));
    setStagedRawSources(prev => pruneStagedRawSources(prev, itemsToRemove));
    setLatestDraftIds(prev => prev.filter(itemId => !itemsToRemove.has(itemId)));
  };

  // Add Pattern Numbers (e.g. Triples/Doubles, Power, Natkhat)
  const handleAddPattern = (name: string, numbers: string[]) => {
    const amount = parseInt(amountInput, 10) || 1000;
    const allowed = numbers.filter(n => !isNumberBlocked(n));
    const blocked = numbers.filter(n => isNumberBlocked(n));

    if (blocked.length > 0) {
      recordBlockedBets(
        blocked.map(num => ({
          number: num,
          amount,
          betType: 'straight',
          customerName: customerName.trim() || undefined,
          source: 'pattern' as const,
          originalInput: name
        }))
      );
      playWarningSound();
      setToastNotification({
        type: 'warning',
        message: `[${name}] အတွင်းမှ ပိတ်ဂဏန်း [${blocked.join(', ')}] များကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါသည်`
      });
    }

    if (allowed.length === 0) {
      playWarningSound();
      return;
    }

    const newItems: BetItem[] = allowed.map((num, idx) => ({
      id: `item-pat-${Date.now()}-${idx}-${generateUUID()}`,
      number: num,
      amount: amount,
      isRumble: false,
      originalInput: `${name} (${num})`
    }));
    const newIds = newItems.map(i => i.id);
    playAddSound();
    setStagedItems(prev => [...prev, ...newItems]);
    setLatestDraftIds(newIds);
    setStagedRawSources(prev => [
      ...prev,
      {
        id: `src-${generateUUID()}`,
        source: 'manual',
        rawText: `${name}=${amount}`,
        itemIds: newIds
      }
    ]);
  };

  // Parse Text Batch
  const handleProcessBatchText = () => {
    const originalBatchText = rawBatchText.trim();
    if (!originalBatchText) return;
    const { items, errors } = parseQuickBetText(originalBatchText);
    const allowedItems: BetItem[] = [];
    const blockedEntries: Array<{ number: string; amount: number; betType?: string; customerName?: string; source: 'batch'; originalInput?: string }> = [];
    const blockedErrors: string[] = [];

    items.forEach(it => {
      if (isNumberBlocked(it.number)) {
        blockedEntries.push({
          number: it.number,
          amount: it.amount,
          betType: it.betType || (it.isRumble ? 'rumble' : 'straight'),
          customerName: customerName.trim() || undefined,
          source: 'batch',
          originalInput: it.originalInput
        });
        blockedErrors.push(`🔒 ဂဏန်း [${it.number}] (${formatAmount(it.amount, settings.currency)}) သည် ပိတ်ဂဏန်းဖြစ်သဖြင့် ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါသည်`);
      } else {
        allowedItems.push(it);
      }
    });

    if (blockedEntries.length > 0) {
      recordBlockedBets(blockedEntries);
    }

    setBatchErrors([...errors, ...blockedErrors]);

    if (allowedItems.length > 0) {
      const addedIds = allowedItems.map(i => i.id);
      playAddSound();
      setStagedItems(prev => [...prev, ...allowedItems]);
      setLatestDraftIds(addedIds);
      setStagedRawSources(prev => [
        ...prev,
        {
          id: `src-${generateUUID()}`,
          source: 'batch_paste',
          rawText: originalBatchText,
          itemIds: addedIds
        }
      ]);
      setRawBatchText('');
      if (errors.length === 0 && blockedErrors.length === 0) {
        setShowBatchModal(false);
      }
    } else if (blockedEntries.length > 0 && errors.length === 0) {
      playWarningSound();
      setRawBatchText('');
    } else {
      playWarningSound();
    }
  };

  // Finalize and Save Voucher helper
  const finalizeAndSaveVoucher = (itemsToSave: BetItem[], extraNotes?: string) => {
    if (!activeRound || activeRound.status !== 'open') {
      playWarningSound();
      alert('လက်ရှိပွဲစဉ် ပိတ်ထားပါသည် (သို့မဟုတ် ပေါက်ဂဏန်းအတည်ပြုပြီးဖြစ်ပါသည်)။ စာရင်းသွင်းရန် ပွဲစဉ်အသစ် အရင်ဖွင့်ပါ');
      isSavingRef.current = false;
      setIsSavingVoucher(false);
      return;
    }

    const voucherItems: VoucherItem[] = itemsToSave.map(item => ({
      number: item.number,
      amount: item.amount,
      betType: item.isRumble ? 'rumble' : 'straight',
      groupId: item.groupId,
      originalNumber: item.originalNumber,
      originalAmount: item.originalAmount,
      permutations: item.permutations
    }));

    const resolvedCustomerName = customerName.trim() || 'အထွေထွေ';
    const finalSubtotal = safeRound(itemsToSave.reduce((acc, item) => acc + (Number(item.amount) || 0), 0));
    const finalDiscount = discountPercent > 0 ? safeRound((finalSubtotal * discountPercent) / 100) : 0;
    const finalNetPayable = Math.max(0, safeRound(finalSubtotal - finalDiscount));

    const mergedNotes = [notes.trim(), extraNotes].filter(Boolean).join(' ');

    let newVoucher: Voucher;
    try {
      newVoucher = addVoucher({
        roundId: activeRound?.id || 'default',
        customerName: resolvedCustomerName,
        items: voucherItems,
        subtotal: finalSubtotal,
        discountPercent,
        discountAmount: finalDiscount,
        netPayable: finalNetPayable,
        notes: mergedNotes,
        isPaid: true,
        status: 'active'
      });
    } catch (err: any) {
      playWarningSound();
      alert(err?.message || 'ဘောင်ချာသိမ်းဆည်းရာတွင် အမှားရှိနေပါသည်');
      isSavingRef.current = false;
      setIsSavingVoucher(false);
      return;
    }

    const clipPayload = buildClipPayloadFromStagedSources(
      stagedRawSources,
      new Set(itemsToSave.map(it => it.id)),
      itemsToSave
    );
    const resolvedPhotoForArchive = clipPayload.imageDataUrl || compressedWorkspacePhotoRef.current || undefined;
    const resolvedImageUrls = clipPayload.imageUrls && clipPayload.imageUrls.length > 0
      ? clipPayload.imageUrls
      : (resolvedPhotoForArchive ? [resolvedPhotoForArchive] : undefined);
    const resolvedRawTextForArchive = clipPayload.rawText || workspaceRawText.trim();

    saveRawClip({
      category: '3d',
      roundId: activeRound?.id || 'round-3d',
      roundName: activeRound ? (activeRound.name || `${activeRound.drawDate} (3D)`) : '3D ပွဲစဉ်',
      date: activeRound?.drawDate || new Date().toLocaleDateString('en-CA'),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      voucherNumber: newVoucher.voucherNo || `ဘောင်ချာ (${vouchers.length + 1})`,
      customerName: newVoucher.customerName || resolvedCustomerName,
      customerPhone: newVoucher.customerPhone || customerPhone || undefined,
      rawText: resolvedRawTextForArchive,
      imageDataUrl: resolvedPhotoForArchive,
      imageUrls: resolvedImageUrls,
      itemCount: itemsToSave.length,
      totalAmountPreview: finalSubtotal,
      source: resolvedPhotoForArchive ? 'ocr' : clipPayload.source
    });

    // Clear Staging & Inline Photo Workspace after Voucher Confirmation
    setStagedItems([]);
    setStagedRawSources([]);
    setLatestDraftIds([]);
    setNotes('');
    setWorkspacePhotoSrc(null);
    setWorkspaceRawText('');
    setWorkspaceCustomerName('');
    setIsPhotoWorkspaceOpen(false);
    compressedWorkspacePhotoRef.current = null;
    playSuccessSound();
    setToastNotification({
      type: 'success',
      message: `ဘောင်ချာ ${newVoucher.voucherNo} အား အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ`
    });
    isSavingRef.current = false;
    setIsSavingVoucher(false);
    onVoucherCreated(newVoucher);
  };

  // Submit Voucher - checks for Blocked & Over-limit numbers
  const handleSaveVoucher = () => {
    if (!activeRound || activeRound.status !== 'open') {
      playWarningSound();
      alert('လက်ရှိပွဲစဉ် ပိတ်ထားပါသည် (သို့မဟုတ် ပေါက်ဂဏန်းအတည်ပြုပြီးဖြစ်ပါသည်)။ စာရင်းသွင်းရန် ပွဲစဉ်အသစ် အရင်ဖွင့်ပါ');
      setToastNotification({
        type: 'error',
        message: 'လက်ရှိပွဲစဉ် ပိတ်ထားပါသည် (သို့မဟုတ် ပေါက်ဂဏန်းအတည်ပြုပြီးဖြစ်ပါသည်)။ စာရင်းသွင်းရန် ပွဲစဉ်အသစ် အရင်ဖွင့်ပါ'
      });
      return;
    }

    if (stagedItems.length === 0 || isSavingVoucher || isSavingRef.current) {
      playWarningSound();
      return;
    }

    isSavingRef.current = true;
    setIsSavingVoucher(true);

    // 1. Strict Fail-Safe: Check for any Blocked Numbers (ပိတ်ဂဏန်း)
    const blockedFound = stagedItems.filter(item => isNumberBlocked(item.number));
    if (blockedFound.length > 0) {
      recordBlockedBets(
        blockedFound.map(b => ({
          number: b.number,
          amount: b.amount,
          betType: b.betType || (b.isRumble ? 'rumble' : 'straight'),
          customerName: customerName.trim() || undefined,
          source: 'manual' as const,
          originalInput: b.originalInput
        }))
      );
      const bNums = Array.from(new Set(blockedFound.map(b => b.number)));
      alert(`🔒 ပိတ်ဂဏန်း [${bNums.join(', ')}] များကို ဘောင်ချာထဲမှ ဖယ်ရှားပြီး ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါပြီ။`);
      const blockedIdSet = new Set(blockedFound.map(b => b.id));
      setStagedItems(prev => prev.filter(item => !isNumberBlocked(item.number)));
      setStagedRawSources(prev => pruneStagedRawSources(prev, blockedIdSet));
      isSavingRef.current = false;
      setIsSavingVoucher(false);
      return;
    }

    // 2. Over-Limit Check across cart items (Recorded separately for batch forwarding)
    const cartTotals = new Map<string, number>();
    stagedItems.forEach(item => {
      cartTotals.set(item.number, (cartTotals.get(item.number) || 0) + item.amount);
    });

    let hasOverLimit = false;
    const overLimitItemsInfo: OverLimitItemInfo[] = [];

    cartTotals.forEach((totalInCart, num) => {
      const limit = getNumberLimit(num);
      const existingSold = aggregates[num]?.totalSold || 0;
      if (limit > 0 && (existingSold + totalInCart > limit)) {
        hasOverLimit = true;
        overLimitItemsInfo.push({
          id: `overlimit-${num}-${Date.now()}`,
          number: num,
          limit: limit,
          existingSold: existingSold,
          originalAmount: totalInCart,
          excessAmount: Math.max(0, existingSold + totalInCart - limit),
          remainingQuota: Math.max(0, limit - existingSold),
          action: 'forward_excess'
        });
      }
    });

    if (hasOverLimit) {
      setPendingOverLimitItems(overLimitItemsInfo);
      setIsOverLimitModalOpen(true);
      isSavingRef.current = false;
      setIsSavingVoucher(false);
      return;
    }

    // Save voucher directly to ledger without interrupting the user
    finalizeAndSaveVoucher(stagedItems);
  };

  // Confirm over-limit resolution from OverLimitConfirmModal
  const handleConfirmOverLimit = (
    decisions: OverLimitItemInfo[],
    masterAgentName: string,
    masterAgentPhone: string,
    commissionRate: number
  ) => {
    const forwardItems: { number: string; amount: number }[] = [];
    const forwardNotesList: string[] = [];

    const decisionMap = new Map<string, OverLimitItemInfo>();
    decisions.forEach(d => decisionMap.set(d.number, d));

    const finalItems: BetItem[] = [];
    const forwardedNumbers = new Set<string>();
    const capQuotaMap = new Map<string, number>();

    // Iterate stagedItems directly in exact chronological entry order (never auto-sort via plain object keys)
    stagedItems.forEach(item => {
      const num = item.number;
      const decision = decisionMap.get(num);

      if (!decision) {
        // Not an over-limit number, keep as is
        finalItems.push(item);
        return;
      }

      if (decision.action === 'forward_excess') {
        // Retain customer's full bet on slip in original entry order, forward excess once per number
        finalItems.push(item);
        if (!forwardedNumbers.has(num) && decision.excessAmount > 0) {
          forwardedNumbers.add(num);
          forwardItems.push({ number: num, amount: decision.excessAmount });
          forwardNotesList.push(`${num} (+${formatAmount(decision.excessAmount, settings.currency)})`);
        }
      } else if (decision.action === 'forward_all') {
        // Retain on customer slip in original entry order, forward all once per number
        finalItems.push(item);
        if (!forwardedNumbers.has(num) && decision.originalAmount > 0) {
          forwardedNumbers.add(num);
          forwardItems.push({ number: num, amount: decision.originalAmount });
          forwardNotesList.push(`${num} (အားလုံး ${formatAmount(decision.originalAmount, settings.currency)})`);
        }
      } else if (decision.action === 'accept_locally') {
        // Dealer retains 100% locally
        finalItems.push(item);
      } else if (decision.action === 'cap_at_limit') {
        // Only accept up to remaining quota on the customer slip in original entry order
        const rem = capQuotaMap.has(num) ? capQuotaMap.get(num)! : decision.remainingQuota;
        const retainAmt = Math.min(item.amount, rem);
        capQuotaMap.set(num, rem - retainAmt);
        if (retainAmt > 0) {
          finalItems.push({
            ...item,
            amount: retainAmt
          });
        }
      } else if (decision.action === 'reject') {
        // Completely discard this number
      }
    });

    // Create Master Dealer Forward Slip if any items forwarded
    let forwardNotes = '';
    if (forwardItems.length > 0) {
      const fwdTotal = forwardItems.reduce((acc, i) => acc + i.amount, 0);
      const resolvedAgent = (masterAgentName || settings.defaultMasterAgentName || '').trim();
      if (!resolvedAgent) {
        alert('ဒိုင်ချုပ်အမည် သတ်မှတ်ပါ');
        return;
      }
      const commRate = typeof commissionRate === 'number'
        ? commissionRate
        : getUplineCommission(resolvedAgent, settings.defaultCommissionRate ?? 0, '3d');
      const commAmt = commRate > 0 ? safeRound((fwdTotal * commRate) / 100) : 0;
      const netPaid = Math.max(0, safeRound(fwdTotal - commAmt));

      try {
        addForwardSlip({
          roundId: activeRound?.id || 'default',
          masterAgentName: resolvedAgent,
          masterAgentPhone: (masterAgentPhone || settings.defaultMasterAgentPhone || '').trim(),
          items: forwardItems,
          totalAmount: fwdTotal,
          commissionRate: commRate,
          commissionAmount: commAmt,
          netPaid,
          notes: `ဖောက်သည် ${customerName || 'အထွေထွေ'} ၏ ဘောင်ချာမှ သတ်မှတ်ထိုးကြေး ပိုလျှံငွေ အထက်တင်ခြင်း`
        });
      } catch (err: any) {
        playWarningSound();
        alert(err?.message || 'အထက်ဒိုင်သို့ လွှဲတင်ရာတွင် အမှားရှိနေပါသည်');
        return;
      }

      forwardNotes = `(ဒိုင်ကြီးဆီ ဆက်တင်ငွေ: ${forwardNotesList.join(', ')})`;
    }

    setIsOverLimitModalOpen(false);
    setPendingOverLimitItems([]);

    if (finalItems.length > 0) {
      if (isSavingRef.current) return;
      isSavingRef.current = true;
      setIsSavingVoucher(true);
      finalizeAndSaveVoucher(finalItems, forwardNotes);
    } else {
      alert(isMyanmar ? 'ထိုးဂဏန်းများ အားလုံး ပယ်ဖျက်လိုက်သဖြင့် ဘောင်ချာမထုတ်ပါ' : 'All bets rejected, voucher not created.');
      setStagedItems([]);
      setStagedRawSources([]);
    }
  };

  const quickAmounts = [500, 1000, 2000, 3000, 5000, 10000, 20000];

  return (
    <div ref={rootRef} className="max-w-7xl mx-auto p-3 sm:p-6 space-y-6">
      {/* Floating / Top Toast Notification */}
      {toastNotification && (
        <div
          className={`rounded-2xl p-4 border flex items-center justify-between gap-3 shadow-md animate-in fade-in slide-in-from-top-2 duration-200 ${
            toastNotification.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : toastNotification.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toastNotification.type === 'error' ? (
              <Ban className="w-5 h-5 text-rose-600 shrink-0" />
            ) : toastNotification.type === 'warning' ? (
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            )}
            <span className="text-xs sm:text-sm font-bold">
              {toastNotification.message}
            </span>
          </div>
          <button
            onClick={() => setToastNotification(null)}
            className="p-1 rounded-lg hover:bg-black/5 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Banner / Round Status notice */}
      {(!activeRound || activeRound.status !== 'open') && (
        <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center font-bold shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-black text-rose-950">
                {isMyanmar
                  ? `လက်ရှိပွဲစဉ် [${activeRound?.name || ''}] ပိတ်ထားပါသည် (${activeRound?.status === 'settled' ? `ပေါက်မဲ ${activeRound?.winningNumber || ''} အတည်ပြုပြီး` : 'ပိတ်ထားသည်'})`
                  : 'Current round is closed or settled'}
              </h4>
              <p className="text-[11px] sm:text-xs text-rose-800">
                {isMyanmar
                  ? 'ဂဏန်းနှင့် ထိုးကြေးများ စမ်းသပ်ရိုက်နှိပ်နိုင်သော်လည်း နောက်ပွဲစဉ်အသစ် မဖွင့်မချင်း အရောင်းစာရင်းနှင့် ဘောင်ချာများ လုံးဝမှတ်တမ်းမယူပါ/စာရင်းမသွင်းပါ။'
                  : 'You can test inputting numbers, but no sales or vouchers will be recorded until a new round is opened.'}
              </p>
            </div>
          </div>
          {onOpenRoundManager && (
            <button
              type="button"
              onClick={onOpenRoundManager}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white rounded-xl text-xs font-black shrink-0 transition-all shadow-xs cursor-pointer"
            >
              {isMyanmar ? 'ပွဲစဉ်အသစ် ဖွင့်ရန်' : 'Open Round'}
            </button>
          )}
        </div>
      )}

      {/* Telegram Incoming Orders Status Indicators Bar */}
      <div className="bg-slate-900 text-white rounded-2xl p-3.5 shadow-md border border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold shrink-0">
            <Send className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-black text-slate-100 flex items-center gap-1.5">
              <span>{isMyanmar ? 'Telegram အမှာစာများ အခြေအနေ' : 'Telegram Orders Status'}</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              {isMyanmar ? 'စောင့်ဆိုင်းဆဲ / အတည်ပြုပြီး အမှာစာ စာရင်းများ' : 'Live Telegram order monitoring'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Pending Orders Badge */}
          <button
            type="button"
            onClick={() => onOpenTelegramHub?.()}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
              telegramCounts.pending > 0
                ? 'bg-amber-500 hover:bg-amber-600 text-white ring-2 ring-amber-300/60 animate-pulse'
                : 'bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700'
            }`}
            title={isMyanmar ? 'စောင့်ဆိုင်းဆဲ အမှာစာများ ကြည့်ရန်' : 'View Pending Orders'}
          >
            <Clock className="w-3.5 h-3.5 text-amber-200" />
            <span>{isMyanmar ? 'စောင့်ဆိုင်းဆဲ' : 'Pending'}: {telegramCounts.pending}</span>
          </button>

          {/* Approved Orders Badge */}
          <button
            type="button"
            onClick={() => onOpenTelegramHub?.()}
            className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
              telegramCounts.approved > 0
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-500'
                : 'bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700'
            }`}
            title={isMyanmar ? 'အတည်ပြုပြီး အမှာစာများ ကြည့်ရန်' : 'View Approved Orders'}
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200" />
            <span>{isMyanmar ? 'အတည်ပြုပြီး' : 'Approved'}: {telegramCounts.approved}</span>
          </button>

          {/* Rejected Orders Badge */}
          {telegramCounts.rejected > 0 && (
            <button
              type="button"
              onClick={() => onOpenTelegramHub?.()}
              className="px-3 py-1.5 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white border border-rose-500 flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
              title={isMyanmar ? 'ပယ်ဖျက်ပြီး အမှာစာများ ကြည့်ရန်' : 'View Rejected Orders'}
            >
              <XCircle className="w-3.5 h-3.5 text-rose-200" />
              <span>{isMyanmar ? 'ပယ်ဖျက်ပြီး' : 'Rejected'}: {telegramCounts.rejected}</span>
            </button>
          )}

          {/* Blocked Bets Reserve Badge */}
          {onOpenBlockedReserve && (
            <button
              type="button"
              onClick={onOpenBlockedReserve}
              className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
                pendingBlockedStats.count > 0
                  ? 'bg-orange-500 hover:bg-orange-600 text-white ring-2 ring-orange-300/60'
                  : 'bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700'
              }`}
              title="ပိတ်ဂဏန်း ထိုးကြေးမှတ်တမ်း ကြည့်ရန် / အထက်ဒိုင်တင်ရန်"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                ပိတ်ဂဏန်း: {pendingBlockedStats.count}
                {pendingBlockedStats.total > 0 ? ` (${formatAmount(pendingBlockedStats.total, settings.currency)})` : ''}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Photo Scan & Editable Copied Text Workspace right on the Bet Entry screen */}
      <InlinePhotoScanWorkspace
        isOpen={isPhotoWorkspaceOpen}
        onClose={() => setIsPhotoWorkspaceOpen(false)}
        mode="3d"
        isMyanmar={isMyanmar}
        currency={settings.currency}
        defaultAmount={parseInt(amountInput, 10) || 1000}
        activeImageSrc={workspacePhotoSrc}
        onImageChange={(src) => {
          setWorkspacePhotoSrc(src);
          if (src) setScanTriggerNonce((n) => n + 1);
        }}
        rawText={workspaceRawText}
        onRawTextChange={setWorkspaceRawText}
        detectedCustomerName={workspaceCustomerName}
        onDetectedCustomerNameChange={setWorkspaceCustomerName}
        onApplyCustomerNameToVoucher={(name) => setCustomerName(name)}
        onApplyParsedText={handleApplyInlineScannedText}
        scanTriggerNonce={scanTriggerNonce}
      />

      {/* Main Grid: Left = Entry Controls, Right = Slip Preview / Items Cart (On Mobile/Tablet, Voucher Draft on Top) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column (Desktop Left / Mobile Bottom): Quick Entry Pad & Helpers */}
        <div className="order-2 lg:order-2 lg:col-span-7 space-y-5">
          
          {/* Main Keypad / Input Box */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs space-y-5">
            
            {/* Box Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h2 className="text-xs sm:text-sm font-black text-slate-900">
                    {isMyanmar ? 'အမြန်သွင်း' : 'Fast Entry'}
                  </h2>
                </div>
              </div>

              {/* Action Buttons (Photo Scan & Batch Text) */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Photo OCR Scanner Trigger */}
                <button
                  type="button"
                  onClick={() => setIsPhotoWorkspaceOpen(prev => !prev)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-xs font-bold transition-transform active:scale-95 shadow-2xs cursor-pointer whitespace-nowrap ${
                    isPhotoWorkspaceOpen ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                  title="ဓါတ်ပုံ / စလစ်ထဲမှ ဂဏန်းများကို စာသားကူးပုံစံ ဖတ်ယူရန်"
                >
                  <Camera className="w-3 h-3 shrink-0" />
                  <span>{isMyanmar ? 'စကင်ဖတ်' : 'Scan'}</span>
                </button>

                {/* Batch Text Input Trigger */}
                <button
                  type="button"
                  onClick={() => setShowBatchModal(!showBatchModal)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-indigo-700 border border-slate-200 text-xs font-bold transition-all cursor-pointer whitespace-nowrap active:scale-95"
                  title="စာသားကူးထည့်ရန် (Batch Paste)"
                >
                  <FileText className="w-3 h-3 text-indigo-500 shrink-0" />
                  <span>{isMyanmar ? 'စာသားကူး' : 'Batch'}</span>
                </button>
              </div>
            </div>

            {/* Batch Text Drawer (if toggled) */}
            {showBatchModal && (
              <div className="bg-slate-50 border border-indigo-200 rounded-xl p-4 space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    {isMyanmar ? 'SMS / စာသားများမှ တိုက်ရိုက်ကူးထည့်ရန် (3D Parser)' : 'Paste Text from SMS/Chat'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenCommandRules?.()}
                      className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 flex items-center gap-1 cursor-pointer"
                    >
                      <span>ထိုးကြေးယူနည်း လမ်းညွှန်ကြည့်ရန်</span>
                    </button>
                    <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
                      နမူနာ: 123 456 1000/200
                    </span>
                  </div>
                </div>
                <textarea
                  value={rawBatchText}
                  onChange={(e) => setRawBatchText(convertMyanmarToEnglishDigits(e.target.value))}
                  onFocus={(e) => e.target.select()}
                  placeholder={`123 456 1000/200\n123=1000\n456-500\n789 R 1000\n555=2000`}
                  rows={4}
                  className="w-full bg-white border border-slate-200 rounded-xl p-2.5 text-xs text-slate-900 font-mono placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                />
                {batchErrors.length > 0 && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-700 space-y-1">
                    {batchErrors.map((err, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                        <span>{err}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap justify-between items-center gap-2">
                  {onOpenRawClipsModal && (
                    <button
                      type="button"
                      onClick={onOpenRawClipsModal}
                      className="text-[11px] font-bold text-amber-800 hover:text-amber-950 flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      <FileText className="w-3 h-3 text-amber-600" />
                      <span>မူရင်းစာသားမှတ်တမ်း ကြည့်မည်</span>
                    </button>
                  )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => { setShowBatchModal(false); setBatchErrors([]); }}
                      className="px-3.5 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs rounded-xl font-semibold cursor-pointer"
                    >
                      ပိတ်မည်
                    </button>
                    <button
                      type="button"
                      onClick={handleProcessBatchText}
                      className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs rounded-xl font-bold shadow-xs cursor-pointer"
                    >
                      စာရင်းထဲသို့ ထည့်သွင်းမည်
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Direct Form */}
            <form onSubmit={handleAddBet} className="space-y-3.5">
              {/* 1. Number Input (Full width on top matching 2D) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isMyanmar ? 'ဂဏန်း (၀၀၀-၉၉၉)' : 'Number (000-999)'}
                </label>
                <div className="relative">
                  <input
                    ref={numberInputRef}
                    type="text"
                    value={numberInput}
                    onChange={(e) => {
                      const val = convertMyanmarToEnglishDigits(e.target.value);
                      setNumberInput(val);
                      if (latestDraftIds.length > 0 && val.trim().length > 0) {
                        setLatestDraftIds([]);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (numberInput.trim().length > 0) {
                          amountInputRef.current?.focus();
                          amountInputRef.current?.select();
                        }
                      }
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
                    placeholder={isMyanmar ? '၃၄၅ သို့ ၄၅၆, ၇၈၉, ၄၅၇' : '345 or 456, 789, 457'}
                    className={`w-full h-12 sm:h-13 px-4 text-center font-mono text-xl sm:text-2xl font-black rounded-xl border transition-all ${
                      isInputBlocked
                        ? 'border-rose-400 bg-rose-50 text-rose-800'
                        : 'border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200 bg-slate-50 focus:bg-white text-indigo-950'
                    }`}
                    autoFocus
                  />
                  {parsedPreviewNumbers.length === 1 && (
                    <span className="absolute right-3 top-3.5 text-emerald-600">
                      <Check className="w-5 h-5" />
                    </span>
                  )}
                </div>
              </div>

              {/* 2. Action Buttons right below Number Input: Configured by Owner in Settings */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {active3DButtons.map((btn) => {
                  if (btn.actionType === 'straight') {
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={handleAddStraightClick}
                        className={`px-3 py-1 text-xs font-black rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                          !isRumble
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white ring-1 ring-emerald-500 shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200/90'
                        }`}
                        title={btn.desc}
                      >
                        <Check className="w-3 h-3" />
                        <span>{btn.label}</span>
                      </button>
                    );
                  }
                  if (btn.actionType === 'rumble') {
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={handleAddRumbleClick}
                        className={`px-3 py-1 text-xs font-black rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                          isRumble
                            ? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-1 ring-indigo-500 shadow-xs'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200/90'
                        }`}
                        title={btn.desc}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{btn.label}</span>
                      </button>
                    );
                  }
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleCustomButtonClick(btn)}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 rounded-lg text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                      title={btn.desc}
                    >
                      <span>{btn.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 3. Live Preview Info Bar & Number Badges Grid (Direct preview matching 2D & user spec!) */}
              {parsedPreviewNumbers.length > 0 && (
                <div className="space-y-1.5 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between px-3.5 py-2 bg-indigo-50/90 border border-indigo-200/90 rounded-xl text-xs font-bold text-indigo-900 shadow-2xs">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-indigo-600 animate-pulse"></span>
                      <span>{isMyanmar ? 'ရွေးချယ်ထားသော ဂဏန်း:' : 'Selected:'}</span>
                      <span className="font-mono font-black text-sm text-indigo-800">
                        {parsedPreviewNumbers.length} {isMyanmar ? 'ကွက်' : 'bets'}
                      </span>
                    </div>
                    {parseFloat(amountInput) > 0 && (
                      <div className="flex items-center gap-1.5 font-mono">
                        <span className="text-indigo-600">{isMyanmar ? 'စုစုပေါင်း:' : 'Total:'}</span>
                        <span className="font-black text-sm text-slate-900">
                          {(parsedPreviewNumbers.length * parseFloat(amountInput)).toLocaleString()} {settings.currency}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Direct visual grid of parsed numbers matching user request */}
                  {parsedPreviewNumbers.length > 1 && (
                    <div className="flex flex-wrap gap-1 p-2 bg-slate-50 border border-slate-200 rounded-xl max-h-24 overflow-y-auto">
                      {parsedPreviewNumbers.map((num, idx) => (
                        <span
                          key={`${num}-${idx}`}
                          className="px-2 py-0.5 bg-white border border-indigo-200 text-indigo-950 font-mono text-xs font-black rounded-md shadow-2xs"
                        >
                          {num}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 4. Compact Amount (Left) and Add Button (Right) side-by-side matching 2D */}
              <div className="grid grid-cols-12 gap-2.5 items-center pt-1">
                {/* Amount Input */}
                <div className="col-span-7 sm:col-span-8">
                  <div className="relative">
                    <input
                      ref={amountInputRef}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      placeholder={isMyanmar ? 'ထိုးကြေးငွေ (ဥပမာ- ၁၀၀၀)' : 'Amount (e.g., 1000)'}
                      value={amountInput}
                      onChange={(e) => {
                        const val = convertMyanmarToEnglishDigits(e.target.value).replace(/\D/g, '');
                        setAmountInput(val);
                        if (latestDraftIds.length > 0 && val.trim().length > 0) {
                          setLatestDraftIds([]);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddBet();
                        }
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
                      className="w-full h-11 px-3 text-right font-mono text-base sm:text-lg font-bold rounded-xl border border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200 bg-slate-50 focus:bg-white transition-all pr-9"
                    />
                    <span className="absolute right-2.5 top-3 text-[11px] font-bold text-slate-400 pointer-events-none">
                      {settings.currency}
                    </span>
                  </div>
                </div>

                {/* Add Button */}
                <div className="col-span-5 sm:col-span-4">
                  <button
                    type="submit"
                    disabled={isInputBlocked || isSubmitting}
                    className={`w-full h-11 font-black text-xs sm:text-sm rounded-xl flex items-center justify-center gap-1.5 shadow-xs transition-all ${
                      isInputBlocked || isSubmitting
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed border border-slate-300'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95 cursor-pointer shadow-indigo-700/20'
                    }`}
                  >
                    {isInputBlocked ? (
                      <>
                        <Ban className="w-3.5 h-3.5 text-rose-600" />
                        <span>{isMyanmar ? 'ဒိုင်ကာ' : 'Blocked'}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        <span>{isMyanmar ? 'ထည့်မည်' : 'Add'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Real-time Warning if stock/limit is reached */}
              {currentNumberWarning && (
                <div className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs font-medium animate-pulse ${
                  currentNumberWarning.type === 'danger'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}>
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{currentNumberWarning.message}</span>
                </div>
              )}

              {/* Quick Amount Preset Chips */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-500 block">
                  {isMyanmar ? 'အမြန်ငွေပမာဏ ရွေးချယ်ရန်:' : 'Quick Amount Presets:'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {quickAmounts.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountInput(String(amt))}
                      className={`px-3 py-1 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                        amountInput === String(amt)
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                          : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      {amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>
            </form>
          </div>

          {/* Quick Stats of Current Staged Bets */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between text-xs text-slate-500 shadow-2xs">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              <span>
                {isMyanmar ? 'လတ်တလော စာရင်းသွင်းထားသော ဂဏန်းအရေအတွက်:' : 'Staged Bet Count:'}
              </span>
              <span className="font-bold text-slate-900 font-mono text-sm bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
                {stagedItems.length}
              </span>
            </div>
            {stagedItems.length > 0 && (
              <div className="flex items-center gap-2">
                {latestDraftIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setLatestDraftIds([]);
                      setToastNotification({
                        type: 'success',
                        message: isMyanmar ? 'ဂဏန်းအားလုံးကို ယာယီအတည်ပြုပြီးပါပြီ' : 'Draft items confirmed'
                      });
                    }}
                    className="text-xs text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1 cursor-pointer bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded-lg border border-emerald-300 transition-colors shadow-2xs active:scale-95"
                    title={isMyanmar ? 'စစ်ဆေးဆဲ ဂဏန်းများကို ယာယီအတည်ပြုမည်' : 'Confirm Drafts'}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isMyanmar ? 'ယာယီအတည်' : 'Confirm'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playDeleteSound();
                    setStagedItems([]);
                    setStagedRawSources([]);
                    setLatestDraftIds([]);
                    setToastNotification({
                      type: 'warning',
                      message: isMyanmar ? 'စာရင်းသွင်းထားသော ဂဏန်းအားလုံးကို ဖျက်လိုက်ပါပြီ' : 'Cleared all staged items'
                    });
                  }}
                  className="text-xs text-rose-600 hover:text-rose-700 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                  title={isMyanmar ? 'အားလုံးဖျက်မည်' : 'Clear All'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isMyanmar ? 'အားလုံးဖျက်' : 'Clear'}</span>
                </button>
              </div>
            )}
          </div>

        </div>

        {/* Right Column (Desktop Right / Mobile Top): Customer Info & Staged Voucher Invoice Review */}
        <div className="order-1 lg:order-1 lg:col-span-5 space-y-5">
          
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col h-full justify-between space-y-5">
            
            {/* Voucher Header & Customer Info */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-indigo-600" />
                  <h3 className="text-base font-bold text-slate-900">
                    {isMyanmar ? 'ဘောင်ချာ / ပြေစာ အချက်အလက်' : 'Slip / Voucher Details'}
                  </h3>
                </div>
                <span className="text-xs bg-slate-100 text-slate-600 font-mono px-2.5 py-1 rounded-lg font-semibold">
                  {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              {/* Customer Name & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>{isMyanmar ? 'ဝယ်သူအမည်' : 'Customer Name'}</span>
                  </label>
                  <CustomerNameAutocomplete
                    value={customerName}
                    onChange={setCustomerName}
                    suggestions={previousCustomers}
                    placeholder="ဦးကျော် / မလှ"
                    accent="indigo"
                    defaultResetValue="အထွေထွေ"
                    isMyanmar={isMyanmar}
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{isMyanmar ? 'ဖုန်းနံပါတ်' : 'Phone (Optional)'}</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    pattern="[0-9+]*"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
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
                    placeholder="09-xxxxxxx"
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-indigo-500 transition-colors shadow-2xs"
                  />
                </div>
              </div>

              {/* Staged Items List Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 font-semibold px-1 pb-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800">{isMyanmar ? 'ထိုးဂဏန်းများ (အရောင်းစာရင်း)' : 'Bet Numbers'}</span>
                    <span className="px-2 py-0.5 bg-indigo-100 text-indigo-800 text-xs font-black rounded-full">
                      {stagedItems.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3">
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          if (latestDraftIds.length === 0 && stagedItems.length > 0) {
                            playTapSound();
                            setLatestDraftIds(stagedItems.map(i => i.id));
                            setToastNotification({
                              type: 'warning',
                              message: isMyanmar ? 'ဂဏန်းအားလုံးကို စစ်ဆေးဆဲအဖြစ် သတ်မှတ်ထားပါသည်' : 'Marked all as draft'
                            });
                          }
                        }}
                        className={`flex items-center gap-1 font-medium transition-colors ${
                          latestDraftIds.length > 0
                            ? 'text-amber-800 font-bold bg-amber-100/90 px-1.5 py-0.5 rounded-full border border-amber-300'
                            : 'text-amber-700'
                        }`}
                        title={isMyanmar ? 'စစ်ဆေးဆဲ (Draft)' : 'Draft items'}
                      >
                        <span className="w-2 h-2 rounded-full bg-amber-400 border border-amber-600 animate-pulse" />
                        <span>{isMyanmar ? 'စစ်ဆေးဆဲ' : 'Draft'}</span>
                        {latestDraftIds.length > 0 && (
                          <span className="font-mono text-[9px] bg-amber-200 px-1 rounded-full font-bold">
                            {latestDraftIds.length}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (latestDraftIds.length > 0) {
                            playTapSound();
                            setLatestDraftIds([]);
                            setToastNotification({
                              type: 'success',
                              message: isMyanmar ? 'စစ်ဆေးဆဲ ဂဏန်းများကို ယာယီအတည်ပြုပြီးပါပြီ' : 'Draft items confirmed'
                            });
                          }
                        }}
                        className={`flex items-center gap-1 font-medium transition-colors ${
                          latestDraftIds.length > 0
                            ? 'text-emerald-800 font-bold bg-emerald-100 hover:bg-emerald-200 px-2 py-0.5 rounded-full border border-emerald-300 cursor-pointer shadow-2xs active:scale-95'
                            : 'text-emerald-700'
                        }`}
                        title={isMyanmar ? 'စစ်ဆေးဆဲ ဂဏန်းများအားလုံးကို ယာယီအတည်ပြုမည်' : 'Confirm all drafts'}
                      >
                        <span className="w-2 h-2 rounded-full bg-emerald-500 border border-emerald-700" />
                        <span>{isMyanmar ? 'ယာယီအတည်' : 'Confirmed'}</span>
                      </button>
                    </div>

                    {stagedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          playDeleteSound();
                          setStagedItems([]);
                          setStagedRawSources([]);
                          setLatestDraftIds([]);
                          setToastNotification({
                            type: 'warning',
                            message: isMyanmar ? 'စာရင်းသွင်းထားသော ဂဏန်းအားလုံးကို ဖျက်လိုက်ပါပြီ' : 'Cleared all items'
                          });
                        }}
                        className="text-xs text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer ml-1 hover:underline"
                        title={isMyanmar ? 'အားလုံးဖျက်မည်' : 'Clear All'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isMyanmar ? 'အားလုံးဖျက်' : 'Clear'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl max-h-64 overflow-y-auto space-y-1.5 p-1.5">
                  {stagedItems.length === 0 ? (
                    <div className="py-8 px-4 text-center text-slate-400 text-xs space-y-2.5">
                      <p>{isMyanmar ? 'ဂဏန်းများ ထည့်သွင်းထားခြင်း မရှိသေးပါ' : 'No numbers added to slip yet'}</p>
                      <button
                        type="button"
                        onClick={() => setIsPhotoWorkspaceOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-indigo-700 border border-indigo-200 text-xs font-semibold shadow-2xs cursor-pointer transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{isMyanmar ? 'ဓါတ်ပုံစလစ် ရိုက်ထည့်ရန် နှိပ်ပါ' : 'Scan Voucher Photo'}</span>
                      </button>
                    </div>
                  ) : (
                    stagedItems.map((item, idx) => {
                      const isDraft = latestDraftIds.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between px-3 py-2 text-xs rounded-xl transition-all group ${
                            isDraft
                              ? 'bg-amber-50/95 border-2 border-amber-400 text-amber-950 shadow-xs ring-1 ring-amber-400/30'
                              : 'bg-emerald-50/80 border border-emerald-300 text-emerald-950 shadow-2xs hover:bg-emerald-100/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className={`font-mono text-[11px] w-5 text-right font-bold ${isDraft ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {idx + 1}.
                            </span>
                            <span className="font-mono font-black text-slate-900 text-sm tracking-wider">
                              {item.number}
                            </span>
                            {item.isRumble && (
                              <span className="text-[10px] bg-indigo-100 text-indigo-900 px-1.5 py-0.5 rounded font-mono font-bold">
                                R
                              </span>
                            )}
                            {item.originalInput && item.originalInput !== item.number && (
                              <span className="text-[10px] text-slate-500 truncate max-w-[90px]">
                                {item.originalInput}
                              </span>
                            )}
                            {isDraft ? (
                              <button
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  setLatestDraftIds(prev => prev.filter(id => id !== item.id));
                                }}
                                title={isMyanmar ? 'ဤဂဏန်းကို ယာယီအတည်ပြုရန် နှိပ်ပါ' : 'Click to confirm this bet'}
                                className="text-[10px] bg-amber-200 hover:bg-amber-300 text-amber-900 border border-amber-300 font-bold px-1.5 py-0.5 rounded-full flex items-center gap-1 shadow-2xs cursor-pointer transition-colors"
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                                <span>{isMyanmar ? 'စစ်ဆေးဆဲ' : 'Draft'}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  setLatestDraftIds(prev => [...prev, item.id]);
                                }}
                                title={isMyanmar ? 'စစ်ဆေးဆဲအဖြစ် ပြန်ထားရန် နှိပ်ပါ' : 'Click to mark as draft'}
                                className="text-[10px] bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-200 font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5 cursor-pointer transition-colors"
                              >
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>{isMyanmar ? 'ယာယီအတည်' : 'OK'}</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-emerald-700 mr-1">
                              {formatAmount(item.amount, settings.currency)}
                            </span>
                            {/* Checkpoint Restart (Rule #8, #9, #10) */}
                            <button
                              type="button"
                              onClick={() => handleRestartFromCheckpoint(idx, item)}
                              className="px-1.5 py-1 text-[10px] font-bold text-slate-600 hover:text-indigo-700 bg-slate-100 hover:bg-indigo-50 border border-slate-200 rounded-md transition-colors cursor-pointer flex items-center gap-0.5"
                              title={isMyanmar ? 'ဤဂဏန်းမှ စ၍ ပြန်လည်စတင်မည် (နောက်ပိုင်းအကွက်များ ဖယ်ရှားပြီး input ထဲ ပြန်ထည့်မည်)' : 'Restart checkpoint from here'}
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span className="hidden sm:inline">{isMyanmar ? 'ပြန်စ' : 'Revert'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditItem(item)}
                              className={`p-1 transition-colors cursor-pointer rounded-lg ${
                                isDraft
                                  ? 'text-amber-900 hover:text-indigo-600 hover:bg-amber-200/70'
                                  : 'text-slate-500 hover:text-indigo-600 hover:bg-slate-200/60'
                              }`}
                              title={isMyanmar ? 'ပြင်ဆင်မည်' : 'Edit item'}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(item.id)}
                              className="text-rose-500 hover:text-rose-700 p-1.5 transition-colors cursor-pointer rounded-lg hover:bg-rose-50"
                              title={isMyanmar ? 'ဤဂဏန်း တစ်ခုတည်း ဖျက်မည်' : 'Delete this item only'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Discount / Commission & Notes */}
              <div className="grid grid-cols-2 gap-3 pt-1">

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {isMyanmar ? 'မှတ်ချက်' : 'Notes'}
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ဥပမာ: KPay ပေးပြီး"
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 shadow-2xs"
                  />
                </div>
              </div>
            </div>

            {/* Calculations & Save Button */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              {/* Financial Breakdown */}
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-500">
                  <span>{isMyanmar ? 'စုစုပေါင်း ထိုးကြေး' : 'Subtotal'}:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatAmount(subtotal, settings.currency)}
                  </span>
                </div>
                {discountPercent > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>{isMyanmar ? `အောက်လက်ကော် (${discountPercent}%)` : `Downline Comm (${discountPercent}%)`}:</span>
                    <span className="font-mono font-bold">
                      -{formatAmount(discountAmount, settings.currency)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-black text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>{isMyanmar ? 'အသားတင် ပေးချေငွေ' : 'Net Total'}:</span>
                  <span className="font-mono text-base text-emerald-700">
                    {formatAmount(netPayable, settings.currency)}
                  </span>
                </div>
              </div>

              {/* Main Submit Voucher Button */}
              <button
                type="button"
                onClick={handleSaveVoucher}
                disabled={stagedItems.length === 0 || isSavingVoucher}
                className={`w-full py-3.5 font-bold text-sm rounded-xl flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all cursor-pointer ${
                  stagedItems.length === 0 || isSavingVoucher
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    : (!activeRound || activeRound.status !== 'open')
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {(!activeRound || activeRound.status !== 'open') ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Receipt className="w-4 h-4" />
                )}
                <span>
                  {(!activeRound || activeRound.status !== 'open')
                    ? (isMyanmar ? 'ပွဲစဉ်ပိတ်ထားသည် (စာရင်းမသွင်းပါ)' : 'Round Closed (Cannot Save)')
                    : (isMyanmar ? 'ဘောင်ချာ ထုတ်ယူမည် (Save & Print)' : 'Generate Voucher')}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

          </div>

        </div>

      </div>

      {/* Over-Limit / Dealer Forwarding Decision Modal */}
      <OverLimitConfirmModal
        isOpen={isOverLimitModalOpen}
        onClose={() => {
          setIsOverLimitModalOpen(false);
          setPendingOverLimitItems([]);
        }}
        overLimitItems={pendingOverLimitItems}
        customerName={customerName}
        onConfirm={handleConfirmOverLimit}
      />
    </div>
  );
};
