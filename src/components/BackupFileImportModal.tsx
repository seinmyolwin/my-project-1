import React, { useRef, useState } from 'react';
import { Upload, Lock, AlertCircle, CheckCircle2, FileArchive } from 'lucide-react';
import {
  inspectSecureMasterBackup,
  restoreSecureMasterBackup,
  executeSecureMasterRestoreV2
} from '../utils/backupUtils';
import type { BackupV2Inspection, RestoreMode } from '../utils/backupSyncV2';
import {
  getStoredOwnerPin,
  hasOwnerPassword,
  saveOwnerPassword,
  isValidSixDigitPin
} from '../utils/securityUtils';
import { V2RestoreConfirmModal } from './V2RestoreConfirmModal';

interface BackupFileImportTriggerProps {
  buttonLabel?: string;
  subLabel?: string;
  variant?: 'dark' | 'light';
  onStatusMessage?: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export const BackupFileImportTrigger: React.FC<BackupFileImportTriggerProps> = ({
  buttonLabel = 'အရင် Backup ဖိုင် (.rhmg / .json) ပြန်သွင်းမည်',
  subLabel = 'ဖုန်း/စက်ဟောင်းမှ ထုတ်ယူထားသော Backup ဖိုင်ကို ရွေးချယ်ပါ',
  variant = 'light',
  onStatusMessage
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [pendingFileContent, setPendingFileContent] = useState<string | null>(null);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [inlineMsg, setInlineMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [v2Pending, setV2Pending] = useState<{
    json: string;
    inspection: BackupV2Inspection;
    usedPin?: string;
  } | null>(null);
  const [isExecutingV2, setIsExecutingV2] = useState(false);
  const [v2RestoreError, setV2RestoreError] = useState<string | null>(null);

  const reportMsg = (type: 'success' | 'error', text: string) => {
    setInlineMsg({ type, text });
    onStatusMessage?.({ type, text });
  };

  const finalizePinAndSession = (usedPin?: string) => {
    if (!hasOwnerPassword() && usedPin && isValidSixDigitPin(usedPin)) {
      saveOwnerPassword(usedPin);
      try {
        sessionStorage.setItem('rhmg_session_authenticated', 'true');
      } catch {
        // ignore
      }
    } else if (hasOwnerPassword()) {
      try {
        sessionStorage.setItem('rhmg_session_authenticated', 'true');
      } catch {
        // ignore
      }
    }
  };

  const processBackupContent = async (
    content: string,
    pinToTry: string,
    isRetryFromPrompt: boolean = false
  ) => {
    setIsDecrypting(true);
    try {
      const inspected = await inspectSecureMasterBackup(content, pinToTry);
      if (inspected.requiresPin) {
        setPendingFileContent(content);
        if (!isRetryFromPrompt) {
          setPinInput('');
          setPinError(null);
        } else {
          setPinError(inspected.message);
        }
        setIsPinModalOpen(true);
        return;
      }

      if (!inspected.success) {
        const errText = inspected.message || 'ဖိုင်ဖတ်ရှုမှု မအောင်မြင်ပါ';
        if (isRetryFromPrompt) {
          setPinError(errText);
        } else {
          reportMsg('error', errText);
        }
        return;
      }

      if (inspected.isV2 && inspected.v2Json && inspected.v2Inspection) {
        setIsPinModalOpen(false);
        setPendingFileContent(null);
        setV2RestoreError(null);
        setV2Pending({
          json: inspected.v2Json,
          inspection: inspected.v2Inspection,
          usedPin: inspected.usedPin ?? pinToTry
        });
        return;
      }

      const payloadToRestore = inspected.legacyJson || content;
      const effectivePin = inspected.usedPin ?? pinToTry;
      const result = await restoreSecureMasterBackup(payloadToRestore, effectivePin);
      if (result.success) {
        setIsPinModalOpen(false);
        setPendingFileContent(null);
        finalizePinAndSession(effectivePin);
        reportMsg('success', `${result.message}။ အက်ပ်အား ပြန်လည်ဖွင့်ပေးနေပါသည်...`);
        setTimeout(() => window.location.reload(), 1200);
      } else if (result.requiresPin) {
        setPendingFileContent(content);
        setPinError(result.message);
        setIsPinModalOpen(true);
      } else {
        const errText = result.message || 'ဖိုင်ဖတ်ရှုမှု မအောင်မြင်ပါ';
        if (isRetryFromPrompt) {
          setPinError(errText);
        } else {
          reportMsg('error', errText);
        }
      }
    } finally {
      setIsDecrypting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setInlineMsg(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = (event.target?.result as string) || '';
        await processBackupContent(content, getStoredOwnerPin(), false);
      } catch {
        reportMsg('error', 'Backup ဖိုင်ဖတ်ရှုရာတွင် အမှားအယွင်း ဖြစ်ပေါ်ပါသည်');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleConfirmPin = async () => {
    if (!pendingFileContent || isDecrypting) return;
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setPinError('Backup Password ရိုက်ထည့်ပါ');
      return;
    }
    await processBackupContent(pendingFileContent, trimmed, true);
  };

  const handleConfirmV2 = async (mode: RestoreMode) => {
    if (!v2Pending) return;
    setIsExecutingV2(true);
    setV2RestoreError(null);
    try {
      const res = await executeSecureMasterRestoreV2(v2Pending.json, mode);
      if (res.success) {
        finalizePinAndSession(v2Pending.usedPin);
        setV2Pending(null);
        reportMsg('success', `${res.message}။ အက်ပ်အား ပြန်လည်ဖွင့်ပေးနေပါသည်...`);
        setTimeout(() => window.location.reload(), 1200);
      } else {
        const msg = res.message || 'Restore ပြုလုပ်မှု မအောင်မြင်ပါ';
        setV2RestoreError(msg);
        reportMsg('error', msg);
        setIsExecutingV2(false);
      }
    } catch (err: any) {
      const msg = err?.message || 'Restore ပြုလုပ်မှု မအောင်မြင်ပါ';
      setV2RestoreError(msg);
      reportMsg('error', msg);
      setIsExecutingV2(false);
    }
  };

  const isDark = variant === 'dark';

  return (
    <div className="space-y-2 w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept=".rhmg,.json,.txt,.dat,text/plain,application/json"
        onChange={handleFileChange}
        className="hidden"
      />

      <button
        type="button"
        disabled={isDecrypting}
        onClick={() => fileInputRef.current?.click()}
        className={`w-full p-2.5 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98 disabled:opacity-50 ${
          isDark
            ? 'bg-indigo-950/60 hover:bg-indigo-900/70 border-indigo-500/40 text-indigo-200'
            : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-300 text-indigo-950'
        }`}
      >
        {isDecrypting ? (
          <>
            <FileArchive className="w-4 h-4 animate-pulse shrink-0" />
            <span>Backup ဖိုင် စစ်ဆေးနေပါသည်...</span>
          </>
        ) : (
          <>
            <Upload className="w-4 h-4 shrink-0" />
            <div className="text-left leading-tight">
              <span className="block font-black">{buttonLabel}</span>
              <span className={`block text-[10px] font-normal ${isDark ? 'text-indigo-300/80' : 'text-indigo-700'}`}>
                {subLabel}
              </span>
            </div>
          </>
        )}
      </button>

      {inlineMsg && (
        <div
          className={`p-2 rounded-xl text-[11px] font-bold flex items-start gap-1.5 ${
            inlineMsg.type === 'error'
              ? isDark
                ? 'bg-rose-950/80 border border-rose-700 text-rose-200'
                : 'bg-rose-50 border border-rose-200 text-rose-800'
              : isDark
              ? 'bg-emerald-950/80 border border-emerald-700 text-emerald-200'
              : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
          }`}
        >
          {inlineMsg.type === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>{inlineMsg.text}</span>
        </div>
      )}

      {isPinModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-sm w-full p-5 text-white shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-black text-sm text-white">Backup Password ရိုက်ထည့်ပါ</h4>
                <p className="text-[11px] text-slate-400">
                  ဖိုင်ထုတ်ယူစဉ်က သတ်မှတ်ခဲ့သော Password (ဂဏန်း ၆ လုံး သို့မဟုတ် စာသား)
                </p>
              </div>
            </div>

            {pinError && (
              <div className="p-2.5 bg-rose-950/90 border border-rose-700 text-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-300">
                လျှို့ဝှက်နံပါတ် (Backup Password):
              </label>
              <input
                type="password"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmPin();
                }}
                placeholder="Password ရိုက်ထည့်ပါ"
                className="w-full bg-slate-800 border-2 border-slate-700 focus:border-indigo-500 rounded-2xl p-2.5 text-center font-mono font-black text-lg tracking-widest text-white outline-none shadow-inner"
                autoFocus
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isDecrypting}
                onClick={() => {
                  setIsPinModalOpen(false);
                  setPendingFileContent(null);
                  setPinInput('');
                  setPinError(null);
                }}
                className="flex-1 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 font-bold text-xs rounded-xl cursor-pointer"
              >
                မသွင်းတော့ပါ
              </button>
              <button
                type="button"
                onClick={handleConfirmPin}
                disabled={pinInput.trim().length === 0 || isDecrypting}
                className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs rounded-xl shadow-md cursor-pointer"
              >
                {isDecrypting ? 'စစ်ဆေးနေပါသည်...' : 'အတည်ပြု သွင်းမည်'}
              </button>
            </div>
          </div>
        </div>
      )}

      <V2RestoreConfirmModal
        isOpen={!!v2Pending}
        inspection={v2Pending?.inspection || null}
        isRestoring={isExecutingV2}
        errorMessage={v2RestoreError}
        onCancel={() => {
          setV2Pending(null);
          setV2RestoreError(null);
        }}
        onConfirm={handleConfirmV2}
      />
    </div>
  );
};
