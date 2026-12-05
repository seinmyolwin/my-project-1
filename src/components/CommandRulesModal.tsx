/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { useSwipeGesture } from '../hooks/useSwipeGesture';
import {
  X,
  BookOpen,
  Sparkles,
  Layers,
  Trophy,
  Copy,
  Check,
  Plus,
  Trash2,
  Terminal,
  PlayCircle,
  CheckCircle2,
  RotateCcw,
  Info,
  AlertTriangle,
  Edit3,
  Power,
  ShoppingCart
} from 'lucide-react';
import {
  CommandRule,
  CommandRuleModule,
  CustomRuleActionType,
  loadCommandRules,
  saveCommandRules,
  resetCommandRulesToDefault,
  applyCustomAliasRules,
  parseTargetNumbersForModule,
  extractCustomRuleTrigger,
  getRuleQuickTestInput,
  tryExpandCustomNumberSetRule
} from '../utils/commandRulesUtils';
import { parseTwoDBatchInput } from '../utils/twoDLotteryUtils';
import { parseQuickBetText, formatAmount, convertMyanmarToEnglishDigits } from '../utils/lotteryUtils';
import { BookieMode } from '../types';
import { generateUUID } from '../utils/restorePoints';

interface CommandRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeMode?: BookieMode;
  onApplyToActiveCart?: (mode: BookieMode, payload: any) => void;
}

export const CommandRulesModal: React.FC<CommandRulesModalProps> = ({
  isOpen,
  onClose,
  activeMode = '2d',
  onApplyToActiveCart
}) => {
  const [activeTab, setActiveTab] = useState<'2d' | '3d' | 'football' | 'custom'>(
    activeMode === 'football' ? 'football' : activeMode === '3d' ? '3d' : '2d'
  );

  useEffect(() => {
    if (isOpen) {
      setActiveTab(activeMode === 'football' ? 'football' : activeMode === '3d' ? '3d' : '2d');
      setRules(loadCommandRules());
    }
  }, [isOpen, activeMode]);

  const ruleTabs = ['2d', '3d', 'football', 'custom'] as const;
  const handleRuleSwipeLeft = () => {
    const idx = ruleTabs.indexOf(activeTab);
    if (idx !== -1 && idx < ruleTabs.length - 1) setActiveTab(ruleTabs[idx + 1]);
  };
  const handleRuleSwipeRight = () => {
    const idx = ruleTabs.indexOf(activeTab);
    if (idx > 0) setActiveTab(ruleTabs[idx - 1]);
  };
  const ruleSwipeHandlers = useSwipeGesture({
    onSwipeLeft: handleRuleSwipeLeft,
    onSwipeRight: handleRuleSwipeRight,
    threshold: 45
  });

  const [rules, setRules] = useState<CommandRule[]>(() => loadCommandRules());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appliedToast, setAppliedToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Module-specific playground/test inputs & confirmation states
  const [input2d, setInput2d] = useState<string>('');
  const [confirmed2d, setConfirmed2d] = useState<boolean>(() => {
    try { return localStorage.getItem('is_2d_rule_confirmed') === 'true'; } catch { return false; }
  });

  const [input3d, setInput3d] = useState<string>('');
  const [confirmed3d, setConfirmed3d] = useState<boolean>(() => {
    try { return localStorage.getItem('is_3d_rule_confirmed') === 'true'; } catch { return false; }
  });

  const [inputFb, setInputFb] = useState<string>('');
  const [confirmedFb, setConfirmedFb] = useState<boolean>(() => {
    try { return localStorage.getItem('is_fb_rule_confirmed') === 'true'; } catch { return false; }
  });

  // Custom rule form modal/drawer (supports create + edit)
  const [isAddRuleOpen, setIsAddRuleOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleModule, setNewRuleModule] = useState<CommandRuleModule>(
    activeMode === 'football' ? 'football' : activeMode === '3d' ? '3d' : '2d'
  );
  const [newRuleAction, setNewRuleAction] = useState<CustomRuleActionType>('number_set');
  const [newRuleTrigger, setNewRuleTrigger] = useState('');
  const [newRuleTargetNumbers, setNewRuleTargetNumbers] = useState('');
  const [newRuleReplacementText, setNewRuleReplacementText] = useState('');
  const [newRuleDefaultAmount, setNewRuleDefaultAmount] = useState('');
  const [newRuleIsRumble, setNewRuleIsRumble] = useState(false);

  const [newRulePattern, setNewRulePattern] = useState('');
  const [newRuleExample, setNewRuleExample] = useState('');
  const [newRuleOutput, setNewRuleOutput] = useState('');
  const [newRuleDesc, setNewRuleDesc] = useState('');

  const showBanner = (text: string, type: 'success' | 'error' = 'success') => {
    setAppliedToast({ text, type });
    setTimeout(() => setAppliedToast(null), 3500);
  };

  // Parsers for each module (re-run whenever rules state changes too)
  const result2d = useMemo(() => {
    if (!input2d.trim()) return { items: [], warnings: [], totalAmount: 0 };
    const result = parseTwoDBatchInput(input2d, 0);
    const items = Array.isArray(result) ? result : (result as any).items || [];
    const warnings = (result as any).warnings || [];
    const totalAmount = items.reduce((sum: number, it: any) => sum + (it.amount || 0), 0);
    return { items, warnings, totalAmount };
  }, [input2d, rules]);

  const result3d = useMemo(() => {
    if (!input3d.trim()) return { items: [], warnings: [], totalAmount: 0 };
    const result = parseQuickBetText(input3d);
    const items = result.items || [];
    const warnings = result.errors || [];
    const totalAmount = items.reduce((sum: number, it: any) => sum + (it.amount || 0), 0);
    return { items, warnings, totalAmount };
  }, [input3d, rules]);

  const resultFb = useMemo(() => {
    if (!inputFb.trim()) return { items: [], warnings: [], totalAmount: 0 };
    const lines = convertMyanmarToEnglishDigits(inputFb)
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const items: any[] = [];
    const warnings: string[] = [];

    lines.forEach((rawLine) => {
      const line = applyCustomAliasRules(rawLine, 'football', rules);
      const tokens = line.split(/\s+/).filter(Boolean);
      if (tokens.length >= 2) {
        const lastTok = tokens[tokens.length - 1];
        const parsedAmt = parseInt(lastTok.replace(/\D/g, ''), 10);
        const hasAmount = /^\d{3,}$/.test(lastTok) && parsedAmt > 0;
        const amt = hasAmount ? parsedAmt : 5000;
        const teamPart = (hasAmount ? tokens.slice(0, tokens.length - 1) : tokens).join(' ');
        const isOver = /over|အပေါ်/i.test(teamPart);
        const isUnder = /under|အောက်/i.test(teamPart);
        const cleanTeam = teamPart.replace(/over|under|အပေါ်|အောက်|body|away/gi, '').trim();
        if (!cleanTeam) {
          warnings.push(`[${rawLine}] အသင်းအမည် မတွေ့ပါ`);
          return;
        }
        items.push({
          id: `fb-sim-${generateUUID()}`,
          team: cleanTeam,
          type: isOver ? 'Over' : isUnder ? 'Under' : 'Body',
          amount: amt
        });
      } else {
        warnings.push(`[${rawLine}] ဖော်ပြချက်တွင် အသင်းအမည်နှင့် ထိုးကြေးငွေ ထည့်သွင်းပါ`);
      }
    });
    const totalAmount = items.reduce((sum: number, it: any) => sum + (it.amount || 0), 0);
    return { items, warnings, totalAmount };
  }, [inputFb, rules]);

  if (!isOpen) return null;

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const resetFormFields = (defaultMod: CommandRuleModule) => {
    setEditingRuleId(null);
    setFormError(null);
    setNewRuleName('');
    setNewRuleModule(defaultMod);
    setNewRuleAction(defaultMod === 'football' ? 'alias_replace' : 'number_set');
    setNewRuleTrigger('');
    setNewRuleTargetNumbers('');
    setNewRuleReplacementText('');
    setNewRuleDefaultAmount('');
    setNewRuleIsRumble(false);
    setNewRulePattern('');
    setNewRuleExample('');
    setNewRuleOutput('');
    setNewRuleDesc('');
  };

  const openCreateModal = (defaultMod: CommandRuleModule) => {
    resetFormFields(defaultMod);
    setIsAddRuleOpen(true);
  };

  const openEditModal = (rule: CommandRule) => {
    const inferredAction: CustomRuleActionType =
      rule.module === 'football'
        ? 'alias_replace'
        : rule.ruleAction || (rule.targetNumbers && rule.targetNumbers.length > 0 ? 'number_set' : 'alias_replace');
    setEditingRuleId(rule.id);
    setFormError(null);
    setNewRuleName(rule.name || '');
    setNewRuleModule(rule.module === 'all' ? '2d' : rule.module);
    setNewRuleAction(inferredAction);
    setNewRuleTrigger(extractCustomRuleTrigger(rule) || '');
    setNewRuleTargetNumbers((rule.targetNumbers || []).join(', '));
    setNewRuleReplacementText(rule.replacementText || '');
    setNewRuleDefaultAmount(rule.defaultAmount ? String(rule.defaultAmount) : '');
    setNewRuleIsRumble(Boolean(rule.isRumble));
    setNewRulePattern(rule.syntaxPattern || '');
    setNewRuleExample(rule.exampleInput || '');
    setNewRuleOutput(rule.exampleOutput || '');
    setNewRuleDesc(rule.description || '');
    setIsAddRuleOpen(true);
  };

  const handleSaveCustomRule = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = newRuleName.trim();
    const trimmedTrigger = newRuleTrigger.trim();
    const effectiveMod: '2d' | '3d' | 'football' =
      newRuleModule === 'football' ? 'football' : newRuleModule === '3d' ? '3d' : '2d';
    const effectiveAction: CustomRuleActionType =
      effectiveMod === 'football' ? 'alias_replace' : newRuleAction;

    if (!trimmedName) {
      setFormError('စည်းမျဉ်းအမည် ဖြည့်သွင်းပါ');
      return;
    }
    if (!trimmedTrigger) {
      setFormError('ခေါ်သုံးမည့် စကားလုံး / အတိုကောက် (Trigger Keyword) ဖြည့်သွင်းပါ');
      return;
    }

    let parsedNumbers: string[] | undefined = undefined;
    let parsedReplacement: string | undefined = undefined;
    const defaultAmtNum = parseInt(convertMyanmarToEnglishDigits(newRuleDefaultAmount).replace(/\D/g, ''), 10) || 0;

    if (effectiveAction === 'number_set') {
      parsedNumbers = parseTargetNumbersForModule(
        newRuleTargetNumbers,
        effectiveMod === '3d' ? '3d' : '2d'
      );
      if (parsedNumbers.length === 0) {
        setFormError(
          effectiveMod === '3d'
            ? '3D ဂဏန်းများ (ဥပမာ- 123, 456) မှန်ကန်စွာ ထည့်သွင်းပါ'
            : '2D ဂဏန်းများ (ဥပမာ- 12, 34, 56) မှန်ကန်စွာ ထည့်သွင်းပါ'
        );
        return;
      }
    } else {
      parsedReplacement = newRuleReplacementText.trim();
      if (!parsedReplacement) {
        setFormError('ပြောင်းလဲအစားထိုးမည့် စာသား (Replacement Text) ထည့်သွင်းပါ');
        return;
      }
    }

    const defaultTestAmt = defaultAmtNum > 0 ? defaultAmtNum : effectiveMod === 'football' ? 5000 : effectiveMod === '3d' ? 1000 : 500;

    const autoPattern =
      newRulePattern.trim() ||
      (effectiveAction === 'number_set'
        ? `${trimmedTrigger} [ကြေး]`
        : `${trimmedTrigger} -> ${parsedReplacement}`);

    const autoExample =
      newRuleExample.trim() || `${trimmedTrigger} ${defaultTestAmt}`;

    const autoOutput =
      newRuleOutput.trim() ||
      (effectiveAction === 'number_set' && parsedNumbers
        ? `${parsedNumbers.join(', ')} (${parsedNumbers.length} ကွက်${newRuleIsRumble ? ' / အာ' : ''}) = ${defaultTestAmt}`
        : `${parsedReplacement} ${defaultTestAmt}`);

    const autoDesc =
      newRuleDesc.trim() ||
      (effectiveAction === 'number_set'
        ? `"${trimmedTrigger}" ရိုက်ထည့်ပါက သတ်မှတ်ဂဏန်း (${parsedNumbers?.length || 0}) ကွက်ကို တိုက်ရိုက် ယူပေးပါသည်`
        : `"${trimmedTrigger}" စကားလုံးကို "${parsedReplacement}" အဖြစ် အလိုအလျောက် ပြောင်းလဲဖတ်ရှုပေးပါသည်`);

    const existingRule = editingRuleId ? rules.find((r) => r.id === editingRuleId) : null;

    const nextRule: CommandRule = {
      id: existingRule ? existingRule.id : `custom-rule-${Date.now()}`,
      module: effectiveMod,
      name: trimmedName,
      syntaxPattern: autoPattern,
      exampleInput: autoExample,
      exampleOutput: autoOutput,
      description: autoDesc,
      isCustom: true,
      isEnabled: existingRule ? existingRule.isEnabled : true,
      category: 'custom',
      createdAt: existingRule?.createdAt || new Date().toISOString(),
      ruleAction: effectiveAction,
      triggerKeyword: trimmedTrigger,
      targetNumbers: parsedNumbers,
      replacementText: parsedReplacement,
      defaultAmount: defaultAmtNum > 0 ? defaultAmtNum : undefined,
      isRumble: effectiveAction === 'number_set' ? newRuleIsRumble : false
    };

    const updated = existingRule
      ? rules.map((r) => (r.id === existingRule.id ? nextRule : r))
      : [nextRule, ...rules];

    setRules(updated);
    saveCommandRules(updated);
    setIsAddRuleOpen(false);
    resetFormFields(effectiveMod);
    showBanner(
      existingRule
        ? `"${trimmedName}" စည်းမျဉ်းကို ပြင်ဆင်သိမ်းဆည်းပြီးပါပြီ`
        : `"${trimmedName}" စည်းမျဉ်းအသစ်ကို အသုံးပြုနိုင်ပါပြီ!`,
      'success'
    );
  };

  const handleToggleRuleEnabled = (id: string) => {
    const updated = rules.map((r) =>
      r.id === id ? { ...r, isEnabled: !r.isEnabled } : r
    );
    setRules(updated);
    saveCommandRules(updated);
  };

  const handleDeleteRule = (id: string) => {
    const updated = rules.filter((r) => r.id !== id);
    setRules(updated);
    saveCommandRules(updated);
    setDeleteConfirmId(null);
    showBanner('စည်းမျဉ်းကို ဖျက်လိုက်ပါပြီ', 'success');
  };

  const handleResetDefaults = () => {
    const defs = resetCommandRulesToDefault();
    setRules(defs);
    setResetConfirmOpen(false);
    showBanner('မူလစည်းမျဉ်းများအတိုင်း ပြန်လည်ထားရှိပြီးပါပြီ', 'success');
  };

  const handleConfirm2d = () => {
    setConfirmed2d(true);
    try { localStorage.setItem('is_2d_rule_confirmed', 'true'); } catch {}
    showBanner('ဇီးကွက် စည်းမျဉ်းကို အတည်ပြုပြီးပါပြီ!', 'success');
  };

  const handleConfirm3d = () => {
    setConfirmed3d(true);
    try { localStorage.setItem('is_3d_rule_confirmed', 'true'); } catch {}
    showBanner('အိုးစည် စည်းမျဉ်းကို အတည်ပြုပြီးပါပြီ!', 'success');
  };

  const handleConfirmFb = () => {
    setConfirmedFb(true);
    try { localStorage.setItem('is_fb_rule_confirmed', 'true'); } catch {}
    showBanner('ပစ်တိုင်းထောင် စည်းမျဉ်းကို အတည်ပြုပြီးပါပြီ!', 'success');
  };

  const handleApplyCart = (mode: BookieMode, items: any[]) => {
    if (!items || items.length === 0) {
      showBanner('ထည့်သွင်းရန် စာရင်းမရှိပါ — ဘယ်ဘက်တွင် ထိုးကြေးစာသား အရင်ထည့်ပါ', 'error');
      return;
    }
    if (onApplyToActiveCart) {
      onApplyToActiveCart(mode, items);
      showBanner(`(${items.length}) ကွက်ကို တိုက်ရိုက် စာရင်းသွင်းပြီးပါပြီ!`, 'success');
    }
  };

  const handleTestRuleInPlayground = (rule: CommandRule) => {
    const targetMod: '2d' | '3d' | 'football' =
      rule.module === 'football' ? 'football' : rule.module === '3d' ? '3d' : '2d';
    const testStr = getRuleQuickTestInput(rule);
    if (targetMod === '2d') setInput2d(testStr);
    else if (targetMod === '3d') setInput3d(testStr);
    else setInputFb(testStr);
    setActiveTab(targetMod);
    showBanner(`"${rule.name}" ကို စမ်းသပ်ခန်းထဲ ထည့်သွင်းပြီးပါပြီ`, 'success');
  };

  const handleDirectApplyCustomRule = (rule: CommandRule) => {
    if (rule.module !== '2d' && rule.module !== '3d') {
      handleTestRuleInPlayground(rule);
      return;
    }
    const mode = rule.module;
    const fallbackAmt = rule.defaultAmount && rule.defaultAmount > 0 ? rule.defaultAmount : mode === '3d' ? 1000 : 500;
    const trigger = extractCustomRuleTrigger(rule);
    if (!trigger) {
      handleTestRuleInPlayground(rule);
      return;
    }
    const res = tryExpandCustomNumberSetRule(`${trigger} ${fallbackAmt}`, mode, fallbackAmt, [
      { ...rule, isEnabled: true }
    ]);
    if (res.matched && res.items.length > 0) {
      const mapped = res.items.map((it) => ({
        id: `rule-apply-${generateUUID()}`,
        number: it.number,
        amount: it.amount,
        isRumble: it.isRumble,
        betType: it.betType,
        groupId: it.groupId,
        originalNumber: it.originalNumber,
        originalAmount: it.originalAmount,
        permutations: it.permutations,
        originalInput: it.originalInput
      }));
      handleApplyCart(mode, mapped);
    } else {
      handleTestRuleInPlayground(rule);
    }
  };

  const filteredRules = rules.filter((r) => {
    if (activeTab === 'custom') return r.isCustom;
    return r.module === activeTab || (r.isCustom && r.module === 'all');
  });

  const renderRuleCardActions = (rule: CommandRule) => {
    const isNumberSetCustom =
      rule.isCustom &&
      (rule.module === '2d' || rule.module === '3d') &&
      (rule.ruleAction === 'number_set' ||
        parseTargetNumbersForModule(rule.targetNumbers, rule.module).length > 0);

    return (
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => handleTestRuleInPlayground(rule)}
            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            <span>စမ်းသပ်မည်</span>
          </button>

          {isNumberSetCustom && rule.isEnabled && (
            <button
              type="button"
              onClick={() => handleDirectApplyCustomRule(rule)}
              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
            >
              <ShoppingCart className="w-3 h-3" />
              <span>Cart ထဲထည့်မည်</span>
            </button>
          )}
        </div>

        {rule.isCustom && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleToggleRuleEnabled(rule.id)}
              className={`px-2 py-1 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer border ${
                rule.isEnabled
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
              title={rule.isEnabled ? 'ပိတ်ထားရန်' : 'ပြန်ဖွင့်ရန်'}
            >
              <Power className="w-3 h-3" />
              <span>{rule.isEnabled ? 'ဖွင့်' : 'ပိတ်'}</span>
            </button>

            <button
              type="button"
              onClick={() => openEditModal(rule)}
              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg cursor-pointer"
              title="ပြင်ဆင်ရန်"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>

            {deleteConfirmId === rule.id ? (
              <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-1.5 py-0.5">
                <button
                  type="button"
                  onClick={() => handleDeleteRule(rule.id)}
                  className="text-[10px] font-black text-rose-700 hover:underline cursor-pointer"
                >
                  ဖျက်မည်
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmId(null)}
                  className="text-[10px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  မဖျက်
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setDeleteConfirmId(rule.id)}
                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                title="ဖျက်ရန်"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-6 flex items-center justify-between border-b border-indigo-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-amber-400 shadow-inner">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
                <span>ထိုးကြေး ဂဏန်း ယူနည်းလမ်းညွှန်</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold">
                  Command & Rules Engine
                </span>
              </h2>
              <p className="text-xs text-slate-300">
                အိုးစည် (3D)၊ ဇီးကွက် (2D) နှင့် ပစ်တိုင်းထောင် (Football) ထိုးသားများ ထိုးသည့်ပုံစံများအတိုင်း စာသား/ဓာတ်ပုံ/တယ်လီဂရမ်မှ အလိုအလျောက် စာရင်းယူနည်း စည်းမျဉ်းများ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Inline Toast Banner */}
        {appliedToast && (
          <div
            className={`px-4 py-2 text-xs font-bold flex items-center justify-between border-b ${
              appliedToast.type === 'error'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {appliedToast.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{appliedToast.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setAppliedToast(null)}
              className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="bg-slate-100 border-b border-slate-200 px-3 sm:px-6 pt-2 flex items-center justify-between overflow-x-auto no-scrollbar gap-2">
          <div className="flex space-x-1 sm:space-x-2">
            <button
              onClick={() => setActiveTab('2d')}
              className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === '2d'
                  ? 'bg-white text-teal-700 shadow-xs border-t-2 border-t-teal-600'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Sparkles className="w-4 h-4 text-teal-600" />
              <span>ဇီးကွက် (2D)</span>
            </button>

            <button
              onClick={() => setActiveTab('3d')}
              className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === '3d'
                  ? 'bg-white text-indigo-700 shadow-xs border-t-2 border-t-indigo-600'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Layers className="w-4 h-4 text-indigo-600" />
              <span>အိုးစည်လေး (3D)</span>
            </button>

            <button
              onClick={() => setActiveTab('football')}
              className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'football'
                  ? 'bg-white text-emerald-700 shadow-xs border-t-2 border-t-emerald-600'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Trophy className="w-4 h-4 text-emerald-600" />
              <span>ပစ်တိုင်းထောင် (Football)</span>
            </button>

            <button
              onClick={() => setActiveTab('custom')}
              className={`px-3.5 py-2 rounded-t-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'custom'
                  ? 'bg-white text-amber-700 shadow-xs border-t-2 border-t-amber-600'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              <Plus className="w-4 h-4 text-amber-600" />
              <span>စိတ်ကြိုက် စည်းမျဉ်းများ ({rules.filter(r => r.isCustom).length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2 pb-2">
            <button
              onClick={() => openCreateModal(activeTab === 'custom' ? '2d' : activeTab)}
              className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center gap-1 cursor-pointer"
              title="လမ်းညွှန်ချက် အသစ် ဖန်တီးရန်"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">စည်းမျဉ်းအသစ်</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 bg-slate-50" {...ruleSwipeHandlers}>
          
          {/* TAB CONTENT: 2D (ဇီးကွက်) */}
          {activeTab === '2d' && (
            <div className="space-y-6">
              {/* Dual-Box Test & Verification for 2D */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-teal-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center font-bold text-xs">
                      2D
                    </div>
                    <div>
                      <h3 className="font-black text-sm text-slate-900">ဇီးကွက် (2D) စမ်းသပ်ထည့်သွင်းခန်းနှင့် ညွှန်ကြားချက် အတည်ပြုခြင်း</h3>
                      <p className="text-[11px] text-slate-500">ဘယ်ဘက်တွင် စာသား/တယ်လီဂရမ်/ဓာတ်ပုံမှ ကူးလာသောစာသားထည့်ပါ၊ ညာဘက်တွင် ဂဏန်းယူပုံ လက်တွေ့မြင်ရမည်။</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left Box: Input */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-teal-100 text-teal-700 flex items-center justify-center text-[10px]">၁</span>
                          <span>ဘယ်ဘက် Box: ထိုးကြေး စာသားထည့်ရန်</span>
                        </label>
                        <button onClick={() => setInput2d('')} className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer">ဖျက်မည်</button>
                      </div>
                      <textarea
                        rows={5}
                        value={input2d}
                        onChange={(e) => setInput2d(e.target.value)}
                        placeholder="ဥပမာ - ၂၄=၁၀၀၀ ၊ ၂၄ အာ ၅၀၀ ၊ ၅ ထိပ် ၁၀၀၀ ၊ ၅ ဘရိတ် ၁၀၀၀ ၊ အပူး ၅၀၀ ၊ ၁၂၃၄ ခွေ ၅၀၀"
                        className="w-full p-3 font-mono text-xs rounded-xl border border-slate-300 focus:border-teal-500 focus:ring-2 focus:ring-teal-100 bg-white"
                      />
                    </div>
                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-mono">အက္ခရာ: {input2d.length} လုံး</span>
                      <button onClick={() => handleCopy(input2d, 'copy-2d')} className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 cursor-pointer flex items-center gap-1">
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedId === 'copy-2d' ? 'ကူးပြီး' : 'ကူးယူ'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Right Box: Live Preview */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px]">၂</span>
                          <span>ညာဘက် Box: ယူမည့်ပုံစံ (Live Preview)</span>
                        </label>
                        <span className="text-xs font-bold text-teal-700">
                          {formatAmount(result2d.totalAmount, 'MMK')} ({result2d.items.length} ကွက်)
                        </span>
                      </div>

                      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white max-h-40 overflow-y-auto">
                        {result2d.items.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-400">ဘယ်ဘက်တွင် ထိုးကြေး စာသားထည့်ပါ</div>
                        ) : (
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                              <tr>
                                <th className="p-2">စဥ်</th>
                                <th className="p-2">ဂဏန်း</th>
                                <th className="p-2">အမျိုးအစား</th>
                                <th className="p-2 text-right">ထိုးကြေး</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono">
                              {result2d.items.map((it: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50">
                                  <td className="p-2 text-slate-400">{idx + 1}</td>
                                  <td className="p-2 font-black text-slate-900">{it.number}</td>
                                  <td className="p-2">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${it.isRumble ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                      {it.isRumble ? 'အာ' : 'ဒဲ့'}
                                    </span>
                                  </td>
                                  <td className="p-2 text-right font-black text-slate-900">{formatAmount(it.amount, 'MMK')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {result2d.warnings && result2d.warnings.length > 0 && (
                        <div className="mt-2 bg-amber-50 border border-amber-300 rounded-xl p-2 text-[11px] font-bold text-amber-900 space-y-0.5 max-h-24 overflow-y-auto">
                          {result2d.warnings.map((w: string, idx: number) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                      {confirmed2d ? (
                        <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>အတည်ပြုပြီး! ဤပုံစံအတိုင်း ဆက်လက်ယူပါမည်။</span>
                          </span>
                          <button onClick={() => setConfirmed2d(false)} className="text-[11px] underline cursor-pointer">ပြင်မည်</button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-500">မှန်ကန်ပါက အတည်ပြုပါ</span>
                          <button
                            onClick={handleConfirm2d}
                            className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>မှန်တယ်ဆို အတည်ပြုမည်</span>
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() => handleApplyCart('2d', result2d.items)}
                          disabled={result2d.items.length === 0}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>တိုက်ရိုက် စာရင်းသွင်းမည် ({result2d.items.length})</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2D Rules List */}
              <div className="space-y-3">
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-2xl flex items-center gap-2.5 text-xs text-teal-900 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                  <span>
                    အောက်ပါ ဂဏန်းယူနည်း စည်းမျဉ်းများသည် အမြဲတမ်းအတည် ဖြစ်သည်။ ဂဏန်းကွက်ထဲတွင် ကြိုက်သည့်ဂဏန်းထည့်၍ ခလုတ်နှိပ်ပါက ယူမည့်ဂဏန်းအားလုံး ဂဏန်းကွက်ထဲသို့ တိုက်ရိုက် ထည့်သွင်းပေးပါသည်။
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs font-bold text-slate-600 flex-wrap gap-2">
                  <span>ဇီးကွက် (2D) အတည်ပြုပြီး ခလုတ်များနှင့် ဂဏန်းယူပုံ လမ်းညွှန်များ</span>
                  {resetConfirmOpen ? (
                    <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] text-rose-800">မူလအတိုင်း ပြန်ထားမည်လား?</span>
                      <button onClick={handleResetDefaults} className="text-[11px] font-black text-rose-700 hover:underline cursor-pointer">အတည်ပြု</button>
                      <button onClick={() => setResetConfirmOpen(false)} className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer">မလုပ်တော့</button>
                    </div>
                  ) : (
                    <button onClick={() => setResetConfirmOpen(true)} className="text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer">
                      <RotateCcw className="w-3 h-3" />
                      <span>မူလအတိုင်းပြန်ထား</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredRules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`bg-white rounded-2xl p-4 border shadow-2xs space-y-2 ${
                        rule.isEnabled ? 'border-slate-200' : 'border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-black text-slate-900 text-xs flex items-center gap-1.5">
                          <span>{rule.name}</span>
                          {rule.isCustom && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800">
                              စိတ်ကြိုက်
                            </span>
                          )}
                        </h4>
                      </div>
                      <div className="font-mono text-[11px] font-black text-teal-800 bg-teal-50/80 p-1.5 rounded-lg border border-teal-100">
                        {rule.syntaxPattern}
                      </div>
                      <div className="bg-amber-50/70 p-2 rounded-xl border border-amber-100 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-amber-900 text-[11px]">နမူနာ: {rule.exampleInput}</span>
                          <button onClick={() => handleCopy(rule.exampleInput, rule.id)} className="text-[10px] text-amber-700 hover:underline cursor-pointer">
                            {copiedId === rule.id ? 'ကူးပြီး' : 'ကူးယူ'}
                          </button>
                        </div>
                        <div className="text-slate-700 text-[11px]">
                          <span className="font-bold">ယူသည် - </span>
                          <span className="text-emerald-700 font-bold">{rule.exampleOutput}</span>
                        </div>
                      </div>
                      {renderRuleCardActions(rule)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT: 3D (အိုးစည်လေး) */}
          {activeTab === '3d' && (
            <div className="space-y-6">
              {/* Dual-Box Test & Verification for 3D */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-indigo-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold text-xs">
                      3D
                    </div>
                    <div>
                      <h3 className="font-black text-sm text-slate-900">အိုးစည်လေး (3D) စမ်းသပ်ထည့်သွင်းခန်းနှင့် ညွှန်ကြားချက် အတည်ပြုခြင်း</h3>
                      <p className="text-[11px] text-slate-500">ဘယ်ဘက်တွင် 3D ထိုးကြေးစာသားထည့်ပါ၊ ညာဘက်တွင် ဂဏန်းယူပုံ လက်တွေ့မြင်ရမည်။</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left Box: Input */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-[10px]">၁</span>
                          <span>ဘယ်ဘက် Box: 3D ထိုးကြေး စာသားထည့်ရန်</span>
                        </label>
                        <button onClick={() => setInput3d('')} className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer">ဖျက်မည်</button>
                      </div>
                      <textarea
                        rows={5}
                        value={input3d}
                        onChange={(e) => setInput3d(e.target.value)}
                        placeholder="ဥပမာ - 123=1000 ၊ 123 R 1000 ၊ 123 456 1000/200"
                        className="w-full p-3 font-mono text-xs rounded-xl border border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 bg-white"
                      />
                    </div>
                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-mono">အက္ခရာ: {input3d.length} လုံး</span>
                      <button onClick={() => handleCopy(input3d, 'copy-3d')} className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 cursor-pointer flex items-center gap-1">
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedId === 'copy-3d' ? 'ကူးပြီး' : 'ကူးယူ'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Right Box: Live Preview */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px]">၂</span>
                          <span>ညာဘက် Box: ယူမည့်ပုံစံ (Live Preview)</span>
                        </label>
                        <span className="text-xs font-bold text-indigo-700">
                          {formatAmount(result3d.totalAmount, 'MMK')} ({result3d.items.length} ကွက်)
                        </span>
                      </div>

                      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white max-h-40 overflow-y-auto">
                        {result3d.items.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-400">ဘယ်ဘက်တွင် 3D ထိုးကြေး စာသားထည့်ပါ</div>
                        ) : (
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                              <tr>
                                <th className="p-2">စဥ်</th>
                                <th className="p-2">ဂဏန်း</th>
                                <th className="p-2">အမျိုးအစား</th>
                                <th className="p-2 text-right">ထိုးကြေး</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono">
                              {result3d.items.map((it: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50">
                                  <td className="p-2 text-slate-400">{idx + 1}</td>
                                  <td className="p-2 font-black text-slate-900">{it.number}</td>
                                  <td className="p-2">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                      {it.isRumble ? 'အာ' : 'ဒဲ့'}
                                    </span>
                                  </td>
                                  <td className="p-2 text-right font-black text-slate-900">{formatAmount(it.amount, 'MMK')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {result3d.warnings && result3d.warnings.length > 0 && (
                        <div className="mt-2 bg-amber-50 border border-amber-300 rounded-xl p-2 text-[11px] font-bold text-amber-900 space-y-0.5 max-h-24 overflow-y-auto">
                          {result3d.warnings.map((w: string, idx: number) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                      {confirmed3d ? (
                        <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>အတည်ပြုပြီး! ဤပုံစံအတိုင်း ဆက်လက်ယူပါမည်။</span>
                          </span>
                          <button onClick={() => setConfirmed3d(false)} className="text-[11px] underline cursor-pointer">ပြင်မည်</button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-500">မှန်ကန်ပါက အတည်ပြုပါ</span>
                          <button
                            onClick={handleConfirm3d}
                            className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>မှန်တယ်ဆို အတည်ပြုမည်</span>
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() => handleApplyCart('3d', result3d.items)}
                          disabled={result3d.items.length === 0}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>တိုက်ရိုက် စာရင်းသွင်းမည် ({result3d.items.length})</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3D Rules List */}
              <div className="space-y-3">
                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center gap-2.5 text-xs text-indigo-900 font-bold">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>
                    အောက်ပါ ၃လုံး (3D) ဂဏန်းယူနည်း စည်းမျဉ်းများသည် အမြဲတမ်းအတည် ဖြစ်သည်။ ဂဏန်းကွက်ထဲတွင် ကြိုက်သည့်ဂဏန်းထည့်၍ ခလုတ်နှိပ်ပါက ယူမည့်ဂဏန်းအားလုံး ဂဏန်းကွက်ထဲသို့ တိုက်ရိုက် ထည့်သွင်းပေးပါသည်။
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs font-bold text-slate-600 flex-wrap gap-2">
                  <span>အိုးစည်လေး (3D) အတည်ပြုပြီး ခလုတ်များနှင့် ဂဏန်းယူပုံ လမ်းညွှန်များ</span>
                  {resetConfirmOpen ? (
                    <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] text-rose-800">မူလအတိုင်း ပြန်ထားမည်လား?</span>
                      <button onClick={handleResetDefaults} className="text-[11px] font-black text-rose-700 hover:underline cursor-pointer">အတည်ပြု</button>
                      <button onClick={() => setResetConfirmOpen(false)} className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer">မလုပ်တော့</button>
                    </div>
                  ) : (
                    <button onClick={() => setResetConfirmOpen(true)} className="text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer">
                      <RotateCcw className="w-3 h-3" />
                      <span>မူလအတိုင်းပြန်ထား</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredRules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`bg-white rounded-2xl p-4 border shadow-2xs space-y-2 ${
                        rule.isEnabled ? 'border-slate-200' : 'border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-black text-slate-900 text-xs flex items-center gap-1.5">
                          <span>{rule.name}</span>
                          {rule.isCustom && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800">
                              စိတ်ကြိုက်
                            </span>
                          )}
                        </h4>
                      </div>
                      <div className="font-mono text-[11px] font-black text-indigo-800 bg-indigo-50/80 p-1.5 rounded-lg border border-indigo-100">
                        {rule.syntaxPattern}
                      </div>
                      <div className="bg-amber-50/70 p-2 rounded-xl border border-amber-100 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-amber-900 text-[11px]">နမူနာ: {rule.exampleInput}</span>
                          <button onClick={() => handleCopy(rule.exampleInput, rule.id)} className="text-[10px] text-amber-700 hover:underline cursor-pointer">
                            {copiedId === rule.id ? 'ကူးပြီး' : 'ကူးယူ'}
                          </button>
                        </div>
                        <div className="text-slate-700 text-[11px]">
                          <span className="font-bold">ယူသည် - </span>
                          <span className="text-emerald-700 font-bold">{rule.exampleOutput}</span>
                        </div>
                      </div>
                      {renderRuleCardActions(rule)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT: FOOTBALL (ပစ်တိုင်းထောင်) */}
          {activeTab === 'football' && (
            <div className="space-y-6">
              {/* Dual-Box Test & Verification for Football */}
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-emerald-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs">
                      FB
                    </div>
                    <div>
                      <h3 className="font-black text-sm text-slate-900">ပစ်တိုင်းထောင် (Football) စမ်းသပ်ထည့်သွင်းခန်းနှင့် ညွှန်ကြားချက် အတည်ပြုခြင်း</h3>
                      <p className="text-[11px] text-slate-500">ဘယ်ဘက်တွင် ဘောလုံးထိုးကြေး စာသားထည့်ပါ၊ ညာဘက်တွင် ယူမည့်ပုံစံ လက်တွေ့မြင်ရမည်။</p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left Box: Input */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px]">၁</span>
                          <span>ဘယ်ဘက် Box: ဘောလုံးထိုးကြေး စာသားထည့်ရန်</span>
                        </label>
                        <button onClick={() => setInputFb('')} className="text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer">ဖျက်မည်</button>
                      </div>
                      <textarea
                        rows={5}
                        value={inputFb}
                        onChange={(e) => setInputFb(e.target.value)}
                        placeholder={`ဥပမာ - မန်ယူ 5000\nChelsea Over 3000`}
                        className="w-full p-3 font-mono text-xs rounded-xl border border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 bg-white"
                      />
                    </div>
                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-mono">အက္ခရာ: {inputFb.length} လုံး</span>
                      <button onClick={() => handleCopy(inputFb, 'copy-fb')} className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 cursor-pointer flex items-center gap-1">
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedId === 'copy-fb' ? 'ကူးပြီး' : 'ကူးယူ'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Right Box: Live Preview */}
                  <div className="bg-slate-50/70 p-3.5 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px]">၂</span>
                          <span>ညာဘက် Box: ယူမည့်ပုံစံ (Live Preview)</span>
                        </label>
                        <span className="text-xs font-bold text-emerald-700">
                          {formatAmount(resultFb.totalAmount, 'MMK')} ({resultFb.items.length} ပွဲ)
                        </span>
                      </div>

                      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white max-h-40 overflow-y-auto">
                        {resultFb.items.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-400">ဘယ်ဘက်တွင် ဘောလုံးထိုးကြေး စာသားထည့်ပါ</div>
                        ) : (
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                              <tr>
                                <th className="p-2">စဥ်</th>
                                <th className="p-2">အသင်း</th>
                                <th className="p-2">အမျိုးအစား</th>
                                <th className="p-2 text-right">ထိုးကြေး</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-mono">
                              {resultFb.items.map((it: any, idx: number) => (
                                <tr key={idx} className="hover:bg-slate-50">
                                  <td className="p-2 text-slate-400">{idx + 1}</td>
                                  <td className="p-2 font-black text-slate-900">{it.team}</td>
                                  <td className="p-2">
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                      {it.type}
                                    </span>
                                  </td>
                                  <td className="p-2 text-right font-black text-slate-900">{formatAmount(it.amount, 'MMK')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {resultFb.warnings && resultFb.warnings.length > 0 && (
                        <div className="mt-2 bg-amber-50 border border-amber-300 rounded-xl p-2 text-[11px] font-bold text-amber-900 space-y-0.5 max-h-24 overflow-y-auto">
                          {resultFb.warnings.map((w: string, idx: number) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/60 space-y-2">
                      {confirmedFb ? (
                        <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>အတည်ပြုပြီး! ဤပုံစံအတိုင်း ဆက်လက်ယူပါမည်။</span>
                          </span>
                          <button onClick={() => setConfirmedFb(false)} className="text-[11px] underline cursor-pointer">ပြင်မည်</button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] text-slate-500">မှန်ကန်ပါက အတည်ပြုပါ</span>
                          <button
                            onClick={handleConfirmFb}
                            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all shadow-xs cursor-pointer flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>မှန်တယ်ဆို အတည်ပြုမည်</span>
                          </button>
                        </div>
                      )}
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() => handleApplyCart('football', resultFb.items)}
                          disabled={resultFb.items.length === 0}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-black rounded-xl transition-all cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>တိုက်ရိုက် စာရင်းသွင်းမည် ({resultFb.items.length})</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Football Rules List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-slate-600 flex-wrap gap-2">
                  <span>ပစ်တိုင်းထောင် (Football) စည်းမျဉ်းများနှင့် ဂဏန်းယူပုံများ</span>
                  {resetConfirmOpen ? (
                    <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl">
                      <span className="text-[11px] text-rose-800">မူလအတိုင်း ပြန်ထားမည်လား?</span>
                      <button onClick={handleResetDefaults} className="text-[11px] font-black text-rose-700 hover:underline cursor-pointer">အတည်ပြု</button>
                      <button onClick={() => setResetConfirmOpen(false)} className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer">မလုပ်တော့</button>
                    </div>
                  ) : (
                    <button onClick={() => setResetConfirmOpen(true)} className="text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer">
                      <RotateCcw className="w-3 h-3" />
                      <span>မူလအတိုင်းပြန်ထား</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredRules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`bg-white rounded-2xl p-4 border shadow-2xs space-y-2 ${
                        rule.isEnabled ? 'border-slate-200' : 'border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-black text-slate-900 text-xs flex items-center gap-1.5">
                          <span>{rule.name}</span>
                          {rule.isCustom && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-800">
                              စိတ်ကြိုက်
                            </span>
                          )}
                        </h4>
                      </div>
                      <div className="font-mono text-[11px] font-black text-emerald-800 bg-emerald-50/80 p-1.5 rounded-lg border border-emerald-100">
                        {rule.syntaxPattern}
                      </div>
                      <div className="bg-amber-50/70 p-2 rounded-xl border border-amber-100 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-amber-900 text-[11px]">နမူနာ: {rule.exampleInput}</span>
                          <button onClick={() => handleCopy(rule.exampleInput, rule.id)} className="text-[10px] text-amber-700 hover:underline cursor-pointer">
                            {copiedId === rule.id ? 'ကူးပြီး' : 'ကူးယူ'}
                          </button>
                        </div>
                        <div className="text-slate-700 text-[11px]">
                          <span className="font-bold">ယူသည် - </span>
                          <span className="text-emerald-700 font-bold">{rule.exampleOutput}</span>
                        </div>
                      </div>
                      {renderRuleCardActions(rule)}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB CONTENT: CUSTOM RULES */}
          {activeTab === 'custom' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600 flex-wrap gap-2">
                <span>စိတ်ကြိုက် ဖန်တီးထားသော စည်းမျဉ်းများ ({filteredRules.length} ခု)</span>
                <button
                  onClick={() => openCreateModal('2d')}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>စည်းမျဉ်းအသစ်ထည့်ရန်</span>
                </button>
              </div>

              <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 font-bold flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  ဤနေရာတွင် ထည့်သွင်းသော စည်းမျဉ်းအသစ်များသည် စမ်းသပ်ခန်း (Playground)၊ ဂဏန်းရိုက်ထည့်ကွက် (Quick Sale)၊ Batch Paste နှင့် Telegram စာသားဖတ်ရှုမှုများတွင် တကယ်တမ်း အလိုအလျောက် အလုပ်လုပ်ပါသည်။
                </span>
              </div>

              {filteredRules.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 text-center border border-slate-200 text-slate-500 space-y-2">
                  <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-bold">စိတ်ကြိုက် စည်းမျဉ်း မရှိသေးပါ</p>
                  <p className="text-xs text-slate-400">
                    ဥပမာ - &quot;မွေးဂဏန်း&quot; ရိုက်လိုက်သည်နှင့် 12, 34, 56 အလိုအလျောက်ထွက်စေရန် စည်းမျဉ်းအသစ် ဖန်တီးနိုင်ပါသည်
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredRules.map((rule) => {
                    const actionType =
                      rule.ruleAction ||
                      (rule.targetNumbers && rule.targetNumbers.length > 0 ? 'number_set' : 'alias_replace');
                    const trigger = extractCustomRuleTrigger(rule);

                    return (
                      <div
                        key={rule.id}
                        className={`bg-white rounded-2xl p-4 border shadow-2xs space-y-3 ${
                          rule.isEnabled ? 'border-slate-200' : 'border-slate-200 opacity-60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-100 text-amber-800">
                                {rule.module.toUpperCase()}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                {actionType === 'number_set' ? 'ဂဏန်းစု Rule' : 'စကားလုံး အတိုကောက်'}
                              </span>
                              {rule.isRumble && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-100 text-teal-800">
                                  R / အာ
                                </span>
                              )}
                            </div>
                            <h4 className="font-black text-slate-900 text-sm mt-1">{rule.name}</h4>
                          </div>
                        </div>

                        <div className="font-mono text-xs font-black text-slate-800 bg-slate-50 p-2 rounded-xl border border-slate-100 space-y-1">
                          <div>Trigger: <span className="text-indigo-700">{trigger || rule.syntaxPattern}</span></div>
                          {actionType === 'number_set' && rule.targetNumbers && rule.targetNumbers.length > 0 && (
                            <div className="text-[11px] text-emerald-700">
                              ဂဏန်းများ: {rule.targetNumbers.join(', ')}
                              {rule.defaultAmount ? ` (${formatAmount(rule.defaultAmount, 'MMK')})` : ''}
                            </div>
                          )}
                          {actionType === 'alias_replace' && rule.replacementText && (
                            <div className="text-[11px] text-emerald-700">
                              အစားထိုးစာသား: {rule.replacementText}
                            </div>
                          )}
                        </div>

                        <p className="text-xs text-slate-600">{rule.description}</p>
                        <div className="bg-amber-50/60 p-2.5 rounded-xl border border-amber-100 text-xs space-y-1">
                          <div className="font-bold text-amber-900">နမူနာ: {rule.exampleInput}</div>
                          <div className="text-emerald-700 font-bold">ယူမည့်ပုံစံ: {rule.exampleOutput}</div>
                        </div>
                        {renderRuleCardActions(rule)}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="bg-slate-100 p-4 border-t border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Info className="w-4 h-4 text-slate-400" />
            <span>သက်ဆိုင်ရာ လုပ်ငန်းအလိုက် ထိုးကြေးဂဏန်း ယူနည်းလမ်းညွှန်များကို အလိုအလျောက် သုံးစွဲနေပါသည်</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-black rounded-xl transition-colors cursor-pointer shadow-xs active:scale-95"
          >
            ပိတ်မည်
          </button>
        </div>

      </div>

      {/* CREATE / EDIT CUSTOM RULE MODAL */}
      {isAddRuleOpen && (
        <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-150 my-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                {editingRuleId ? (
                  <Edit3 className="w-5 h-5 text-indigo-600" />
                ) : (
                  <Plus className="w-5 h-5 text-indigo-600" />
                )}
                <span>
                  {editingRuleId ? 'စိတ်ကြိုက် စည်းမျဉ်း ပြင်ဆင်ရန်' : 'စိတ်ကြိုက် ထိုးကြေး စည်းမျဉ်းအသစ် ဖန်တီးရန်'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsAddRuleOpen(false);
                  setFormError(null);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCustomRule} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">စည်းမျဉ်း အမည် (ဥပမာ- &quot;မွေးဂဏန်း&quot;):</label>
                <input
                  type="text"
                  required
                  value={newRuleName}
                  onChange={(e) => setNewRuleName(e.target.value)}
                  placeholder="စည်းမျဉ်း အမည် ရိုက်ထည့်ပါ"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">သက်ဆိုင်ရာ လုပ်ငန်း (Module):</label>
                  <select
                    value={newRuleModule}
                    onChange={(e) => {
                      const mod = e.target.value as CommandRuleModule;
                      setNewRuleModule(mod);
                      if (mod === 'football') {
                        setNewRuleAction('alias_replace');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                  >
                    <option value="2d">ဇီးကွက် (2D)</option>
                    <option value="3d">အိုးစည်လေး (3D)</option>
                    <option value="football">ပစ်တိုင်းထောင် (Football)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">လုပ်ဆောင်ပုံ (Rule Type):</label>
                  <select
                    value={newRuleModule === 'football' ? 'alias_replace' : newRuleAction}
                    disabled={newRuleModule === 'football'}
                    onChange={(e) => setNewRuleAction(e.target.value as CustomRuleActionType)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold disabled:bg-slate-100"
                  >
                    <option value="number_set">ဂဏန်းစု (Number Set)</option>
                    <option value="alias_replace">စကားလုံး အတိုကောက် (Alias)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ခေါ်သုံးမည့် စကားလုံး / အတိုကောက် (Trigger Keyword):
                </label>
                <input
                  type="text"
                  required
                  value={newRuleTrigger}
                  onChange={(e) => setNewRuleTrigger(e.target.value)}
                  placeholder={
                    newRuleAction === 'number_set'
                      ? 'ဥပမာ - မွေးဂဏန်း (သို့) lucky'
                      : newRuleModule === 'football'
                      ? 'ဥပမာ - မန်'
                      : 'ဥပမာ - bk (သို့) pat'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                />
              </div>

              {newRuleModule !== 'football' && newRuleAction === 'number_set' ? (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      တွဲထိုးမည့် ဂဏန်းများ ({newRuleModule === '3d' ? '၃ လုံး' : '၂ လုံး'}):
                    </label>
                    <input
                      type="text"
                      required
                      value={newRuleTargetNumbers}
                      onChange={(e) => setNewRuleTargetNumbers(e.target.value)}
                      placeholder={newRuleModule === '3d' ? 'ဥပမာ - 123, 456, 789' : 'ဥပမာ - 12, 34, 56, 78'}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">ပုံသေ ထိုးကြေး (Optional):</label>
                      <input
                        type="text"
                        value={newRuleDefaultAmount}
                        onChange={(e) => setNewRuleDefaultAmount(e.target.value)}
                        placeholder="ဥပမာ - 500"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                      />
                    </div>

                    <label className="flex items-center gap-2 pt-4 font-bold text-slate-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={newRuleIsRumble}
                        onChange={(e) => setNewRuleIsRumble(e.target.checked)}
                        className="w-4 h-4 rounded text-indigo-600"
                      />
                      <span>အာ (R / ပတ်လည်) ဖြင့် ယူမည်</span>
                    </label>
                  </div>
                </>
              ) : (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ပြောင်းလဲအစားထိုးမည့် စာသား (Replacement Text):
                  </label>
                  <input
                    type="text"
                    required
                    value={newRuleReplacementText}
                    onChange={(e) => setNewRuleReplacementText(e.target.value)}
                    placeholder={
                      newRuleModule === 'football'
                        ? 'ဥပမာ - Manchester United'
                        : 'ဥပမာ - ဘရိတ် (သို့) R'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                  />
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-400">
                  အောက်ပါအကွက်များ မဖြည့်လျှင်လည်း အလိုအလျောက် ဖြည့်ပေးပါမည် (Optional):
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Syntax ပုံစံ:</label>
                    <input
                      type="text"
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder="အလိုအလျောက် ဖြည့်မည်"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">နမူနာ ရေးထိုးပုံ:</label>
                    <input
                      type="text"
                      value={newRuleExample}
                      onChange={(e) => setNewRuleExample(e.target.value)}
                      placeholder="အလိုအလျောက် ဖြည့်မည်"
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-600 mb-1">အလိုအလျောက် ယူမည့်ပုံစံ:</label>
                  <input
                    type="text"
                    value={newRuleOutput}
                    onChange={(e) => setNewRuleOutput(e.target.value)}
                    placeholder="အလိုအလျောက် ဖြည့်မည်"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-600 mb-1">စည်းမျဉ်း ရှင်းလင်းချက်:</label>
                  <textarea
                    rows={2}
                    value={newRuleDesc}
                    onChange={(e) => setNewRuleDesc(e.target.value)}
                    placeholder="ရှင်းလင်းချက် ရိုက်ထည့်ပါ..."
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddRuleOpen(false);
                    setFormError(null);
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer"
                >
                  မလုပ်တော့ပါ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer shadow-xs active:scale-95"
                >
                  {editingRuleId ? 'ပြင်ဆင်သိမ်းဆည်းမည်' : 'စည်းမျဉ်းသိမ်းဆည်းမည်'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
