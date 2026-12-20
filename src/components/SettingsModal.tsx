import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Settings,
  Database,
  RotateCcw,
  Trash2,
  Check,
  Save,
  Layers,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  Upload,
  Sliders,
  Search,
  Plus,
  TrendingUp,
  FileSpreadsheet,
  Calendar,
  Edit3,
  ArrowLeft,
  Users,
  Lock,
  Trophy,
  Store,
  AlertTriangle,
  Volume2,
  Printer,
  Globe,
  Ban,
  Gauge
} from 'lucide-react';
import { CustomerCommissionManager } from './CustomerCommissionManager';
import { ManageLeaguesModal } from './football/ManageLeaguesModal';
import { useLottery } from '../context/LotteryContext';
import { useTwoDLottery } from '../context/TwoDLotteryContext';
import { useFootball } from '../context/FootballContext';
import {
  generateStatementRecords,
  computeStatementGrandTotals,
  getStatementDateRange,
  getStatementPeriodLabel,
  StatementPeriodPreset,
  getLocalDateStr,
  getDaysAgoStr
} from '../utils/statementUtils';
import {
  dispatchCommissionUpdated,
  getCustomerCommissionRatesByMode,
  getAllRoundCustomerCommissions,
  getUplineCommissionRatesByMode,
  getAllRoundUplineCommissions
} from '../utils/commissionUtils';
import {
  BookieMode,
  TwoDQuickActionButtonsConfig,
  ThreeDQuickActionButtonsConfig,
  ThreeDQuickButtonItem,
  TwoDQuickButtonItem
} from '../types';
import {
  DEFAULT_2D_ACTION_BUTTONS,
  DEFAULT_3D_ACTION_BUTTONS,
  DEFAULT_3D_CUSTOM_BUTTONS,
  DEFAULT_2D_CUSTOM_BUTTONS
} from '../utils/storage';
import { formatAmount, getPermutations } from '../utils/lotteryUtils';
import { exportFootballDataToExcel } from '../utils/footballUtils';
import {
  EnabledModes,
  saveEnabledModes,
  saveOwnerPin,
  verifyOwnerPin,
  hasOwnerPassword,
  isValidSixDigitPin
} from '../utils/securityUtils';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import { importVouchersFromExcel } from '../utils/excelImportUtils';
import { createRestorePoint } from '../utils/restorePoints';
import {
  exportModeVouchersExcel,
  exportLedgerMatrixExcel,
  exportStatementsSummaryExcel,
  exportPeriodVouchersExcel
} from '../utils/excelExportUtils';

export type SettingsTab = 'general' | 'lottery' | 'football' | 'commissions' | 'security';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: SettingsTab | BookieMode;
  initialLotteryMode?: '3d' | '2d';
  enabledModes: EnabledModes;
  onUpdateEnabledModes: (modes: EnabledModes) => void;
  onOpenMasterStatement?: () => void;
  onOpenBackupModal?: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
  fullScreen?: boolean;
}

const SETTINGS_TABS: Array<{
  id: SettingsTab;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'general',
    title: '၁။ အထွေထွေ ဆိုင်ဆက်တင်',
    subtitle: 'ဆိုင်အမည်၊ ဖုန်း၊ လိပ်စာနှင့် ငွေကြေး',
    icon: <Store className="w-4 h-4" />
  },
  {
    id: 'lottery',
    title: '၂။ ထီစည်းမျဉ်းနှင့် နှုန်းထားများ',
    subtitle: 'အိုးစည်လေး/ဇီးကွက် ပေါက်ဆ၊ Limit၊ ပိတ်ဂဏန်းနှင့် ခလုတ်များ',
    icon: <Sliders className="w-4 h-4" />
  },
  {
    id: 'football',
    title: '၃။ ဘောလုံး (Football)',
    subtitle: 'ပစ်တိုင်းထောင် ကော်မရှင်၊ မောင်းနှင့် လိဂ်များ',
    icon: <Trophy className="w-4 h-4" />
  },
  {
    id: 'commissions',
    title: '၄။ ဖောက်သည် ကော်မရှင် Hub',
    subtitle: 'အိုးစည်လေး/ဇီးကွက် / ဘောလုံး ကော်မရှင်နှုန်းထား စုစည်းရာ',
    icon: <Users className="w-4 h-4" />
  },
  {
    id: 'security',
    title: '၅။ လုံခြုံရေးနှင့် အချက်အလက်',
    subtitle: 'PIN ပြောင်းလဲခြင်း၊ Backup & Excel သွင်း/ထုတ်',
    icon: <Lock className="w-4 h-4" />
  }
];

function resolveInitialSettingsTab(initialTab?: SettingsTab | BookieMode): SettingsTab {
  if (
    initialTab === 'general' ||
    initialTab === 'lottery' ||
    initialTab === 'football' ||
    initialTab === 'commissions' ||
    initialTab === 'security'
  ) {
    return initialTab;
  }
  return 'general';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'general',
  initialLotteryMode = '3d',
  enabledModes,
  onUpdateEnabledModes,
  onOpenMasterStatement,
  onOpenBackupModal,
  onDirtyChange,
  fullScreen = true
}) => {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();
  const football = useFootball();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => resolveInitialSettingsTab(initialTab));
  const [lotterySubMode, setLotterySubMode] = useState<'3d' | '2d'>(() => {
    if (initialLotteryMode === '2d' && enabledModes['2d']) return '2d';
    if (enabledModes['3d']) return '3d';
    if (enabledModes['2d']) return '2d';
    return '3d';
  });

  const [savedSuccess, setSavedSuccess] = useState(false);
  const [excelNotice, setExcelNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const excelFileInputRef = useRef<HTMLInputElement>(null);
  const [isImportingExcel, setIsImportingExcel] = useState(false);
  const [isManageLeaguesOpen, setIsManageLeaguesOpen] = useState(false);

  const showExcelNotice = (text: string, type: 'success' | 'error' = 'success') => {
    setExcelNotice({ type, text });
    setTimeout(() => setExcelNotice(null), 4000);
  };

  // Excel Period & Mode Filters
  const todayStr = getLocalDateStr();
  const [excelPeriod, setExcelPeriod] = useState<StatementPeriodPreset>('five_days');
  const [excelMode, setExcelMode] = useState<'all' | '3d' | '2d' | 'football'>('all');
  const [excelCustomStart, setExcelCustomStart] = useState(getDaysAgoStr(4));
  const [excelCustomEnd, setExcelCustomEnd] = useState(todayStr);

  const { startDate: excelStartDate, endDate: excelEndDate } = useMemo(() => {
    return getStatementDateRange(excelPeriod, excelCustomStart, excelCustomEnd);
  }, [excelPeriod, excelCustomStart, excelCustomEnd]);

  // Enabled Modes State
  const [localModes, setLocalModes] = useState<EnabledModes>(enabledModes);

  // Security PIN Change State
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinStatusMsg, setPinStatusMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Tab 1: Unified General & Business Profile State (Single Source of Truth)
  const [appName, setAppName] = useState(lottery3D.settings.appName || 'ရွှေမင်္ဂလာ');
  const [shopName, setShopName] = useState(
    lottery3D.settings.shopName || lottery2D.settings.shopName || football.settings.shopName || ''
  );
  const [shopPhone, setShopPhone] = useState(
    lottery3D.settings.shopPhone || lottery2D.settings.shopPhone || football.settings.shopPhone || ''
  );
  const [shopAddress, setShopAddress] = useState(
    lottery3D.settings.shopAddress || lottery2D.settings.shopAddress || football.settings.shopAddress || ''
  );
  const [currency, setCurrency] = useState(lottery3D.settings.currency || 'Ks');
  const [voucherFooterMessage, setVoucherFooterMessage] = useState(
    lottery3D.settings.voucherFooterMessage || lottery2D.settings.voucherFooterMessage || ''
  );
  const [language, setLanguage] = useState<'my' | 'en'>(lottery3D.settings.language || 'my');
  const [printPaperSize, setPrintPaperSize] = useState<'58mm' | '80mm' | 'A4'>(
    lottery3D.settings.printPaperSize || '80mm'
  );
  const [soundEffects, setSoundEffects] = useState<boolean>(lottery3D.settings.soundEffects ?? true);

  // Tab 2: 3D Rules State
  const [mult3D, setMult3D] = useState(String(lottery3D.settings.defaultMultiplier ?? ''));
  const [todd3D, setTodd3D] = useState(String(lottery3D.settings.defaultToddMultiplier ?? ''));
  const [globalLimit3D, setGlobalLimit3D] = useState(String(lottery3D.settings.globalStockLimit ?? ''));
  const [alertPct3D, setAlertPct3D] = useState(String(lottery3D.settings.lowStockAlertPercentage ?? ''));

  // 3D Limits & Blocked Input State
  const [numLimit3DInput, setNumLimit3DInput] = useState('');
  const [amtLimit3DInput, setAmtLimit3DInput] = useState('50000');
  const [isRumbleLimit3D, setIsRumbleLimit3D] = useState(false);
  const [searchLimit3D, setSearchLimit3D] = useState('');
  const [blocked3DInput, setBlocked3DInput] = useState('');
  const [isRumbleBlocked3D, setIsRumbleBlocked3D] = useState(false);
  const [searchBlocked3D, setSearchBlocked3D] = useState('');

  // Tab 2: 2D Rules State
  const [mult2D, setMult2D] = useState(String(lottery2D.settings.defaultMultiplier ?? ''));
  const [globalLimit2D, setGlobalLimit2D] = useState(String(lottery2D.settings.globalStockLimit ?? 200000));
  const [alertPct2D, setAlertPct2D] = useState(String(lottery2D.settings.lowStockAlertPercentage ?? 80));

  // 2D Limits & Blocked Input State
  const [numLimit2DInput, setNumLimit2DInput] = useState('');
  const [amtLimit2DInput, setAmtLimit2DInput] = useState('50000');
  const [searchLimit2D, setSearchLimit2D] = useState('');
  const [blocked2DInput, setBlocked2DInput] = useState('');
  const [searchBlocked2D, setSearchBlocked2D] = useState('');

  // Quick Action Buttons State (3D & 2D)
  const [actionButtons3D, setActionButtons3D] = useState<ThreeDQuickActionButtonsConfig>(() => ({
    ...DEFAULT_3D_ACTION_BUTTONS,
    ...(lottery3D.settings.quickActionButtons || {})
  }));
  const [actionButtons2D, setActionButtons2D] = useState<TwoDQuickActionButtonsConfig>(() => ({
    ...DEFAULT_2D_ACTION_BUTTONS,
    ...(lottery2D.settings.quickActionButtons || {})
  }));

  const [customButtons3D, setCustomButtons3D] = useState<ThreeDQuickButtonItem[]>(() =>
    lottery3D.settings.custom3DButtons && lottery3D.settings.custom3DButtons.length > 0
      ? lottery3D.settings.custom3DButtons
      : DEFAULT_3D_CUSTOM_BUTTONS
  );
  const [customButtons2D, setCustomButtons2D] = useState<TwoDQuickButtonItem[]>(() =>
    lottery2D.settings.custom2DButtons && lottery2D.settings.custom2DButtons.length > 0
      ? lottery2D.settings.custom2DButtons
      : DEFAULT_2D_CUSTOM_BUTTONS
  );

  // Inline editing state for 3D buttons
  const [editing3DBtnId, setEditing3DBtnId] = useState<string | null>(null);
  const [editBtnForm, setEditBtnForm] = useState<{
    label: string;
    nameMyanmar: string;
    nameEnglish: string;
    desc: string;
    syntaxExample: string;
    actionType: 'straight' | 'rumble' | 'preset_list';
    customNumbersStr: string;
  }>({
    label: '',
    nameMyanmar: '',
    nameEnglish: '',
    desc: '',
    syntaxExample: '',
    actionType: 'straight',
    customNumbersStr: ''
  });
  const [isAddingNew3DBtn, setIsAddingNew3DBtn] = useState(false);
  const [new3DBtnForm, setNew3DBtnForm] = useState<{
    label: string;
    nameMyanmar: string;
    nameEnglish: string;
    desc: string;
    syntaxExample: string;
    actionType: 'straight' | 'rumble' | 'preset_list';
    customNumbersStr: string;
  }>({
    label: '',
    nameMyanmar: '',
    nameEnglish: '',
    desc: '',
    syntaxExample: '',
    actionType: 'preset_list',
    customNumbersStr: ''
  });

  // Inline editing state for 2D buttons
  const [editing2DBtnId, setEditing2DBtnId] = useState<string | null>(null);
  const [editBtn2DForm, setEditBtn2DForm] = useState<{
    label: string;
    nameMyanmar: string;
    nameEnglish: string;
    desc: string;
    syntaxExample: string;
    actionType: 'straight' | 'rumble' | 'preset_list' | 'break' | 'head' | 'tail' | 'includes' | 'khway' | 'khwayPuu' | 'khwayRumble' | 'khwayPuuRumble';
    customNumbersStr: string;
  }>({
    label: '',
    nameMyanmar: '',
    nameEnglish: '',
    desc: '',
    syntaxExample: '',
    actionType: 'straight',
    customNumbersStr: ''
  });
  const [isAddingNew2DBtn, setIsAddingNew2DBtn] = useState(false);
  const [new2DBtnForm, setNew2DBtnForm] = useState<{
    label: string;
    nameMyanmar: string;
    nameEnglish: string;
    desc: string;
    syntaxExample: string;
    actionType: 'straight' | 'rumble' | 'preset_list' | 'break' | 'head' | 'tail' | 'includes' | 'khway' | 'khwayPuu' | 'khwayRumble' | 'khwayPuuRumble';
    customNumbersStr: string;
  }>({
    label: '',
    nameMyanmar: '',
    nameEnglish: '',
    desc: '',
    syntaxExample: '',
    actionType: 'preset_list',
    customNumbersStr: ''
  });

  const [btnToast, setBtnToast] = useState<string | null>(null);

  // Tab 3: Football Rules State
  const [commFB, setCommFB] = useState(String(football.settings.defaultCommissionRate ?? ''));
  const [discFB, setDiscFB] = useState(String(football.settings.defaultCustomerDiscount ?? 0));
  const [maxPayoutFB, setMaxPayoutFB] = useState(String(football.settings.maxPayoutPerTicket ?? 15000000));
  const [minMaungFB, setMinMaungFB] = useState(String(football.settings.minMaungCount ?? 2));
  const [maxMaungFB, setMaxMaungFB] = useState(String(football.settings.maxMaungCount ?? 11));
  const [footerFB, setFooterFB] = useState(football.settings.slipFooterMessage || '');

  // Refresh local form state whenever Settings opens cleanly
  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setActiveTab(resolveInitialSettingsTab(initialTab));
      if (initialLotteryMode === '2d' && enabledModes['2d']) setLotterySubMode('2d');
      else if (enabledModes['3d']) setLotterySubMode('3d');
      else if (enabledModes['2d']) setLotterySubMode('2d');

      setLocalModes(enabledModes);
      setAppName(lottery3D.settings.appName || 'ရွှေမင်္ဂလာ');
      setShopName(lottery3D.settings.shopName || lottery2D.settings.shopName || football.settings.shopName || '');
      setShopPhone(lottery3D.settings.shopPhone || lottery2D.settings.shopPhone || football.settings.shopPhone || '');
      setShopAddress(lottery3D.settings.shopAddress || lottery2D.settings.shopAddress || football.settings.shopAddress || '');
      setCurrency(lottery3D.settings.currency || 'Ks');
      setVoucherFooterMessage(lottery3D.settings.voucherFooterMessage || lottery2D.settings.voucherFooterMessage || '');
      setLanguage(lottery3D.settings.language || 'my');
      setPrintPaperSize(lottery3D.settings.printPaperSize || '80mm');
      setSoundEffects(lottery3D.settings.soundEffects ?? true);

      setMult3D(String(lottery3D.settings.defaultMultiplier ?? ''));
      setTodd3D(String(lottery3D.settings.defaultToddMultiplier ?? ''));
      setGlobalLimit3D(String(lottery3D.settings.globalStockLimit ?? ''));
      setAlertPct3D(String(lottery3D.settings.lowStockAlertPercentage ?? ''));

      setMult2D(String(lottery2D.settings.defaultMultiplier ?? ''));
      setGlobalLimit2D(String(lottery2D.settings.globalStockLimit ?? 200000));
      setAlertPct2D(String(lottery2D.settings.lowStockAlertPercentage ?? 80));

      setActionButtons3D({ ...DEFAULT_3D_ACTION_BUTTONS, ...(lottery3D.settings.quickActionButtons || {}) });
      setActionButtons2D({ ...DEFAULT_2D_ACTION_BUTTONS, ...(lottery2D.settings.quickActionButtons || {}) });
      setCustomButtons3D(
        lottery3D.settings.custom3DButtons && lottery3D.settings.custom3DButtons.length > 0
          ? lottery3D.settings.custom3DButtons
          : DEFAULT_3D_CUSTOM_BUTTONS
      );
      setCustomButtons2D(
        lottery2D.settings.custom2DButtons && lottery2D.settings.custom2DButtons.length > 0
          ? lottery2D.settings.custom2DButtons
          : DEFAULT_2D_CUSTOM_BUTTONS
      );

      setCommFB(String(football.settings.defaultCommissionRate ?? ''));
      setDiscFB(String(football.settings.defaultCustomerDiscount ?? 0));
      setMaxPayoutFB(String(football.settings.maxPayoutPerTicket ?? 15000000));
      setMinMaungFB(String(football.settings.minMaungCount ?? 2));
      setMaxMaungFB(String(football.settings.maxMaungCount ?? 11));
      setFooterFB(football.settings.slipFooterMessage || '');

      setPinStatusMsg(null);
      setOldPin('');
      setNewPin('');
      setConfirmNewPin('');
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialTab, initialLotteryMode, enabledModes, lottery3D.settings, lottery2D.settings, football.settings]);

  useEffect(() => {
    if (!isOpen) return;
    setCommFB(String(football.settings.defaultCommissionRate ?? ''));
    setDiscFB(String(football.settings.defaultCustomerDiscount ?? 0));
  }, [isOpen, football.settings.defaultCommissionRate, football.settings.defaultCustomerDiscount]);

  // Compute dirty state
  const isDirty = useMemo(() => {
    if (!isOpen) return false;
    const baseAppName = lottery3D.settings.appName || 'ရွှေမင်္ဂလာ';
    const baseShopName = lottery3D.settings.shopName || lottery2D.settings.shopName || football.settings.shopName || '';
    const baseShopPhone = lottery3D.settings.shopPhone || lottery2D.settings.shopPhone || football.settings.shopPhone || '';
    const baseShopAddr = lottery3D.settings.shopAddress || lottery2D.settings.shopAddress || football.settings.shopAddress || '';
    const baseCurrency = lottery3D.settings.currency || 'Ks';
    const baseFooter = lottery3D.settings.voucherFooterMessage || lottery2D.settings.voucherFooterMessage || '';

    const generalChanged =
      appName !== baseAppName ||
      shopName !== baseShopName ||
      shopPhone !== baseShopPhone ||
      shopAddress !== baseShopAddr ||
      currency !== baseCurrency ||
      voucherFooterMessage !== baseFooter ||
      language !== (lottery3D.settings.language || 'my') ||
      printPaperSize !== (lottery3D.settings.printPaperSize || '80mm') ||
      soundEffects !== (lottery3D.settings.soundEffects ?? true) ||
      localModes['3d'] !== enabledModes['3d'] ||
      localModes['2d'] !== enabledModes['2d'] ||
      localModes['football'] !== enabledModes['football'];

    const threeDChanged =
      mult3D !== String(lottery3D.settings.defaultMultiplier ?? '') ||
      todd3D !== String(lottery3D.settings.defaultToddMultiplier ?? '') ||
      globalLimit3D !== String(lottery3D.settings.globalStockLimit ?? '') ||
      alertPct3D !== String(lottery3D.settings.lowStockAlertPercentage ?? '');

    const twoDChanged =
      mult2D !== String(lottery2D.settings.defaultMultiplier ?? '') ||
      globalLimit2D !== String(lottery2D.settings.globalStockLimit ?? 200000) ||
      alertPct2D !== String(lottery2D.settings.lowStockAlertPercentage ?? 80);

    const fbChanged =
      commFB !== String(football.settings.defaultCommissionRate ?? '') ||
      discFB !== String(football.settings.defaultCustomerDiscount ?? 0) ||
      maxPayoutFB !== String(football.settings.maxPayoutPerTicket ?? 15000000) ||
      minMaungFB !== String(football.settings.minMaungCount ?? 2) ||
      maxMaungFB !== String(football.settings.maxMaungCount ?? 11) ||
      footerFB !== (football.settings.slipFooterMessage || '');

    return generalChanged || threeDChanged || twoDChanged || fbChanged;
  }, [
    isOpen,
    appName, shopName, shopPhone, shopAddress, currency, voucherFooterMessage,
    language, printPaperSize, soundEffects,
    localModes, enabledModes,
    mult3D, todd3D, globalLimit3D, alertPct3D,
    mult2D, globalLimit2D, alertPct2D,
    commFB, discFB, maxPayoutFB, minMaungFB, maxMaungFB, footerFB,
    lottery3D.settings, lottery2D.settings, football.settings
  ]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Swipe handlers for mobile tabs
  const tabOrder: SettingsTab[] = ['general', 'lottery', 'football', 'commissions', 'security'];
  const swipeHandlers = useSwipeGesture({
    onSwipeLeft: () => {
      const idx = tabOrder.indexOf(activeTab);
      if (idx !== -1 && idx < tabOrder.length - 1) setActiveTab(tabOrder[idx + 1]);
    },
    onSwipeRight: () => {
      const idx = tabOrder.indexOf(activeTab);
      if (idx > 0) setActiveTab(tabOrder[idx - 1]);
    },
    threshold: 50
  });

  if (!isOpen) return null;

  const handleToggleEnabledMode = (mode: BookieMode, checked: boolean) => {
    const next = { ...localModes, [mode]: checked };
    if (!next['3d'] && !next['2d'] && !next['football']) {
      return; // At least one business mode must stay enabled
    }
    setLocalModes(next);
  };

  // Excel Export Handlers (Single Source of Truth via excelExportUtils)
  const handleExport3DExcel = () => {
    const res = exportModeVouchersExcel('3d', lottery3D.vouchers, lottery3D.settings.defaultCustomerDiscount ?? 0);
    showExcelNotice(res.message, res.success ? 'success' : 'error');
  };
  const handleExport2DExcel = () => {
    const res = exportModeVouchersExcel('2d', lottery2D.vouchers, lottery2D.settings.defaultCustomerDiscount ?? 0);
    showExcelNotice(res.message, res.success ? 'success' : 'error');
  };
  const handleExportFootballExcel = () => {
    exportFootballDataToExcel(
      football.activeDate,
      football.matches,
      football.slips,
      football.forwardSlips,
      football.summary,
      football.settings.shopName
    );
    showExcelNotice('ပစ်တိုင်းထောင် (Football) Excel ဖိုင်အား ထုတ်ယူပြီးပါပြီ');
  };
  const handleExport2DLedgerMatrix = () => {
    const filename = exportLedgerMatrixExcel('2d', lottery2D.aggregates);
    showExcelNotice(`"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ`);
  };
  const handleExport3DLedgerMatrix = () => {
    const filename = exportLedgerMatrixExcel('3d', lottery3D.aggregates);
    showExcelNotice(`"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ`);
  };
  const handleExportStatementsExcel = () => {
    const records = generateStatementRecords(
      {
        lottery2D: {
          rounds: lottery2D.rounds,
          vouchers: lottery2D.vouchers,
          forwardSlips: lottery2D.forwardSlips,
          settings: lottery2D.settings
        },
        lottery3D: {
          rounds: lottery3D.rounds,
          vouchers: lottery3D.vouchers,
          forwardSlips: lottery3D.forwardSlips,
          settings: lottery3D.settings
        },
        football: {
          slips: football.slips,
          forwardSlips: football.forwardSlips,
          settings: football.settings
        }
      },
      excelMode,
      excelStartDate,
      excelEndDate,
      {
        globalRatesByMode: getCustomerCommissionRatesByMode(),
        roundRates: getAllRoundCustomerCommissions(),
        uplineGlobalRatesByMode: getUplineCommissionRatesByMode(),
        uplineRoundRates: getAllRoundUplineCommissions()
      }
    );
    const grandTotals = computeStatementGrandTotals(records);
    const filename = exportStatementsSummaryExcel({
      records,
      grandTotals,
      mode: excelMode,
      startDate: excelStartDate,
      endDate: excelEndDate,
      periodLabel: getStatementPeriodLabel(excelPeriod)
    });
    showExcelNotice(`"${filename}" အား ဒေါင်းလုဒ်သိမ်းဆည်းပြီးပါပြီ`);
  };
  const handleExportPeriodAllVouchersExcel = () => {
    const res = exportPeriodVouchersExcel({
      mode: excelMode,
      startDate: excelStartDate,
      endDate: excelEndDate,
      rounds3D: lottery3D.rounds,
      vouchers3D: lottery3D.vouchers,
      rounds2D: lottery2D.rounds,
      vouchers2D: lottery2D.vouchers,
      slipsFB: football.slips,
      defaultCustomerDiscount3D: lottery3D.settings.defaultCustomerDiscount ?? 0,
      defaultCustomerDiscount2D: lottery2D.settings.defaultCustomerDiscount ?? 0,
      defaultCustomerDiscountFB: football.settings.defaultCustomerDiscount ?? 0
    });
    showExcelNotice(res.message, res.success ? 'success' : 'error');
  };

  // 3D Buttons Handlers
  const sync3DActionConfigFromCustom = (items: ThreeDQuickButtonItem[]) => {
    const nextConfig: ThreeDQuickActionButtonsConfig = { ...actionButtons3D };
    items.forEach((b) => {
      if (b.key in nextConfig) {
        (nextConfig as unknown as Record<string, boolean>)[b.key] = b.isEnabled;
      }
    });
    setActionButtons3D(nextConfig);
    return nextConfig;
  };

  const handleStartEdit3DBtn = (btn: ThreeDQuickButtonItem) => {
    setEditing3DBtnId(btn.id);
    setIsAddingNew3DBtn(false);
    setEditBtnForm({
      label: btn.label,
      nameMyanmar: btn.nameMyanmar,
      nameEnglish: btn.nameEnglish,
      desc: btn.desc,
      syntaxExample: btn.syntaxExample,
      actionType: btn.actionType,
      customNumbersStr: (btn.customNumbers || []).join(', ')
    });
  };

  const handleSaveEdit3DBtn = (id: string) => {
    if (!editBtnForm.label.trim()) {
      alert('ခလုတ်စာသား ထည့်ပါ');
      return;
    }
    const numbers = editBtnForm.customNumbersStr
      .replace(/[,\s]+/g, ' ')
      .split(' ')
      .map((s) => s.trim())
      .filter((s) => /^\d{3}$/.test(s));

    const updated = customButtons3D.map((b) => {
      if (b.id !== id) return b;
      return {
        ...b,
        label: editBtnForm.label.trim(),
        nameMyanmar: editBtnForm.nameMyanmar.trim() || editBtnForm.label.trim(),
        nameEnglish: editBtnForm.nameEnglish.trim(),
        desc: editBtnForm.desc.trim(),
        syntaxExample: editBtnForm.syntaxExample.trim(),
        actionType: editBtnForm.actionType,
        customNumbers: editBtnForm.actionType === 'preset_list' ? numbers : b.customNumbers
      };
    });

    setCustomButtons3D(updated);
    lottery3D.updateSettings({ custom3DButtons: updated });
    setEditing3DBtnId(null);
    setBtnToast('ခလုတ်နှင့် ဂဏန်းယူပုံ ပြောင်းလဲမှုကို အတည်ပြုပြီးပါပြီ!');
    setTimeout(() => setBtnToast(null), 3000);
  };

  const handleAddNew3DBtn = () => {
    if (!new3DBtnForm.label.trim()) {
      alert('ခလုတ်စာသား ထည့်ပါ');
      return;
    }
    const numbers = new3DBtnForm.customNumbersStr
      .replace(/[,\s]+/g, ' ')
      .split(' ')
      .map((s) => s.trim())
      .filter((s) => /^\d{3}$/.test(s));

    const newBtn: ThreeDQuickButtonItem = {
      id: `btn-custom-3d-${Date.now()}`,
      key: `custom_${Date.now()}`,
      label: new3DBtnForm.label.trim(),
      nameMyanmar: new3DBtnForm.nameMyanmar.trim() || new3DBtnForm.label.trim(),
      nameEnglish: new3DBtnForm.nameEnglish.trim() || 'Custom Button',
      desc: new3DBtnForm.desc.trim() || 'စိတ်ကြိုက်သတ်မှတ်ထားသော ဂဏန်းယူပုံ',
      syntaxExample:
        new3DBtnForm.syntaxExample.trim() || `${new3DBtnForm.label.trim()} ခလုတ်နှိပ်ပါက ဂဏန်းများ အလိုအလျောက် ယူမည်`,
      actionType: new3DBtnForm.actionType,
      customNumbers: numbers,
      isEnabled: true,
      previewClass: 'px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg text-xs font-bold'
    };

    const updated = [...customButtons3D, newBtn];
    setCustomButtons3D(updated);
    lottery3D.updateSettings({ custom3DButtons: updated });
    setIsAddingNew3DBtn(false);
    setNew3DBtnForm({
      label: '',
      nameMyanmar: '',
      nameEnglish: '',
      desc: '',
      syntaxExample: '',
      actionType: 'preset_list',
      customNumbersStr: ''
    });
    setBtnToast('စိတ်ကြိုက် ခလုတ်အသစ် ထည့်သွင်းအတည်ပြုပြီးပါပြီ!');
    setTimeout(() => setBtnToast(null), 3000);
  };

  const handleDelete3DBtn = (id: string) => {
    if (confirm('ဤခလုတ်ကို ဖျက်ပစ်ရန် သေချာပါသလား?')) {
      const updated = customButtons3D.filter((b) => b.id !== id);
      setCustomButtons3D(updated);
      lottery3D.updateSettings({ custom3DButtons: updated });
      setBtnToast('ခလုတ်ကို ဖျက်ပြီးပါပြီ!');
      setTimeout(() => setBtnToast(null), 3000);
    }
  };

  const handleReset3DButtons = () => {
    if (confirm('မူလသတ်မှတ်ထားသော အိုးစည်လေး အမြန်ခလုတ်များအတိုင်း ပြန်လည်ထားရှိမည်လား?')) {
      setCustomButtons3D(DEFAULT_3D_CUSTOM_BUTTONS);
      setActionButtons3D(DEFAULT_3D_ACTION_BUTTONS);
      lottery3D.updateSettings({
        custom3DButtons: DEFAULT_3D_CUSTOM_BUTTONS,
        quickActionButtons: DEFAULT_3D_ACTION_BUTTONS
      });
      setBtnToast('မူလ စက်ရုံထုတ်အတိုင်း ပြန်လည်ထားရှိပြီးပါပြီ!');
      setTimeout(() => setBtnToast(null), 3000);
    }
  };

  // 2D Buttons Handlers
  const sync2DActionConfigFromCustom = (items: TwoDQuickButtonItem[]) => {
    const nextConfig: TwoDQuickActionButtonsConfig = { ...actionButtons2D };
    items.forEach((b) => {
      if (b.key in nextConfig) {
        (nextConfig as unknown as Record<string, boolean>)[b.key] = b.isEnabled;
      }
    });
    setActionButtons2D(nextConfig);
    return nextConfig;
  };

  const handleStartEdit2DBtn = (btn: TwoDQuickButtonItem) => {
    setEditing2DBtnId(btn.id);
    setIsAddingNew2DBtn(false);
    setEditBtn2DForm({
      label: btn.label,
      nameMyanmar: btn.nameMyanmar,
      nameEnglish: btn.nameEnglish,
      desc: btn.desc,
      syntaxExample: btn.syntaxExample,
      actionType: btn.actionType,
      customNumbersStr: (btn.customNumbers || []).join(', ')
    });
  };

  const handleSaveEdit2DBtn = (id: string) => {
    if (!editBtn2DForm.label.trim()) {
      alert('ခလုတ်စာသား ထည့်ပါ');
      return;
    }
    const numbers = editBtn2DForm.customNumbersStr
      .replace(/[,\s]+/g, ' ')
      .split(' ')
      .map((s) => s.trim())
      .filter((s) => /^\d{2}$/.test(s));

    const updated = customButtons2D.map((b) => {
      if (b.id !== id) return b;
      return {
        ...b,
        label: editBtn2DForm.label.trim(),
        nameMyanmar: editBtn2DForm.nameMyanmar.trim() || editBtn2DForm.label.trim(),
        nameEnglish: editBtn2DForm.nameEnglish.trim(),
        desc: editBtn2DForm.desc.trim(),
        syntaxExample: editBtn2DForm.syntaxExample.trim(),
        actionType: editBtn2DForm.actionType,
        customNumbers: editBtn2DForm.actionType === 'preset_list' ? numbers : b.customNumbers
      };
    });

    setCustomButtons2D(updated);
    lottery2D.updateSettings({ custom2DButtons: updated });
    setEditing2DBtnId(null);
    setBtnToast('၂D ခလုတ်နှင့် ဂဏန်းယူပုံ ပြောင်းလဲမှုကို အတည်ပြုပြီးပါပြီ!');
    setTimeout(() => setBtnToast(null), 3000);
  };

  const handleAddNew2DBtn = () => {
    if (!new2DBtnForm.label.trim()) {
      alert('ခလုတ်စာသား ထည့်ပါ');
      return;
    }
    const numbers = new2DBtnForm.customNumbersStr
      .replace(/[,\s]+/g, ' ')
      .split(' ')
      .map((s) => s.trim())
      .filter((s) => /^\d{2}$/.test(s));

    const newBtn: TwoDQuickButtonItem = {
      id: `btn-custom-2d-${Date.now()}`,
      key: `custom_${Date.now()}`,
      label: new2DBtnForm.label.trim(),
      nameMyanmar: new2DBtnForm.nameMyanmar.trim() || new2DBtnForm.label.trim(),
      nameEnglish: new2DBtnForm.nameEnglish.trim() || 'Custom Button',
      desc: new2DBtnForm.desc.trim() || 'စိတ်ကြိုက်သတ်မှတ်ထားသော ဂဏန်းယူပုံ',
      syntaxExample:
        new2DBtnForm.syntaxExample.trim() || `${new2DBtnForm.label.trim()} ခလုတ်နှိပ်ပါက ဂဏန်းများ အလိုအလျောက် ယူမည်`,
      actionType: new2DBtnForm.actionType,
      customNumbers: numbers,
      isEnabled: true,
      previewClass: 'px-2.5 py-1 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg text-xs font-bold'
    };

    const updated = [...customButtons2D, newBtn];
    setCustomButtons2D(updated);
    lottery2D.updateSettings({ custom2DButtons: updated });
    setIsAddingNew2DBtn(false);
    setNew2DBtnForm({
      label: '',
      nameMyanmar: '',
      nameEnglish: '',
      desc: '',
      syntaxExample: '',
      actionType: 'preset_list',
      customNumbersStr: ''
    });
    setBtnToast('၂D စိတ်ကြိုက် ခလုတ်အသစ် ထည့်သွင်းအတည်ပြုပြီးပါပြီ!');
    setTimeout(() => setBtnToast(null), 3000);
  };

  const handleDelete2DBtn = (id: string) => {
    if (confirm('ဤခလုတ်ကို ဖျက်ပစ်ရန် သေချာပါသလား?')) {
      const updated = customButtons2D.filter((b) => b.id !== id);
      setCustomButtons2D(updated);
      lottery2D.updateSettings({ custom2DButtons: updated });
      setBtnToast('ခလုတ်ကို ဖျက်ပြီးပါပြီ!');
      setTimeout(() => setBtnToast(null), 3000);
    }
  };

  const handleReset2DButtons = () => {
    if (confirm('မူလသတ်မှတ်ထားသော ဇီးကွက် အမြန်ခလုတ်များအတိုင်း ပြန်လည်ထားရှိမည်လား?')) {
      setCustomButtons2D(DEFAULT_2D_CUSTOM_BUTTONS);
      setActionButtons2D(DEFAULT_2D_ACTION_BUTTONS);
      lottery2D.updateSettings({
        custom2DButtons: DEFAULT_2D_CUSTOM_BUTTONS,
        quickActionButtons: DEFAULT_2D_ACTION_BUTTONS
      });
      setBtnToast('၂D မူလ စက်ရုံထုတ်အတိုင်း ပြန်လည်ထားရှိပြီးပါပြီ!');
      setTimeout(() => setBtnToast(null), 3000);
    }
  };

  // Save All Settings (Unified General Profile synced across 3D, 2D, Football + Mode-specific Rules)
  const handleSaveAll = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const cleanAppName = appName.trim() || 'ရွှေမင်္ဂလာ';
    const cleanShopName = shopName.trim();
    const cleanShopPhone = shopPhone.trim();
    const cleanShopAddress = shopAddress.trim();
    const cleanFooter = voucherFooterMessage.trim();

    const parsedMinMaung = Math.max(2, parseInt(minMaungFB, 10) || 2);
    const parsedMaxMaung = Math.max(parsedMinMaung, parseInt(maxMaungFB, 10) || 11);

    // 1. Save 3D
    lottery3D.updateSettings({
      appName: cleanAppName,
      shopName: cleanShopName,
      shopPhone: cleanShopPhone,
      shopAddress: cleanShopAddress,
      currency,
      language,
      printPaperSize,
      soundEffects,
      voucherFooterMessage: cleanFooter,
      defaultMultiplier: !isNaN(parseInt(mult3D, 10)) ? parseInt(mult3D, 10) : lottery3D.settings.defaultMultiplier,
      defaultToddMultiplier: !isNaN(parseInt(todd3D, 10)) ? parseInt(todd3D, 10) : lottery3D.settings.defaultToddMultiplier,
      globalStockLimit: !isNaN(parseInt(globalLimit3D, 10)) ? parseInt(globalLimit3D, 10) : lottery3D.settings.globalStockLimit,
      lowStockAlertPercentage: !isNaN(parseInt(alertPct3D, 10)) ? parseInt(alertPct3D, 10) : lottery3D.settings.lowStockAlertPercentage,
      quickActionButtons: actionButtons3D,
      custom3DButtons: customButtons3D
    });

    // 2. Save 2D
    lottery2D.updateSettings({
      appName: cleanAppName,
      shopName: cleanShopName,
      shopPhone: cleanShopPhone,
      shopAddress: cleanShopAddress,
      currency,
      language,
      printPaperSize,
      soundEffects,
      voucherFooterMessage: cleanFooter,
      defaultMultiplier: !isNaN(parseFloat(mult2D)) ? parseFloat(mult2D) : lottery2D.settings.defaultMultiplier,
      globalStockLimit: !isNaN(parseFloat(globalLimit2D)) ? parseFloat(globalLimit2D) : 200000,
      lowStockAlertPercentage: !isNaN(parseInt(alertPct2D, 10)) ? parseInt(alertPct2D, 10) : lottery2D.settings.lowStockAlertPercentage,
      quickActionButtons: actionButtons2D,
      custom2DButtons: customButtons2D
    });

    // 3. Save Football
    football.updateSettings({
      appName: cleanAppName,
      shopName: cleanShopName,
      shopPhone: cleanShopPhone,
      shopAddress: cleanShopAddress,
      currency,
      language,
      printPaperSize,
      soundEffects,
      defaultCommissionRate: !isNaN(parseFloat(commFB)) ? parseFloat(commFB) : football.settings.defaultCommissionRate,
      defaultCustomerDiscount: !isNaN(parseFloat(discFB)) ? parseFloat(discFB) : football.settings.defaultCustomerDiscount,
      maxPayoutPerTicket: !isNaN(parseFloat(maxPayoutFB)) ? parseFloat(maxPayoutFB) : 15000000,
      minMaungCount: parsedMinMaung,
      maxMaungCount: parsedMaxMaung,
      slipFooterMessage: footerFB.trim() || cleanFooter
    });

    // 4. Save Enabled Modes
    saveEnabledModes(localModes);
    onUpdateEnabledModes(localModes);
    onDirtyChange?.(false);
    dispatchCommissionUpdated();

    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
    }, 2500);
  };

  // Change Owner Password
  const handleChangePin = (e: React.FormEvent) => {
    e.preventDefault();
    setPinStatusMsg(null);

    if (hasOwnerPassword()) {
      if (!oldPin || !verifyOwnerPin(oldPin)) {
        setPinStatusMsg({ type: 'error', text: 'လက်ရှိ အသုံးပြုနေသော Password (၆ လုံး) မှားယွင်းနေပါသည်' });
        return;
      }
    }

    const trimmedNew = newPin.trim();
    if (!isValidSixDigitPin(trimmedNew)) {
      setPinStatusMsg({ type: 'error', text: 'Password အသစ်သည် ဂဏန်း ၆ လုံး (0-9) အတိအကျ ဖြစ်ရပါမည်' });
      return;
    }

    if (trimmedNew !== confirmNewPin.trim()) {
      setPinStatusMsg({ type: 'error', text: 'Password အသစ် နှစ်ကြိမ် ရိုက်ထည့်မှု တူညီခြင်း မရှိပါ' });
      return;
    }

    const saved = saveOwnerPin(trimmedNew);
    if (saved) {
      setPinStatusMsg({ type: 'success', text: 'ပိုင်ရှင် လုံခြုံရေး Password အသစ် (ဂဏန်း ၆ လုံး) အား အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ' });
      setOldPin('');
      setNewPin('');
      setConfirmNewPin('');
    } else {
      setPinStatusMsg({ type: 'error', text: 'Password သိမ်းဆည်းရာတွင် အမှားအယွင်း ရှိနေပါသည်' });
    }
  };

  // 3D Limit & Blocked Handlers
  const handleAdd3DLimit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!numLimit3DInput.trim()) return;
    const lmt = parseInt(amtLimit3DInput, 10);
    if (isNaN(lmt) || lmt <= 0) return;

    const tokens = numLimit3DInput.trim().split(/[\s,]+/);
    const valid: string[] = [];
    tokens.forEach((tok) => {
      const clean = tok.replace(/\D/g, '');
      if (clean.length === 3) {
        if (isRumbleLimit3D) valid.push(...getPermutations(clean));
        else valid.push(clean);
      }
    });

    if (valid.length > 0) {
      lottery3D.setBatchLimits(Array.from(new Set(valid)), lmt);
      setNumLimit3DInput('');
      setIsRumbleLimit3D(false);
    }
  };

  const handleAdd3DBlocked = (e: React.FormEvent) => {
    e.preventDefault();
    if (!blocked3DInput.trim()) return;
    const tokens = blocked3DInput.trim().split(/[\s,]+/);
    const valid: string[] = [];
    tokens.forEach((tok) => {
      const clean = tok.replace(/\D/g, '');
      if (clean.length === 3) {
        if (isRumbleBlocked3D) valid.push(...getPermutations(clean));
        else valid.push(clean);
      }
    });

    if (valid.length > 0) {
      lottery3D.setBatchBlocked(Array.from(new Set(valid)), true);
      setBlocked3DInput('');
      setIsRumbleBlocked3D(false);
    }
  };

  // 2D Limit & Blocked Handlers
  const handleAdd2DLimit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!numLimit2DInput.trim()) return;
    const lmt = parseInt(amtLimit2DInput, 10);
    if (isNaN(lmt) || lmt <= 0) return;

    const tokens = numLimit2DInput.trim().split(/[\s,]+/);
    const valid: string[] = [];
    tokens.forEach((tok) => {
      const clean = tok.replace(/\D/g, '');
      if (clean.length === 2) valid.push(clean);
    });

    if (valid.length > 0) {
      lottery2D.setBatchLimits(Array.from(new Set(valid)), lmt);
      setNumLimit2DInput('');
    }
  };

  const handleAdd2DBlocked = (e: React.FormEvent) => {
    e.preventDefault();
    if (!blocked2DInput.trim()) return;
    const tokens = blocked2DInput.trim().split(/[\s,]+/);
    const valid: string[] = [];
    tokens.forEach((tok) => {
      const clean = tok.replace(/\D/g, '');
      if (clean.length === 2) valid.push(clean);
    });

    if (valid.length > 0) {
      lottery2D.setBatchBlocked(Array.from(new Set(valid)), true);
      setBlocked2DInput('');
    }
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImportingExcel(true);
    try {
      try {
        await createRestorePoint('before-import');
      } catch (rpErr) {
        console.warn('Restore point creation failed before excel import:', rpErr);
      }
      const res = await importVouchersFromExcel(file);
      if (res.success) {
        showExcelNotice(`${res.message}။ စာရင်းများ Update ပြုလုပ်ရန် ခေတ္တစောင့်ပါ...`);
        setTimeout(() => window.location.reload(), 1500);
      } else {
        showExcelNotice(res.message, 'error');
      }
    } catch (err: any) {
      showExcelNotice(`Excel ဖတ်ရှုမှု မအောင်မြင်ပါ: ${err?.message || ''}`, 'error');
    } finally {
      setIsImportingExcel(false);
      if (excelFileInputRef.current) excelFileInputRef.current.value = '';
    }
  };

  const handleCloseWithGuard = () => {
    if (isDirty) {
      const ok = confirm('သိမ်းဆည်းရန် ကျန်ရှိနေသော အပြောင်းအလဲများ ရှိနေပါသည်။ မသိမ်းဆည်းဘဲ ထွက်မည်လား?');
      if (!ok) return;
    }
    onDirtyChange?.(false);
    onClose();
  };

  // Filtered Lists for UI
  const filteredLimits3D = Object.entries(lottery3D.limits).filter(([num]) => !searchLimit3D || num.includes(searchLimit3D));
  const filteredBlocked3D = Object.keys(lottery3D.blockedNumbers).filter(
    (num) => lottery3D.blockedNumbers[num] && (!searchBlocked3D || num.includes(searchBlocked3D))
  );
  const filteredLimits2D = Object.entries(lottery2D.limits).filter(([num]) => !searchLimit2D || num.includes(searchLimit2D));
  const filteredBlocked2D = Object.keys(lottery2D.blockedNumbers).filter(
    (num) => lottery2D.blockedNumbers[num] && (!searchBlocked2D || num.includes(searchBlocked2D))
  );

  const is3DMode = lotterySubMode === '3d';

  const workspaceContent = (
    <div className={fullScreen ? 'min-h-[calc(100vh-56px)] bg-slate-50 flex flex-col' : 'bg-white rounded-3xl max-w-6xl w-full shadow-2xl border border-slate-200 max-h-[94vh] flex flex-col overflow-hidden'}>
      {/* Top Full-Screen Settings Workspace Bar */}
      <div className="bg-white border-b border-slate-200 px-3 sm:px-6 py-3 sticky top-0 z-20 shadow-2xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Settings className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
                  ဆက်တင်နှင့် စာရင်းစည်းမျဉ်းများ စီမံခန့်ခွဲမှု
                </h2>
                {isDirty && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-amber-600" />
                    <span>မသိမ်းရသေးပါ</span>
                  </span>
                )}
                {savedSuccess && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-black flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>သိမ်းဆည်းပြီးပါပြီ</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                General Profile, ထီစည်းမျဉ်း, ဘောလုံး, ဖောက်သည်ကော်မရှင် Hub နှင့် လုံခြုံရေး
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCloseWithGuard}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">လုပ်ငန်းသို့ ပြန်မည်</span>
              <span className="sm:hidden">ပြန်ထွက်</span>
            </button>
            <button
              type="button"
              onClick={() => handleSaveAll()}
              className={`px-4 py-2 text-xs font-black rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 ${
                isDirty
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white ring-2 ring-indigo-300'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>အားလုံး သိမ်းဆည်းမည်</span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Horizontal Tab Strip */}
        <div className="lg:hidden max-w-7xl mx-auto mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {SETTINGS_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Full-Screen Body Grid */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6" {...swipeHandlers}>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Desktop Sticky Left Sidebar Navigation (5 Clean Tabs) */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-2">
            <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-2xs space-y-1">
              {SETTINGS_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`w-full text-left p-3 rounded-xl transition-all flex items-start gap-2.5 cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className={`mt-0.5 shrink-0 ${isActive ? 'text-white' : 'text-indigo-600'}`}>
                      {tab.icon}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-black leading-snug">{tab.title}</div>
                      <div className={`text-[10px] mt-0.5 leading-tight ${isActive ? 'text-indigo-100' : 'text-slate-500'}`}>
                        {tab.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {onOpenMasterStatement && (
              <button
                type="button"
                onClick={onOpenMasterStatement}
                className="w-full p-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-2xl text-left flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-black text-emerald-950">စာရင်းရှင်းတမ်း ကြည့်မည်</div>
                  <div className="text-[10px] text-emerald-700">လုပ်ငန်း ၃ ခုလုံး အမြတ်/အရှုံး</div>
                </div>
              </button>
            )}
          </aside>

          {/* Right Workspace Content Area */}
          <div className="lg:col-span-9 space-y-5 pb-14">
            {/* ============================================================== */}
            {/* TAB (၁): ⚙️ အထွေထွေ ဆိုင်ဆက်တင်များ (General & Business Profile) */}
            {/* ============================================================== */}
            {activeTab === 'general' && (
              <div className="space-y-5">
                {/* Business Profile Card */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                    <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        ဆိုင်အချက်အလက် (Single Source Profile)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        ဤနေရာတွင် ပြင်ဆင်သိမ်းဆည်းပါက အိုးစည်လေး, ဇီးကွက် နှင့် Football ၃ ခုလုံးသို့ တစ်ပြိုင်နက် အလိုအလျောက် တူညီသွားပါမည်
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        စနစ်အမည် (App Name):
                      </label>
                      <input
                        type="text"
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
                        placeholder="ရွှေမင်္ဂလာ"
                        className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        ဆိုင်နာမည် (Shop Name):
                      </label>
                      <input
                        type="text"
                        value={shopName}
                        onChange={(e) => setShopName(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        placeholder="ပိုင်ရှင်အကြိုက် ဆိုင်အမည်"
                        className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        ဆိုင်ဖုန်းနံပါတ် (Shop Phone):
                      </label>
                      <input
                        type="text"
                        value={shopPhone}
                        onChange={(e) => setShopPhone(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        placeholder="09-xxxxxxx"
                        className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        ဆိုင်လိပ်စာ (Shop Address):
                      </label>
                      <input
                        type="text"
                        value={shopAddress}
                        onChange={(e) => setShopAddress(e.target.value)}
                        placeholder="ရန်ကုန်မြို့ / မန္တလေးမြို့"
                        className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none"
                      />
                    </div>
                  </div>

                  {/* Currency */}
                  <div className="pt-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ငွေကြေးယူနစ် (Currency):
                    </label>
                    <div className="grid grid-cols-3 gap-2 max-w-md">
                      {['Ks', 'THB', 'USD'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCurrency(c)}
                          className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                            currency === c
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {c === 'Ks' ? 'ကျပ် (Ks)' : c === 'THB' ? 'ဘတ် (THB)' : 'USD'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ဘောင်ချာအောက်ခြေ စာသား (Voucher Footer Message):
                    </label>
                    <textarea
                      rows={2}
                      value={voucherFooterMessage}
                      onChange={(e) => setVoucherFooterMessage(e.target.value)}
                      placeholder="ထိုးပြီးဘောင်ချာအား သိမ်းထားပေးပါ..."
                      className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none"
                    />
                  </div>
                </div>

                {/* Enabled Business Modes + Print / Audio / Language Preferences */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
                    <div className="flex items-center gap-2 text-slate-900 font-black text-xs">
                      <Layers className="w-4 h-4 text-indigo-600" />
                      <span>လုပ်ငန်းလိုင်းများ မာစတာ စဝစ်ချ် (Enable / Disable)</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      အသုံးပြုမည့် လုပ်ငန်းလိုင်းများကို ဖွင့်/ပိတ် ပြုလုပ်နိုင်ပါသည် (အနည်းဆုံး ၁ ခု ဖွင့်ထားရမည်)
                    </p>
                    <div className="space-y-2">
                      <label className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        localModes['3d'] ? 'bg-indigo-50/70 border-indigo-400 font-black text-indigo-950' : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}>
                        <span className="text-xs">အိုးစည်လေး</span>
                        <input
                          type="checkbox"
                          checked={localModes['3d']}
                          onChange={(e) => handleToggleEnabledMode('3d', e.target.checked)}
                          className="w-4 h-4 text-indigo-600 rounded"
                        />
                      </label>
                      <label className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        localModes['2d'] ? 'bg-teal-50/70 border-teal-400 font-black text-teal-950' : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}>
                        <span className="text-xs">ဇီးကွက်</span>
                        <input
                          type="checkbox"
                          checked={localModes['2d']}
                          onChange={(e) => handleToggleEnabledMode('2d', e.target.checked)}
                          className="w-4 h-4 text-teal-600 rounded"
                        />
                      </label>
                      <label className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                        localModes['football'] ? 'bg-emerald-50/70 border-emerald-400 font-black text-emerald-950' : 'bg-slate-50 border-slate-200 text-slate-400'
                      }`}>
                        <span className="text-xs">ပစ်တိုင်းထောင် (Football)</span>
                        <input
                          type="checkbox"
                          checked={localModes['football']}
                          onChange={(e) => handleToggleEnabledMode('football', e.target.checked)}
                          className="w-4 h-4 text-emerald-600 rounded"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3.5">
                    <div className="flex items-center gap-2 text-slate-900 font-black text-xs">
                      <Printer className="w-4 h-4 text-slate-700" />
                      <span>ပုံနှိပ်စက်၊ ဘာသာစကားနှင့် အသံဆက်တင်များ</span>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1.5 flex items-center gap-1">
                        <Globe className="w-3.5 h-3.5" />
                        <span>ဘာသာစကား (Language):</span>
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setLanguage('my')}
                          className={`py-2 rounded-xl text-xs font-black cursor-pointer transition-all ${
                            language === 'my' ? 'bg-slate-900 text-white' : 'bg-slate-50 border border-slate-200 text-slate-700'
                          }`}
                        >
                          မြန်မာ (Myanmar)
                        </button>
                        <button
                          type="button"
                          onClick={() => setLanguage('en')}
                          className={`py-2 rounded-xl text-xs font-black cursor-pointer transition-all ${
                            language === 'en' ? 'bg-slate-900 text-white' : 'bg-slate-50 border border-slate-200 text-slate-700'
                          }`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
                        ဘောင်ချာ စက္ကူဆိုဒ် (Print Paper Size):
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['58mm', '80mm', 'A4'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setPrintPaperSize(sz)}
                            className={`py-2 rounded-xl text-xs font-mono font-black cursor-pointer transition-all ${
                              printPaperSize === sz ? 'bg-indigo-600 text-white' : 'bg-slate-50 border border-slate-200 text-slate-700'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between cursor-pointer">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                        <Volume2 className="w-4 h-4 text-indigo-600" />
                        <span>အသံအချက်ပေးစနစ် (Sound Effects)</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={soundEffects}
                        onChange={(e) => setSoundEffects(e.target.checked)}
                        className="w-4 h-4 text-indigo-600 rounded"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB (၂): 🎰 ထီလုပ်ဆောင်ချက်နှင့် နှုန်းထားများ (Lottery Rules: 3D & 2D Hub) */}
            {/* ============================================================== */}
            {activeTab === 'lottery' && (
              <div className="space-y-5">
                {/* Top Mode Switcher: [ အိုးစည်လေး (3D) ] | [ ဇီးကွက် (2D) ] */}
                <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-2xs flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl flex-1 sm:flex-none">
                    <button
                      type="button"
                      onClick={() => setLotterySubMode('3d')}
                      className={`flex-1 sm:flex-none px-5 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        is3DMode
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-indigo-300" />
                      <span>အိုးစည်လေး</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLotterySubMode('2d')}
                      className={`flex-1 sm:flex-none px-5 py-2 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        !is3DMode
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                      }`}
                    >
                      <span className="w-2 h-2 rounded-full bg-teal-300" />
                      <span>ဇီးကွက်</span>
                    </button>
                  </div>

                  <div className="text-[11px] font-bold text-slate-500 px-2">
                    {is3DMode ? 'အိုးစည်လေး (၀၀၀ - ၉၉၉) စည်းမျဉ်းများ' : 'ဇီးကွက် (၀၀ - ၉၉) စည်းမျဉ်းများ'}
                  </div>
                </div>

                {/* CARD A: ပေါက်ကြေးနှင့် မူလကော်မရှင် (Multipliers & Default Rates) */}
                <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        is3DMode ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'
                      }`}>
                        <Gauge className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          Card A — ပေါက်ကြေးနှင့် မူလဘရိတ် (Multipliers & Global Limits)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {is3DMode
                            ? 'အိုးစည်လေး ဒဲ့/တွတ် ပေါက်ဆ နှင့် မူလသတ်မှတ်ဘရိတ်'
                            : 'ဇီးကွက် ပေါက်ဆ နှင့် မူလသတ်မှတ်ဘရိတ်'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Multipliers */}
                  <div className={`grid gap-3 p-3.5 rounded-2xl border ${
                    is3DMode
                      ? 'grid-cols-1 sm:grid-cols-2 bg-indigo-50/60 border-indigo-100'
                      : 'grid-cols-1 bg-teal-50/60 border-teal-100'
                  }`}>
                    {is3DMode ? (
                      <>
                        <div>
                          <label className="block text-xs font-bold text-indigo-950 mb-1">
                            တိုက်ရိုက် (ဒဲ့) ပေါက်ကြေး (Multiplier):
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={mult3D}
                            onChange={(e) => setMult3D(e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full bg-white border border-indigo-200 rounded-xl p-2.5 text-sm font-mono font-black text-indigo-900 text-center outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-indigo-950 mb-1">
                            ပတ်လည် / တွတ် (Todd/Rumble) ပေါက်ကြေး:
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={todd3D}
                            onChange={(e) => setTodd3D(e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            className="w-full bg-white border border-indigo-200 rounded-xl p-2.5 text-sm font-mono font-black text-indigo-900 text-center outline-none focus:border-indigo-500"
                          />
                        </div>
                      </>
                    ) : (
                      <div>
                        <label className="block text-xs font-bold text-teal-950 mb-1">
                          ဇီးကွက် တိုက်ရိုက် ပေါက်ကြေး (Multiplier):
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          value={mult2D}
                          onChange={(e) => setMult2D(e.target.value)}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full bg-white border border-teal-200 rounded-xl p-2.5 text-sm font-mono font-black text-teal-900 text-center outline-none focus:border-teal-500"
                        />
                      </div>
                    )}
                  </div>

                  {/* Single-source Commission Hub Link Notice */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 text-slate-700 min-w-0">
                      <Users className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>
                        ကော်မရှင်နှုန်းထားများ (မူလနှုန်းနှင့် ဖောက်သည်/ဒိုင်အလိုက် နှုန်းထားများ) ကို <strong>၄။ ဖောက်သည် ကော်မရှင် Hub</strong> တွင် စုစည်းသတ်မှတ်ထားပါသည်။
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('commissions')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shrink-0 cursor-pointer transition-colors"
                    >
                      ကော်မရှင် Hub သို့ →
                    </button>
                  </div>

                  {/* Global Stock Limit & Low Stock Alert % */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        မူလသတ်မှတ်ဘရိတ် (Global Stock Limit):
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={is3DMode ? globalLimit3D : globalLimit2D}
                        onChange={(e) => (is3DMode ? setGlobalLimit3D(e.target.value) : setGlobalLimit2D(e.target.value))}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono font-black text-slate-900 text-center outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        သတိပေးအဆင့် (Low Stock Alert %):
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={is3DMode ? alertPct3D : alertPct2D}
                        onChange={(e) => (is3DMode ? setAlertPct3D(e.target.value) : setAlertPct2D(e.target.value))}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono font-black text-slate-900 text-center outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                </section>

                {/* CARD B: ကန့်သတ်ချက်နှင့် ပိတ်ဂဏန်းများ (Limits & Blocked Management) */}
                <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                        <Ban className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          Card B — ကန့်သတ်ချက်နှင့် ပိတ်ဂဏန်းများ (Limits & Blocked Management)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          တစ်ကွက်ချင်း သို့မဟုတ် အစုလိုက် Limit သတ်မှတ်ခြင်း၊ ပိတ်ဂဏန်း (ဒိုင်ကာ) ထည့်သွင်းခြင်းနှင့် ရှာဖွေခြင်း
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {/* Left: Per-Number Limits */}
                    <div className="space-y-3 bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-slate-900">
                          သီးသန့် Limit သတ်မှတ်ခြင်း ({Object.keys(is3DMode ? lottery3D.limits : lottery2D.limits).length})
                        </span>
                      </div>

                      <form onSubmit={is3DMode ? handleAdd3DLimit : handleAdd2DLimit} className="flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[120px]">
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">
                            {is3DMode ? 'ဂဏန်း (ဥပမာ 123, 456):' : 'ဂဏန်း (00-99 ဥပမာ 05, 50):'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={is3DMode ? numLimit3DInput : numLimit2DInput}
                            onChange={(e) => (is3DMode ? setNumLimit3DInput(e.target.value) : setNumLimit2DInput(e.target.value))}
                            placeholder={is3DMode ? '123, 456' : '05, 50'}
                            className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:border-indigo-500"
                          />
                        </div>
                        <div className="w-28">
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">Limit ငွေ:</label>
                          <input
                            type="number"
                            inputMode="numeric"
                            value={is3DMode ? amtLimit3DInput : amtLimit2DInput}
                            onChange={(e) => (is3DMode ? setAmtLimit3DInput(e.target.value) : setAmtLimit2DInput(e.target.value))}
                            className="w-full bg-white border border-slate-300 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-center outline-none focus:border-indigo-500"
                          />
                        </div>
                        {is3DMode && (
                          <label className="flex items-center gap-1 text-[11px] font-bold text-indigo-900 cursor-pointer pb-1.5">
                            <input
                              type="checkbox"
                              checked={isRumbleLimit3D}
                              onChange={(e) => setIsRumbleLimit3D(e.target.checked)}
                              className="rounded"
                            />
                            <span>ပတ်လည် (R)</span>
                          </label>
                        )}
                        <button
                          type="submit"
                          className={`px-3 py-1.5 text-white font-bold rounded-xl text-xs cursor-pointer ${
                            is3DMode ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-teal-600 hover:bg-teal-700'
                          }`}
                        >
                          Limit ထည့်မည်
                        </button>
                      </form>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                        <input
                          type="text"
                          value={is3DMode ? searchLimit3D : searchLimit2D}
                          onChange={(e) => (is3DMode ? setSearchLimit3D(e.target.value) : setSearchLimit2D(e.target.value))}
                          placeholder="ဂဏန်းအလိုက် ရှာဖွေရန်..."
                          className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs outline-none focus:border-indigo-400"
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                        {(is3DMode ? filteredLimits3D : filteredLimits2D).length === 0 ? (
                          <div className="p-4 text-center text-slate-400 text-xs">သီးသန့် Limit မရှိသေးပါ</div>
                        ) : (
                          (is3DMode ? filteredLimits3D : filteredLimits2D).map(([num, lmt]) => (
                            <div key={num} className="px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50">
                              <span className={`font-mono font-black ${is3DMode ? 'text-indigo-950' : 'text-teal-950'}`}>{num}</span>
                              <div className="flex items-center gap-2.5">
                                <span className="font-mono font-bold text-slate-700">{formatAmount(Number(lmt), currency)}</span>
                                <button
                                  type="button"
                                  onClick={() => (is3DMode ? lottery3D.removeNumberLimit(num) : lottery2D.removeNumberLimit(num))}
                                  className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer rounded-lg hover:bg-rose-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Right: Blocked Numbers */}
                    <div className="space-y-3 bg-rose-50/40 p-3.5 rounded-2xl border border-rose-200/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-rose-950">
                          ပိတ်ဂဏန်း / ဒိုင်ကာဂဏန်းများ ({(is3DMode ? filteredBlocked3D : filteredBlocked2D).length})
                        </span>
                      </div>

                      <form onSubmit={is3DMode ? handleAdd3DBlocked : handleAdd2DBlocked} className="flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[140px]">
                          <label className="block text-[10px] font-bold text-rose-950 mb-1">
                            {is3DMode ? 'ပိတ်မည့် ဂဏန်း (123, 456):' : 'ပိတ်မည့် ဂဏန်း (05, 50):'}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={is3DMode ? blocked3DInput : blocked2DInput}
                            onChange={(e) => (is3DMode ? setBlocked3DInput(e.target.value) : setBlocked2DInput(e.target.value))}
                            placeholder={is3DMode ? '123, 456' : '05, 50'}
                            className="w-full bg-white border border-rose-200 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold outline-none focus:border-rose-500"
                          />
                        </div>
                        {is3DMode && (
                          <label className="flex items-center gap-1 text-[11px] font-bold text-rose-900 cursor-pointer pb-1.5">
                            <input
                              type="checkbox"
                              checked={isRumbleBlocked3D}
                              onChange={(e) => setIsRumbleBlocked3D(e.target.checked)}
                              className="rounded"
                            />
                            <span>ပတ်လည် (R)</span>
                          </label>
                        )}
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                        >
                          ပိတ်မည်
                        </button>
                      </form>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
                        <input
                          type="text"
                          value={is3DMode ? searchBlocked3D : searchBlocked2D}
                          onChange={(e) => (is3DMode ? setSearchBlocked3D(e.target.value) : setSearchBlocked2D(e.target.value))}
                          placeholder="ပိတ်ဂဏန်း ရှာဖွေရန်..."
                          className="w-full bg-white border border-rose-200 rounded-xl pl-8 pr-3 py-1.5 text-xs outline-none focus:border-rose-400"
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto bg-white border border-rose-200/80 rounded-xl p-3 flex flex-wrap gap-1.5">
                        {(is3DMode ? filteredBlocked3D : filteredBlocked2D).length === 0 ? (
                          <div className="w-full text-center text-slate-400 text-xs py-3">ပိတ်ဂဏန်း မရှိသေးပါ</div>
                        ) : (
                          (is3DMode ? filteredBlocked3D : filteredBlocked2D).map((num) => (
                            <span
                              key={num}
                              className="bg-rose-100 text-rose-900 border border-rose-200 px-2.5 py-1 rounded-lg font-mono font-black text-xs flex items-center gap-1.5"
                            >
                              <span>{num}</span>
                              <button
                                type="button"
                                onClick={() => (is3DMode ? lottery3D.toggleBlockNumber(num) : lottery2D.toggleBlockNumber(num))}
                                className="text-rose-600 hover:text-rose-950 cursor-pointer font-bold"
                                title="ပြန်ဖွင့်မည်"
                              >
                                ×
                              </button>
                            </span>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </section>

                {/* CARD C: အမြန်ရိုက်ခလုတ်များ စီမံခန့်ခွဲမှု (Quick Action Buttons Builder) */}
                <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        is3DMode ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'
                      }`}>
                        <Sliders className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          Card C — အမြန်ရိုက်ခလုတ်များ စီမံခန့်ခွဲမှု (Quick Action Buttons Builder)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          မျက်နှာပြင်တွင် ပေါ်မည့် ခလုတ်များ (ဒဲ့, ပတ်လည်, ခွေ, အပူး စသည်) ကို ဖွင့်/ပိတ် နှင့် ဂဏန်းယူပုံ ပြင်ဆင်နိုင်ပါသည်
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (is3DMode) {
                            setIsAddingNew3DBtn(true);
                            setEditing3DBtnId(null);
                          } else {
                            setIsAddingNew2DBtn(true);
                            setEditing2DBtnId(null);
                          }
                        }}
                        className={`px-3 py-1.5 text-white rounded-xl text-xs font-black shadow-xs cursor-pointer flex items-center gap-1 transition-all active:scale-95 ${
                          is3DMode ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-teal-600 hover:bg-teal-700'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ခလုတ်အသစ် ထည့်မည်</span>
                      </button>
                      <button
                        type="button"
                        onClick={is3DMode ? handleReset3DButtons : handleReset2DButtons}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1"
                        title="မူလအတိုင်း ပြန်ထားမည်"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>မူလအတိုင်း</span>
                      </button>
                    </div>
                  </div>

                  {btnToast && (
                    <div className="p-2.5 bg-emerald-100 border border-emerald-300 text-emerald-900 rounded-xl text-xs font-bold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{btnToast}</span>
                    </div>
                  )}

                  {/* Add New 3D Button Drawer */}
                  {is3DMode && isAddingNew3DBtn && (
                    <div className="bg-indigo-50/50 p-4 rounded-2xl border-2 border-indigo-400 space-y-3">
                      <div className="flex items-center justify-between border-b border-indigo-200 pb-2">
                        <span className="font-black text-xs text-indigo-950">စိတ်ကြိုက် အိုးစည်လေး အမြန်ခလုတ် အသစ်ထည့်သွင်းခြင်း</span>
                        <button type="button" onClick={() => setIsAddingNew3DBtn(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">ခလုတ်စာသား (Button Label):</label>
                          <input
                            type="text"
                            value={new3DBtnForm.label}
                            onChange={(e) => setNew3DBtnForm((p) => ({ ...p, label: e.target.value }))}
                            placeholder="ဥပမာ - အပူးခွေ"
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 font-bold text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">ခလုတ်အမည်:</label>
                          <input
                            type="text"
                            value={new3DBtnForm.nameMyanmar}
                            onChange={(e) => setNew3DBtnForm((p) => ({ ...p, nameMyanmar: e.target.value }))}
                            placeholder="ဥပမာ - အပူးခွေအတွဲများ"
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 font-bold text-slate-900"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">Action Type:</label>
                          <select
                            value={new3DBtnForm.actionType}
                            onChange={(e) => setNew3DBtnForm((p) => ({ ...p, actionType: e.target.value as any }))}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 font-bold text-slate-900"
                          >
                            <option value="preset_list">သတ်မှတ်ဂဏန်းအတွဲများ (Preset Numbers List)</option>
                            <option value="straight">ဒဲ့တိုက်ရိုက် (Straight)</option>
                            <option value="rumble">ပတ်လည် (Rumble)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">နမူနာ (Syntax Example):</label>
                          <input
                            type="text"
                            value={new3DBtnForm.syntaxExample}
                            onChange={(e) => setNew3DBtnForm((p) => ({ ...p, syntaxExample: e.target.value }))}
                            placeholder="000, 111, 222..."
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-slate-900"
                          />
                        </div>
                      </div>
                      {new3DBtnForm.actionType === 'preset_list' && (
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">ပါဝင်မည့် ၃ လုံးဂဏန်းများ:</label>
                          <textarea
                            rows={2}
                            value={new3DBtnForm.customNumbersStr}
                            onChange={(e) => setNew3DBtnForm((p) => ({ ...p, customNumbersStr: e.target.value }))}
                            placeholder="000, 111, 222..."
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono text-slate-900"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">ရှင်းလင်းချက်:</label>
                        <input
                          type="text"
                          value={new3DBtnForm.desc}
                          onChange={(e) => setNew3DBtnForm((p) => ({ ...p, desc: e.target.value }))}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-900"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setIsAddingNew3DBtn(false)} className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold cursor-pointer">မလုပ်တော့ပါ</button>
                        <button type="button" onClick={handleAddNew3DBtn} className="px-4 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-black cursor-pointer">အတည်ပြုမည်</button>
                      </div>
                    </div>
                  )}

                  {/* Add New 2D Button Drawer */}
                  {!is3DMode && isAddingNew2DBtn && (
                    <div className="bg-teal-50/50 p-4 rounded-2xl border-2 border-teal-400 space-y-3">
                      <div className="flex items-center justify-between border-b border-teal-200 pb-2">
                        <span className="font-black text-xs text-teal-950">စိတ်ကြိုက် ဇီးကွက် ခလုတ်အသစ် ထည့်သွင်းခြင်း</span>
                        <button type="button" onClick={() => setIsAddingNew2DBtn(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">ခလုတ်စာသား:</label>
                          <input
                            type="text"
                            value={new2DBtnForm.label}
                            onChange={(e) => setNew2DBtnForm((p) => ({ ...p, label: e.target.value }))}
                            placeholder="ဥပမာ: စုံစုံ"
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1">ခလုတ်အမည်:</label>
                          <input
                            type="text"
                            value={new2DBtnForm.nameMyanmar}
                            onChange={(e) => setNew2DBtnForm((p) => ({ ...p, nameMyanmar: e.target.value }))}
                            placeholder="ဥပမာ: စုံစုံ (၂၅ ကွက်)"
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 font-bold"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">ရှင်းလင်းချက်:</label>
                        <input
                          type="text"
                          value={new2DBtnForm.desc}
                          onChange={(e) => setNew2DBtnForm((p) => ({ ...p, desc: e.target.value }))}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">ထည့်သွင်းမည့် ၂ လုံးဂဏန်းများ:</label>
                        <textarea
                          rows={2}
                          value={new2DBtnForm.customNumbersStr}
                          onChange={(e) => setNew2DBtnForm((p) => ({ ...p, customNumbersStr: e.target.value }))}
                          placeholder="00, 02, 04, 06..."
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setIsAddingNew2DBtn(false)} className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold cursor-pointer">မလုပ်တော့ပါ</button>
                        <button type="button" onClick={handleAddNew2DBtn} className="px-4 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-black cursor-pointer">အတည်ပြုမည်</button>
                      </div>
                    </div>
                  )}

                  {/* Buttons Visual Builder Grid (3D or 2D) */}
                  {is3DMode ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {customButtons3D.map((btn) => {
                        const isEditingThis = editing3DBtnId === btn.id;
                        return (
                          <div
                            key={btn.id}
                            className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between ${
                              btn.isEnabled
                                ? 'bg-white border-indigo-200 shadow-2xs hover:border-indigo-300'
                                : 'bg-slate-50 border-slate-200 opacity-65'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className={btn.previewClass || 'px-2.5 py-1 bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-lg text-xs font-black'}>
                                    <span>{btn.label}</span>
                                  </div>
                                  <div className="min-w-0">
                                    <span className="font-black text-xs text-slate-900 block truncate">{btn.nameMyanmar}</span>
                                    {btn.nameEnglish && (
                                      <span className="text-[10px] text-slate-400 font-mono block truncate">({btn.nameEnglish})</span>
                                    )}
                                  </div>
                                </div>
                                <label className="flex items-center gap-1 cursor-pointer shrink-0">
                                  <input
                                    type="checkbox"
                                    checked={btn.isEnabled}
                                    onChange={(e) => {
                                      const updated = customButtons3D.map((b) =>
                                        b.id === btn.id ? { ...b, isEnabled: e.target.checked } : b
                                      );
                                      setCustomButtons3D(updated);
                                      const synced = sync3DActionConfigFromCustom(updated);
                                      lottery3D.updateSettings({ custom3DButtons: updated, quickActionButtons: synced });
                                    }}
                                    className="w-4 h-4 text-indigo-600 rounded cursor-pointer"
                                  />
                                  <span className="text-[10px] font-bold text-slate-600">{btn.isEnabled ? 'ဖွင့်' : 'ပိတ်'}</span>
                                </label>
                              </div>

                              <div className="py-2.5 space-y-1.5 text-xs">
                                <div className="text-slate-700 text-[11px] leading-relaxed">{btn.desc}</div>
                                {btn.syntaxExample && (
                                  <div className="text-indigo-900 bg-indigo-50/60 p-1.5 rounded-lg border border-indigo-100 text-[10px] font-mono">
                                    {btn.syntaxExample}
                                  </div>
                                )}
                              </div>
                            </div>

                            {isEditingThis ? (
                              <div className="mt-2 pt-2 border-t border-slate-200 space-y-2 bg-slate-50 p-2.5 rounded-xl">
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    value={editBtnForm.label}
                                    onChange={(e) => setEditBtnForm((p) => ({ ...p, label: e.target.value }))}
                                    className="bg-white border border-slate-300 rounded p-1 font-bold text-xs"
                                    placeholder="ခလုတ်စာသား"
                                  />
                                  <input
                                    type="text"
                                    value={editBtnForm.nameMyanmar}
                                    onChange={(e) => setEditBtnForm((p) => ({ ...p, nameMyanmar: e.target.value }))}
                                    className="bg-white border border-slate-300 rounded p-1 font-bold text-xs"
                                    placeholder="ခလုတ်အမည်"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={editBtnForm.desc}
                                  onChange={(e) => setEditBtnForm((p) => ({ ...p, desc: e.target.value }))}
                                  className="w-full bg-white border border-slate-300 rounded p-1 text-xs"
                                  placeholder="ရှင်းလင်းချက်"
                                />
                                {editBtnForm.actionType === 'preset_list' && (
                                  <textarea
                                    rows={2}
                                    value={editBtnForm.customNumbersStr}
                                    onChange={(e) => setEditBtnForm((p) => ({ ...p, customNumbersStr: e.target.value }))}
                                    className="w-full bg-white border border-slate-300 rounded p-1 text-xs font-mono"
                                  />
                                )}
                                <div className="flex justify-end gap-1.5">
                                  <button type="button" onClick={() => setEditing3DBtnId(null)} className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold cursor-pointer">ပိတ်</button>
                                  <button type="button" onClick={() => handleSaveEdit3DBtn(btn.id)} className="px-2.5 py-1 bg-indigo-600 text-white rounded-lg text-[11px] font-black cursor-pointer">သိမ်းမည်</button>
                                </div>
                              </div>
                            ) : (
                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                                <span className="text-[10px] text-slate-400 font-mono">
                                  {btn.actionType === 'straight' ? 'ဒဲ့တိုက်ရိုက်' : btn.actionType === 'rumble' ? 'ပတ်လည်' : `${btn.customNumbers?.length || 0} ကွက်`}
                                </span>
                                <div className="flex items-center gap-1">
                                  {btn.id.startsWith('btn-custom-') && (
                                    <button type="button" onClick={() => handleDelete3DBtn(btn.id)} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit3DBtn(btn)}
                                    className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>ပြင်မည်</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {customButtons2D.map((btn) => {
                        const isEditingThis = editing2DBtnId === btn.id;
                        return (
                          <div
                            key={btn.id}
                            className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between ${
                              btn.isEnabled
                                ? 'bg-white border-teal-200 shadow-2xs hover:border-teal-300'
                                : 'bg-slate-50 border-slate-200 opacity-65'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className={btn.previewClass || 'px-2.5 py-1 bg-teal-50 border border-teal-200 text-teal-900 rounded-lg text-xs font-black'}>
                                    <span>{btn.label}</span>
                                  </div>
                                  <div className="min-w-0">
                                    <span className="font-black text-xs text-slate-900 block truncate">{btn.nameMyanmar}</span>
                                    {btn.nameEnglish && (
                                      <span className="text-[10px] text-slate-400 font-mono block truncate">({btn.nameEnglish})</span>
                                    )}
                                  </div>
                                </div>
                                <label className="flex items-center gap-1 cursor-pointer shrink-0">
                                  <input
                                    type="checkbox"
                                    checked={btn.isEnabled}
                                    onChange={(e) => {
                                      const updated = customButtons2D.map((b) =>
                                        b.id === btn.id ? { ...b, isEnabled: e.target.checked } : b
                                      );
                                      setCustomButtons2D(updated);
                                      const synced = sync2DActionConfigFromCustom(updated);
                                      lottery2D.updateSettings({ custom2DButtons: updated, quickActionButtons: synced });
                                    }}
                                    className="w-4 h-4 text-teal-600 rounded cursor-pointer"
                                  />
                                  <span className="text-[10px] font-bold text-slate-600">{btn.isEnabled ? 'ဖွင့်' : 'ပိတ်'}</span>
                                </label>
                              </div>

                              <div className="py-2.5 space-y-1.5 text-xs">
                                <div className="text-slate-700 text-[11px] leading-relaxed">{btn.desc}</div>
                                {btn.syntaxExample && (
                                  <div className="text-teal-900 bg-teal-50/60 p-1.5 rounded-lg border border-teal-100 text-[10px] font-mono">
                                    {btn.syntaxExample}
                                  </div>
                                )}
                              </div>
                            </div>

                            {isEditingThis ? (
                              <div className="mt-2 pt-2 border-t border-slate-200 space-y-2 bg-slate-50 p-2.5 rounded-xl">
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    value={editBtn2DForm.label}
                                    onChange={(e) => setEditBtn2DForm((p) => ({ ...p, label: e.target.value }))}
                                    className="bg-white border border-slate-300 rounded p-1 font-bold text-xs"
                                    placeholder="ခလုတ်စာသား"
                                  />
                                  <input
                                    type="text"
                                    value={editBtn2DForm.nameMyanmar}
                                    onChange={(e) => setEditBtn2DForm((p) => ({ ...p, nameMyanmar: e.target.value }))}
                                    className="bg-white border border-slate-300 rounded p-1 font-bold text-xs"
                                    placeholder="ခလုတ်အမည်"
                                  />
                                </div>
                                <input
                                  type="text"
                                  value={editBtn2DForm.desc}
                                  onChange={(e) => setEditBtn2DForm((p) => ({ ...p, desc: e.target.value }))}
                                  className="w-full bg-white border border-slate-300 rounded p-1 text-xs"
                                  placeholder="ရှင်းလင်းချက်"
                                />
                                {editBtn2DForm.actionType === 'preset_list' && (
                                  <textarea
                                    rows={2}
                                    value={editBtn2DForm.customNumbersStr}
                                    onChange={(e) => setEditBtn2DForm((p) => ({ ...p, customNumbersStr: e.target.value }))}
                                    className="w-full bg-white border border-slate-300 rounded p-1 text-xs font-mono"
                                  />
                                )}
                                <div className="flex justify-end gap-1.5">
                                  <button type="button" onClick={() => setEditing2DBtnId(null)} className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold cursor-pointer">ပိတ်</button>
                                  <button type="button" onClick={() => handleSaveEdit2DBtn(btn.id)} className="px-2.5 py-1 bg-teal-600 text-white rounded-lg text-[11px] font-black cursor-pointer">သိမ်းမည်</button>
                                </div>
                              </div>
                            ) : (
                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                                <span className="text-[10px] text-slate-400 font-mono">
                                  {btn.actionType === 'preset_list' ? `${btn.customNumbers?.length || 0} ကွက်` : btn.actionType}
                                </span>
                                <div className="flex items-center gap-1">
                                  {btn.id.startsWith('btn-custom-') && (
                                    <button type="button" onClick={() => handleDelete2DBtn(btn.id)} className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleStartEdit2DBtn(btn)}
                                    className="px-2 py-1 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-700 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>ပြင်မည်</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB (၃): ⚽ ဘောလုံး (Football Settings) */}
            {/* ============================================================== */}
            {activeTab === 'football' && (
              <div className="space-y-5">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <Trophy className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-slate-900">
                          ပစ်တိုင်းထောင် (Football) လုပ်ငန်းဆက်တင်များ
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          ဘောလုံးပွဲစဉ် မောင်းကန့်သတ်ချက်၊ အမြင့်ဆုံးလျော်ကြေးနှင့် မူလကော်မရှင်နှုန်းထားများ
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsManageLeaguesOpen(true)}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition-all active:scale-95"
                    >
                      <Trophy className="w-3.5 h-3.5" />
                      <span>လိဂ်နှင့် အသင်းများ စီမံမည်</span>
                    </button>
                  </div>

                  {/* Payout & Maung Limits */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-emerald-50/60 p-4 rounded-2xl border border-emerald-100">
                    <div className="sm:col-span-1">
                      <label className="block text-xs font-bold text-emerald-950 mb-1">
                        တစ်စောင် အမြင့်ဆုံး လျော်ကြေး ({currency}):
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={maxPayoutFB}
                        onChange={(e) => setMaxPayoutFB(e.target.value)}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full bg-white border border-emerald-200 rounded-xl p-2 text-xs font-mono font-black text-emerald-900 text-center outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-emerald-950 mb-1">
                        မောင်း အနည်းဆုံး အသင်း (Min Maung):
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={minMaungFB}
                        onChange={(e) => setMinMaungFB(e.target.value)}
                        className="w-full bg-white border border-emerald-200 rounded-xl p-2 text-xs font-mono font-black text-emerald-900 text-center outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-emerald-950 mb-1">
                        မောင်း အများဆုံး အသင်း (Max Maung):
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={maxMaungFB}
                        onChange={(e) => setMaxMaungFB(e.target.value)}
                        className="w-full bg-white border border-emerald-200 rounded-xl p-2 text-xs font-mono font-black text-emerald-900 text-center outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Commissions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-amber-50/50 p-3.5 rounded-2xl border border-amber-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-amber-950">မူလ အောက်လက်ကော်မရှင် (%):</label>
                        <span className="text-[10px] bg-amber-100 text-amber-900 px-2 py-0.5 rounded font-bold">ကိုယ်ကပေးရမှာ</span>
                      </div>
                      <p className="text-[11px] text-slate-500">ဖောက်သည်များ / အောက်လက်များအား နုတ်ပေးရမည့် ကော်မရှင် %</p>
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          value={discFB}
                          onChange={(e) => setDiscFB(e.target.value)}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 bg-white border border-amber-300 rounded-xl p-2 text-sm font-black text-amber-950 text-center font-mono outline-none"
                        />
                        <span className="text-xs font-black text-amber-900">%</span>
                      </div>
                    </div>

                    <div className="bg-purple-50/50 p-3.5 rounded-2xl border border-purple-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-black text-purple-950">မူလ အထက်ဒိုင်ကော်မရှင် (%):</label>
                        <span className="text-[10px] bg-purple-100 text-purple-900 px-2 py-0.5 rounded font-bold">ကိုယ်ရမှာ</span>
                      </div>
                      <p className="text-[11px] text-slate-500">ဒိုင်ကြီးထံ အထက်လွှဲတင်သည့်အခါ ဒိုင်ကြီးဆီမှ ကိုယ်ရမည့် %</p>
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="number"
                          inputMode="decimal"
                          value={commFB}
                          onChange={(e) => setCommFB(e.target.value)}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 bg-white border border-purple-300 rounded-xl p-2 text-sm font-black text-purple-950 text-center font-mono outline-none"
                        />
                        <span className="text-xs font-black text-purple-900">%</span>
                      </div>
                    </div>
                  </div>

                  {/* Football Slip Footer */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-slate-700">
                        ဘောလုံးစလစ် အောက်ခြေ မှတ်ချက် (Slip Footer Message):
                      </label>
                      {voucherFooterMessage.trim() && (
                        <button
                          type="button"
                          onClick={() => setFooterFB(voucherFooterMessage)}
                          className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                        >
                          General Footer စာသား ကူးယူမည်
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={footerFB}
                      onChange={(e) => setFooterFB(e.target.value)}
                      placeholder="ဘောလုံးပွဲစဉ် ပြီးဆုံးပြီး တရားဝင်ရလဒ်ထွက်ချိန်တွင် ငွေထုတ်ယူနိုင်ပါသည်။"
                      className="w-full bg-slate-50 focus:bg-white border border-slate-300 focus:border-emerald-500 rounded-xl p-2.5 text-xs text-slate-900 outline-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB (၄): 👥 ဖောက်သည် ကော်မရှင် စီမံခန့်ခွဲမှု (Customer Commissions Hub) */}
            {/* ============================================================== */}
            {activeTab === 'commissions' && (
              <CustomerCommissionManager
                fullScreenHub={true}
                initialBusinessMode={lotterySubMode === '2d' ? '2d' : initialLotteryMode === '2d' ? '2d' : '3d'}
                defaultDownlineRates={{
                  '3d': typeof lottery3D.settings.defaultCustomerDiscount === 'number'
                    ? lottery3D.settings.defaultCustomerDiscount
                    : 0,
                  '2d': typeof lottery2D.settings.defaultCustomerDiscount === 'number'
                    ? lottery2D.settings.defaultCustomerDiscount
                    : 0,
                  'football': parseFloat(discFB) || 0
                }}
                defaultUplineRates={{
                  '3d': typeof lottery3D.settings.defaultCommissionRate === 'number'
                    ? lottery3D.settings.defaultCommissionRate
                    : 0,
                  '2d': typeof lottery2D.settings.defaultCommissionRate === 'number'
                    ? lottery2D.settings.defaultCommissionRate
                    : 0,
                  'football': parseFloat(commFB) || 0
                }}
                onUpdateDefaultRate={(mode, rateType, nextRate) => {
                  const clamped = Math.max(0, Math.min(100, nextRate));
                  const patch =
                    rateType === 'downline'
                      ? { defaultCustomerDiscount: clamped }
                      : { defaultCommissionRate: clamped };
                  if (mode === '3d') {
                    lottery3D.updateSettings(patch);
                  } else if (mode === '2d') {
                    lottery2D.updateSettings(patch);
                  } else {
                    football.updateSettings(patch);
                    if (rateType === 'downline') setDiscFB(String(clamped));
                    else setCommFB(String(clamped));
                  }
                  dispatchCommissionUpdated();
                }}
              />
            )}

            {/* ============================================================== */}
            {/* TAB (၅): 🔒 လုံခြုံရေးနှင့် အချက်အလက်များ (Security & Backup Hub) */}
            {/* ============================================================== */}
            {activeTab === 'security' && (
              <div className="space-y-5">
                {/* 1. Change Owner PIN */}
                <form onSubmit={handleChangePin} className="bg-slate-900 text-white p-4 sm:p-6 rounded-2xl border border-slate-800 space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-400/30 flex items-center justify-center shrink-0">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black">ပိုင်ရှင် လုံခြုံရေး PIN နံပါတ် ပြောင်းလဲခြင်း (ဂဏန်း ၆ လုံး)</h3>
                      <p className="text-[11px] text-slate-400">
                        ဆက်တင်နှင့် အချက်အလက်များကို ကာကွယ်ရန် ပိုင်ရှင်စိတ်ကြိုက် ဂဏန်း ၆ လုံး သတ်မှတ်နိုင်ပါသည်
                      </p>
                    </div>
                  </div>

                  {pinStatusMsg && (
                    <div className={`p-3 rounded-xl text-xs font-bold ${
                      pinStatusMsg.type === 'error'
                        ? 'bg-rose-900/80 text-rose-200 border border-rose-700'
                        : 'bg-emerald-900/80 text-emerald-200 border border-emerald-700'
                    }`}>
                      {pinStatusMsg.text}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1 font-bold">
                        {hasOwnerPassword() ? 'လက်ရှိ PIN (၆ လုံး):' : 'လက်ရှိ PIN (မရှိသေးပါ):'}
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={oldPin}
                        onChange={(e) => setOldPin(e.target.value)}
                        disabled={!hasOwnerPassword()}
                        placeholder={hasOwnerPassword() ? 'လက်ရှိ ၆ လုံး' : 'မရှိသေးပါ'}
                        className="w-full bg-slate-800 disabled:opacity-50 border border-slate-700 rounded-xl p-2.5 text-sm text-center font-mono font-bold text-white outline-none focus:border-indigo-500 tracking-widest"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1 font-bold">PIN အသစ် (၆ လုံး):</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="ဂဏန်း ၆ လုံး"
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-center font-mono font-bold text-white outline-none focus:border-indigo-500 tracking-widest"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1 font-bold">PIN အတည်ပြုပါ (၆ လုံး):</label>
                      <input
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={confirmNewPin}
                        onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="အတည်ပြု ၆ လုံး"
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-center font-mono font-bold text-white outline-none focus:border-indigo-500 tracking-widest"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        (hasOwnerPassword() && !oldPin) ||
                        newPin.trim().length !== 6 ||
                        confirmNewPin.trim().length !== 6
                      }
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-800 disabled:text-slate-600 text-white font-black text-xs rounded-xl transition-all cursor-pointer shadow-xs active:scale-95"
                    >
                      PIN အသစ် (၆ လုံး) သိမ်းမည်
                    </button>
                  </div>
                </form>

                {/* 2. Backup & Restore Hub */}
                {onOpenBackupModal && (
                  <div className="bg-white rounded-2xl border border-teal-200 p-4 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                        <Database className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          ဖိုင်သိမ်းဆည်းမှုနှင့် ပြန်လည်ရယူခြင်း (Backup & Restore Hub)
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          စနစ်တစ်ခုလုံး၏ ဒေတာများကို Encrypted Backup ဖိုင်ထုတ်ယူခြင်း၊ ပြန်လည်ထည့်သွင်းခြင်း (Restore) နှင့် အရေးပေါ် Restore Points များ ကြည့်ရှုခြင်း
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenBackupModal}
                      className="px-4 py-2.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer shadow-xs shrink-0 active:scale-95"
                    >
                      <Database className="w-4 h-4" />
                      <span>Backup / Restore ဖွင့်မည်</span>
                    </button>
                  </div>
                )}

                {/* 3. Excel Import & Export Center */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          Excel စာရင်း (.xlsx / .csv) သွင်းခြင်းနှင့် ထုတ်ယူခြင်း
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          ဘောင်ချာများ၊ ဂဏန်းအချုပ်ဇယားများနှင့် ကာလချုပ်ရှင်းတမ်းများကို Excel ဖိုင်အဖြစ် ထုတ်ယူ/ပြန်သွင်းနိုင်ပါသည်
                        </p>
                      </div>
                    </div>
                  </div>

                  {excelNotice && (
                    <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                      excelNotice.type === 'error'
                        ? 'bg-rose-50 text-rose-800 border border-rose-200'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    }`}>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{excelNotice.text}</span>
                    </div>
                  )}

                  <input
                    ref={excelFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelImport}
                    className="hidden"
                  />

                  <div className="bg-sky-50/70 p-3.5 rounded-2xl border border-sky-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                        <Upload className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Excel (.xlsx / .xls / .csv) မှ ဘောင်ချာများ စာရင်းထဲ ပြန်သွင်းရန်</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        အိုးစည်လေး, ဇီးကွက်, Football Excel ဘောင်ချာစာရင်းများကို မူလဒေတာမပျက် ပေါင်းစည်းထည့်သွင်းပေးပါမည်
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => excelFileInputRef.current?.click()}
                      disabled={isImportingExcel}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>{isImportingExcel ? 'သွင်းနေပါသည်...' : 'Excel ဖိုင် ရွေးချယ်သွင်းမည်'}</span>
                    </button>
                  </div>

                  {/* Period & Mode Filters */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-500 mr-1">ကာလ:</span>
                        {[
                          { id: 'all', label: 'အားလုံး' },
                          { id: 'today', label: 'ဒီနေ့' },
                          { id: 'three_days', label: '၃ ရက်' },
                          { id: 'five_days', label: '၅ ရက်' },
                          { id: 'week', label: '၁ ပတ်' },
                          { id: 'month', label: '၁ လ' },
                          { id: 'custom', label: 'စိတ်ကြိုက်' }
                        ].map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setExcelPeriod(p.id as StatementPeriodPreset)}
                            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                              excelPeriod === p.id
                                ? 'bg-slate-900 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1 flex-wrap">
                        {[
                          { id: 'all', label: 'လုပ်ငန်းအားလုံး' },
                          { id: '3d', label: 'အိုးစည်လေး' },
                          { id: '2d', label: 'ဇီးကွက်' },
                          { id: 'football', label: 'ဘောလုံး' }
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setExcelMode(m.id as any)}
                            className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                              excelMode === m.id
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {excelPeriod === 'custom' && (
                      <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                        <span className="text-[11px] text-slate-500 font-bold">မှ:</span>
                        <input
                          type="date"
                          value={excelCustomStart}
                          onChange={(e) => setExcelCustomStart(e.target.value)}
                          className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                        />
                        <span className="text-[11px] text-slate-500 font-bold">ထိ:</span>
                        <input
                          type="date"
                          value={excelCustomEnd}
                          onChange={(e) => setExcelCustomEnd(e.target.value)}
                          className="px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900"
                        />
                      </div>
                    )}
                  </div>

                  {/* Export Buttons Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={handleExport2DExcel}
                      className="p-3.5 bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">ဇီးကွက် ဘောင်ချာများ</span>
                        <span className="text-[11px] text-slate-500">{lottery2D.vouchers.filter((v) => !v.deletedAt && v.status !== 'cancelled').length} စောင်</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExport2DLedgerMatrix}
                      className="p-3.5 bg-white hover:bg-teal-50 border border-slate-200 hover:border-teal-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                        <Layers className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">ဇီးကွက် (00-99) အချုပ်</span>
                        <span className="text-[11px] text-slate-500">ဂဏန်း ၁၀၀ လုံး ဇယား</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExport3DExcel}
                      className="p-3.5 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">အိုးစည်လေး ဘောင်ချာများ</span>
                        <span className="text-[11px] text-slate-500">{lottery3D.vouchers.filter((v) => !v.deletedAt && v.status !== 'cancelled').length} စောင်</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExport3DLedgerMatrix}
                      className="p-3.5 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                        <Layers className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">အိုးစည်လေး (000-999) အချုပ်</span>
                        <span className="text-[11px] text-slate-500">ဂဏန်း ၁,၀၀၀ လုံး ဇယား</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportFootballExcel}
                      className="p-3.5 bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">ပစ်တိုင်းထောင် စလစ်များ</span>
                        <span className="text-[11px] text-slate-500">ဘော်ဒီ/မောင်း စာရင်း</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportStatementsExcel}
                      className="p-3.5 bg-white hover:bg-purple-50 border border-slate-200 hover:border-purple-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left"
                    >
                      <div className="w-10 h-10 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                        <TrendingUp className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">ကာလချုပ် စာရင်းရှင်းတမ်း</span>
                        <span className="text-[11px] text-slate-500">အမြတ်/အရှုံး ရှင်းတမ်း Excel</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportPeriodAllVouchersExcel}
                      className="p-3.5 bg-amber-50/50 hover:bg-amber-50 border border-amber-200 hover:border-amber-300 rounded-2xl flex items-center gap-3 transition-all cursor-pointer text-left sm:col-span-2 lg:col-span-3"
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-slate-900 block">
                          ကာလအလိုက် ဘောင်ချာများ အားလုံး စုစည်း Excel ထုတ်ယူမည်
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {excelStartDate} မှ {excelEndDate} အတွင်း ဇီးကွက်, အိုးစည်လေး, Football ဘောင်ချာများ အကုန်လုံး ထုတ်ယူမည်
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Football Leagues & Teams Modal */}
      {isManageLeaguesOpen && (
        <ManageLeaguesModal
          isOpen={isManageLeaguesOpen}
          onClose={() => setIsManageLeaguesOpen(false)}
        />
      )}
    </div>
  );

  if (fullScreen) {
    return workspaceContent;
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
      {workspaceContent}
    </div>
  );
};
