/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { LogOut } from 'lucide-react';
import { LotteryProvider, useLottery } from './context/LotteryContext';
import { TwoDLotteryProvider, useTwoDLottery } from './context/TwoDLotteryContext';
import { FootballProvider, useFootball } from './context/FootballContext';
import { PeriodProvider } from './context/PeriodContext';
import { Header } from './components/Header';
import { ViberMiniBar, ViberPipMainNotice, useViberFloatingWindow } from './components/ViberPopupShell';
import { BookieMode, Voucher, TwoDVoucher, FootballSlip } from './types';

// 3D Components
import { QuickSaleEntry } from './components/QuickSaleEntry';
import { LiveLedgerView } from './components/LiveLedgerView';
import { WinningPayoutView } from './components/WinningPayoutView';
import { VouchersView } from './components/VouchersView';
import { VoucherPrintModal } from './components/VoucherPrintModal';
import { ForwardSlipsModal } from './components/ForwardSlipsModal';
import { LimitManagerModal } from './components/LimitManagerModal';
import { RoundManagerModal } from './components/RoundManagerModal';

// 2D Components
import { TwoDQuickSaleEntry } from './components/twoD/TwoDQuickSaleEntry';
import { TwoDLiveLedgerView } from './components/twoD/TwoDLiveLedgerView';
import { TwoDWinningPayoutView } from './components/twoD/TwoDWinningPayoutView';
import { TwoDVouchersView } from './components/twoD/TwoDVouchersView';
import { TwoDLimitsManager } from './components/twoD/TwoDLimitsManager';
import { TwoDVoucherPrintModal } from './components/twoD/TwoDVoucherPrintModal';
import { TwoDForwardModal } from './components/twoD/TwoDForwardModal';
import { TwoDRoundManagerModal } from './components/twoD/TwoDRoundManagerModal';

// Football Components
import { FootballFixturesView } from './components/football/FootballFixturesView';
import { FootballSlipEntryView } from './components/football/FootballSlipEntryView';
import { FootballSlipsListView } from './components/football/FootballSlipsListView';

// Shared Modals
import { UnifiedBackupModal } from './components/UnifiedBackupModal';
import { NotificationsModal } from './components/NotificationsModal';
import { SettingsModal } from './components/SettingsModal';
import { HelpModal } from './components/HelpModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PreviousResultsModal } from './components/PreviousResultsModal';
import { FinancialStatementsModal } from './components/FinancialStatementsModal';
import { QuickResultsBanner } from './components/QuickResultsBanner';
import { TelegramOrdersHubModal } from './components/TelegramOrdersHubModal';
import { CommandRulesModal } from './components/CommandRulesModal';
import {
  RawTextClipsModal,
  LinkedVoucherNavigationTarget,
  FocusedRawClipTarget
} from './components/RawTextClipsModal';
import { BlockedBetsReserveModal, ForwardPreloadItem } from './components/BlockedBetsReserveModal';
import { NumberPredictionModal } from './components/NumberPredictionModal';

// Security & Setup Modals
import { LoginForm } from './components/LoginForm';
import { FirstTimePinSetupModal } from './components/FirstTimePinSetupModal';
import { PinPromptModal } from './components/PinPromptModal';
import { getStoredEnabledModes, isFirstTimePinSetup, EnabledModes } from './utils/securityUtils';
import { useDoubleBackToExit } from './hooks/useDoubleBackToExit';
import { useSwipeGesture } from './hooks/useSwipeGesture';
import { runIdMigration, healMigratedReferencesAndBackups } from './utils/idMigration';
import { runPhonePurgeMigration } from './utils/migrationUtils';

const TABS_3D: ('sales' | 'ledger' | 'winning' | 'vouchers')[] = [
  'sales',
  'ledger',
  'winning',
  'vouchers'
];

const TABS_2D: ('sales' | 'ledger' | 'winning' | 'vouchers')[] = [
  'sales',
  'ledger',
  'winning',
  'vouchers'
];

const TABS_FB: ('fixtures' | 'slip_entry' | 'slips_list')[] = [
  'fixtures',
  'slip_entry',
  'slips_list'
];

function AppContent() {
  const lottery3D = useLottery();
  const lottery2D = useTwoDLottery();
  const football = useFootball();

  const settings3D = lottery3D.settings;
  const settings2D = lottery2D.settings;
  const settingsFB = football.settings;

  // Active Dealer Mode ('3d' | '2d' | 'football')
  const [dealerMode, setDealerModeState] = useState<BookieMode>(() => {
    try {
      const saved = localStorage.getItem('active_bookie_mode');
      if (saved === '2d' || saved === 'football' || saved === '3d') {
        return saved as BookieMode;
      }
    } catch {
      // fallback
    }
    return '3d';
  });

  const setDealerMode = (mode: BookieMode) => {
    setDealerModeState(mode);
    try {
      localStorage.setItem('active_bookie_mode', mode);
    } catch {
      // ignore
    }
  };

  // Mode-Specific Active Tabs
  const [activeTab3D, setActiveTab3D] = useState<'sales' | 'ledger' | 'winning' | 'vouchers'>('sales');
  const [activeTab2D, setActiveTab2D] = useState<'sales' | 'ledger' | 'winning' | 'vouchers'>('sales');
  const [activeTabFB, setActiveTabFB] = useState<'fixtures' | 'slip_entry' | 'slips_list'>('fixtures');

  // Security & Business Switch State
  const [enabledModes, setEnabledModes] = useState<EnabledModes>(() => getStoredEnabledModes());
  const [isFirstTimeSetupOpen, setIsFirstTimeSetupOpen] = useState(() => isFirstTimePinSetup());
  const [isPinPromptOpen, setIsPinPromptOpen] = useState(false);

  // Master Login & Session Authentication State
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('rhmg_session_authenticated') === 'true';
    } catch {
      return false;
    }
  });

  const handleLoginSuccess = () => {
    setIsAuthenticated(true);
    setIsFirstTimeSetupOpen(isFirstTimePinSetup());
    setEnabledModes(getStoredEnabledModes());
    try {
      sessionStorage.setItem('rhmg_session_authenticated', 'true');
    } catch {
      // ignore
    }
  };

  const handleLockApp = () => {
    setIsAuthenticated(false);
    try {
      sessionStorage.removeItem('rhmg_session_authenticated');
    } catch {
      // ignore
    }
  };

  // Ensure current dealer mode is enabled
  useEffect(() => {
    if (!enabledModes[dealerMode]) {
      if (enabledModes['3d']) setDealerMode('3d');
      else if (enabledModes['2d']) setDealerMode('2d');
      else if (enabledModes['football']) setDealerMode('football');
    }
  }, [enabledModes['3d'], enabledModes['2d'], enabledModes['football']]);
  const [printingVoucher3D, setPrintingVoucher3D] = useState<Voucher | null>(null);
  const [printingVoucher2D, setPrintingVoucher2D] = useState<TwoDVoucher | null>(null);

  const [isForwardModal3DOpen, setIsForwardModal3DOpen] = useState(false);
  const [forwardInitialData3D, setForwardInitialData3D] = useState<{ num?: string; amt?: number; forwardAll?: boolean; items?: ForwardPreloadItem[] }>({});

  const [isForwardModal2DOpen, setIsForwardModal2DOpen] = useState(false);
  const [forwardInitialData2D, setForwardInitialData2D] = useState<{ num?: string; amt?: number; forwardAll?: boolean; items?: ForwardPreloadItem[] }>({});

  const [isBlockedReserve3DOpen, setIsBlockedReserve3DOpen] = useState(false);
  const [isBlockedReserve2DOpen, setIsBlockedReserve2DOpen] = useState(false);

  // Close 2D forward modal when round is settled or active round changes
  useEffect(() => {
    const handleRoundSettled = () => {
      setIsForwardModal2DOpen(false);
      setForwardInitialData2D({});
    };
    window.addEventListener('shwe_2d_round_settled', handleRoundSettled as EventListener);
    return () => {
      window.removeEventListener('shwe_2d_round_settled', handleRoundSettled as EventListener);
    };
  }, []);

  useEffect(() => {
    setIsForwardModal2DOpen(false);
    setForwardInitialData2D({});
  }, [lottery2D.activeRoundId]);

  const [isLimitsModal3DOpen, setIsLimitsModal3DOpen] = useState(false);
  const [limitInitialNumber3D, setLimitInitialNumber3D] = useState<string | undefined>(undefined);

  const [isLimitsModal2DOpen, setIsLimitsModal2DOpen] = useState(false);
  const [limitInitialNumber2D, setLimitInitialNumber2D] = useState<string | undefined>(undefined);

  const [isRoundManager3DOpen, setIsRoundManager3DOpen] = useState(false);
  const [isRoundManager2DOpen, setIsRoundManager2DOpen] = useState(false);

  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSettingsDirty, setIsSettingsDirty] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isPreviousResultsOpen, setIsPreviousResultsOpen] = useState(false);
  const [isPredictionModalOpen, setIsPredictionModalOpen] = useState(false);
  const [isStatementsOpen, setIsStatementsOpen] = useState(false);
  const [statementModalMode, setStatementModalMode] = useState<'all' | '3d' | '2d' | 'football'>(dealerMode);
  const [statementInitialDate, setStatementInitialDate] = useState<string | undefined>(undefined);

  const handleOpenStatements = useCallback((mode?: 'all' | '3d' | '2d' | 'football', date?: string) => {
    setStatementModalMode(mode || dealerMode);
    setStatementInitialDate(date);
    setIsStatementsOpen(true);
  }, [dealerMode]);

  const [isTelegramHubOpen, setIsTelegramHubOpen] = useState(false);
  const [isCommandRulesOpen, setIsCommandRulesOpen] = useState(false);
  const [externalCartInjection, setExternalCartInjection] = useState<{
    nonce: number;
    mode: BookieMode;
    items: any[];
  } | null>(null);
  const [isRawClipsModalOpen, setIsRawClipsModalOpen] = useState(false);
  const {
    pipMountNode,
    isPipOpen,
    isMiniMode,
    isViberActive,
    openPopup,
    closePopup
  } = useViberFloatingWindow();
  const [lastPopupVoucher, setLastPopupVoucher] = useState<
    { mode: '3d'; voucher: Voucher } | { mode: '2d'; voucher: TwoDVoucher } | null
  >(null);

  const handleOpenViberPopup = useCallback(async () => {
    if (dealerMode === 'football') {
      if (enabledModes['2d']) setDealerMode('2d');
      else if (enabledModes['3d']) setDealerMode('3d');
    }
    await openPopup();
  }, [dealerMode, enabledModes, openPopup]);

  useEffect(() => {
    if (!isAuthenticated && isViberActive) {
      closePopup();
    }
  }, [isAuthenticated, isViberActive, closePopup]);

  const [focusedVoucherTarget, setFocusedVoucherTarget] = useState<{
    category: '3d' | '2d' | 'football';
    voucherNo: string;
    key: number;
  } | null>(null);
  const [focusedClipTarget, setFocusedClipTarget] = useState<FocusedRawClipTarget | null>(null);

  const handleNavigateToVoucher = useCallback((target: LinkedVoucherNavigationTarget) => {
    setIsRawClipsModalOpen(false);
    setFocusedClipTarget(null);
    setDealerMode(target.category);
    if (target.category === '3d') {
      if (target.roundId) lottery3D.setActiveRoundId(target.roundId);
      setActiveTab3D('vouchers');
    } else if (target.category === '2d') {
      if (target.roundId) lottery2D.setActiveRoundId(target.roundId);
      setActiveTab2D('vouchers');
    } else if (target.category === 'football') {
      if (target.date) football.setActiveDate(target.date);
      setActiveTabFB('slips_list');
    }
    setFocusedVoucherTarget({
      category: target.category,
      voucherNo: target.voucherNumber,
      key: Date.now()
    });
  }, [lottery3D, lottery2D, football]);

  const handleOpenRawClip = useCallback((target: Omit<FocusedRawClipTarget, 'key'>) => {
    setDealerMode(target.category);
    setFocusedClipTarget({
      ...target,
      key: Date.now()
    });
    setIsRawClipsModalOpen(true);
  }, []);

  // Check if any modal is active
  const hasActiveModal =
    !!printingVoucher3D ||
    !!printingVoucher2D ||
    isSettingsOpen ||
    isPinPromptOpen ||
    isStatementsOpen ||
    isNotificationsOpen ||
    isRoundManager3DOpen ||
    isRoundManager2DOpen ||
    isLimitsModal3DOpen ||
    isLimitsModal2DOpen ||
    isForwardModal3DOpen ||
    isForwardModal2DOpen ||
    isBackupModalOpen ||
    isHelpOpen ||
    isPreviousResultsOpen ||
    isPredictionModalOpen ||
    isTelegramHubOpen ||
    isCommandRulesOpen ||
    isRawClipsModalOpen ||
    isBlockedReserve3DOpen ||
    isBlockedReserve2DOpen;

  const closeActiveModal = useCallback(() => {
    if (printingVoucher3D) setPrintingVoucher3D(null);
    else if (printingVoucher2D) setPrintingVoucher2D(null);
    else if (isBlockedReserve3DOpen) setIsBlockedReserve3DOpen(false);
    else if (isBlockedReserve2DOpen) setIsBlockedReserve2DOpen(false);
    else if (isTelegramHubOpen) setIsTelegramHubOpen(false);
    else if (isSettingsOpen) {
      if (isSettingsDirty && !confirm('သိမ်းဆည်းရန် ကျန်ရှိနေသော အပြောင်းအလဲများ ရှိနေပါသည်။ မသိမ်းဆည်းဘဲ ထွက်မည်လား?')) {
        return;
      }
      setIsSettingsDirty(false);
      setIsSettingsOpen(false);
    }
    else if (isPinPromptOpen) setIsPinPromptOpen(false);
    else if (isNotificationsOpen) setIsNotificationsOpen(false);
    else if (isRoundManager3DOpen) setIsRoundManager3DOpen(false);
    else if (isRoundManager2DOpen) setIsRoundManager2DOpen(false);
    else if (isLimitsModal3DOpen) setIsLimitsModal3DOpen(false);
    else if (isLimitsModal2DOpen) setIsLimitsModal2DOpen(false);
    else if (isForwardModal3DOpen) setIsForwardModal3DOpen(false);
    else if (isForwardModal2DOpen) setIsForwardModal2DOpen(false);
    else if (isBackupModalOpen) setIsBackupModalOpen(false);
    else if (isStatementsOpen) setIsStatementsOpen(false);
    else if (isHelpOpen) setIsHelpOpen(false);
    else if (isPreviousResultsOpen) setIsPreviousResultsOpen(false);
    else if (isPredictionModalOpen) setIsPredictionModalOpen(false);
    else if (isCommandRulesOpen) setIsCommandRulesOpen(false);
    else if (isRawClipsModalOpen) setIsRawClipsModalOpen(false);
  }, [
    printingVoucher3D,
    printingVoucher2D,
    isBlockedReserve3DOpen,
    isBlockedReserve2DOpen,
    isSettingsOpen,
    isSettingsDirty,
    isPinPromptOpen,
    isStatementsOpen,
    isNotificationsOpen,
    isRoundManager3DOpen,
    isRoundManager2DOpen,
    isLimitsModal3DOpen,
    isLimitsModal2DOpen,
    isForwardModal3DOpen,
    isForwardModal2DOpen,
    isBackupModalOpen,
    isHelpOpen,
    isPreviousResultsOpen,
    isPredictionModalOpen,
    isTelegramHubOpen,
    isCommandRulesOpen,
    isRawClipsModalOpen
  ]);

  const isSubTab =
    (dealerMode === '3d' && activeTab3D !== 'sales') ||
    (dealerMode === '2d' && activeTab2D !== 'sales') ||
    (dealerMode === 'football' && activeTabFB !== 'fixtures');

  const goToMainTab = useCallback(() => {
    if (dealerMode === '3d') setActiveTab3D('sales');
    else if (dealerMode === '2d') setActiveTab2D('sales');
    else if (dealerMode === 'football') setActiveTabFB('fixtures');
  }, [dealerMode]);

  // Handle hardware / browser back button navigation & 2-second double press exit
  const { showExitToast } = useDoubleBackToExit({
    hasActiveModal,
    closeActiveModal,
    isSubTab: isSubTab || isMiniMode,
    goToMainTab: () => {
      if (isMiniMode) {
        closePopup();
      } else {
        goToMainTab();
      }
    }
  });

  // Sync document title with active mode
  useEffect(() => {
    if (dealerMode === '3d') {
      const title = settings3D.appName || settings3D.shopName || 'ရွှေမင်္ဂလာ';
      document.title = `${title} - အိုးစည်လေး စာရင်းစနစ်`;
    } else if (dealerMode === '2d') {
      const title = settings2D.appName || settings2D.shopName || 'ရွှေမင်္ဂလာ';
      document.title = `${title} - ဇီးကွက် စာရင်းစနစ်`;
    } else {
      const title = settingsFB.appName || settingsFB.shopName || 'ရွှေမင်္ဂလာ';
      document.title = `${title} - ပစ်တိုင်းထောင် စာရင်းစနစ် (Football)`;
    }
  }, [dealerMode, settings3D, settings2D, settingsFB]);

  // Current active tab based on active mode
  const currentActiveTab =
    dealerMode === '3d'
      ? activeTab3D
      : dealerMode === '2d'
      ? activeTab2D
      : activeTabFB;

  const handleSetTab = (tab: string) => {
    if (dealerMode === '3d') setActiveTab3D(tab as any);
    else if (dealerMode === '2d') setActiveTab2D(tab as any);
    else setActiveTabFB(tab as any);
  };

  const handleOpenRoundManager = () => {
    if (dealerMode === '3d') setIsRoundManager3DOpen(true);
    else if (dealerMode === '2d') setIsRoundManager2DOpen(true);
  };

  const handleOpenForwardModal = (num?: string, amt?: number, forwardAll?: boolean) => {
    if (dealerMode === '3d') {
      setForwardInitialData3D({ num, amt, forwardAll });
      setIsForwardModal3DOpen(true);
    } else if (dealerMode === '2d') {
      setForwardInitialData2D({ num, amt, forwardAll });
      setIsForwardModal2DOpen(true);
    }
  };

  const handleOpenLimitsModal = (num?: string) => {
    if (dealerMode === '3d') {
      setLimitInitialNumber3D(num);
      setIsLimitsModal3DOpen(true);
    } else if (dealerMode === '2d') {
      setLimitInitialNumber2D(num);
      setIsLimitsModal2DOpen(true);
    }
  };

  // Swipe left/right gesture to switch tabs on mobile & touch devices
  const handleSwipeLeft = useCallback(() => {
    if (dealerMode === '3d') {
      const idx = TABS_3D.indexOf(activeTab3D);
      if (idx !== -1 && idx < TABS_3D.length - 1) {
        setActiveTab3D(TABS_3D[idx + 1]);
      }
    } else if (dealerMode === '2d') {
      const idx = TABS_2D.indexOf(activeTab2D);
      if (idx !== -1 && idx < TABS_2D.length - 1) {
        setActiveTab2D(TABS_2D[idx + 1]);
      }
    } else if (dealerMode === 'football') {
      const idx = TABS_FB.indexOf(activeTabFB);
      if (idx !== -1 && idx < TABS_FB.length - 1) {
        setActiveTabFB(TABS_FB[idx + 1]);
      }
    }
  }, [dealerMode, activeTab3D, activeTab2D, activeTabFB]);

  const handleSwipeRight = useCallback(() => {
    if (dealerMode === '3d') {
      const idx = TABS_3D.indexOf(activeTab3D);
      if (idx > 0) {
        setActiveTab3D(TABS_3D[idx - 1]);
      }
    } else if (dealerMode === '2d') {
      const idx = TABS_2D.indexOf(activeTab2D);
      if (idx > 0) {
        setActiveTab2D(TABS_2D[idx - 1]);
      }
    } else if (dealerMode === 'football') {
      const idx = TABS_FB.indexOf(activeTabFB);
      if (idx > 0) {
        setActiveTabFB(TABS_FB[idx - 1]);
      }
    }
  }, [dealerMode, activeTab3D, activeTab2D, activeTabFB]);

  const handleHeaderSelectMode = useCallback((mode: BookieMode) => {
    if (isSettingsOpen) {
      if (isSettingsDirty) {
        const ok = confirm('သိမ်းဆည်းရန် ကျန်ရှိနေသော အပြောင်းအလဲများ ရှိနေပါသည်။ မသိမ်းဆည်းဘဲ ထွက်မည်လား?');
        if (!ok) return;
      }
      setIsSettingsDirty(false);
      setIsSettingsOpen(false);
    }
    setDealerMode(mode);
  }, [isSettingsOpen, isSettingsDirty]);

  const swipeHandlers = useSwipeGesture({
    onSwipeLeft: handleSwipeLeft,
    onSwipeRight: handleSwipeRight,
    threshold: 45,
    disabled: hasActiveModal || isSettingsOpen
  });

  if (!isAuthenticated) {
    return <LoginForm onLoginSuccess={handleLoginSuccess} />;
  }

  const popupMode: '3d' | '2d' =
    dealerMode === '3d' && enabledModes['3d']
      ? '3d'
      : dealerMode === '2d' && enabledModes['2d']
      ? '2d'
      : enabledModes['2d']
      ? '2d'
      : '3d';

  const renderPopupSalesEntry = (inPip: boolean) => {
    const focusIfPip = () => {
      if (inPip) {
        try {
          window.focus();
        } catch {
          // ignore
        }
      }
    };

    if (popupMode === '3d') {
      return (
        <QuickSaleEntry
          onVoucherCreated={(v) => {
            setLastPopupVoucher({ mode: '3d', voucher: v });
            if (!inPip) setPrintingVoucher3D(v);
          }}
          onOpenForwardModal={(num, amt) => {
            handleOpenForwardModal(num, amt);
            focusIfPip();
          }}
          onOpenRoundManager={() => {
            handleOpenRoundManager();
            focusIfPip();
          }}
          onOpenCommandRules={() => {
            setIsCommandRulesOpen(true);
            focusIfPip();
          }}
          onOpenRawClipsModal={() => {
            setFocusedClipTarget(null);
            setIsRawClipsModalOpen(true);
            focusIfPip();
          }}
          onOpenTelegramHub={() => {
            setIsTelegramHubOpen(true);
            focusIfPip();
          }}
          onOpenBlockedReserve={() => {
            setIsBlockedReserve3DOpen(true);
            focusIfPip();
          }}
          externalCartBatch={externalCartInjection?.mode === '3d' ? externalCartInjection : null}
          onExternalCartConsumed={() =>
            setExternalCartInjection((prev) => (prev?.mode === '3d' ? null : prev))
          }
        />
      );
    }

    return (
      <TwoDQuickSaleEntry
        onVoucherCreated={(v) => {
          setLastPopupVoucher({ mode: '2d', voucher: v });
          if (!inPip) setPrintingVoucher2D(v);
        }}
        onOpenForwardModal={(num, amt) => {
          handleOpenForwardModal(num, amt);
          focusIfPip();
        }}
        onOpenLimitsManager={(num) => {
          handleOpenLimitsModal(num);
          focusIfPip();
        }}
        onOpenRoundManager={() => {
          handleOpenRoundManager();
          focusIfPip();
        }}
        onOpenCommandRules={() => {
          setIsCommandRulesOpen(true);
          focusIfPip();
        }}
        onOpenRawClipsModal={() => {
          setFocusedClipTarget(null);
          setIsRawClipsModalOpen(true);
          focusIfPip();
        }}
        onOpenTelegramHub={() => {
          setIsTelegramHubOpen(true);
          focusIfPip();
        }}
        onOpenBlockedReserve={() => {
          setIsBlockedReserve2DOpen(true);
          focusIfPip();
        }}
        externalCartBatch={externalCartInjection?.mode === '2d' ? externalCartInjection : null}
        onExternalCartConsumed={() =>
          setExternalCartInjection((prev) => (prev?.mode === '2d' ? null : prev))
        }
      />
    );
  };

  const viberMiniBarProps = {
    dealerMode: popupMode,
    onSelectMode: (m: '3d' | '2d') => {
      setDealerMode(m);
      if (m === '3d') setActiveTab3D('sales');
      else setActiveTab2D('sales');
    },
    enabledModes,
    rounds3D: lottery3D.rounds,
    activeRoundId3D: lottery3D.activeRound?.id || lottery3D.activeRoundId || '',
    onSelectRound3D: (id: string) => lottery3D.setActiveRoundId(id),
    rounds2D: lottery2D.rounds,
    activeRoundId2D: lottery2D.activeRound?.id || lottery2D.activeRoundId || '',
    onSelectRound2D: (id: string) => lottery2D.setActiveRoundId(id),
    lastSavedVoucherLabel: lastPopupVoucher ? lastPopupVoucher.voucher.voucherNo : null,
    onClickLastSavedVoucher: lastPopupVoucher
      ? () => {
          if (lastPopupVoucher.mode === '3d') {
            setPrintingVoucher3D(lastPopupVoucher.voucher);
          } else {
            setPrintingVoucher2D(lastPopupVoucher.voucher);
          }
          if (isPipOpen) {
            try {
              window.focus();
            } catch {
              // ignore
            }
          }
        }
      : undefined,
    onClose: closePopup
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-500 selection:text-white">
      {/* Compact Mini Mode Header (Tablet Pop-up / Split-Screen) OR Full Universal Header */}
      {isMiniMode ? (
        <ViberMiniBar {...viberMiniBarProps} isPipWindow={false} />
      ) : (
        <Header
          dealerMode={dealerMode}
          setDealerMode={handleHeaderSelectMode}
          activeTab={currentActiveTab}
          setActiveTab={handleSetTab}
          enabledModes={enabledModes}
          onOpenSettings={() => {
            if (!isSettingsOpen) {
              setIsPinPromptOpen(true);
            }
          }}
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          onOpenRoundManager={handleOpenRoundManager}
          onOpenLimitsManager={() => handleOpenLimitsModal()}
          onOpenForwardModal={() => handleOpenForwardModal()}
          onOpenHelp={() => setIsHelpOpen(true)}
          onOpenStatements={() => handleOpenStatements(dealerMode)}
          onOpenPreviousResults={() => setIsPreviousResultsOpen(true)}
          onOpenTelegramHub={() => setIsTelegramHubOpen(true)}
          onOpenCommandRules={() => setIsCommandRulesOpen(true)}
          onLockApp={handleLockApp}
          onOpenRawClipsModal={() => {
            setFocusedClipTarget(null);
            setIsRawClipsModalOpen(true);
          }}
          onOpenViberPopup={handleOpenViberPopup}
          onOpenPrediction={() => setIsPredictionModalOpen(true)}
          isViberPopupActive={isViberActive}
          isSettingsActive={isSettingsOpen}
        />
      )}

      {/* Main View Area with Mobile Swipe Gestures */}
      <main className={isMiniMode ? 'pb-8 pt-1' : isSettingsOpen ? 'min-h-[calc(100vh-56px)]' : 'pb-10 pt-1.5 min-h-[75vh]'} {...(isMiniMode || isSettingsOpen ? {} : swipeHandlers)}>
        {isMiniMode ? (
          renderPopupSalesEntry(false)
        ) : isSettingsOpen ? (
          <SettingsModal
            isOpen={isSettingsOpen}
            fullScreen={true}
            onClose={() => {
              setIsSettingsDirty(false);
              setIsSettingsOpen(false);
            }}
            initialTab="general"
            initialLotteryMode={dealerMode === '2d' ? '2d' : '3d'}
            enabledModes={enabledModes}
            onUpdateEnabledModes={(modes) => setEnabledModes(modes)}
            onOpenMasterStatement={() => handleOpenStatements('all')}
            onOpenBackupModal={() => setIsBackupModalOpen(true)}
            onDirtyChange={setIsSettingsDirty}
          />
        ) : (
          <>
            {/* Prominent Quick Results Banner */}
            <div className="max-w-7xl mx-auto px-2 sm:px-4 mb-2">
              <QuickResultsBanner
                mode={dealerMode}
                onOpenHistory={() => setIsPreviousResultsOpen(true)}
                onOpenStatement={(date) => handleOpenStatements(dealerMode, date)}
              />
            </div>

            {/* ======================= 3D LOTTERY VIEWS ======================= */}
            {dealerMode === '3d' && (
              <>
                {activeTab3D === 'sales' && (
                  isPipOpen ? (
                    <ViberPipMainNotice
                      dealerMode="3d"
                      onGoToLedger={() => setActiveTab3D('ledger')}
                      onGoToVouchers={() => setActiveTab3D('vouchers')}
                      onOpenRawClips={() => {
                        setFocusedClipTarget(null);
                        setIsRawClipsModalOpen(true);
                      }}
                      onClosePopup={closePopup}
                    />
                  ) : (
                    <QuickSaleEntry
                      onVoucherCreated={(v) => setPrintingVoucher3D(v)}
                      onOpenForwardModal={handleOpenForwardModal}
                      onOpenRoundManager={handleOpenRoundManager}
                      onOpenCommandRules={() => setIsCommandRulesOpen(true)}
                      onOpenRawClipsModal={() => {
                        setFocusedClipTarget(null);
                        setIsRawClipsModalOpen(true);
                      }}
                      onOpenTelegramHub={() => setIsTelegramHubOpen(true)}
                      onOpenBlockedReserve={() => setIsBlockedReserve3DOpen(true)}
                      externalCartBatch={externalCartInjection?.mode === '3d' ? externalCartInjection : null}
                      onExternalCartConsumed={() =>
                        setExternalCartInjection((prev) => (prev?.mode === '3d' ? null : prev))
                      }
                    />
                  )
                )}

                {activeTab3D === 'ledger' && (
                  <LiveLedgerView
                    onOpenForwardModal={handleOpenForwardModal}
                    onOpenLimitsManager={handleOpenLimitsModal}
                    onOpenBlockedReserve={() => setIsBlockedReserve3DOpen(true)}
                  />
                )}

                {activeTab3D === 'winning' && (
                  <WinningPayoutView onOpenStatement={() => handleOpenStatements('3d')} />
                )}

                {activeTab3D === 'vouchers' && (
                  <VouchersView
                    onOpenPrintVoucher={(v) => setPrintingVoucher3D(v)}
                    onOpenForwardAllModal={() => handleOpenForwardModal(undefined, undefined, true)}
                    focusedVoucher={focusedVoucherTarget?.category === '3d' ? focusedVoucherTarget : null}
                    onClearFocusedVoucher={() => setFocusedVoucherTarget(null)}
                    onOpenRawClipsModal={() => {
                      if (focusedVoucherTarget?.category === '3d' && focusedVoucherTarget.voucherNo) {
                        handleOpenRawClip({ category: '3d', voucherNumber: focusedVoucherTarget.voucherNo });
                      } else {
                        setFocusedClipTarget(null);
                        setIsRawClipsModalOpen(true);
                      }
                    }}
                    onOpenRawClipForVoucher={(v) =>
                      handleOpenRawClip({
                        category: '3d',
                        voucherNumber: v.voucherNo,
                        roundId: v.roundId,
                        customerName: v.customerName
                      })
                    }
                  />
                )}
              </>
            )}

            {/* ======================= 2D LOTTERY VIEWS ======================= */}
            {dealerMode === '2d' && (
              <>
                {activeTab2D === 'sales' && (
                  isPipOpen ? (
                    <ViberPipMainNotice
                      dealerMode="2d"
                      onGoToLedger={() => setActiveTab2D('ledger')}
                      onGoToVouchers={() => setActiveTab2D('vouchers')}
                      onOpenRawClips={() => {
                        setFocusedClipTarget(null);
                        setIsRawClipsModalOpen(true);
                      }}
                      onClosePopup={closePopup}
                    />
                  ) : (
                    <TwoDQuickSaleEntry
                      onVoucherCreated={(v) => setPrintingVoucher2D(v)}
                      onOpenForwardModal={handleOpenForwardModal}
                      onOpenRoundManager={handleOpenRoundManager}
                      onOpenCommandRules={() => setIsCommandRulesOpen(true)}
                      onOpenRawClipsModal={() => {
                        setFocusedClipTarget(null);
                        setIsRawClipsModalOpen(true);
                      }}
                      onOpenTelegramHub={() => setIsTelegramHubOpen(true)}
                      onOpenBlockedReserve={() => setIsBlockedReserve2DOpen(true)}
                      externalCartBatch={externalCartInjection?.mode === '2d' ? externalCartInjection : null}
                      onExternalCartConsumed={() =>
                        setExternalCartInjection((prev) => (prev?.mode === '2d' ? null : prev))
                      }
                    />
                  )
                )}

                {activeTab2D === 'ledger' && (
                  <TwoDLiveLedgerView
                    onOpenForwardModal={handleOpenForwardModal}
                    onOpenLimitsManager={(num) => handleOpenLimitsModal(num)}
                    onOpenBlockedReserve={() => setIsBlockedReserve2DOpen(true)}
                  />
                )}

            {activeTab2D === 'winning' && (
              <TwoDWinningPayoutView onOpenStatement={() => handleOpenStatements('2d')} />
            )}

            {activeTab2D === 'vouchers' && (
              <TwoDVouchersView
                onOpenPrintVoucher={(v) => setPrintingVoucher2D(v)}
                onOpenForwardAllModal={() => handleOpenForwardModal(undefined, undefined, true)}
                focusedVoucher={focusedVoucherTarget?.category === '2d' ? focusedVoucherTarget : null}
                onClearFocusedVoucher={() => setFocusedVoucherTarget(null)}
                onOpenRawClipsModal={() => {
                  if (focusedVoucherTarget?.category === '2d' && focusedVoucherTarget.voucherNo) {
                    handleOpenRawClip({ category: '2d', voucherNumber: focusedVoucherTarget.voucherNo });
                  } else {
                    setFocusedClipTarget(null);
                    setIsRawClipsModalOpen(true);
                  }
                }}
                onOpenRawClipForVoucher={(v) =>
                  handleOpenRawClip({
                    category: '2d',
                    voucherNumber: v.voucherNo,
                    roundId: v.roundId,
                    customerName: v.customerName
                  })
                }
              />
            )}
          </>
        )}

        {/* ======================= FOOTBALL BETTING VIEWS ======================= */}
        {dealerMode === 'football' && (
          <>
            {activeTabFB === 'fixtures' && (
              <FootballFixturesView />
            )}

            {activeTabFB === 'slip_entry' && (
              <FootballSlipEntryView
                onSlipCreated={() => setActiveTabFB('slips_list')}
                onOpenCommandRules={() => setIsCommandRulesOpen(true)}
                externalCartBatch={externalCartInjection?.mode === 'football' ? externalCartInjection : null}
                onExternalCartConsumed={() =>
                  setExternalCartInjection((prev) => (prev?.mode === 'football' ? null : prev))
                }
              />
            )}

            {activeTabFB === 'slips_list' && (
              <FootballSlipsListView
                onOpenStatement={() => handleOpenStatements('football')}
                focusedSlip={focusedVoucherTarget?.category === 'football' ? focusedVoucherTarget : null}
                onClearFocusedSlip={() => setFocusedVoucherTarget(null)}
                onOpenRawClipsModal={() => {
                  if (focusedVoucherTarget?.category === 'football' && focusedVoucherTarget.voucherNo) {
                    handleOpenRawClip({ category: 'football', voucherNumber: focusedVoucherTarget.voucherNo });
                  } else {
                    setFocusedClipTarget(null);
                    setIsRawClipsModalOpen(true);
                  }
                }}
                onOpenRawClipForSlip={(s) =>
                  handleOpenRawClip({
                    category: 'football',
                    voucherNumber: s.slipNo,
                    date: s.roundDate,
                    customerName: s.customerName,
                    slipId: s.id
                  })
                }
              />
            )}
          </>
        )}
          </>
        )}
      </main>

      {/* Document Picture-in-Picture Floating Window Portal (PC Viber Pop-up) */}
      {pipMountNode &&
        createPortal(
          <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-indigo-500 selection:text-white pb-6">
            <ViberMiniBar {...viberMiniBarProps} isPipWindow={true} />
            {renderPopupSalesEntry(true)}
          </div>,
          pipMountNode
        )}

      {/* ======================= MODALS & DRAWERS ======================= */}

      {/* 3D Modals */}
      <VoucherPrintModal
        voucher={printingVoucher3D}
        onClose={() => setPrintingVoucher3D(null)}
        onOpenRawClipForVoucher={(v) =>
          handleOpenRawClip({
            category: '3d',
            voucherNumber: v.voucherNo,
            roundId: v.roundId,
            customerName: v.customerName
          })
        }
      />

      <ForwardSlipsModal
        isOpen={isForwardModal3DOpen}
        onClose={() => {
          setIsForwardModal3DOpen(false);
          setForwardInitialData3D({});
        }}
        initialNumber={forwardInitialData3D.num}
        initialAmount={forwardInitialData3D.amt}
        initialForwardAll={forwardInitialData3D.forwardAll}
        initialItems={forwardInitialData3D.items}
      />

      <BlockedBetsReserveModal
        mode="3d"
        isOpen={isBlockedReserve3DOpen}
        onClose={() => setIsBlockedReserve3DOpen(false)}
        onForwardSelected={(items) => {
          setIsBlockedReserve3DOpen(false);
          setForwardInitialData3D({ items });
          setIsForwardModal3DOpen(true);
        }}
      />

      <LimitManagerModal
        isOpen={isLimitsModal3DOpen}
        onClose={() => {
          setIsLimitsModal3DOpen(false);
          setLimitInitialNumber3D(undefined);
        }}
        initialNumber={limitInitialNumber3D}
      />

      <RoundManagerModal
        isOpen={isRoundManager3DOpen}
        onClose={() => setIsRoundManager3DOpen(false)}
      />

      {/* 2D Modals */}
      <TwoDVoucherPrintModal
        voucher={printingVoucher2D}
        onClose={() => setPrintingVoucher2D(null)}
        onOpenRawClipForVoucher={(v) =>
          handleOpenRawClip({
            category: '2d',
            voucherNumber: v.voucherNo,
            roundId: v.roundId,
            customerName: v.customerName
          })
        }
      />

      <TwoDForwardModal
        isOpen={isForwardModal2DOpen}
        onClose={() => {
          setIsForwardModal2DOpen(false);
          setForwardInitialData2D({});
        }}
        initialNumber={forwardInitialData2D.num}
        initialAmount={forwardInitialData2D.amt}
        initialForwardAll={forwardInitialData2D.forwardAll}
        initialItems={forwardInitialData2D.items}
      />

      <BlockedBetsReserveModal
        mode="2d"
        isOpen={isBlockedReserve2DOpen}
        onClose={() => setIsBlockedReserve2DOpen(false)}
        onForwardSelected={(items) => {
          setIsBlockedReserve2DOpen(false);
          setForwardInitialData2D({ items });
          setIsForwardModal2DOpen(true);
        }}
      />

      <TwoDRoundManagerModal
        isOpen={isRoundManager2DOpen}
        onClose={() => setIsRoundManager2DOpen(false)}
      />

      <TwoDLimitsManager
        isOpen={isLimitsModal2DOpen}
        onClose={() => {
          setIsLimitsModal2DOpen(false);
          setLimitInitialNumber2D(undefined);
        }}
        initialNumber={limitInitialNumber2D}
      />

      {/* Unified Backup & Restore Modal */}
      <UnifiedBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
      />

      {/* Notifications Modal */}
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        onOpenForwardModal={handleOpenForwardModal}
        dealerMode={dealerMode}
      />

      {/* First-Time PIN & Business Setup Modal */}
      <FirstTimePinSetupModal
        isOpen={isFirstTimeSetupOpen}
        onCompleted={(modes, isDemo) => {
          setEnabledModes(modes);
          setIsFirstTimeSetupOpen(false);
          setIsAuthenticated(true);
          try {
            sessionStorage.setItem('rhmg_session_authenticated', 'true');
          } catch {
            // ignore
          }
          if (!isDemo) {
            const hasExistingData = (() => {
              const keysToCheck = [
                '2d_ledger_vouchers_v1',
                '2d_ledger_rounds_v1',
                '2d_ledger_forward_slips_v1',
                '3d_ledger_vouchers_v1',
                '3d_ledger_rounds_v1',
                '3d_ledger_forward_slips_v1',
                'football_ledger_slips_v1',
                'football_ledger_matches_v1',
                'football_ledger_forward_slips_v1',
                'shwe_mingalar_copied_raw_texts'
              ];
              return keysToCheck.some((k) => {
                try {
                  const raw = localStorage.getItem(k) || localStorage.getItem(`${k}_backup`);
                  if (!raw) return false;
                  const parsed = JSON.parse(raw);
                  return Array.isArray(parsed) && parsed.length > 0;
                } catch {
                  return false;
                }
              });
            })();
            if (!hasExistingData) {
              lottery3D.clearAllData();
              lottery2D.clearAllData();
              football.clearAllData();
            }
          }
        }}
      />

      {/* Security PIN Prompt Modal */}
      <PinPromptModal
        isOpen={isPinPromptOpen}
        onClose={() => setIsPinPromptOpen(false)}
        onSuccess={() => {
          setIsPinPromptOpen(false);
          setIsSettingsOpen(true);
        }}
      />

      {/* Previous Results & Winning Numbers Modal */}
      <PreviousResultsModal
        isOpen={isPreviousResultsOpen}
        onClose={() => setIsPreviousResultsOpen(false)}
        mode={dealerMode}
        onSelectRound3D={(roundId) => {
          if (roundId) lottery3D.setActiveRoundId(roundId);
          setActiveTab3D('ledger');
          setIsPreviousResultsOpen(false);
        }}
        onSelectRound2D={(roundId) => {
          if (roundId) lottery2D.setActiveRoundId(roundId);
          setActiveTab2D('ledger');
          setIsPreviousResultsOpen(false);
        }}
        onGoToWinningPayouts3D={() => {
          setActiveTab3D('winning');
          setIsPreviousResultsOpen(false);
        }}
        onGoToWinningPayouts2D={() => {
          setActiveTab2D('winning');
          setIsPreviousResultsOpen(false);
        }}
        onGoToFootballSlips={() => {
          setActiveTabFB('slips_list');
          setIsPreviousResultsOpen(false);
        }}
      />

      {/* Probability & Possibility Number Prediction Modal (3D & 2D) */}
      <NumberPredictionModal
        isOpen={isPredictionModalOpen}
        onClose={() => setIsPredictionModalOpen(false)}
        initialMode={dealerMode === '2d' ? '2d' : '3d'}
      />

      {/* Period Financial Statements & Profit/Loss Modal */}
      <FinancialStatementsModal
        isOpen={isStatementsOpen}
        onClose={() => {
          setIsStatementsOpen(false);
          setStatementInitialDate(undefined);
        }}
        initialMode={statementModalMode}
        initialDate={statementInitialDate}
      />

      {/* Telegram Orders & Bot Hub Modal */}
      {isTelegramHubOpen && (
        <TelegramOrdersHubModal
          isOpen={isTelegramHubOpen}
          onClose={() => setIsTelegramHubOpen(false)}
        />
      )}

      {/* Help Modal */}
      <HelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />

      {/* Command Rules & Betting Syntax Modal */}
      {isCommandRulesOpen && (
        <CommandRulesModal
          isOpen={isCommandRulesOpen}
          onClose={() => setIsCommandRulesOpen(false)}
          activeMode={dealerMode}
          onApplyToActiveCart={(mode, items) => {
            if (Array.isArray(items) && items.length > 0) {
              setExternalCartInjection({
                nonce: Date.now(),
                mode,
                items
              });
            }
            setDealerMode(mode);
            if (mode === '2d') {
              setActiveTab2D('sales');
            } else if (mode === '3d') {
              setActiveTab3D('sales');
            } else {
              setActiveTabFB('slip_entry');
            }
            setIsCommandRulesOpen(false);
          }}
        />
      )}

      {/* Copied Raw Texts Isolated Archive Modal */}
      <RawTextClipsModal
        isOpen={isRawClipsModalOpen}
        onClose={() => {
          setIsRawClipsModalOpen(false);
          setFocusedClipTarget(null);
        }}
        activeRoundName3D={lottery3D.activeRound ? (lottery3D.activeRound.name || `${lottery3D.activeRound.drawDate}`) : 'အိုးစည်လေး ပွဲစဉ်'}
        activeRoundName2D={lottery2D.activeRound ? (lottery2D.activeRound.name || `${lottery2D.activeRound.drawDate} ဇီးကွက်`) : 'ဇီးကွက် ပွဲစဉ်'}
        currentDealerMode={dealerMode}
        onNavigateToVoucher={handleNavigateToVoucher}
        focusedClipRequest={focusedClipTarget}
      />

      {/* Offline Status Badge */}
      <OfflineIndicator />

      {/* Double Back Exit Toast Banner for Mobile/Tablet */}
      {showExitToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white px-5 py-3 rounded-2xl border border-slate-700 shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold shrink-0">
            <LogOut className="w-4 h-4" />
          </div>
          <div>
            <span className="text-xs font-black block">အက်ပ်မှ ထွက်ရန်</span>
            <span className="text-[11px] text-slate-300">
              နောက်သို့ (Back) ၂ စက္ကန့်အတွင်း အမြန် ၂ ချက် နှိပ်ပါ
            </span>
          </div>
        </div>
      )}
    </div>
  );
}


function MigrationGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const safetyTimer = setTimeout(() => {
      if (active) setReady(true);
    }, 2500);

    (async () => {
      try {
        await runIdMigration();
      } catch (err) {
        console.warn('[MigrationGate] runIdMigration warning:', err);
      }
      try {
        await runPhonePurgeMigration();
      } catch (err) {
        console.warn('[MigrationGate] runPhonePurgeMigration warning:', err);
      }
      try {
        await healMigratedReferencesAndBackups();
      } catch (err) {
        console.warn('[MigrationGate] healMigratedReferencesAndBackups warning:', err);
      }
      clearTimeout(safetyTimer);
      if (active) setReady(true);
    })();
    return () => {
      active = false;
      clearTimeout(safetyTimer);
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-4 shadow-sm text-center space-y-1">
          <div className="text-sm font-black text-slate-800">ရွှေမင်္ဂလာ စာရင်းစနစ်</div>
          <div className="text-xs text-slate-500">ဒေတာများ စစ်ဆေးပြင်ဆင်နေပါသည်...</div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown) {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error || 'Unknown error'),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[RootErrorBoundary] Caught runtime error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-6 shadow-sm text-center space-y-3">
            <div className="text-base font-black text-slate-800">ရွှေမင်္ဂလာ စာရင်းစနစ်</div>
            <div className="text-xs text-rose-600 break-words">
              စနစ်ဖွင့်ရာတွင် အမှားတစ်ခု ဖြစ်ပေါ်နေပါသည်{this.state.message ? `: ${this.state.message}` : ''}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
            >
              ပြန်လည်ဖွင့်မည်
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <RootErrorBoundary>
      <MigrationGate>
        <PeriodProvider>
          <LotteryProvider>
            <TwoDLotteryProvider>
              <FootballProvider>
                <AppContent />
              </FootballProvider>
            </TwoDLotteryProvider>
          </LotteryProvider>
        </PeriodProvider>
      </MigrationGate>
    </RootErrorBoundary>
  );
}


