import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import {
  Send,
  CheckCircle2,
  XCircle,
  Clock,
  Camera,
  FileText,
  Copy,
  Check,
  Trash2,
  Plus,
  RefreshCw,
  Sparkles,
  User,
  Phone,
  ShieldCheck,
  X,
  Layers,
  Zap,
  MessageCircle,
  Bot,
  Link2,
  Globe,
  ExternalLink,
  Eye,
  EyeOff,
  AlertTriangle,
  Info,
  HelpCircle,
  Radio,
  RotateCcw,
  Edit3
} from 'lucide-react';
import {
  TelegramIncomingOrder,
  TelegramAccountConfig,
  TelegramBotInfo,
  getTelegramConfig,
  saveTelegramConfig,
  syncTelegramConfig,
  getTelegramOrders,
  saveTelegramOrders,
  fetchTelegramOrdersFromServer,
  updateTelegramOrderOnServer,
  deleteTelegramOrderOnServer,
  sendTelegramMessage,
  generateTelegramConfirmationMessage,
  testTelegramConnection,
  registerTelegramWebhook,
  clearTelegramToken,
  deleteTelegramWebhook,
  cleanTelegramToken,
  isValidTokenFormat,
  ConnectionStatus,
  getShopId,
  setShopId
} from '../utils/telegramIntegration';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import { useFootball } from '../context/FootballContext';
import { formatAmount, convertMyanmarToEnglishDigits, getPermutations, parseQuickBetText } from '../utils/lotteryUtils';
import { parseTwoDBatchInput, is2DRoundClosed } from '../utils/twoDLotteryUtils';
import { generateSubmissionFingerprint, isDuplicateSubmission } from '../utils/transactionUtils';
import { preprocessCanvas, performOfflineOCR, parseSlipImageText } from '../utils/imageOcrUtils';
import { BetItem, VoucherItem, TwoDVoucherItem, FootballBetSelection, FootballBetType } from '../types';
import { safeRound } from '../utils/moneyUtils';
import { playSuccessSound, playAddSound, playWarningSound, playTapSound, playDeleteSound } from '../utils/audioUtils';
import { saveRawClip } from '../utils/rawClipsUtils';
import { getStoredEnabledModes, EnabledModes } from '../utils/securityUtils';
import { COMMISSION_UPDATED_EVENT, resolveCustomerCommissionRate } from '../utils/commissionUtils';

interface TelegramOrdersHubModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TelegramOrdersHubModal: React.FC<TelegramOrdersHubModalProps> = ({ isOpen, onClose }) => {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();
  const football = useFootball();

  const [activeTab, setActiveTab] = useState<'queue' | 'new_order' | 'settings'>('queue');

  const telegramTabs = ['queue', 'new_order', 'settings'] as const;
  const handleTelegramSwipeLeft = () => {
    const idx = telegramTabs.indexOf(activeTab);
    if (idx !== -1 && idx < telegramTabs.length - 1) setActiveTab(telegramTabs[idx + 1]);
  };
  const handleTelegramSwipeRight = () => {
    const idx = telegramTabs.indexOf(activeTab);
    if (idx > 0) setActiveTab(telegramTabs[idx - 1]);
  };
  const telegramSwipeHandlers = useSwipeGesture({
    onSwipeLeft: handleTelegramSwipeLeft,
    onSwipeRight: handleTelegramSwipeRight,
    threshold: 45
  });
  const [orders, setOrders] = useState<TelegramIncomingOrder[]>(() => getTelegramOrders());
  const [config, setConfig] = useState<TelegramAccountConfig>(() => getTelegramConfig());

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');

  // New Direct Intake Form State
  const [newSenderName, setNewSenderName] = useState('');
  const [newSenderPhone, setNewSenderPhone] = useState('');
  const [newOrderType, setNewOrderType] = useState<'text' | 'photo'>('text');
  const [newCategory, setNewCategory] = useState<'3d' | '2d' | 'football'>('3d');
  const [newRawText, setNewRawText] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newPhotoPreview, setNewPhotoPreview] = useState<string | null>(null);
  const [isOcrProcessing, setIsOcrProcessing] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);

  // Bot Config State
  const [currentShopId, setCurrentShopId] = useState(() => getShopId());
  const [botToken, setBotToken] = useState(() => config.botToken || '');
  const [channelId, setChannelId] = useState(config.channelId || '');
  const [accountName, setAccountName] = useState(config.accountName || '');
  const [webhookUrl, setWebhookUrl] = useState(() => {
    if (config.webhookUrl && !config.webhookUrl.includes('telegram.shwemingalar.app')) {
      return config.webhookUrl;
    }
    if (typeof window !== 'undefined' && window.location.origin) {
      const activeShop = getShopId();
      return `${window.location.origin}/api/telegram/webhook/${activeShop}`;
    }
    return '';
  });
  const [configSuccess, setConfigSuccess] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [isRegisteringWebhook, setIsRegisteringWebhook] = useState(false);
  const [isRestoringPolling, setIsRestoringPolling] = useState(false);
  const [webhookActionMsg, setWebhookActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [testDiagnostics, setTestDiagnostics] = useState<{
    status?: ConnectionStatus;
    message?: string;
    bot?: TelegramBotInfo;
    errorType?: string;
    details?: string;
  } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [showBotToken, setShowBotToken] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [receptionMode, setReceptionMode] = useState<'polling' | 'webhook'>('polling');

  // Interactive Voucher Review & Edit Entry State
  const [isVoucherEntryMode, setIsVoucherEntryMode] = useState(false);
  const [voucherCustomerName, setVoucherCustomerName] = useState('');
  const [voucherCategory, setVoucherCategory] = useState<'3d' | '2d' | 'football'>('3d');
  const [voucherItems, setVoucherItems] = useState<{ number: string; amount: number; isRumble: boolean; originalRaw: string }[]>([]);
  const [voucherDiscountPercent, setVoucherDiscountPercent] = useState(0);
  const [addNumInput, setAddNumInput] = useState('');
  const [addAmtInput, setAddAmtInput] = useState('');
  const [addRumbleInput, setAddRumbleInput] = useState(false);
  const [rawBatchInputText, setRawBatchInputText] = useState('');
  const [isEditingRawText, setIsEditingRawText] = useState(false);
  const [latestDraftIndices, setLatestDraftIndices] = useState<number[]>([]);
  const [voucherParseWarnings, setVoucherParseWarnings] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resolveAutoCategory = (
    text: string,
    fallbackOrderCategory?: '3d' | '2d' | 'football',
    items?: { number: string }[]
  ): '3d' | '2d' | 'football' => {
    let enabledModes: EnabledModes;
    try {
      enabledModes = getStoredEnabledModes();
    } catch {
      enabledModes = { '3d': true, '2d': true, 'football': true };
    }

    const enabledList: ('3d' | '2d' | 'football')[] = [];
    if (enabledModes['3d']) enabledList.push('3d');
    if (enabledModes['2d']) enabledList.push('2d');
    if (enabledModes['football']) enabledList.push('football');

    // Rule 1: If only 1 mode is enabled in Settings, automatically assign that mode!
    if (enabledList.length === 1) {
      return enabledList[0];
    }

    // Rule 2: If multiple modes (2 or 3) are enabled in Settings, inspect the numbers!
    const clean = convertMyanmarToEnglishDigits(text || '').trim();

    // Check football keywords first if football is enabled
    if (enabledModes['football']) {
      const fbPattern = /body|over|under|အပေါ်|အောက်|မောင်း|ဂိုးပေါင်း|ဂိုး|vs|ခွက်|ဘောလုံး|မနက်ဖြန်ပွဲ/i;
      if (fbPattern.test(clean) || fbPattern.test(text || '')) {
        return 'football';
      }
    }

    // Check numbers in parsed items or raw text
    let num2DCount = 0;
    let num3DCount = 0;

    if (items && items.length > 0) {
      for (const it of items) {
        const cleanNum = (it.number || '').replace(/\D/g, '');
        if (cleanNum.length === 2) num2DCount++;
        else if (cleanNum.length === 3) num3DCount++;
      }
    }

    // Check explicit command prefixes
    if (/^\/2d\b|\b2d\b/i.test(clean) && enabledModes['2d']) return '2d';
    if (/^\/3d\b|\b3d\b/i.test(clean) && enabledModes['3d']) return '3d';
    if (/^\/(?:football|fb)\b|\bfootball\b|\bfb\b/i.test(clean) && enabledModes['football']) return 'football';

    // Strip rumble/slash/equal bet amounts so amounts (e.g., 300) are not counted as 3D bet numbers
    const cleanWithoutBetAmounts = clean
      .replace(/(?:r|R|အာ|ပတ်လည်|ပတ်)\s*\d+/gi, ' ')
      .replace(/\/\s*\d+/g, ' ')
      .replace(/=\s*\d+/g, ' ');

    // Also inspect tokens in raw text
    const cleanTokens = cleanWithoutBetAmounts
      .replace(/[,;:=_\-/*+]/g, ' ')
      .replace(/ကျပ်|ks|k|စီ/gi, ' ')
      .split(/\s+/)
      .map(t => t.replace(/\D/g, ''))
      .filter(Boolean);

    for (const t of cleanTokens) {
      if (t.length === 2) num2DCount++;
      else if (t.length === 3) num3DCount++;
    }

    // Check 2D specific syntax (Break, Head, Tail, Khway)
    const has2DSyntax = /[bB]|ဘရိတ်|ထိပ်|ပိတ်|ခွေ/.test(clean);
    if (has2DSyntax && enabledModes['2d']) {
      return '2d';
    }

    if (num2DCount > 0 && num3DCount === 0 && enabledModes['2d']) {
      return '2d';
    }
    if (num3DCount > 0 && num2DCount === 0 && enabledModes['3d']) {
      return '3d';
    }
    if (num2DCount > num3DCount && enabledModes['2d']) {
      return '2d';
    }
    if (num3DCount > num2DCount && enabledModes['3d']) {
      return '3d';
    }

    // If order already has a category and it is enabled in settings, keep it
    if (fallbackOrderCategory && enabledModes[fallbackOrderCategory]) {
      return fallbackOrderCategory;
    }

    // Fallback to first enabled mode in settings
    return enabledList[0] || '2d';
  };

  const handleParseTextToItems = (text: string, preferredCategory?: '3d' | '2d' | 'football') => {
    let resultItems: { number: string; amount: number; isRumble: boolean; originalRaw: string }[] = [];
    const clean = convertMyanmarToEnglishDigits(text || '').trim();
    if (!clean || clean === '[Photo Slip]') {
      const initialCat = resolveAutoCategory('', preferredCategory);
      return { items: [], detectedCategory: initialCat, warnings: [] as string[] };
    }

    // First attempt 2D parsing (unified with Quick Sale Entry Batch Paste — never auto-fill 1000)
    const parsed2D = parseTwoDBatchInput(clean, 0);
    const itemList2D = Array.isArray(parsed2D) ? parsed2D : ((parsed2D as any)?.items || []);
    const warnings2D: string[] = (parsed2D as any)?.warnings || [];

    // Second attempt 3D parsing (unified with Quick Sale Entry Batch Paste)
    const { items: items3D } = parseQuickBetText(clean);

    let detectedCat: '3d' | '2d' | 'football';

    // If preferredCategory is specified and produces items, use it. If it produces 0 items, pick the one that succeeded!
    if (preferredCategory === '2d' && itemList2D && itemList2D.length > 0) {
      detectedCat = '2d';
    } else if (preferredCategory === '3d' && items3D && items3D.length > 0) {
      detectedCat = '3d';
    } else if (preferredCategory === 'football') {
      detectedCat = 'football';
    } else if (itemList2D && itemList2D.length > 0 && (!items3D || items3D.length === 0)) {
      detectedCat = '2d';
    } else if (items3D && items3D.length > 0 && (!itemList2D || itemList2D.length === 0)) {
      detectedCat = '3d';
    } else {
      const candidateItems = (itemList2D && itemList2D.length > 0)
        ? itemList2D
        : (items3D && items3D.length > 0 ? items3D : []);
      detectedCat = resolveAutoCategory(clean, preferredCategory, candidateItems);
    }

    if (detectedCat === '2d' && itemList2D && itemList2D.length > 0) {
      resultItems = itemList2D.map(it => ({
        number: it.number,
        amount: it.amount,
        isRumble: it.isRumble || false,
        originalRaw: it.originalInput || it.number
      }));
    } else if (detectedCat === '3d' && items3D && items3D.length > 0) {
      resultItems = items3D.map(it => ({
        number: it.number,
        amount: it.amount,
        isRumble: it.isRumble || false,
        originalRaw: it.originalInput || `${it.number}=${it.amount}${it.isRumble ? 'R' : ''}`
      }));
    } else if (itemList2D && itemList2D.length > 0) {
      resultItems = itemList2D.map(it => ({
        number: it.number,
        amount: it.amount,
        isRumble: it.isRumble || false,
        originalRaw: it.originalInput || it.number
      }));
      detectedCat = '2d';
    } else if (items3D && items3D.length > 0) {
      resultItems = items3D.map(it => ({
        number: it.number,
        amount: it.amount,
        isRumble: it.isRumble || false,
        originalRaw: it.originalInput || `${it.number}=${it.amount}${it.isRumble ? 'R' : ''}`
      }));
      detectedCat = '3d';
    }

    return {
      items: resultItems,
      detectedCategory: detectedCat,
      warnings: detectedCat === '2d' ? warnings2D : []
    };
  };

  const ensureOrderParsed = (ord: TelegramIncomingOrder): TelegramIncomingOrder => {
    if (!ord.rawText || ord.rawText === '[Photo Slip]') return ord;
    if (ord.parsedItems && ord.parsedItems.length > 0 && ord.totalAmount > 0) return ord;
    const autoCat = resolveAutoCategory(ord.rawText, ord.category);
    const { items, detectedCategory } = handleParseTextToItems(ord.rawText, autoCat);
    if (items.length > 0) {
      const totalAmount = items.reduce((s, it) => s + (it.amount || 0), 0);
      return {
        ...ord,
        category: detectedCategory || ord.category,
        parsedItems: items,
        totalAmount
      };
    }
    return ord;
  };

  const handleStartVoucherEntry = (order: TelegramIncomingOrder) => {
    setSelectedOrderId(order.id);
    const sender = order.senderName?.trim();
    const defaultName = (sender && sender !== 'Telegram User' && sender !== 'Telegram ဝယ်သူ') ? sender : 'အထွေထွေ';
    setVoucherCustomerName(defaultName);

    const rawText = order.rawText ? order.rawText.trim() : '';
    setRawBatchInputText(rawText);
    setIsEditingRawText(false);

    // Auto-resolve business type using settings enabledModes and order numbers
    const autoCat = resolveAutoCategory(rawText, order.category, order.parsedItems);
    const { items: parsedList, detectedCategory, warnings } = handleParseTextToItems(rawText, autoCat);
    setVoucherCategory(detectedCategory || autoCat);
    setVoucherParseWarnings(warnings || []);

    if (parsedList.length > 0) {
      setVoucherItems(parsedList);
      setLatestDraftIndices(parsedList.map((_, i) => i));
    } else if (order.parsedItems && order.parsedItems.length > 0) {
      const fallbackItems = order.parsedItems.map(pi => ({
        number: pi.number,
        amount: pi.amount,
        isRumble: pi.isRumble,
        originalRaw: pi.originalRaw || pi.number
      }));
      setVoucherItems(fallbackItems);
      setLatestDraftIndices(fallbackItems.map((_, i) => i));
    } else {
      setVoucherItems([]);
      setLatestDraftIndices([]);
    }

    const resolvedStartCategory = detectedCategory || autoCat;
    setVoucherDiscountPercent(
      resolveDiscountForCategory(resolvedStartCategory, defaultName)
    );
    setAddNumInput('');
    setAddAmtInput('');
    setAddRumbleInput(false);
    setIsVoucherEntryMode(true);
  };

  const handleReparseRawText = () => {
    const { items: parsedList, detectedCategory, warnings } = handleParseTextToItems(rawBatchInputText, voucherCategory);
    setVoucherParseWarnings(warnings || []);
    if (parsedList.length > 0) {
      setVoucherItems(parsedList);
      setLatestDraftIndices(parsedList.map((_, i) => i));
      setVoucherCategory(detectedCategory);
      setVoucherDiscountPercent(resolveDiscountForCategory(detectedCategory, voucherCustomerName));
      playSuccessSound();
    } else {
      playWarningSound();
      alert(
        warnings && warnings.length > 0
          ? `⚠️ ${warnings.join('\n')}`
          : '⚠️ ရိုက်ထည့်ထားသော စာသားမှ ဂဏန်းနှင့် ထိုးကြေး ဖတ်ယူ၍ မရပါ (ဥပမာ- 23 63 15 21 29r300 သို့မဟုတ် 123 456 1000)'
      );
    }
  };

  const handleRestartFromIndex = (index: number) => {
    const removedCount = voucherItems.length - index;
    if (voucherCategory === '3d' && removedCount > 1) {
      const targetItem = voucherItems[index];
      const ok = window.confirm(
        `သတိပြုရန်: "ပြန်စ" ကို နှိပ်ပါက ဤဂဏန်း [${targetItem?.number || ''}] နှင့် ၎င်းအောက်ရှိ ဂဏန်း ${removedCount - 1} ကွက် (စုစုပေါင်း ${removedCount} ကွက်) အားလုံး ပျက်သွားပါမည်။\n\n(ဤဂဏန်း တစ်ခုတည်းကိုသာ ဖျက်လိုပါက အမှိုက်ပုံး 🗑️ ခလုတ်ကို နှိပ်ပါ)\n\nဆက်လက်လုပ်ဆောင်မည်လား?`
      );
      if (!ok) return;
    }
    playTapSound();
    const targetItem = voucherItems[index];
    if (!targetItem) return;
    const preserved = voucherItems.slice(0, index);
    setVoucherItems(preserved);
    setLatestDraftIndices(preserved.map((_, i) => i));
    setAddNumInput(targetItem.number);
    setAddAmtInput(String(targetItem.amount));
    setAddRumbleInput(targetItem.isRumble);
  };

  const handleAddItemToVoucher = () => {
    if (!addNumInput.trim()) return;
    const amount = parseInt(addAmtInput, 10);
    if (isNaN(amount) || amount <= 0) return;

    setVoucherItems(prev => [
      ...prev,
      {
        number: addNumInput.trim(),
        amount,
        isRumble: addRumbleInput,
        originalRaw: `${addNumInput.trim()}=${amount}${addRumbleInput ? 'R' : ''}`
      }
    ]);
    playAddSound();
    setAddNumInput('');
    setAddAmtInput('');
    setAddRumbleInput(false);
  };

  const handleRemoveVoucherItem = (index: number) => {
    setVoucherItems(prev => prev.filter((_, idx) => idx !== index));
    setLatestDraftIndices(prev => prev.filter(i => i !== index).map(i => i > index ? i - 1 : i));
  };

  const handleUpdateVoucherItem = (index: number, field: 'number' | 'amount' | 'isRumble', val: any) => {
    setVoucherItems(prev => prev.map((item, idx) => {
      if (idx !== index) return item;
      return { ...item, [field]: val };
    }));
  };

  const resolveDiscountForCategory = (
    cat: '3d' | '2d' | 'football',
    custName: string,
    roundIdOverride?: string
  ) => {
    const cleanName = custName.trim() || 'အထွေထွေ';
    if (cat === '3d') {
      const open3D = roundIdOverride
        ? lottery3D.rounds.find(r => r.id === roundIdOverride)
        : (lottery3D.rounds.find(r => r.id === lottery3D.activeRoundId && r.status === 'open') ||
           lottery3D.rounds.find(r => r.status === 'open') ||
           lottery3D.rounds[0]);
      return resolveCustomerCommissionRate({
        mode: '3d',
        roundKey: open3D?.id ? `3d-${open3D.id}` : undefined,
        customerName: cleanName,
        defaultRate: typeof lottery3D.settings.defaultCustomerDiscount === 'number'
          ? lottery3D.settings.defaultCustomerDiscount
          : 0
      }).rate;
    }
    if (cat === '2d') {
      const open2D = roundIdOverride
        ? lottery2D.rounds.find(r => r.id === roundIdOverride)
        : (lottery2D.rounds.find(r => r.id === lottery2D.activeRoundId && r.status === 'open' && !is2DRoundClosed(r)) ||
           lottery2D.rounds.find(r => r.status === 'open' && !is2DRoundClosed(r)) ||
           lottery2D.rounds[0]);
      return resolveCustomerCommissionRate({
        mode: '2d',
        roundKey: open2D?.id ? `2d-${open2D.id}` : undefined,
        customerName: cleanName,
        defaultRate: typeof lottery2D.settings.defaultCustomerDiscount === 'number'
          ? lottery2D.settings.defaultCustomerDiscount
          : 0
      }).rate;
    }
    return resolveCustomerCommissionRate({
      mode: 'football',
      roundKey: football.activeDate ? `football-${football.activeDate}` : undefined,
      customerName: cleanName,
      defaultRate: typeof football.settings.defaultCustomerDiscount === 'number'
        ? football.settings.defaultCustomerDiscount
        : 0
    }).rate;
  };

  const handleConfirmEditedVoucher = (order: TelegramIncomingOrder) => {
    if (order.status === 'approved') {
      alert('⚠️ ဤအမှာစာအား ယခင်ကပင် ဒိုင်စာရင်းသို့ အတည်ပြုပြီးဖြစ်ပါသည် (Duplicate approval blocked)');
      return;
    }
    const fp = generateSubmissionFingerprint('TG_CONFIRM_VOUCHER', {
      id: order.id,
      cat: voucherCategory,
      raw: rawBatchInputText,
      count: voucherItems.length
    });
    if (isDuplicateSubmission(fp, 4000)) {
      alert('⚠️ ခေတ္တစောင့်ပါ၊ ဤအမှာစာကို ယခုလေးတင် အတည်ပြုပြီးဖြစ်ပါသည်');
      return;
    }

    const validItems = voucherItems.filter(it => it.number && it.amount > 0);
    if (validItems.length === 0) {
      alert('⚠️ အနည်းဆုံး ဂဏန်း (၁) ကွက်နှင့် ထိုးကြေး ပမာဏ ဖြည့်သွင်းရပါမည်');
      return;
    }

    const isAll2D = validItems.every(pi => pi.number && pi.number.trim().length === 2);
    const isAll3D = validItems.every(pi => pi.number && pi.number.trim().length === 3);
    let effectiveCategory = voucherCategory;
    if (isAll2D) effectiveCategory = '2d';
    else if (isAll3D) effectiveCategory = '3d';

    let effectiveSubtotal = validItems.reduce((acc, it) => acc + (it.amount || 0), 0);
    const finalCustomerName = voucherCustomerName.trim() || 'အထွေထွေ';
    const open3DRoundCandidate = effectiveCategory === '3d'
      ? (lottery3D.rounds.find(r => r.id === lottery3D.activeRoundId && r.status === 'open') ||
         lottery3D.rounds.find(r => r.status === 'open'))
      : undefined;
    const open2DRoundCandidate = effectiveCategory === '2d'
      ? (lottery2D.rounds.find(r => r.id === lottery2D.activeRoundId && r.status === 'open' && !is2DRoundClosed(r)) ||
         lottery2D.rounds.find(r => r.status === 'open' && !is2DRoundClosed(r)))
      : undefined;
    const appliedDiscountPercent = resolveDiscountForCategory(
      effectiveCategory,
      finalCustomerName,
      effectiveCategory === '3d' ? open3DRoundCandidate?.id : effectiveCategory === '2d' ? open2DRoundCandidate?.id : undefined
    );
    let effectiveDiscountAmount = safeRound((effectiveSubtotal * appliedDiscountPercent) / 100);
    let effectiveNetPayable = Math.max(0, safeRound(effectiveSubtotal - effectiveDiscountAmount));

    let createdVoucherNo = '';
    let createdVoucherId = '';
    let activeRoundObj: any = null;
    let approvedItemCount = validItems.length;

    if (effectiveCategory === '3d') {
      const open3DRound = open3DRoundCandidate;

      if (!open3DRound) {
        alert('⚠️ ဖွင့်ထားသော အိုးစည်လေး (3D) ပွဲစဉ် မရှိသေးပါ (သို့မဟုတ် ပွဲစဉ်ပိတ်ထားပါသည်)။ "ပွဲစဉ်" စီမံခန့်ခွဲမှုမှ ဖွင့်လှစ်ပြီးမှ စာရင်းသွင်းပါ');
        return;
      }

      activeRoundObj = open3DRound;
      const allItems: VoucherItem[] = validItems.map(pi => ({
        number: pi.number.trim(),
        amount: pi.amount,
        betType: pi.isRumble ? 'rumble' : 'straight'
      }));
      const blockedItems = allItems.filter(it => lottery3D.isNumberBlocked(it.number));
      const items = allItems.filter(it => !lottery3D.isNumberBlocked(it.number));

      if (blockedItems.length > 0) {
        lottery3D.recordBlockedBets(
          blockedItems.map(b => ({
            number: b.number,
            amount: b.amount,
            betType: b.betType,
            customerName: finalCustomerName,
            source: 'telegram' as const
          })),
          open3DRound.id
        );
      }

      if (items.length === 0) {
        const bNums = Array.from(new Set(blockedItems.map(b => b.number))).join(', ');
        const updated = orders.map(o => o.id === order.id ? { ...o, status: 'approved' as const } : o);
        handleUpdateOrders(updated);
        updateTelegramOrderOnServer(order.id, { status: 'approved' });
        setIsVoucherEntryMode(false);
        playSuccessSound();
        alert(`🔒 ဂဏန်း [${bNums}] အားလုံး ပိတ်ဂဏန်းဖြစ်နေသဖြင့် ဘောင်ချာမသွင်းဘဲ ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါပြီ။`);
        return;
      }

      approvedItemCount = items.length;
      effectiveSubtotal = items.reduce((acc, it) => acc + (it.amount || 0), 0);
      effectiveDiscountAmount = safeRound((effectiveSubtotal * appliedDiscountPercent) / 100);
      effectiveNetPayable = Math.max(0, safeRound(effectiveSubtotal - effectiveDiscountAmount));

      try {
        const created = lottery3D.addVoucher({
          roundId: open3DRound.id,
          customerName: finalCustomerName,
          items,
          subtotal: effectiveSubtotal,
          discountPercent: appliedDiscountPercent,
          discountAmount: effectiveDiscountAmount,
          netPayable: effectiveNetPayable,
          isPaid: true,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });

        createdVoucherNo = created.voucherNo;
        createdVoucherId = created.id;
        lottery3D.setActiveRoundId(open3DRound.id);
        playSuccessSound();
        const blockedMsg = blockedItems.length > 0
          ? `\n(ပိတ်ဂဏန်း [${Array.from(new Set(blockedItems.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းထားပြီးပါပြီ)`
          : '';
        alert(`✅ မင်္ဂလာပါ! အိုးစည်လေး (3D) ဒိုင်စာရင်း သို့ ဘောင်ချာနံပါတ် (${created.voucherNo}) ဖြင့် အောင်မြင်စွာ ထည့်သွင်းပြီးပါပြီ! (အသားတင်: ${formatAmount(effectiveNetPayable, 'Ks')})${blockedMsg}`);
      } catch (err: any) {
        alert(`⚠️ အိုးစည်လေး (3D) စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err.message || err}`);
        return;
      }
    } else if (effectiveCategory === '2d') {
      const open2DRound = open2DRoundCandidate;

      if (!open2DRound) {
        alert('⚠️ ဖွင့်ထားသော ဇီးကွက် (2D) ပွဲစဉ် မရှိသေးပါ (သို့မဟုတ် ပွဲစဉ်ပိတ်ထားပါသည်)။ "ပွဲစဉ်" စီမံခန့်ခွဲမှုမှ ဖွင့်လှစ်ပြီးမှ စာရင်းသွင်းပါ');
        return;
      }

      activeRoundObj = open2DRound;
      const allItems: TwoDVoucherItem[] = validItems.map(pi => ({
        number: pi.number.trim(),
        amount: pi.amount,
        betType: pi.isRumble ? 'rumble' : 'straight'
      }));
      const blockedItems = allItems.filter(it => lottery2D.isNumberBlocked(it.number));
      const items = allItems.filter(it => !lottery2D.isNumberBlocked(it.number));

      if (blockedItems.length > 0) {
        lottery2D.recordBlockedBets(
          blockedItems.map(b => ({
            number: b.number,
            amount: b.amount,
            betType: b.betType,
            customerName: finalCustomerName,
            source: 'telegram' as const
          })),
          open2DRound.id
        );
      }

      if (items.length === 0) {
        const bNums = Array.from(new Set(blockedItems.map(b => b.number))).join(', ');
        const updated = orders.map(o => o.id === order.id ? { ...o, status: 'approved' as const } : o);
        handleUpdateOrders(updated);
        updateTelegramOrderOnServer(order.id, { status: 'approved' });
        setIsVoucherEntryMode(false);
        playSuccessSound();
        alert(`🔒 ဂဏန်း [${bNums}] အားလုံး ပိတ်ဂဏန်းဖြစ်နေသဖြင့် ဘောင်ချာမသွင်းဘဲ ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါပြီ။`);
        return;
      }

      approvedItemCount = items.length;
      effectiveSubtotal = items.reduce((acc, it) => acc + (it.amount || 0), 0);
      effectiveDiscountAmount = safeRound((effectiveSubtotal * appliedDiscountPercent) / 100);
      effectiveNetPayable = Math.max(0, safeRound(effectiveSubtotal - effectiveDiscountAmount));

      try {
        const created = lottery2D.addVoucher({
          roundId: open2DRound.id,
          customerName: finalCustomerName,
          items,
          subtotal: effectiveSubtotal,
          discountPercent: appliedDiscountPercent,
          discountAmount: effectiveDiscountAmount,
          netPayable: effectiveNetPayable,
          isPaid: true,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });

        createdVoucherNo = created.voucherNo;
        lottery2D.setActiveRoundId(open2DRound.id);
        playSuccessSound();
        const blockedMsg = blockedItems.length > 0
          ? `\n(ပိတ်ဂဏန်း [${Array.from(new Set(blockedItems.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းထားပြီးပါပြီ)`
          : '';
        alert(`✅ မင်္ဂလာပါ! ဇီးကွက် (2D) ဒိုင်စာရင်း သို့ ဘောင်ချာနံပါတ် (${created.voucherNo}) ဖြင့် အောင်မြင်စွာ ထည့်သွင်းပြီးပါပြီ! (အသားတင်: ${formatAmount(effectiveNetPayable, 'Ks')})${blockedMsg}`);
      } catch (err: any) {
        alert(`⚠️ ဇီးကွက် (2D) စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err.message || err}`);
        return;
      }
    } else {
      const availableMatches = football.matches.filter(m => m.status === 'upcoming' || m.status === 'live');
      if (availableMatches.length === 0) {
        alert(football.settings.language === 'my' ? 'လတ်တလော ထိုးနိုင်သော ဘောလုံးပွဲစဉ် မရှိသေးပါ' : 'No available football matches');
        return;
      }
      const selections: FootballBetSelection[] = validItems.map((b, idx) => {
        const found = availableMatches.find(m =>
          (b.originalRaw && (m.homeTeam.toLowerCase().includes(b.originalRaw.toLowerCase()) || m.awayTeam.toLowerCase().includes(b.originalRaw.toLowerCase())))
        ) || availableMatches[idx % availableMatches.length];

        return {
          matchId: found ? found.id : `match-order-${Date.now()}-${idx}`,
          matchSummary: found ? `${found.homeTeam} vs ${found.awayTeam}` : 'Special Match',
          league: found ? found.league : 'Football League',
          betType: 'body_home',
          choiceLabel: found ? `${found.homeTeam} (Body)` : 'Home Body',
          lineDescription: found ? `အကြော ${found.handicapValue}` : 'အကြော 0=0',
          odds: found ? found.bodyOdds : 1.0,
          outcome: 'pending'
        };
      });

      const combinedOdds = selections.reduce((acc, s) => acc * s.odds, 1.0);
      const potentialPayout = safeRound(effectiveSubtotal * combinedOdds);

      try {
        const createdSlip = football.addSlip({
          roundDate: football.activeDate,
          customerName: finalCustomerName,
          slipType: selections.length > 1 ? 'maung' : 'body_single',
          teamCount: selections.length,
          selections,
          stakeAmount: effectiveSubtotal,
          discountPercent: appliedDiscountPercent,
          discountAmount: effectiveDiscountAmount,
          netPayable: effectiveNetPayable,
          combinedOdds,
          potentialPayout,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });
        createdVoucherNo = createdSlip.slipNo || `FB-${createdSlip.id}`;
        playSuccessSound();
        alert(`✅ မင်္ဂလာပါ! ဘောလုံး ဒိုင်စာရင်း သို့ Slip အောင်မြင်စွာ ထည့်သွင်းပြီးပါပြီ! (အသားတင်: ${formatAmount(effectiveNetPayable, 'Ks')})`);
      } catch (err: any) {
        alert(`⚠️ ဘောလုံး စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err.message || err}`);
        return;
      }
    }

    // Save exact original customer input (photo or original text) to Raw Text Archive upon voucher confirmation
    const hasPhoto = Boolean(order.photoUrl && order.photoUrl.trim());
    const rawTextToArchive = hasPhoto
      ? ''
      : (order.rawText && order.rawText.trim() && order.rawText !== '[Photo Slip]')
      ? order.rawText.trim()
      : '';

    saveRawClip({
      category: effectiveCategory,
      roundId: activeRoundObj?.id || (effectiveCategory === 'football' ? `football-${football.activeDate}` : `round-${effectiveCategory}`),
      roundName: activeRoundObj
        ? (activeRoundObj.name || `${activeRoundObj.drawDate} (${effectiveCategory.toUpperCase()})`)
        : effectiveCategory === 'football'
        ? `ပစ်တိုင်းထောင် (${football.activeDate})`
        : `${effectiveCategory.toUpperCase()} ပွဲစဉ်`,
      date: activeRoundObj?.drawDate || (effectiveCategory === 'football' ? football.activeDate : new Date().toLocaleDateString('en-CA')),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      voucherNumber: createdVoucherNo || `ဘောင်ချာ (${effectiveCategory})`,
      customerName: finalCustomerName,
      customerPhone: order.senderPhone || undefined,
      rawText: rawTextToArchive,
      imageDataUrl: hasPhoto ? order.photoUrl : undefined,
      itemCount: approvedItemCount,
      totalAmountPreview: effectiveSubtotal,
      source: hasPhoto ? 'ocr' : 'telegram'
    });

    const updated = orders.map(o => o.id === order.id ? {
      ...o,
      status: 'approved' as const,
      ...(createdVoucherId ? { voucherId: createdVoucherId } : {})
    } : o);
    handleUpdateOrders(updated);
    updateTelegramOrderOnServer(order.id, { status: 'approved' });

    if (order.chatId) {
      sendTelegramMessage(
        order.chatId,
        generateTelegramConfirmationMessage(finalCustomerName, effectiveNetPayable)
      ).catch(() => {});
    }

    setIsVoucherEntryMode(false);
  };

  const [, setTgCommissionRevision] = useState(0);

  useEffect(() => {
    setOrders(prev => prev.map(ensureOrderParsed));
    const syncLocalOrders = () => {
      setOrders(getTelegramOrders().map(ensureOrderParsed));
    };
    const onCommUpdated = () => setTgCommissionRevision((r) => r + 1);
    window.addEventListener('shwe_telegram_orders_updated', syncLocalOrders);
    window.addEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    return () => {
      window.removeEventListener('shwe_telegram_orders_updated', syncLocalOrders);
      window.removeEventListener(COMMISSION_UPDATED_EVENT, onCommUpdated);
    };
  }, []);

  useEffect(() => {
    const pollData = async () => {
      const cfg = await syncTelegramConfig();
      if (cfg) {
        setConfig(cfg);
        if (cfg.webhookUrl && !cfg.webhookUrl.includes('telegram.shwemingalar.app')) {
          setWebhookUrl(cfg.webhookUrl);
        } else if (typeof window !== 'undefined' && window.location.origin) {
          const activeShop = getShopId();
          setWebhookUrl(activeShop && activeShop !== 'default'
            ? `${window.location.origin}/api/telegram/webhook/${activeShop}`
            : `${window.location.origin}/api/telegram/webhook`
          );
        }
        if (cfg.channelId) setChannelId(cfg.channelId);
        if (cfg.accountName) setAccountName(cfg.accountName);
        if (cfg.botToken && !botToken) {
          setBotToken(cfg.botToken);
        }
      }
      const ordList = await fetchTelegramOrdersFromServer();
      if (ordList !== null) {
        setOrders(prev => {
          const map = new Map<string, TelegramIncomingOrder>();
          ordList.forEach(o => map.set(o.id, o));
          prev.forEach(p => {
            if (!map.has(p.id)) {
              map.set(p.id, p);
            } else {
              const existing = map.get(p.id)!;
              const nextStatus = (p.status !== 'pending_review' && existing.status === 'pending_review') ? p.status : existing.status;
              const nextNotes = (p.status !== 'pending_review' && existing.status === 'pending_review') ? (p.notes || existing.notes) : existing.notes;
              const nextVoucherId = nextStatus === 'approved' ? (existing.voucherId ?? p.voucherId) : undefined;
              map.set(p.id, {
                ...existing,
                status: nextStatus,
                notes: nextNotes,
                ...(nextVoucherId ? { voucherId: nextVoucherId } : { voucherId: undefined })
              });
            }
          });
          const merged = Array.from(map.values()).map(ensureOrderParsed).sort((a, b) => b.timestamp - a.timestamp);
          saveTelegramOrders(merged);
          return merged;
        });
      }
    };

    pollData();
    const interval = setInterval(pollData, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const ordList = await fetchTelegramOrdersFromServer();
      if (ordList !== null) {
        setOrders(prev => {
          const map = new Map<string, TelegramIncomingOrder>();
          ordList.forEach(o => map.set(o.id, o));
          prev.forEach(p => {
            if (!map.has(p.id)) {
              map.set(p.id, p);
            } else {
              const existing = map.get(p.id)!;
              const nextStatus = (p.status !== 'pending_review' && existing.status === 'pending_review') ? p.status : existing.status;
              const nextNotes = (p.status !== 'pending_review' && existing.status === 'pending_review') ? (p.notes || existing.notes) : existing.notes;
              const nextVoucherId = nextStatus === 'approved' ? (existing.voucherId ?? p.voucherId) : undefined;
              map.set(p.id, {
                ...existing,
                status: nextStatus,
                notes: nextNotes,
                ...(nextVoucherId ? { voucherId: nextVoucherId } : { voucherId: undefined })
              });
            }
          });
          const merged = Array.from(map.values()).map(ensureOrderParsed).sort((a, b) => b.timestamp - a.timestamp);
          saveTelegramOrders(merged);
          return merged;
        });
      } else {
        setOrders(getTelegramOrders().map(ensureOrderParsed));
      }
      const cfg = await syncTelegramConfig();
      if (cfg) {
        setConfig(cfg);
        if (cfg.webhookUrl && !cfg.webhookUrl.includes('telegram.shwemingalar.app')) {
          setWebhookUrl(cfg.webhookUrl);
        }
        if (cfg.channelId) setChannelId(cfg.channelId);
        if (cfg.accountName) setAccountName(cfg.accountName);
      }
    } catch (err) {
      console.error('Failed to refresh orders from server:', err);
      setOrders(getTelegramOrders().map(ensureOrderParsed));
    } finally {
      setTimeout(() => setIsRefreshing(false), 300);
    }
  };

  if (!isOpen) return null;

  const pendingCount = orders.filter(o => o.status === 'pending_review').length;

  const filteredOrders = orders.filter(o => {
    if (statusFilter === 'pending') return o.status === 'pending_review';
    if (statusFilter === 'approved') return o.status === 'approved';
    if (statusFilter === 'rejected') return o.status === 'rejected';
    return true;
  });

  const selectedOrder = useMemo(() => {
    const found = orders.find(o => o.id === selectedOrderId);
    return found ? ensureOrderParsed(found) : null;
  }, [orders, selectedOrderId]);

  const handleUpdateOrders = (newOrders: TelegramIncomingOrder[]) => {
    setOrders(newOrders);
    saveTelegramOrders(newOrders);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const previewUrl = URL.createObjectURL(file);
    setNewPhotoPreview(previewUrl);
    setNewOrderType('photo');
    setIsOcrProcessing(true);
    setOcrProgress(20);

    try {
      const img = document.createElement('img');
      img.src = previewUrl;
      await new Promise((res) => { img.onload = res; });

      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.drawImage(img, 0, 0);

      // Persist a compact JPEG dataUrl so the archived photo survives page reloads
      try {
        const maxDim = 1000;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const archiveCanvas = document.createElement('canvas');
        archiveCanvas.width = w;
        archiveCanvas.height = h;
        const aCtx = archiveCanvas.getContext('2d');
        if (aCtx) {
          aCtx.drawImage(img, 0, 0, w, h);
          setNewPhotoPreview(archiveCanvas.toDataURL('image/jpeg', 0.68));
        }
      } catch {
        // fallback to previewUrl
      }

      const processedCanvas = preprocessCanvas(canvas, {
        contrast: 40,
        brightness: 10,
        grayscale: true,
        threshold: false
      });

      setOcrProgress(40);
      const text = await performOfflineOCR(processedCanvas, (pct) => {
        setOcrProgress(40 + Math.round(pct * 0.5));
      });
      setOcrProgress(90);
      setNewRawText(text);

      const parsed = parseSlipImageText(text, newCategory === 'football' ? 'auto' : newCategory);
      if (parsed.customerName && parsed.customerName !== 'အထွေထွေ (Photo / Chat Entry)' && parsed.customerName !== 'အထွေထွေ (Photo Entry)') {
        setNewSenderName(parsed.customerName);
      }
      if (parsed.customerPhone) {
        setNewSenderPhone(parsed.customerPhone);
      }

      if (parsed.extractedItems && parsed.extractedItems.length > 0) {
        const linesStr = parsed.extractedItems.map(it => `${it.number}=${it.amount}${it.isRumble ? 'R' : ''}`).join('\n');
        setNewRawText(linesStr);
      }

      setOcrProgress(100);
      setIsOcrProcessing(false);
    } catch (err) {
      console.error('Telegram Photo OCR Error:', err);
      setIsOcrProcessing(false);
      alert('ဓါတ်ပုံမှ စာသားဖတ်ယူရာတွင် အခက်အခဲရှိပါသည်။ ကျေးဇူးပြု၍ စာသားဖြင့် ပြန်လည်ရိုက်ထည့်ပါ');
    }
  };

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRawText.trim() && !newPhotoPreview) return;

    const { items, detectedCategory } = handleParseTextToItems(newRawText, newCategory);
    const parsedItems = items.map(it => ({
      number: it.number,
      amount: it.amount,
      isRumble: it.isRumble,
      originalRaw: it.originalRaw || `${it.number}=${it.amount}`
    }));

    const totalAmount = parsedItems.reduce((acc, it) => acc + it.amount, 0);

    const newOrder: TelegramIncomingOrder = {
      id: `tg-${Date.now()}`,
      senderName: newSenderName.trim() || 'အထွေထွေ',
      senderPhone: undefined,
      orderType: newOrderType,
      category: detectedCategory || newCategory,
      rawText: newRawText,
      photoUrl: newPhotoPreview || undefined,
      parsedItems,
      totalAmount,
      status: 'pending_review',
      timestamp: Date.now(),
      notes: newNotes.trim()
    };

    handleUpdateOrders([newOrder, ...orders]);
    setNewSenderName('');
    setNewSenderPhone('');
    setNewRawText('');
    setNewPhotoPreview(null);
    setNewNotes('');
    setActiveTab('queue');
  };

  const handleApproveOrder = (order: TelegramIncomingOrder) => {
    if (order.status === 'approved') {
      alert('⚠️ ဤအမှာစာအား ယခင်ကပင် ဒိုင်စာရင်းသို့ အတည်ပြုပြီးဖြစ်ပါသည် (Duplicate approval blocked)');
      return;
    }
    const fp = generateSubmissionFingerprint('TG_APPROVE', { id: order.id, raw: order.rawText, total: order.totalAmount });
    if (isDuplicateSubmission(fp, 4000)) {
      alert('⚠️ ခေတ္တစောင့်ပါ၊ ဤအမှာစာကို ယခုလေးတင် အတည်ပြုပြီးဖြစ်ပါသည်');
      return;
    }

    const finalCustomerName = (order.senderName?.trim() && order.senderName !== 'Telegram User' && order.senderName !== 'Telegram ဝယ်သူ')
      ? order.senderName.trim()
      : 'အထွေထွေ';

    const effectiveCategory = resolveAutoCategory(order.rawText, order.category, order.parsedItems);
    const { items: freshlyParsed, warnings: parseWarnings } = handleParseTextToItems(order.rawText, effectiveCategory);
    const effectiveParsedItems = (freshlyParsed && freshlyParsed.length > 0)
      ? freshlyParsed
      : (order.parsedItems && order.parsedItems.length > 0 ? order.parsedItems : []);

    if (effectiveParsedItems.length === 0) {
      playWarningSound();
      const warnDetail = parseWarnings && parseWarnings.length > 0
        ? parseWarnings.join('\n')
        : 'ထိုးကြေးပမာဏ မပါရှိပါ သို့မဟုတ် ဂဏန်းဖတ်၍မရပါ';
      alert(`⚠️ ${warnDetail}\n\n"ဘောင်ချာသွင်းမည်" ကိုနှိပ်၍ ထိုးကြေး ထည့်သွင်းစစ်ဆေးပါ။`);
      return;
    }

    const effectiveTotal = effectiveParsedItems.reduce((s, it) => s + (it.amount || 0), 0);

    const betItems: BetItem[] = effectiveParsedItems.map((pi, idx) => ({
      id: `tg-bet-${Date.now()}-${idx}`,
      number: pi.number,
      amount: pi.amount,
      isRumble: pi.isRumble,
      originalInput: pi.originalRaw
    }));

    let createdVoucherNo = '';
    let createdVoucherId = '';
    let activeRoundObj: any = null;
    let subtotal = 0;
    let netPayable3DForMsg: number | null = null;

    if (effectiveCategory === '3d') {
      const open3DRound =
        lottery3D.rounds.find(r => r.id === lottery3D.activeRoundId && r.status === 'open') ||
        lottery3D.rounds.find(r => r.status === 'open');

      if (!open3DRound) {
        alert('⚠️ ဖွင့်ထားသော အိုးစည်လေး (3D) ပွဲစဉ် မရှိသေးပါ (သို့မဟုတ် ပွဲစဉ်ပိတ်ထားပါသည်)။ "ပွဲစဉ်" စီမံခန့်ခွဲမှုမှ ဖွင့်လှစ်ပြီးမှ စာရင်းသွင်းပါ');
        return;
      }

      activeRoundObj = open3DRound;
      const allVoucherItems: VoucherItem[] = effectiveParsedItems.map(pi => ({
        number: pi.number.trim(),
        amount: pi.amount,
        betType: pi.isRumble ? 'rumble' : 'straight'
      }));
      const blockedItems = allVoucherItems.filter(it => lottery3D.isNumberBlocked(it.number));
      const voucherItems = allVoucherItems.filter(it => !lottery3D.isNumberBlocked(it.number));

      if (blockedItems.length > 0) {
        lottery3D.recordBlockedBets(
          blockedItems.map(b => ({
            number: b.number,
            amount: b.amount,
            betType: b.betType,
            customerName: finalCustomerName,
            source: 'telegram' as const
          })),
          open3DRound.id
        );
      }

      if (voucherItems.length === 0) {
        const bNums = Array.from(new Set(blockedItems.map(b => b.number))).join(', ');
        const updated = orders.map(o => o.id === order.id ? {
          ...o,
          status: 'approved' as const,
          parsedItems: effectiveParsedItems,
          totalAmount: effectiveTotal || order.totalAmount
        } : o);
        handleUpdateOrders(updated);
        updateTelegramOrderOnServer(order.id, { status: 'approved', parsedItems: effectiveParsedItems, totalAmount: effectiveTotal || order.totalAmount });
        playSuccessSound();
        alert(`🔒 ဂဏန်း [${bNums}] အားလုံး ပိတ်ဂဏန်းဖြစ်နေသဖြင့် ဘောင်ချာမသွင်းဘဲ ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါပြီ။`);
        return;
      }

      subtotal = voucherItems.reduce((s, it) => s + it.amount, 0);
      const discPct3D = resolveDiscountForCategory('3d', finalCustomerName, open3DRound.id);
      const discAmt3D = discPct3D > 0 ? safeRound((subtotal * discPct3D) / 100) : 0;
      const netPayable3D = Math.max(0, safeRound(subtotal - discAmt3D));
      netPayable3DForMsg = netPayable3D;

      try {
        const created = lottery3D.addVoucher({
          roundId: open3DRound.id,
          customerName: finalCustomerName,
          items: voucherItems,
          subtotal,
          discountPercent: discPct3D,
          discountAmount: discAmt3D,
          netPayable: netPayable3D,
          isPaid: true,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });

        createdVoucherNo = created.voucherNo;
        createdVoucherId = created.id;
        lottery3D.setActiveRoundId(open3DRound.id);
        playSuccessSound();
        const blockedMsg = blockedItems.length > 0
          ? `\n(ပိတ်ဂဏန်း [${Array.from(new Set(blockedItems.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းထားပြီးပါပြီ)`
          : '';
        alert(`✅ အိုးစည်လေး (3D) ဒိုင်စာရင်း သို့ ဘောင်ချာနံပါတ် (${created.voucherNo}) ဖြင့် အောင်မြင်စွာ ထည့်သွင်းလိုက်ပါပြီ! (အသားတင်: ${formatAmount(netPayable3D, 'Ks')})${blockedMsg}`);
      } catch (err: any) {
        alert(`⚠️ အိုးစည်လေး (3D) စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err.message || err}`);
        return;
      }
    } else if (effectiveCategory === '2d') {
      const open2DRound =
        lottery2D.rounds.find(r => r.id === lottery2D.activeRoundId && r.status === 'open' && !is2DRoundClosed(r)) ||
        lottery2D.rounds.find(r => r.status === 'open' && !is2DRoundClosed(r));

      if (!open2DRound) {
        alert('⚠️ ဖွင့်ထားသော ဇီးကွက် (2D) ပွဲစဉ် မရှိသေးပါ (သို့မဟုတ် ပွဲစဉ်ပိတ်ထားပါသည်)။ "ပွဲစဉ်" စီမံခန့်ခွဲမှုမှ ဖွင့်လှစ်ပြီးမှ စာရင်းသွင်းပါ');
        return;
      }

      activeRoundObj = open2DRound;
      const allVoucherItems: TwoDVoucherItem[] = effectiveParsedItems.map(pi => ({
        number: pi.number.trim(),
        amount: pi.amount,
        betType: pi.isRumble ? 'rumble' : 'straight'
      }));
      const blockedItems = allVoucherItems.filter(it => lottery2D.isNumberBlocked(it.number));
      const voucherItems = allVoucherItems.filter(it => !lottery2D.isNumberBlocked(it.number));

      if (blockedItems.length > 0) {
        lottery2D.recordBlockedBets(
          blockedItems.map(b => ({
            number: b.number,
            amount: b.amount,
            betType: b.betType,
            customerName: finalCustomerName,
            source: 'telegram' as const
          })),
          open2DRound.id
        );
      }

      if (voucherItems.length === 0) {
        const bNums = Array.from(new Set(blockedItems.map(b => b.number))).join(', ');
        const updated = orders.map(o => o.id === order.id ? {
          ...o,
          status: 'approved' as const,
          parsedItems: effectiveParsedItems,
          totalAmount: effectiveTotal || order.totalAmount
        } : o);
        handleUpdateOrders(updated);
        updateTelegramOrderOnServer(order.id, { status: 'approved', parsedItems: effectiveParsedItems, totalAmount: effectiveTotal || order.totalAmount });
        playSuccessSound();
        alert(`🔒 ဂဏန်း [${bNums}] အားလုံး ပိတ်ဂဏန်းဖြစ်နေသဖြင့် ဘောင်ချာမသွင်းဘဲ ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းဆည်းထားပါပြီ။`);
        return;
      }

      subtotal = voucherItems.reduce((s, it) => s + it.amount, 0);
      const approvedDiscPct2D = resolveDiscountForCategory('2d', finalCustomerName, open2DRound.id);
      const approvedDiscAmt2D = safeRound((subtotal * approvedDiscPct2D) / 100);
      const approvedNet2D = Math.max(0, safeRound(subtotal - approvedDiscAmt2D));

      try {
        const created = lottery2D.addVoucher({
          roundId: open2DRound.id,
          customerName: finalCustomerName,
          items: voucherItems,
          subtotal,
          discountPercent: approvedDiscPct2D,
          discountAmount: approvedDiscAmt2D,
          netPayable: approvedNet2D,
          isPaid: true,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });

        createdVoucherNo = created.voucherNo;
        lottery2D.setActiveRoundId(open2DRound.id);
        playSuccessSound();
        const blockedMsg = blockedItems.length > 0
          ? `\n(ပိတ်ဂဏန်း [${Array.from(new Set(blockedItems.map(b => b.number))).join(', ')}] ကို ပိတ်ဂဏန်းမှတ်တမ်းထဲ သီးသန့်သိမ်းထားပြီးပါပြီ)`
          : '';
        alert(`✅ ဇီးကွက် (2D) ဒိုင်စာရင်း သို့ ဘောင်ချာနံပါတ် (${created.voucherNo}) ဖြင့် အောင်မြင်စွာ ထည့်သွင်းလိုက်ပါပြီ!${blockedMsg}`);
      } catch (err: any) {
        alert(`⚠️ ဇီးကွက် (2D) စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err.message || err}`);
        return;
      }
    } else {
      const availableMatches = football.matches.filter(m => m.status === 'upcoming' || m.status === 'live');
      if (availableMatches.length === 0) {
        alert(football.settings.language === 'my' ? 'လတ်တလော ထိုးနိုင်သော ဘောလုံးပွဲစဉ် မရှိသေးပါ' : 'No available football matches');
        return;
      }
      let hasInvalidOdds = false;
      const selections: FootballBetSelection[] = betItems.map((b, idx) => {
        const found = availableMatches.find(m =>
          (b.originalInput && (m.homeTeam.toLowerCase().includes(b.originalInput.toLowerCase()) || m.awayTeam.toLowerCase().includes(b.originalInput.toLowerCase())))
        ) || availableMatches[idx % availableMatches.length];

        if (!found || !found.bodyOdds || found.bodyOdds <= 0) {
          hasInvalidOdds = true;
        }

        const matchId = found ? found.id : `match-order-${Date.now()}-${idx}`;
        const matchSummary = found ? `${found.homeTeam} vs ${found.awayTeam}` : 'Special Match';
        const league = found ? found.league : 'Football League';
        const odds = found ? found.bodyOdds : 0;
        const betType: FootballBetType = 'body_home';
        const choiceLabel = found ? `${found.homeTeam} (Body)` : 'Home Body';
        const lineDescription = found ? `အကြော ${found.handicapValue}` : 'အကြော 0=0';

        return {
          matchId,
          matchSummary,
          league,
          betType,
          choiceLabel,
          lineDescription,
          odds,
          outcome: 'pending'
        };
      });

      if (hasInvalidOdds || selections.some(s => !s.odds || s.odds <= 0)) {
        alert(football.settings.language === 'my' ? 'Settings သို့မဟုတ် ပွဲစဉ်များတွင် ရေကြေး (Odds) ကို ဦးစွာ သတ်မှတ်ပါ' : 'Please configure valid odds in settings or matches first');
        return;
      }

      const totalStake = betItems.reduce((sum, b) => sum + (b.amount || 0), 0) || order.totalAmount || 5000;
      subtotal = totalStake;
      const approvedDiscPctFB = resolveDiscountForCategory('football', finalCustomerName);
      const approvedDiscAmtFB = safeRound((totalStake * approvedDiscPctFB) / 100);
      const approvedNetFB = Math.max(0, safeRound(totalStake - approvedDiscAmtFB));
      const combinedOdds = selections.reduce((acc, s) => acc * s.odds, 1.0);
      const potentialPayout = safeRound(totalStake * combinedOdds);
      const isMaung = selections.length > 1;

      try {
        const createdSlip = football.addSlip({
          roundDate: football.activeDate,
          customerName: finalCustomerName,
          slipType: isMaung ? 'maung' : 'body_single',
          teamCount: selections.length,
          selections,
          stakeAmount: totalStake,
          discountPercent: approvedDiscPctFB,
          discountAmount: approvedDiscAmtFB,
          netPayable: approvedNetFB,
          combinedOdds,
          potentialPayout,
          status: 'active',
          notes: `[Telegram Bot] ${order.notes || ''}`
        });
        createdVoucherNo = createdSlip.slipNo || `FB-${createdSlip.id}`;
        playSuccessSound();
      } catch (err: any) {
        alert(`⚠️ ပစ်တိုင်းထောင် (Football) စာရင်းသို့ ထည့်သွင်းရာတွင် အမှားရှိပါသည်: ${err?.message || err}`);
        return;
      }
    }

    // Save exact original customer input (photo or original text) to Raw Text Archive upon voucher approval
    const hasPhoto = Boolean(order.photoUrl && order.photoUrl.trim());
    const rawTextToArchive = hasPhoto
      ? ''
      : (order.rawText && order.rawText.trim() && order.rawText !== '[Photo Slip]')
      ? order.rawText.trim()
      : '';

    const approvedTotal = subtotal || effectiveTotal || order.totalAmount;

    saveRawClip({
      category: effectiveCategory,
      roundId: activeRoundObj?.id || (effectiveCategory === 'football' ? `football-${football.activeDate}` : `round-${effectiveCategory}`),
      roundName: activeRoundObj
        ? (activeRoundObj.name || `${activeRoundObj.drawDate} (${effectiveCategory.toUpperCase()})`)
        : effectiveCategory === 'football'
        ? `ပစ်တိုင်းထောင် (${football.activeDate})`
        : `${effectiveCategory.toUpperCase()} ပွဲစဉ်`,
      date: activeRoundObj?.drawDate || (effectiveCategory === 'football' ? football.activeDate : new Date().toLocaleDateString('en-CA')),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      voucherNumber: createdVoucherNo || `ဘောင်ချာ (${effectiveCategory})`,
      customerName: finalCustomerName,
      customerPhone: order.senderPhone || undefined,
      rawText: rawTextToArchive,
      imageDataUrl: hasPhoto ? order.photoUrl : undefined,
      itemCount: effectiveParsedItems.length,
      totalAmountPreview: approvedTotal,
      source: hasPhoto ? 'ocr' : 'telegram'
    });

    const updated = orders.map(o => o.id === order.id ? {
      ...o,
      status: 'approved' as const,
      parsedItems: effectiveParsedItems,
      totalAmount: approvedTotal,
      ...(createdVoucherId ? { voucherId: createdVoucherId } : {})
    } : o);
    handleUpdateOrders(updated);
    updateTelegramOrderOnServer(order.id, { status: 'approved', parsedItems: effectiveParsedItems, totalAmount: approvedTotal });

    if (order.chatId) {
      sendTelegramMessage(
        order.chatId,
        generateTelegramConfirmationMessage(finalCustomerName, netPayable3DForMsg ?? approvedTotal)
      ).catch(() => {});
    }
  };

  const handleRejectOrder = (orderId: string) => {
    const updated = orders.map(o => o.id === orderId ? { ...o, status: 'rejected' as const } : o);
    handleUpdateOrders(updated);
    updateTelegramOrderOnServer(orderId, { status: 'rejected' });
  };

  const handleResetStatusToPending = (orderId: string) => {
    const updated = orders.map(o => o.id === orderId ? { ...o, status: 'pending_review' as const } : o);
    handleUpdateOrders(updated);
    updateTelegramOrderOnServer(orderId, { status: 'pending_review' });
  };

  const handleDeleteOrder = (orderId: string) => {
    const updated = orders.filter(o => o.id !== orderId);
    handleUpdateOrders(updated);
    if (selectedOrderId === orderId) setSelectedOrderId(null);
    deleteTelegramOrderOnServer(orderId);
  };

  const handleTestConnection = async () => {
    let rawInput = botToken.trim() || config.botToken || '';
    const nameCandidate = accountName.trim();
    const channelCandidate = channelId.trim();

    if (!isValidTokenFormat(cleanTelegramToken(rawInput))) {
      if (isValidTokenFormat(cleanTelegramToken(nameCandidate))) {
        rawInput = nameCandidate;
        setBotToken(cleanTelegramToken(nameCandidate));
        setAccountName(botToken.trim().startsWith('@') ? botToken.trim() : '');
      } else if (isValidTokenFormat(cleanTelegramToken(channelCandidate))) {
        rawInput = channelCandidate;
        setBotToken(cleanTelegramToken(channelCandidate));
        setChannelId('');
      }
    }

    const cleaned = cleanTelegramToken(rawInput);

    if (!cleaned && !config.hasServerToken) {
      setTestDiagnostics({
        status: 'disconnected',
        message: 'Telegram Bot Token ထည့်သွင်းထားခြင်း မရှိသေးပါ'
      });
      return;
    }

    if (cleaned && (cleaned.startsWith('@') || (!cleaned.includes(':') && cleaned.length > 0))) {
      setTestDiagnostics({
        status: 'error',
        errorType: 'format_username',
        message: '⚠️ ထည့်သွင်းထားသည်မှာ Bot Username (@name) ဖြစ်နေပါသည်။ BotFather မှ ပေးသော နံပါတ်နှင့်စသည့် Token (ဥပမာ 123456789:ABCdef...) ကို ထည့်သွင်းပေးပါ'
      });
      return;
    }

    if (cleaned && !isValidTokenFormat(cleaned)) {
      setTestDiagnostics({
        status: 'error',
        errorType: 'format_invalid',
        message: '⚠️ Bot Token ပုံစံ မမှန်ကန်ပါ။ ရှေ့တွင် Bot ID ဂဏန်း ၇ လုံးမှ ၁၂ လုံးနှင့် colon (:) ပါဝင်ရပါမည်'
      });
      return;
    }

    setIsTestingConnection(true);
    setTestDiagnostics(null);

    const result = await testTelegramConnection(cleaned || '', webhookUrl.trim() || undefined);
    setIsTestingConnection(false);

    setTestDiagnostics({
      status: result.status,
      message: result.message,
      bot: result.bot,
      errorType: result.errorType,
      details: result.details
    });

    if (result.status === 'connected') {
      const finalToken = cleaned || config.botToken || '';
      const updatedConfig: TelegramAccountConfig = {
        botToken: finalToken,
        channelId: channelId.trim(),
        accountName: accountName.trim() || (result.bot ? `@${result.bot.username || result.bot.firstName}` : ''),
        webhookUrl: webhookUrl.trim(),
        status: 'connected',
        statusMessage: result.message,
        connectedAt: new Date().toISOString(),
        hasServerToken: true,
        botInfo: result.bot
      };
      if (finalToken) setBotToken(finalToken);
      if (result.bot && !accountName.trim()) {
        setAccountName(`@${result.bot.username || result.bot.firstName}`);
      }
      setConfig(updatedConfig);
      saveTelegramConfig(updatedConfig);
    } else {
      setConfig(prev => ({
        ...prev,
        status: result.status,
        statusMessage: result.message
      }));
    }
  };

  const handleRestorePolling = async () => {
    setIsRestoringPolling(true);
    const res = await deleteTelegramWebhook();
    setIsRestoringPolling(false);

    if (res.ok) {
      setWebhookActionMsg({
        type: 'success',
        text: '✓ Webhook အား ဖျက်သိမ်းပြီး တိုက်ရိုက် Auto-Polling စနစ်ကို အောင်မြင်စွာ ပြန်လည်အသက်သွင်းလိုက်ပါပြီ!'
      });
      setWebhookUrl('');
      handleTestConnection();
    } else {
      setWebhookActionMsg({
        type: 'error',
        text: `✕ Webhook ဖျက်သိမ်းမှု မအောင်မြင်ပါ: ${res.message}`
      });
    }
    setTimeout(() => setWebhookActionMsg(null), 6000);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        const cleaned = cleanTelegramToken(clipText);
        setBotToken(cleaned || clipText.trim());
      }
    } catch {}
  };

  const handleAutoDetectWebhook = () => {
    const origin = window.location.origin;
    const activeShop = getShopId();
    const detected = activeShop && activeShop !== 'default'
      ? `${origin}/api/telegram/webhook/${activeShop}`
      : `${origin}/api/telegram/webhook`;
    setWebhookUrl(detected);
    setWebhookActionMsg({
      type: 'success',
      text: `လက်ရှိ App URL အား အလိုအလျောက် ရယူထည့်သွင်းပေးပြီးပါပြီ: ${detected}`
    });
    setTimeout(() => setWebhookActionMsg(null), 4000);
  };

  const handleCopyWebhook = () => {
    if (!webhookUrl) return;
    navigator.clipboard.writeText(webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const handleRegisterWebhookWithTelegram = async () => {
    const tokenToUse = cleanTelegramToken(botToken.trim() || config.botToken || '');
    if (!tokenToUse && !config.hasServerToken) {
      setWebhookActionMsg({
        type: 'error',
        text: 'ကျေးဇူးပြု၍ Telegram Bot Token ကို အရင်ဖြည့်သွင်းပေးပါခင်ဗျာ'
      });
      setTimeout(() => setWebhookActionMsg(null), 4000);
      return;
    }

    if (!webhookUrl.trim() || !webhookUrl.startsWith('https://')) {
      setWebhookActionMsg({
        type: 'error',
        text: 'Webhook URL သည် https:// ဖြင့် စတင်ရပါမည်'
      });
      setTimeout(() => setWebhookActionMsg(null), 4000);
      return;
    }

    setIsRegisteringWebhook(true);
    setWebhookActionMsg(null);

    const currentConf: TelegramAccountConfig = {
      botToken: tokenToUse,
      channelId: channelId.trim(),
      accountName: accountName.trim(),
      webhookUrl: webhookUrl.trim(),
      status: config.status,
      statusMessage: config.statusMessage
    };
    saveTelegramConfig(currentConf);

    const res = await registerTelegramWebhook(webhookUrl.trim());
    setIsRegisteringWebhook(false);

    if (res.ok) {
      setWebhookActionMsg({
        type: 'success',
        text: '✓ Telegram Bot Server သို့ Webhook အောင်မြင်စွာ ချိတ်ဆက်မှတ်ပုံတင်ပြီးပါပြီ!'
      });
      handleTestConnection();
    } else {
      setWebhookActionMsg({
        type: 'error',
        text: `✕ Webhook ချိတ်ဆက်မှု မအောင်မြင်ပါ: ${res.message}`
      });
    }
    setTimeout(() => setWebhookActionMsg(null), 6000);
  };

  const handleClearToken = async () => {
    if (window.confirm('Telegram Bot Token ကို ဖျက်ပစ်ပြီး Disconnect လုပ်ရန် သေချာပါသလား?')) {
      await clearTelegramToken();
      setBotToken('');
      setTestDiagnostics(null);
      setConfig({
        botToken: '',
        channelId: '',
        accountName: '',
        webhookUrl: '',
        status: 'disconnected',
        statusMessage: 'Telegram Bot Token ဖျက်ပြီးပါပြီ',
        hasServerToken: false
      });
      setWebhookActionMsg({
        type: 'success',
        text: '✓ Telegram Bot Token ကို အောင်မြင်စွာ ဖျက်ပြီးပါပြီ။'
      });
      setTimeout(() => setWebhookActionMsg(null), 4000);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();

    let rawInput = botToken.trim() || config.botToken || '';
    const nameCandidate = accountName.trim();
    const channelCandidate = channelId.trim();

    if (!isValidTokenFormat(cleanTelegramToken(rawInput))) {
      if (isValidTokenFormat(cleanTelegramToken(nameCandidate))) {
        rawInput = nameCandidate;
        setBotToken(cleanTelegramToken(nameCandidate));
        setAccountName(botToken.trim().startsWith('@') ? botToken.trim() : '');
      } else if (isValidTokenFormat(cleanTelegramToken(channelCandidate))) {
        rawInput = channelCandidate;
        setBotToken(cleanTelegramToken(channelCandidate));
        setChannelId('');
      }
    }

    const cleaned = cleanTelegramToken(rawInput);

    if (!cleaned && !config.hasServerToken) {
      const newConfig: TelegramAccountConfig = {
        botToken: '',
        channelId: channelId.trim(),
        accountName: accountName.trim(),
        webhookUrl: webhookUrl.trim(),
        status: 'disconnected',
        statusMessage: 'Telegram Bot Token ထည့်သွင်းထားခြင်း မရှိသေးပါ'
      };
      setConfig(newConfig);
      saveTelegramConfig(newConfig);
      setConfigSuccess(true);
      setTimeout(() => setConfigSuccess(false), 2500);
      return;
    }

    if (cleaned) {
      setIsTestingConnection(true);
      const result = await testTelegramConnection(cleaned, webhookUrl.trim() || undefined);
      setIsTestingConnection(false);

      const newConfig: TelegramAccountConfig = {
        botToken: cleaned,
        channelId: channelId.trim(),
        accountName: accountName.trim() || (result.bot ? `@${result.bot.username || result.bot.firstName}` : ''),
        webhookUrl: webhookUrl.trim(),
        status: result.status,
        statusMessage: result.message,
        connectedAt: result.status === 'connected' ? new Date().toISOString() : undefined,
        hasServerToken: result.status === 'connected',
        botInfo: result.bot
      };
      setConfig(newConfig);
      saveTelegramConfig(newConfig);
      setTestDiagnostics({
        status: result.status,
        message: result.message,
        bot: result.bot,
        errorType: result.errorType,
        details: result.details
      });
    } else {
      const newConfig: TelegramAccountConfig = {
        ...config,
        channelId: channelId.trim(),
        accountName: accountName.trim(),
        webhookUrl: webhookUrl.trim()
      };
      setConfig(newConfig);
      saveTelegramConfig(newConfig);
    }

    setConfigSuccess(true);
    setTimeout(() => setConfigSuccess(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 text-sky-400 flex items-center justify-center font-bold">
              <Bot className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black tracking-tight">
                  Telegram Bot & အမှာစာ လက်ခံစနစ်
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="bg-amber-500/20 border border-amber-400/40 text-amber-300 font-mono text-[10px] font-black px-2 py-0.5 rounded-full">
                    စောင့်ဆိုင်းဆဲ ({orders.filter(o => o.status === 'pending_review').length})
                  </span>
                  <span className="bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 font-mono text-[10px] font-black px-2 py-0.5 rounded-full">
                    အတည်ပြုပြီး ({orders.filter(o => o.status === 'approved').length})
                  </span>
                  <span className="bg-rose-500/20 border border-rose-400/40 text-rose-300 font-mono text-[10px] font-black px-2 py-0.5 rounded-full">
                    ပယ်ဖျက်ပြီး ({orders.filter(o => o.status === 'rejected').length})
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Telegram မှ ဝင်ရောက်လာသော ထိုးကြေးအမှာစာများကို အလိုအလျောက်လက်ခံ၍ ဒိုင်စာရင်းသို့ ချိတ်ဆက်ပါ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Subtab Navigation */}
        <div className="bg-slate-100 border-b border-slate-200 px-4 py-2 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'queue' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>အမှာစာများ စာရင်း ({orders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('new_order')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'new_order' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>အမှာစာ အသစ်သွင်းရန် (Simulate/Paste)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'settings' ? 'bg-sky-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Bot className="w-4 h-4" />
            <span>Telegram Bot ဆက်တင်များ</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50" {...telegramSwipeHandlers}>
          
          {/* TAB 1: QUEUE */}
          {activeTab === 'queue' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-2xs">
                <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
                  <span className="text-slate-500">အခြေအနေ:</span>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer ${
                      statusFilter === 'all' ? 'bg-slate-900 text-white font-bold' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    အားလုံး ({orders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('pending')}
                    className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 ${
                      statusFilter === 'pending' ? 'bg-amber-600 text-white shadow-xs font-black' : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <span>⏳ စောင့်ဆိုင်းဆဲ</span>
                    <span className="bg-white/30 text-current px-1.5 py-0.2 rounded-md text-[10px] font-mono">
                      {orders.filter(o => o.status === 'pending_review').length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('approved')}
                    className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 ${
                      statusFilter === 'approved' ? 'bg-emerald-600 text-white shadow-xs font-black' : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    <span>✓ အတည်ပြုပြီး</span>
                    <span className="bg-white/30 text-current px-1.5 py-0.2 rounded-md text-[10px] font-mono">
                      {orders.filter(o => o.status === 'approved').length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusFilter('rejected')}
                    className={`px-3 py-1.5 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 ${
                      statusFilter === 'rejected' ? 'bg-rose-600 text-white shadow-xs font-black' : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    <span>✕ ပယ်ဖျက်ပြီး</span>
                    <span className="bg-white/30 text-current px-1.5 py-0.2 rounded-md text-[10px] font-mono">
                      {orders.filter(o => o.status === 'rejected').length}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-sky-600' : ''}`} />
                  <span>{isRefreshing ? 'ရယူနေဆဲ...' : 'Refresh'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-6 space-y-3">
                  {filteredOrders.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-slate-400 space-y-2">
                      <MessageCircle className="w-10 h-10 mx-auto text-slate-300" />
                      <p className="text-sm font-semibold">
                        {statusFilter === 'pending' ? 'စောင့်ဆိုင်းဆဲ အမှာစာများ မရှိသေးပါ' :
                         statusFilter === 'approved' ? 'အတည်ပြုပြီး အမှာစာများ မရှိသေးပါ' :
                         statusFilter === 'rejected' ? 'ပယ်ဖျက်ထားသော အမှာစာများ မရှိသေးပါ' : 'အမှာစာများ မရှိသေးပါ'}
                      </p>
                    </div>
                  ) : (
                    filteredOrders.map(order => {
                      const isSelected = order.id === selectedOrderId;
                      return (
                        <div
                          key={order.id}
                          onClick={() => setSelectedOrderId(order.id)}
                          className={`bg-white border rounded-2xl p-4 space-y-3 cursor-pointer transition-all shadow-2xs ${
                            isSelected ? 'border-sky-500 ring-2 ring-sky-100' : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 font-bold flex items-center justify-center text-xs">
                                TG
                              </span>
                              <div>
                                <h4 className="text-xs font-bold text-slate-900">{order.senderName}</h4>
                                <p className="text-[10px] text-slate-400 font-mono">
                                  {new Date(order.timestamp).toLocaleString()}
                                </p>
                              </div>
                            </div>

                            <span className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                              order.status === 'approved' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                              order.status === 'rejected' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                              'bg-amber-100 text-amber-800 border border-amber-300 animate-pulse'
                            }`}>
                              {order.status === 'approved' ? '✓ အတည်ပြုပြီး' : order.status === 'rejected' ? '✕ ပယ်ဖျက်ပြီး' : '⏳ စောင့်ဆိုင်းဆဲ'}
                            </span>
                          </div>

                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 text-xs font-mono text-slate-800 line-clamp-2">
                            {order.rawText || '(ဓါတ်ပုံအမှာစာ)'}
                          </div>

                          <div className="flex items-center justify-between pt-1 text-xs">
                            <span className="font-mono font-bold text-slate-600">
                              စုစုပေါင်း: <strong className="text-emerald-700">{formatAmount(order.totalAmount, 'Ks')}</strong>
                            </span>

                            <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                              {order.status === 'pending_review' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStartVoucherEntry(order)}
                                    className="px-2.5 py-1 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                                  >
                                    ဘောင်ချာသွင်းမည်
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveOrder(order)}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                                  >
                                    လက်ခံမည်
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRejectOrder(order.id)}
                                    className="px-2 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold text-xs rounded-xl cursor-pointer"
                                    title="ပယ်ဖျက်မည်"
                                  >
                                    ပယ်ဖျက်
                                  </button>
                                </>
                              )}

                              {order.status === 'rejected' && (
                                <button
                                  type="button"
                                  onClick={() => handleResetStatusToPending(order.id)}
                                  className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs rounded-xl cursor-pointer"
                                >
                                  ပြန်ဖွင့်မည်
                                </button>
                              )}

                              {order.status === 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => handleResetStatusToPending(order.id)}
                                  className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-[11px] rounded-xl cursor-pointer"
                                  title="စောင့်ဆိုင်းဆဲသို့ ပြန်ပြောင်းမည်"
                                >
                                  ပြန်ပြင်မည်
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDeleteOrder(order.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                title="အပြီးဖျက်မည်"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="md:col-span-6">
                  {selectedOrder ? (
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-xs sticky top-4">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">{selectedOrder.senderName}</h4>
                          <p className="text-[10px] text-slate-400 font-mono">{new Date(selectedOrder.timestamp).toLocaleString()}</p>
                        </div>
                        <span className={`px-2.5 py-1 rounded-lg text-xs font-black ${
                          selectedOrder.status === 'approved' ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' :
                          selectedOrder.status === 'rejected' ? 'bg-rose-100 text-rose-800 border border-rose-300' :
                          'bg-amber-100 text-amber-800 border border-amber-300'
                        }`}>
                          {selectedOrder.status === 'approved' ? '✓ အတည်ပြုပြီး' : selectedOrder.status === 'rejected' ? '✕ ပယ်ဖျက်ပြီး' : '⏳ စောင့်ဆိုင်းဆဲ'}
                        </span>
                      </div>

                      <div className="bg-slate-900 text-sky-300 p-3 rounded-xl text-xs font-mono whitespace-pre-wrap max-h-48 overflow-y-auto border border-slate-800">
                        <span className="text-[10px] text-slate-400 block mb-1 font-sans font-bold">မူရင်း Telegram မက်ဆေ့ခ်ျ:</span>
                        {selectedOrder.rawText || '(ဓါတ်ပုံအမှာစာ)'}
                      </div>

                      <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                        <span className="text-xs font-bold text-slate-700 block">ဖတ်ယူရရှိသော ထိုးကြေးများ ({selectedOrder.parsedItems.length} ကွက်):</span>
                        <div className="space-y-1 max-h-36 overflow-y-auto">
                          {selectedOrder.parsedItems.map((pi, idx) => (
                            <div key={idx} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs">
                              <span className="font-mono font-bold text-slate-900">{pi.number} {pi.isRumble ? '(R)' : '(တည့်)'}</span>
                              <span className="font-mono font-bold text-emerald-700">{formatAmount(pi.amount, 'Ks')}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {selectedOrder.status === 'pending_review' && (
                        <div className="flex flex-col gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => handleStartVoucherEntry(selectedOrder)}
                            className="w-full py-3 bg-sky-600 hover:bg-sky-700 text-white font-black text-xs rounded-xl shadow-md cursor-pointer transition-colors flex items-center justify-center gap-2"
                          >
                            <span>📝 ဘောင်ချာ စာရင်းသွင်း စစ်ဆေးမည် (Quick Entry)</span>
                          </button>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleApproveOrder(selectedOrder)}
                              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors"
                            >
                              ⚡ တိုက်ရိုက် အတည်ပြုမည်
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectOrder(selectedOrder.id)}
                              className="w-full py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs rounded-xl cursor-pointer transition-colors"
                            >
                              ✕ ပယ်ဖျက်မည်
                            </button>
                          </div>
                        </div>
                      )}

                      {selectedOrder.status === 'approved' && (
                        <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl space-y-2">
                          <div className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>ဤအမှာစာအား ဒိုင်စာရင်းသို့ အတည်ပြုထည့်သွင်းပြီးဖြစ်ပါသည်</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleResetStatusToPending(selectedOrder.id)}
                            className="w-full py-2 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-bold text-xs rounded-xl cursor-pointer transition-colors"
                          >
                            🔄 စောင့်ဆိုင်းဆဲသို့ ပြန်လည်ပြောင်းမည် (Reset to Pending)
                          </button>
                        </div>
                      )}

                      {selectedOrder.status === 'rejected' && (
                        <div className="bg-rose-50 border border-rose-200 p-3 rounded-xl space-y-2">
                          <div className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                            <XCircle className="w-4 h-4 text-rose-600" />
                            <span>ဤအမှာစာအား ပယ်ဖျက်ထားပါသည်</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleResetStatusToPending(selectedOrder.id)}
                            className="w-full py-2 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors"
                          >
                            🔄 ပြန်လည်စစ်ဆေးမည် (Restore to Pending)
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-12 text-center text-slate-400 space-y-2">
                      <Layers className="w-8 h-8 mx-auto text-slate-300" />
                      <p className="text-xs font-semibold">အသေးစိတ်ကြည့်ရန် ဘယ်ဘက်မှ အမှာစာ တစ်ခုကို ရွေးချယ်ပါ</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Quick Sale Entry Review Overlay Modal Dialog */}
          {isVoucherEntryMode && selectedOrder && (
            <div className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
              <div className="bg-white border-2 border-sky-500 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-in zoom-in-95 duration-150">
                
                {/* Modal Header */}
                <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-sky-500/20 border border-sky-400/30 text-sky-400 flex items-center justify-center font-bold text-sm">
                      📝
                    </span>
                    <div>
                      <h4 className="text-xs sm:text-sm font-black tracking-tight">Quick Sale Entry - ဘောင်ချာ စစ်ဆေး စာရင်းသွင်းခြင်း</h4>
                      <p className="text-[10px] sm:text-xs text-slate-400">ဂဏန်းနှင့် ထိုးကြေးများကို စစ်ဆေး/ပြင်ဆင်ပြီးမှ ဒိုင်စာရင်းသို့ သွင်းပါမည်</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsVoucherEntryMode(false)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-4 sm:p-5 overflow-y-auto space-y-4 bg-slate-50/50 flex-1">
                  
                  {/* Customer & Category Row */}
                  <div className="grid grid-cols-2 gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
                    <div>
                      <label className="block text-[10px] sm:text-xs font-bold text-slate-600 mb-1">ဝယ်သူအမည်</label>
                      <input
                        type="text"
                        value={voucherCustomerName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVoucherCustomerName(val);
                          setVoucherDiscountPercent(resolveDiscountForCategory(voucherCategory, val));
                        }}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 focus:bg-white focus:border-sky-500"
                        placeholder="ဝယ်သူအမည်"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] sm:text-xs font-bold text-slate-600 mb-1">အမျိုးအစား (လုပ်ငန်းအမျိုးအစား)</label>
                      <select
                        value={voucherCategory}
                        onChange={(e) => {
                          const cat = e.target.value as any;
                          setVoucherCategory(cat);
                          setVoucherDiscountPercent(resolveDiscountForCategory(cat, voucherCustomerName));
                          const { items, warnings } = handleParseTextToItems(rawBatchInputText, cat);
                          setVoucherParseWarnings(warnings || []);
                          if (items.length > 0) {
                            setVoucherItems(items);
                            setLatestDraftIndices(items.map((_, i) => i));
                          }
                        }}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 cursor-pointer focus:bg-white focus:border-sky-500"
                      >
                        {(() => {
                          let modes: EnabledModes;
                          try {
                            modes = getStoredEnabledModes();
                          } catch {
                            modes = { '3d': true, '2d': true, 'football': true };
                          }
                          return (
                            <>
                              {modes['2d'] && <option value="2d">ဇီးကွက် (2D)</option>}
                              {modes['3d'] && <option value="3d">အိုးစည်လေး (3D)</option>}
                              {modes['football'] && <option value="football">ဘောလုံး (Football)</option>}
                            </>
                          );
                        })()}
                      </select>
                    </div>
                  </div>

                  {/* Raw Telegram Message & Batch Paste Editor Box (Image 2 Style) */}
                  <div className="bg-slate-900 text-sky-300 p-3.5 rounded-2xl border border-slate-800 shadow-2xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-sky-400" />
                        <span>မူရင်း Telegram စာသား (Batch Text Input)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsEditingRawText(!isEditingRawText)}
                        className="text-[11px] font-bold text-sky-400 hover:text-sky-300 underline cursor-pointer"
                      >
                        {isEditingRawText ? 'စာသားပိတ်မည်' : '✏️ စာသား ပြန်ပြင်မည် (Edit Text)'}
                      </button>
                    </div>

                    {isEditingRawText ? (
                      <div className="space-y-2 pt-1 animate-in fade-in duration-150">
                        <textarea
                          value={rawBatchInputText}
                          onChange={(e) => setRawBatchInputText(convertMyanmarToEnglishDigits(e.target.value))}
                          rows={4}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs font-mono text-emerald-400 focus:outline-none focus:border-sky-400"
                          placeholder="23 63 15 21 29r300..."
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleReparseRawText}
                            className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs rounded-xl cursor-pointer flex items-center gap-1.5 shadow-2xs"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>⚡ စာရင်း ပြန်လည် တွက်ချက်မည် (Re-parse Text)</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs font-mono whitespace-pre-wrap max-h-24 overflow-y-auto text-sky-300 bg-slate-950/60 p-2.5 rounded-xl border border-slate-800">
                        {rawBatchInputText || selectedOrder.rawText || '(ဓါတ်ပုံအမှာစာ)'}
                      </div>
                    )}
                  </div>

                  {voucherParseWarnings.length > 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 text-xs font-bold text-amber-900 space-y-1">
                      {voucherParseWarnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick Add Single Item Row */}
                  <div className="bg-sky-50 p-3 rounded-2xl border border-sky-200 space-y-1.5 shadow-2xs">
                    <span className="text-[10px] sm:text-xs font-bold text-sky-900 block">ဂဏန်းအသစ် ထပ်ထည့်ရန်:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={addNumInput}
                        onChange={(e) => setAddNumInput(convertMyanmarToEnglishDigits(e.target.value))}
                        placeholder="ဂဏန်း"
                        className="w-20 bg-white border border-sky-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-center text-slate-900"
                      />
                      <input
                        type="number"
                        value={addAmtInput}
                        onChange={(e) => setAddAmtInput(e.target.value)}
                        placeholder="ထိုးကြေး"
                        className="w-28 bg-white border border-sky-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-right text-emerald-800"
                      />
                      <button
                        type="button"
                        onClick={() => setAddRumbleInput(!addRumbleInput)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                          addRumbleInput ? 'bg-amber-500 text-white' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {addRumbleInput ? 'R (ပတ်)' : 'တည့်'}
                      </button>
                      <button
                        type="button"
                        onClick={handleAddItemToVoucher}
                        className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                      >
                        + ထည့်မည်
                      </button>
                    </div>
                  </div>

                  {/* Staged Bet Items Header (Image 3 Style) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs px-1">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-slate-900 text-sm">အရောင်းစာရင်း (ဘောင်ချာ)</span>
                        <span className="px-2.5 py-0.5 bg-indigo-100 text-indigo-900 font-mono font-black text-xs rounded-full">
                          {voucherItems.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] sm:text-xs">
                        {/* Draft Count Badge (Amber) */}
                        <button
                          type="button"
                          onClick={() => {
                            if (latestDraftIndices.length === 0 && voucherItems.length > 0) {
                              playTapSound();
                              setLatestDraftIndices(voucherItems.map((_, i) => i));
                            }
                          }}
                          className={`flex items-center gap-1 font-bold px-2 py-0.5 rounded-full border transition-colors ${
                            latestDraftIndices.length > 0
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-white text-slate-400 border-slate-200'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                          <span>ဝါ စစ်ဆေးဆဲ: {latestDraftIndices.length}</span>
                        </button>

                        {/* Confirmed Count Badge (Emerald) */}
                        <button
                          type="button"
                          onClick={() => {
                            if (latestDraftIndices.length > 0) {
                              playTapSound();
                              setLatestDraftIndices([]);
                            }
                          }}
                          className={`flex items-center gap-1 font-bold px-2 py-0.5 rounded-full border transition-colors ${
                            voucherItems.length - latestDraftIndices.length > 0
                              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                              : 'bg-white text-slate-400 border-slate-200'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          <span>စိမ်း ယာယီအတည်: {voucherItems.length - latestDraftIndices.length}</span>
                        </button>

                        {/* Clear All */}
                        {voucherItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              playDeleteSound();
                              setVoucherItems([]);
                              setLatestDraftIndices([]);
                            }}
                            className="text-rose-600 hover:text-rose-700 font-bold flex items-center gap-1 cursor-pointer ml-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>အားလုံးဖျက်</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Staged Items List Cards (Image 3 Style) */}
                    <div className="max-h-64 overflow-y-auto space-y-1.5 p-1 bg-slate-100/80 rounded-2xl border border-slate-200">
                      {voucherItems.length === 0 ? (
                        <div className="py-8 text-center text-xs text-slate-400 font-semibold space-y-1">
                          <p>ဂဏန်း/ထိုးကြေး မရှိသေးပါ (အထက်တွင် ထည့်သွင်းပါ)</p>
                          <p className="text-[11px] text-slate-400">အထက်ပါ စာသားမုဒ်မှ တွက်ချက်ပါ သို့မဟုတ် အကွက်ထဲ တိုက်ရိုက် ရိုက်ထည့်ပါ</p>
                        </div>
                      ) : (
                        voucherItems.map((item, idx) => {
                          const isDraft = latestDraftIndices.includes(idx);
                          return (
                            <div
                              key={idx}
                              className={`py-2 px-3 flex items-center justify-between rounded-xl transition-all ${
                                isDraft
                                  ? 'bg-amber-50/95 border-2 border-amber-400 text-amber-950 shadow-xs ring-1 ring-amber-400/30'
                                  : 'bg-emerald-50/80 border border-emerald-300 text-emerald-950 shadow-2xs hover:bg-emerald-100/60'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className={`text-xs font-mono w-6 font-bold shrink-0 ${isDraft ? 'text-amber-800' : 'text-emerald-800'}`}>
                                  {idx + 1}.
                                </span>
                                <span className="font-mono text-xl font-black text-slate-900 tracking-wider">
                                  {item.number}
                                </span>
                                {item.isRumble && (
                                  <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-900 text-[10px] font-black rounded font-mono shrink-0">
                                    R
                                  </span>
                                )}
                                {item.originalRaw && item.originalRaw !== item.number && (
                                  <span className="text-[10px] font-mono text-slate-500 truncate max-w-[80px]">
                                    {item.originalRaw}
                                  </span>
                                )}

                                {/* Interactive Status Badge */}
                                {isDraft ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playTapSound();
                                      setLatestDraftIndices(prev => prev.filter(i => i !== idx));
                                    }}
                                    className="text-[10px] bg-amber-200 hover:bg-amber-300 text-amber-950 border border-amber-400 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-2xs cursor-pointer transition-colors"
                                    title="အတည်ပြုရန် နှိပ်ပါ"
                                  >
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
                                    <span>စစ်ဆေးဆဲ</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playTapSound();
                                      setLatestDraftIndices(prev => [...prev, idx]);
                                    }}
                                    className="text-[10px] bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-2xs cursor-pointer transition-colors"
                                    title="စစ်ဆေးဆဲ ပြုလုပ်ရန် နှိပ်ပါ"
                                  >
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>ယာယီအတည်</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono text-sm sm:text-base font-black text-emerald-700">
                                  {formatAmount(item.amount || 0, 'Ks')}
                                </span>
                                
                                {/* Restart Checkpoint Button */}
                                <button
                                  type="button"
                                  onClick={() => handleRestartFromIndex(idx)}
                                  className="px-2 py-1 text-[10px] font-bold text-slate-700 bg-white hover:bg-indigo-50 border border-slate-300 rounded-lg flex items-center gap-0.5 cursor-pointer shadow-2xs"
                                  title="ဤဂဏန်းမှ စ၍ ပြန်လည်စတင်မည်"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span className="hidden sm:inline">ပြန်စ</span>
                                </button>

                                {/* Delete Item Button */}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVoucherItem(idx)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                                  title="ဖျက်မည်"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Summary Footer (Image 3 Style) */}
                  <div className="bg-slate-900 text-white p-4 rounded-2xl flex items-center justify-between text-xs shadow-md border border-slate-800">
                    <div>
                      <span className="text-slate-400 text-[10px] block font-semibold">စုစုပေါင်း ကွက်ရေ</span>
                      <span className="font-mono font-black text-sky-400 text-sm">
                        {voucherItems.length} ကွက်
                      </span>
                    </div>
                    {(() => {
                      const grossFooter = voucherItems.reduce((acc, it) => acc + (it.amount || 0), 0);
                      const pct = resolveDiscountForCategory(voucherCategory, voucherCustomerName);
                      const disc = pct > 0 ? safeRound((grossFooter * pct) / 100) : 0;
                      const net = Math.max(0, safeRound(grossFooter - disc));
                      return (
                        <div className="text-right">
                          <span className="text-slate-400 text-[10px] block font-semibold">
                            ကျသင့်ငွေ (Net Payable){pct > 0 ? ` • ကော် ${pct}% (-${formatAmount(disc, 'Ks')})` : ''}:
                          </span>
                          <span className="font-mono font-black text-emerald-400 text-base sm:text-lg">
                            {formatAmount(net, 'Ks')}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                </div>

                {/* Modal Actions */}
                <div className="bg-white px-5 py-3.5 border-t border-slate-200 flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsVoucherEntryMode(false)}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
                  >
                    ✕ မသွင်းသေးပါ
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmEditedVoucher(selectedOrder)}
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-md cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4.5 h-4.5" />
                    <span>✅ စစ်ဆေးပြီး ဒိုင်စာရင်းသို့ သွင်းမည် (Confirm)</span>
                  </button>
                </div>

              </div>
            </div>
          )}

          {/* TAB 2: NEW ORDER */}
          {activeTab === 'new_order' && (
            <form onSubmit={handleCreateOrder} className="bg-white border border-slate-200 rounded-2xl p-5 max-w-2xl mx-auto space-y-4 shadow-xs">
              <h4 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                Telegram မှ အမှာစာအသစ် လက်ခံခြင်း (Simulate / OCR)
              </h4>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ဝယ်သူအမည်</label>
                <input
                  type="text"
                  value={newSenderName}
                  onChange={(e) => setNewSenderName(e.target.value)}
                  placeholder="ဥပမာ - ကိုကျော်ဇေယျ"
                  required
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">ထိုးကြေးစာရင်း</label>
                <textarea
                  value={newRawText}
                  onChange={(e) => setNewRawText(convertMyanmarToEnglishDigits(e.target.value))}
                  placeholder={`123=1000\n456=500`}
                  rows={4}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs font-mono text-slate-900"
                />
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                >
                  အမှာစာ တင်သွင်းမည် (Add to Queue)
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: SETTINGS */}
          {activeTab === 'settings' && (
            <div className="max-w-3xl mx-auto space-y-6">
              <form onSubmit={handleSaveConfig} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 shadow-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Bot className="w-5 h-5 text-sky-600" />
                    <h4 className="text-sm font-black text-slate-900">Telegram Bot API & Webhook ဆက်တင်များ</h4>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                    config.status === 'connected' ? 'bg-emerald-100 text-emerald-800' :
                    config.status === 'error' ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {config.status === 'connected' ? `✓ Connected ${config.accountName || ''}` : config.status === 'error' ? '✕ Error' : 'Disconnected'}
                  </span>
                </div>

                {configSuccess && (
                  <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>✓ Telegram ဆက်တင်များကို အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ။</span>
                  </div>
                )}

                {webhookActionMsg && (
                  <div className={`p-3 rounded-xl text-xs font-bold border flex items-center gap-2 ${
                    webhookActionMsg.type === 'success' ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'
                  }`}>
                    {webhookActionMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
                    <span>{webhookActionMsg.text}</span>
                  </div>
                )}

                {testDiagnostics && (
                  <div className={`p-3.5 rounded-xl text-xs space-y-1.5 border ${
                    testDiagnostics.status === 'connected' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}>
                    <div className="font-bold flex items-center gap-1.5">
                      {testDiagnostics.status === 'connected' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                      <span>{testDiagnostics.message}</span>
                    </div>
                    {testDiagnostics.details && <p className="text-[11px] font-mono opacity-90">{testDiagnostics.details}</p>}
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">Telegram Bot Token (@BotFather)</label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowBotToken(!showBotToken)}
                          className="text-[11px] text-sky-600 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                        >
                          {showBotToken ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          <span>{showBotToken ? 'ဝှက်မည်' : 'ပြမည်'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handlePasteFromClipboard}
                          className="text-[11px] text-slate-600 hover:underline font-bold cursor-pointer"
                        >
                          Paste
                        </button>
                      </div>
                    </div>
                    <input
                      type={showBotToken ? "text" : "password"}
                      value={botToken}
                      onChange={(e) => setBotToken(e.target.value)}
                      placeholder="123456789:ABCdefGhIJKlmNoPQRsTUVwxyZ"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-mono text-slate-900"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">Webhook URL (Vercel Serverless Endpoint)</label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAutoDetectWebhook}
                          className="text-[11px] text-sky-600 hover:underline font-bold cursor-pointer"
                        >
                          Auto-Detect
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyWebhook}
                          className="text-[11px] text-slate-600 hover:underline font-bold cursor-pointer"
                        >
                          {copiedWebhook ? 'Copied!' : 'Copy'}
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://your-domain.vercel.app/api/telegram/webhook/shop_1"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={isTestingConnection}
                      className="px-3.5 py-2 bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingConnection ? 'animate-spin text-sky-600' : ''}`} />
                      <span>{isTestingConnection ? 'စစ်ဆေးနေပါသည်...' : 'Bot Token စစ်ဆေးမည် (Test)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRegisterWebhookWithTelegram}
                      disabled={isRegisteringWebhook}
                      className="px-3.5 py-2 bg-emerald-600 text-white hover:bg-emerald-700 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>{isRegisteringWebhook ? 'ချိတ်ဆက်နေပါသည်...' : 'Webhook မှတ်ပုံတင်မည်'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRestorePolling}
                      disabled={isRestoringPolling}
                      className="px-3.5 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Auto-Polling သို့ ပြန်ပြောင်းမည်</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {config.hasServerToken && (
                      <button
                        type="button"
                        onClick={handleClearToken}
                        className="px-3 py-2 text-rose-600 hover:bg-rose-50 font-bold text-xs rounded-xl cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-black text-xs rounded-xl cursor-pointer"
                    >
                      သိမ်းဆည်းမည် (Save)
                    </button>
                  </div>
                </div>
              </form>

              {/* Group Chat & Privacy Guide */}
              <div className="bg-sky-50/60 border border-sky-200/80 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2 text-sky-900 font-black text-xs">
                  <ShieldCheck className="w-4 h-4 text-sky-600" />
                  <span>Telegram Group Chats မှ အမှာစာများ အလိုအလျောက် လက်ခံရန် လမ်းညွှန်ချက်</span>
                </div>
                <ul className="text-xs text-slate-700 space-y-2 list-disc pl-5 font-medium leading-relaxed">
                  <li>
                    <strong>Bot ကို Telegram Group သို့ ထည့်သွင်းပါ:</strong> ထိုးကြေးအမှာစာများ ပို့ဆောင်မည့် Telegram Group ထဲသို့ မိမိ၏ Bot ကို Add လုပ်ပေးပါခင်ဗျာ။
                  </li>
                  <li>
                    <strong>Group Privacy ဖြုတ်ရန် (သို့မဟုတ်) Bot ကို Admin ပေးရန်:</strong>
                    <br />
                    Telegram privacy စည်းမျဉ်းအရ Bot သည် Group ထဲမှ စာများကို ဖတ်ယူနိုင်ရန်အတွက် <code>@BotFather</code> ထံ သွားရောက်၍ <code>/mybots</code> &gt; Bot ရွေးချယ်ပါ &gt; <strong>Bot Settings</strong> &gt; <strong>Group Privacy</strong> &gt; <strong>Turn off</strong> ပြုလုပ်ပေးပါ (သို့မဟုတ် Group ထဲတွင် Bot ကို Admin အဖြစ် ခန့်အပ်ပေးပါ)။
                  </li>
                  <li>
                    <strong>မက်ဆေ့ခ်ျ ပုံစံ:</strong> Group သို့မဟုတ် Private Chat တွင် အဖွဲ့ဝင်များ ရိုက်ပို့သော စာများ (ဥပမာ <code>123=1000</code> သို့မဟုတ် ဓါတ်ပုံအမှာစာများ) သည် Webhook / Polling မှတစ်ဆင့် Dashboard ထံ တိုက်ရိုက် ရောက်ရှိလာမည်ဖြစ်ပါသည်။
                  </li>
                </ul>
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
};
