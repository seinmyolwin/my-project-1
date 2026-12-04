import React, { useState, useEffect } from 'react';
import { ShieldCheck, Lock, CheckCircle2, Layers, ArrowRight, KeyRound, Sparkles, Play, Trash2, AlertTriangle, History } from 'lucide-react';
import { saveOwnerPin, saveEnabledModes, EnabledModes } from '../utils/securityUtils';
import { AppLogo } from './AppLogo';
import {
  listRestorePoints,
  summarizeKeysMap,
  listLocalEmergencySnapshots,
  detectRecoverableBackupMirrors
} from '../utils/restorePoints';
import { EmergencyRestoreExplorer } from './EmergencyRestoreExplorer';
import { BackupFileImportTrigger } from './BackupFileImportModal';

interface FirstTimePinSetupModalProps {
  isOpen: boolean;
  onCompleted: (modes: EnabledModes, isDemo: boolean) => void;
}

export const FirstTimePinSetupModal: React.FC<FirstTimePinSetupModalProps> = ({
  isOpen,
  onCompleted
}) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [recoverableRecordsCount, setRecoverableRecordsCount] = useState(0);
  const [isRestoreExplorerOpen, setIsRestoreExplorerOpen] = useState(false);

  // Selected Modes Setup
  const [modes, setModes] = useState<EnabledModes>({
    '3d': true,
    '2d': true,
    'football': true
  });

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    (async () => {
      try {
        const [points, snaps, mirrors] = await Promise.all([
          listRestorePoints(),
          Promise.resolve(listLocalEmergencySnapshots()),
          Promise.resolve(detectRecoverableBackupMirrors())
        ]);
        let maxCount = 0;
        for (const p of points) {
          const sum = summarizeKeysMap(p.keys || {});
          if (sum.totalLedgerRecords > maxCount) maxCount = sum.totalLedgerRecords;
        }
        for (const s of snaps) {
          if (s.summary.totalLedgerRecords > maxCount) maxCount = s.summary.totalLedgerRecords;
        }
        for (const m of mirrors) {
          maxCount = Math.max(maxCount, m.backupCount);
        }
        if (active) setRecoverableRecordsCount(maxCount);
      } catch {
        // ignore
      }
    })();
    return () => { active = false; };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleToggleMode = (key: keyof EnabledModes) => {
    setModes(prev => {
      const next = { ...prev, [key]: !prev[key] };
      // Ensure at least 1 mode is active
      if (!next['3d'] && !next['2d'] && !next['football']) {
        return prev;
      }
      return next;
    });
  };

  const validateAndProceed = (isDemo: boolean) => {
    setErrorMsg('');

    const cleanPin = pin.trim().replace(/\D/g, '');
    if (cleanPin.length !== 6) {
      setErrorMsg('Password သည် ဂဏန်း ၆ လုံး (0-9) စိတ်ကြိုက် အတိအကျ ဖြစ်ရပါမည်');
      return;
    }

    if (cleanPin !== confirmPin.trim().replace(/\D/g, '')) {
      setErrorMsg('Password နှစ်ခု တူညီမှု မရှိပါ! ပြန်လည်စစ်ဆေးပါ');
      return;
    }

    const pinSaved = saveOwnerPin(pin.trim());
    if (!pinSaved) {
      setErrorMsg('Password သိမ်းဆည်းရာတွင် အမှားအယွင်း ရှိနေပါသည်');
      return;
    }

    saveEnabledModes(modes);
    onCompleted(modes, isDemo);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[95vh] flex flex-col justify-between">
        
        {/* Header - Compact */}
        <div className="bg-slate-900 text-white p-3.5 sm:p-4 border-b border-slate-800 text-center relative shrink-0">
          <div className="flex justify-center mb-1.5">
            <AppLogo size="sm" />
          </div>
          <h2 className="text-base font-black tracking-tight text-white">
            ရွှေမင်္ဂလာ စာရင်းစီမံခန့်ခွဲမှုစနစ်
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            ပိုင်ရှင် လုံခြုံရေး PIN (၆ လုံး) နှင့် စီမံမည့် လိုင်းများကို သတ်မှတ်ပါ
          </p>
        </div>

        {/* Form Body */}
        <div className="p-3.5 sm:p-4 space-y-3 overflow-y-auto text-xs">
          
          {recoverableRecordsCount > 0 && (
            <div className="bg-amber-50 border-2 border-amber-400 rounded-xl p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-amber-950 font-black text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>စက်တွင်း၌ ယခင်စာရင်းဒေတာ ({recoverableRecordsCount} ခု) Restore Point တွေ့ရှိထားပါသည်!</span>
              </div>
              <p className="text-[11px] text-amber-900 leading-snug">
                အောက်ပါ "စတင်အသုံးပြုမည်" ခလုတ်ကို မနှိပ်မီ ယခင်ဒေတာများကို အရင်စစ်ဆေးပြန်ယူနိုင်ပါသည်။
              </p>
              <button
                type="button"
                onClick={() => setIsRestoreExplorerOpen(true)}
                className="w-full py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>ယခင် Restore Points များမှ ပြန်ယူမည်</span>
              </button>
            </div>
          )}

          <BackupFileImportTrigger
            buttonLabel="အရင်ဗားရှင်း Backup ဖိုင် (.rhmg / .json) ပြန်သွင်းမည်"
            subLabel="ဖုန်းဟောင်းမှ Backup ဖိုင်ရှိပါက ဤနေရာမှ တိုက်ရိုက်ပြန်သွင်းနိုင်ပါသည်"
            variant="light"
          />

          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold rounded-xl p-2.5 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-ping shrink-0"></span>
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Section 1: Business Modes Selection */}
          <div className="space-y-1.5">
            <label className="block text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-600" />
              <span>၁။ ဆောင်ရွက်မည့် စာရင်းလိုင်းများ ရွေးချယ်ရန်:</span>
            </label>

            <div className="grid grid-cols-1 gap-1.5">
              {/* Mode 3D */}
              <button
                type="button"
                onClick={() => handleToggleMode('3d')}
                className={`p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                  modes['3d']
                    ? 'border-indigo-600 bg-indigo-50/60 text-indigo-950 font-bold shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center ${
                    modes['3d'] ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-500'
                  }`}>
                    L-1
                  </span>
                  <div className="text-left leading-tight">
                    <span className="text-xs font-black block">အိုးစည်လေး (3D)</span>
                    <span className="text-[10px] text-slate-500">၃ လုံး စာရင်းသွင်းခြင်းနှင့် နေ့စဉ်ချုပ်</span>
                  </div>
                </div>
                <div className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                  modes['3d'] ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white'
                }`}>
                  {modes['3d'] && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </button>

              {/* Mode 2D */}
              <button
                type="button"
                onClick={() => handleToggleMode('2d')}
                className={`p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                  modes['2d']
                    ? 'border-teal-600 bg-teal-50/60 text-teal-950 font-bold shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center ${
                    modes['2d'] ? 'bg-teal-600 text-white' : 'bg-slate-200 text-slate-500'
                  }`}>
                    L-2
                  </span>
                  <div className="text-left leading-tight">
                    <span className="text-xs font-black block">ဇီးကွက် (2D)</span>
                    <span className="text-[10px] text-slate-500">၂ လုံး မနက်/ညနေ စာရင်းသွင်းခြင်း</span>
                  </div>
                </div>
                <div className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                  modes['2d'] ? 'bg-teal-600 border-teal-600 text-white' : 'border-slate-300 bg-white'
                }`}>
                  {modes['2d'] && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </button>

              {/* Mode Football */}
              <button
                type="button"
                onClick={() => handleToggleMode('football')}
                className={`p-2.5 rounded-xl border transition-all flex items-center justify-between cursor-pointer ${
                  modes['football']
                    ? 'border-emerald-600 bg-emerald-50/60 text-emerald-950 font-bold shadow-2xs'
                    : 'border-slate-200 bg-slate-50 text-slate-400 opacity-60'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center ${
                    modes['football'] ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                  }`}>
                    L-3
                  </span>
                  <div className="text-left leading-tight">
                    <span className="text-xs font-black block">ပစ်တိုင်းထောင် (အားကစား)</span>
                    <span className="text-[10px] text-slate-500">ပွဲစဉ်များနှင့် စာရင်းမှတ်တမ်း</span>
                  </div>
                </div>
                <div className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                  modes['football'] ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
                }`}>
                  {modes['football'] && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </button>
            </div>
          </div>

          {/* Section 2: Owner Password */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="block text-xs font-black text-slate-800 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
              <span>၂။ ဆက်တင်ဝင်ရောက်ရန် သီးသန့် Password/PIN သတ်မှတ်ရန်:</span>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Password အသစ် (၆ လုံး):
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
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
                  placeholder="ဂဏန်း ၆ လုံး"
                  className="w-full bg-slate-50 focus:bg-white border-2 border-slate-300 focus:border-indigo-600 rounded-xl px-2.5 py-1.5 text-base font-black font-mono tracking-wider text-center text-slate-900 outline-none transition-all shadow-2xs"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  အတည်ပြုပါ (၆ လုံး):
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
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
                  placeholder="အတည်ပြုပါ"
                  className="w-full bg-slate-50 focus:bg-white border-2 border-slate-300 focus:border-indigo-600 rounded-xl px-2.5 py-1.5 text-base font-black font-mono tracking-wider text-center text-slate-900 outline-none transition-all shadow-2xs"
                  required
                />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 leading-tight">
              * ပိုင်ရှင်စိတ်ကြိုက် ဂဏန်း ၆ လုံး သတ်မှတ်နိုင်ပါသည်။ ၁၂၃၄၅၆ ကို အသေမထားဘဲ မိမိသီးသန့် Password အဖြစ် ထားရှိပါ။
            </p>
          </div>

          {/* Action Buttons: 1. Production Start (0 Clean Data) vs 2. Demo Try */}
          <div className="pt-2 border-t border-slate-100 space-y-2">
            <button
              type="button"
              onClick={() => validateAndProceed(false)}
              className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-black text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-100" />
              <span>စတင်အသုံးပြုမည် (နမူနာဒေတာအားလုံး ဖျက်ပြီး အသစ်စတင်မည်)</span>
            </button>

            <button
              type="button"
              onClick={() => validateAndProceed(true)}
              className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-indigo-600" />
              <span>အစမ်းသုံးမည် (နမူနာဒေတာများဖြင့် စမ်းသပ်ကြည့်ရှုမည်)</span>
            </button>
          </div>

        </div>
      </div>

      <EmergencyRestoreExplorer
        isOpen={isRestoreExplorerOpen}
        onClose={() => setIsRestoreExplorerOpen(false)}
      />
    </div>
  );
};
