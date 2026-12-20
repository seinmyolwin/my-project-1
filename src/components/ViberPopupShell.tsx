import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  PictureInPicture2,
  X,
  Printer,
  CheckCircle2,
  Maximize2,
  Layers,
  FileText,
  Receipt
} from 'lucide-react';
import { BookieMode, DrawRound, TwoDDrawRound } from '../types';
import { EnabledModes } from '../utils/securityUtils';

interface DocumentPictureInPictureApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

export function isDocumentPiPSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.documentPictureInPicture?.requestWindow === 'function'
  );
}

function copyStylesToWindow(sourceDoc: Document, targetDoc: Document) {
  targetDoc.head.innerHTML = '';

  const titleEl = targetDoc.createElement('title');
  titleEl.textContent = 'ရွှေမင်္ဂလာ — Viber Pop-up';
  targetDoc.head.appendChild(titleEl);

  // Copy stylesheets and style tags (Tailwind, Google Fonts, etc.)
  const nodes = sourceDoc.head.querySelectorAll('link[rel="stylesheet"], style');
  nodes.forEach((node) => {
    try {
      const cloned = node.cloneNode(true) as HTMLElement;
      targetDoc.head.appendChild(cloned);
    } catch {
      // ignore unreadable stylesheet nodes
    }
  });

  // Fallback for CSS rules inserted via CSSOM without textContent
  Array.from(sourceDoc.styleSheets).forEach((sheet) => {
    try {
      if (!sheet.href && sheet.ownerNode instanceof HTMLStyleElement && !sheet.ownerNode.textContent?.trim()) {
        const cssText = Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
        if (cssText) {
          const styleEl = targetDoc.createElement('style');
          styleEl.textContent = cssText;
          targetDoc.head.appendChild(styleEl);
        }
      }
    } catch {
      // cross-origin stylesheet cannot be read via cssRules; link tag already cloned
    }
  });

  targetDoc.documentElement.className = sourceDoc.documentElement.className;
  targetDoc.body.className = `${sourceDoc.body.className} bg-slate-50 text-slate-900 antialiased m-0 p-0`;
}

export function useViberFloatingWindow() {
  const pipWindowRef = useRef<Window | null>(null);
  const styleObserverRef = useRef<MutationObserver | null>(null);
  const [pipMountNode, setPipMountNode] = useState<HTMLElement | null>(null);
  const [isMiniMode, setIsMiniMode] = useState<boolean>(false);

  const cleanupPip = useCallback(() => {
    if (styleObserverRef.current) {
      styleObserverRef.current.disconnect();
      styleObserverRef.current = null;
    }
    pipWindowRef.current = null;
    setPipMountNode(null);
  }, []);

  const closePopup = useCallback(() => {
    const win = pipWindowRef.current;
    cleanupPip();
    setIsMiniMode(false);
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // ignore
      }
    }
  }, [cleanupPip]);

  const openPopup = useCallback(async () => {
    // If PiP is already open, focus it (or close if user toggles)
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.focus();
        return 'pip' as const;
      } catch {
        cleanupPip();
      }
    }

    if (isMiniMode) {
      setIsMiniMode(false);
      return 'closed' as const;
    }

    if (isDocumentPiPSupported()) {
      try {
        const pipWin = await window.documentPictureInPicture!.requestWindow({
          width: 440,
          height: 700
        });
        pipWindowRef.current = pipWin;
        copyStylesToWindow(document, pipWin.document);

        // Mirror any dynamically added styles (e.g. dev mode HMR/chunk styles) without flashing existing ones
        const observer = new MutationObserver((mutations) => {
          const currentPip = pipWindowRef.current;
          if (!currentPip || currentPip.closed) return;
          for (const mutation of mutations) {
            mutation.addedNodes.forEach((node) => {
              if (
                node instanceof HTMLElement &&
                (node.tagName === 'STYLE' ||
                  (node.tagName === 'LINK' && (node as HTMLLinkElement).rel === 'stylesheet'))
              ) {
                try {
                  currentPip.document.head.appendChild(node.cloneNode(true));
                } catch {
                  // ignore
                }
              }
            });
          }
        });
        observer.observe(document.head, { childList: true });
        styleObserverRef.current = observer;

        pipWin.document.body.innerHTML = '';
        const mount = pipWin.document.createElement('div');
        mount.id = 'viber-pip-root';
        mount.className = 'min-h-screen bg-slate-50 text-slate-900';
        pipWin.document.body.appendChild(mount);

        pipWin.addEventListener('pagehide', () => {
          cleanupPip();
        });

        setIsMiniMode(false);
        setPipMountNode(mount);
        return 'pip' as const;
      } catch {
        // Blocked in iframe or unsupported on current device/browser -> smooth fallback to Compact Mini Mode
      }
    }

    setIsMiniMode(true);
    return 'mini' as const;
  }, [cleanupPip, isMiniMode]);

  useEffect(() => {
    return () => {
      if (styleObserverRef.current) {
        styleObserverRef.current.disconnect();
      }
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        try {
          pipWindowRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    pipMountNode,
    isPipOpen: Boolean(pipMountNode),
    isMiniMode,
    isViberActive: Boolean(pipMountNode) || isMiniMode,
    openPopup,
    closePopup
  };
}

interface ViberMiniBarProps {
  dealerMode: BookieMode;
  onSelectMode: (mode: '3d' | '2d') => void;
  enabledModes: EnabledModes;
  rounds3D: DrawRound[];
  activeRoundId3D: string;
  onSelectRound3D: (id: string) => void;
  rounds2D: TwoDDrawRound[];
  activeRoundId2D: string;
  onSelectRound2D: (id: string) => void;
  isPipWindow: boolean;
  lastSavedVoucherLabel?: string | null;
  onClickLastSavedVoucher?: () => void;
  onClose: () => void;
}

export const ViberMiniBar: React.FC<ViberMiniBarProps> = ({
  dealerMode,
  onSelectMode,
  enabledModes,
  rounds3D,
  activeRoundId3D,
  onSelectRound3D,
  rounds2D,
  activeRoundId2D,
  onSelectRound2D,
  isPipWindow,
  lastSavedVoucherLabel,
  onClickLastSavedVoucher,
  onClose
}) => {
  const activeMode = dealerMode === '3d' ? '3d' : '2d';

  return (
    <div className="bg-slate-900 text-white px-2.5 py-2 border-b border-slate-800 sticky top-0 z-40 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {/* Left: Mode Toggle + Active Round Selector */}
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-800 rounded-xl border border-slate-700 shrink-0">
            {enabledModes['3d'] && (
              <button
                type="button"
                onClick={() => onSelectMode('3d')}
                className={`px-2 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 ${
                  activeMode === '3d'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-300 shrink-0" />
                <span>အိုးစည်လေး</span>
              </button>
            )}
            {enabledModes['2d'] && (
              <button
                type="button"
                onClick={() => onSelectMode('2d')}
                className={`px-2 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer flex items-center gap-1 ${
                  activeMode === '2d'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-teal-300 shrink-0" />
                <span>ဇီးကွက်</span>
              </button>
            )}
          </div>

          {activeMode === '3d' ? (
            <select
              value={activeRoundId3D}
              onChange={(e) => onSelectRound3D(e.target.value)}
              aria-label="အိုးစည်လေး ပွဲစဉ်ရွေးရန်"
              className="bg-slate-800 border border-slate-700 text-slate-100 text-[11px] font-bold rounded-lg px-2 py-1 outline-none cursor-pointer max-w-[140px]"
            >
              {rounds3D.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.status === 'open' ? '●' : ''}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={activeRoundId2D}
              onChange={(e) => onSelectRound2D(e.target.value)}
              aria-label="ဇီးကွက် ပွဲစဉ်ရွေးရန်"
              className="bg-slate-800 border border-slate-700 text-slate-100 text-[11px] font-bold rounded-lg px-2 py-1 outline-none cursor-pointer max-w-[140px]"
            >
              {rounds2D.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.status === 'open' ? '●' : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Right: Last Saved Voucher + Close */}
        <div className="flex items-center gap-1.5 shrink-0">
          {lastSavedVoucherLabel && onClickLastSavedVoucher && (
            <button
              type="button"
              onClick={onClickLastSavedVoucher}
              className="px-2 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
              title="နောက်ဆုံးသိမ်းထားသော ဘောင်ချာကို ကြည့်/Print ထုတ်ရန်"
            >
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span className="max-w-[88px] truncate">{lastSavedVoucherLabel}</span>
              <Printer className="w-3 h-3 shrink-0 opacity-90" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-600/90 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
            title={isPipWindow ? 'Pop-up ပိတ်မည်' : 'ပုံမှန်မြင်ကွင်းသို့ ပြန်မည်'}
          >
            {isPipWindow ? <X className="w-3.5 h-3.5" /> : <Maximize2 className="w-3 h-3" />}
            <span>{isPipWindow ? 'ပိတ်' : 'ပုံမှန်'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface ViberPipMainNoticeProps {
  dealerMode: BookieMode;
  onGoToLedger: () => void;
  onGoToVouchers: () => void;
  onOpenRawClips: () => void;
  onClosePopup: () => void;
}

export const ViberPipMainNotice: React.FC<ViberPipMainNoticeProps> = ({
  dealerMode,
  onGoToLedger,
  onGoToVouchers,
  onOpenRawClips,
  onClosePopup
}) => {
  return (
    <div className="max-w-2xl mx-auto px-3 py-8">
      <div className="bg-white border-2 border-violet-200 rounded-3xl p-6 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center mx-auto">
          <PictureInPicture2 className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base sm:text-lg font-black text-slate-900">
            Viber Floating Pop-up ဖွင့်ထားပါသည်
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Pop-up Window ထဲမှ ရိုက်ထည့်သိမ်းဆည်းသည့် {dealerMode === '3d' ? 'အိုးစည်လေး' : 'ဇီးကွက်'} ဂဏန်းများ၊
            မူရင်းစာသား (Raw Text Archive) နှင့် ဘောင်ချာများအားလုံး မူရင်း App အတိုင်း ဤနေရာတွင် တိုက်ရိုက်ဝင်ရောက်နေပါသည်။
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={onGoToLedger}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-indigo-600" />
            <span>စာရင်းချုပ် ကြည့်ရန်</span>
          </button>
          <button
            type="button"
            onClick={onGoToVouchers}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5 text-emerald-600" />
            <span>ဘောင်ချာများ ကြည့်ရန်</span>
          </button>
          <button
            type="button"
            onClick={onOpenRawClips}
            className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-amber-600" />
            <span>မူရင်းစာသားများ</span>
          </button>
        </div>

        <div className="pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClosePopup}
            className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black cursor-pointer shadow-xs"
          >
            Pop-up ပိတ်၍ ဤစာမျက်နှာတွင် ပြန်သုံးမည်
          </button>
        </div>
      </div>
    </div>
  );
};
