/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { convertMyanmarToEnglishDigits, getPermutations } from './lotteryUtils';
import { getTwoDReversal } from './twoDLotteryUtils';
import { generateUUID } from './restorePoints';

export type CommandRuleModule = '2d' | '3d' | 'football' | 'all';
export type CustomRuleActionType = 'number_set' | 'alias_replace';

export interface CommandRule {
  id: string;
  module: CommandRuleModule;
  name: string;
  syntaxPattern: string;
  exampleInput: string;
  exampleOutput: string;
  description: string;
  isCustom: boolean;
  isEnabled: boolean;
  category: 'ratio' | 'combination' | 'special_set' | 'football' | 'custom';
  createdAt?: string;
  /** Executable behavior for custom rules */
  ruleAction?: CustomRuleActionType;
  /** Keyword or shorthand token that triggers this custom rule */
  triggerKeyword?: string;
  /** Numbers expanded when ruleAction === 'number_set' */
  targetNumbers?: string[];
  /** Replacement command/team text when ruleAction === 'alias_replace' */
  replacementText?: string;
  /** Optional default amount when user omits amount while invoking this rule */
  defaultAmount?: number;
  /** Expand reversals (2D) or permutations (3D) by default for number_set rules */
  isRumble?: boolean;
}

export const STORAGE_KEY_COMMAND_RULES = 'bookie_custom_command_rules_v2';
export const COMMAND_RULES_UPDATED_EVENT = 'shwe_command_rules_updated';

// Default standard rules for 2D, 3D, and Football (အမြဲတမ်းအတည် ဂဏန်းယူနည်း စည်းမျဉ်းများ)
export const DEFAULT_COMMAND_RULES: CommandRule[] = [
  // ----------------------------------------------------
  // 2D Rules (ဇီးကွက် အမြဲတမ်းအတည် ဂဏန်းယူနည်းများ)
  // ----------------------------------------------------
  {
    id: 'rule-2d-straight',
    module: '2d',
    name: 'ဒဲ့ (Direct / Straight ထိုးနည်း)',
    syntaxPattern: '[ဂဏန်း] ဒဲ့ [ကြေး] သို့မဟုတ် [ဂဏန်း]=[ကြေး]',
    exampleInput: '၂၄ ဒဲ့ ၁၀၀၀ သို့ ၂၄=၁၀၀၀',
    exampleOutput: '၂၄ = ၁,၀၀၀ ကျပ် (တိုက်ရိုက် ၁ ကွက်)',
    description: 'ဂဏန်းကွက်ထဲ ကြိုက်သည့်ဂဏန်းရိုက်ပြီး "ဒဲ့" နှိပ်ပါက ထိုဂဏန်းအတိုင်း တိုက်ရိုက်ယူပါသည် (ဥပမာ: ၂၄ -> 24)',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-rumble-r',
    module: '2d',
    name: 'အာ / R (Reversal အပြန်အလှန် လှည့်တွဲယူနည်း)',
    syntaxPattern: '[ဂဏန်း] အာ [ကြေး] သို့မဟုတ် [ဂဏန်း] R [ကြေး]',
    exampleInput: '၂၄ အာ ၅၀၀ သို့ ၂၄R ၅၀၀',
    exampleOutput: '24=500, 42=500 (အပြန်အလှန် ၂ ကွက်)',
    description: 'ဂဏန်းကွက်ထဲ ကြိုက်သည့်ဂဏန်းရိုက်ပြီး "အာ" နှိပ်ပါက အပြန်အလှန်ဂဏန်းအားလုံး ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည် (ဥပမာ: ၂၄ -> 24 42 ၊ ၂၄ ၃၅ -> 24 42 35 53)',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-break',
    module: '2d',
    name: 'ရိတ် / ဘရိတ် (Break ပေါင်းခြင်း ၁၀ ကွက်)',
    syntaxPattern: '[ဂဏန်း] ရိတ် [ကြေး] သို့မဟုတ် [ဂဏန်း] ဘရိတ် [ကြေး]',
    exampleInput: '၅ ဘရိတ် ၁၀၀၀ သို့ 5b1000',
    exampleOutput: '05, 14, 23, 32, 41, 50, 69, 78, 87, 96 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: 'ဂဏန်းတစ်လုံးရိုက်ပြီး "ရိတ်" နှိပ်ပါက ပေါင်းခြင်းဘရိတ် ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည် (ဥပမာ: ၅ -> ၁၀ ကွက်)',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-includes',
    module: '2d',
    name: 'အပါ (Includes ပါဝင်သော ၁၉ ကွက်)',
    syntaxPattern: '[ဂဏန်း] အပါ [ကြေး] သို့မဟုတ် [ဂဏန်း] ပါ [ကြေး]',
    exampleInput: '၅ အပါ ၁၀၀၀ သို့ ၅ ပါ ၁၀၀၀',
    exampleOutput: '05, 15, 25, 35, 45, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 65, 75, 85, 95 (၁၉ ကွက်) ၁၀၀၀ စီ',
    description: 'ဂဏန်းတစ်လုံးရိုက်ပြီး "အပါ" နှိပ်ပါက ထိုဂဏန်းပါဝင်သော ၁၉ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-head',
    module: '2d',
    name: 'ထိပ် / ထိပ်စီး (Head ၁၀ ကွက်)',
    syntaxPattern: '[ဂဏန်း] ထိပ် [ကြေး]',
    exampleInput: '၁ ထိပ် ၁၀၀၀',
    exampleOutput: '10, 11, 12, 13, 14, 15, 16, 17, 18, 19 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: 'ဂဏန်းတစ်လုံးရိုက်ပြီး "ထိပ်" နှိပ်ပါက ထိပ်စီး ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-tail',
    module: '2d',
    name: 'ပိတ် / နောက်ပိတ် (Tail ၁၀ ကွက်)',
    syntaxPattern: '[ဂဏန်း] ပိတ် [ကြေး]',
    exampleInput: '၂ ပိတ် ၁၀၀၀',
    exampleOutput: '02, 12, 22, 32, 42, 52, 62, 72, 82, 92 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: 'ဂဏန်းတစ်လုံးရိုက်ပြီး "ပိတ်" နှိပ်ပါက နောက်ပိတ် ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-doubles',
    module: '2d',
    name: 'ပူး / အပူး (Doubles ၁၀ ကွက်)',
    syntaxPattern: 'ပူး [ကြေး] သို့မဟုတ် အပူး [ကြေး]',
    exampleInput: 'အပူး ၁၀၀၀',
    exampleOutput: '00, 11, 22, 33, 44, 55, 66, 77, 88, 99 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: '"ပူး" နှိပ်လိုက်သည်နှင့် အပူး ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'special_set'
  },
  {
    id: 'rule-2d-power',
    module: '2d',
    name: 'ပါဝါ (Power Pairs ၁၀ ကွက်)',
    syntaxPattern: 'ပါဝါ [ကြေး]',
    exampleInput: 'ပါဝါ ၁၀၀၀',
    exampleOutput: '05, 50, 16, 61, 27, 72, 38, 83, 49, 94 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: '"ပါဝါ" နှိပ်လိုက်သည်နှင့် ပါဝါ ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'special_set'
  },
  {
    id: 'rule-2d-natkhat',
    module: '2d',
    name: 'နက္ခတ် (Natkhat Pairs ၁၀ ကွက်)',
    syntaxPattern: 'နက္ခတ် [ကြေး]',
    exampleInput: 'နက္ခတ် ၁၀၀၀',
    exampleOutput: '07, 70, 18, 81, 24, 42, 35, 53, 69, 96 (၁၀ ကွက်) ၁၀၀၀ စီ',
    description: '"နက္ခတ်" နှိပ်လိုက်သည်နှင့် နက္ခတ် ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'special_set'
  },
  {
    id: 'rule-2d-brothers',
    module: '2d',
    name: 'ညီကို (Brothers / Sequential ၂၀ ကွက်)',
    syntaxPattern: 'ညီကို [ကြေး]',
    exampleInput: 'ညီကို ၁၀၀၀',
    exampleOutput: '01, 10, 12, 21, 23, 32, 34, 43, 45, 54, 56, 65, 67, 76, 78, 87, 89, 98, 90, 09 (၂၀ ကွက်) ၁၀၀၀ စီ',
    description: '"ညီကို" နှိပ်လိုက်သည်နှင့် ညီကို ၂၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'special_set'
  },
  {
    id: 'rule-2d-khway',
    module: '2d',
    name: 'ခွေ (ရိုးရိုးခွေ - အရှေ့မှအနောက်သို့သာတွဲ ၆ ကွက်)',
    syntaxPattern: '[ဂဏန်းများ] ခွေ [ကြေး]',
    exampleInput: '1234 ခွေ 500',
    exampleOutput: '12, 13, 14, 23, 24, 34 (၆ ကွက်) ၅၀၀ စီ',
    description: 'ဂဏန်းရိုက်ပြီး "ခွေ" နှိပ်ပါက ရိုးရိုးခွေ ၆ ကွက် (၂၃၄၅၆ ဆိုပါက ၁၀ ကွက်) ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-khway-puu',
    module: '2d',
    name: 'ခွေပူး (ခွေ + အပူးပါ ၁၀ ကွက်)',
    syntaxPattern: '[ဂဏန်းများ] ခွေပူး [ကြေး]',
    exampleInput: '1234 ခွေပူး 500',
    exampleOutput: '12, 13, 14, 23, 24, 34, 11, 22, 33, 44 (၁၀ ကွက်) ၅၀၀ စီ',
    description: 'ဂဏန်းရိုက်ပြီး "ခွေပူး" နှိပ်ပါက ခွေ ၆ ကွက် + အပူး ၄ ကွက် ပေါင်း ၁၀ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-khway-r',
    module: '2d',
    name: 'ခွေr / ခွေအာ (ခွေအာ လှည့်တွဲ ၁၂ ကွက်)',
    syntaxPattern: '[ဂဏန်းများ] ခွေr [ကြေး] သို့မဟုတ် [ဂဏန်းများ] ခွေအာ [ကြေး]',
    exampleInput: '1234 ခွေr 500 သို့ 1234 ခွေအာ 500',
    exampleOutput: '12, 21, 13, 31, 14, 41, 23, 32, 24, 42, 34, 43 (၁၂ ကွက်) ၅၀၀ စီ',
    description: 'ဂဏန်းရိုက်ပြီး "ခွေr" နှိပ်ပါက အပြန်အလှန်လှည့်တွဲ ၁၂ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-khway-puu-r',
    module: '2d',
    name: 'ခွေပူးr / ခွေပူးအာ (ခွေ + အပူး + အာ အကုန်ပါ ၁၆ ကွက်)',
    syntaxPattern: '[ဂဏန်းများ] ခွေပူးr [ကြေး] သို့မဟုတ် [ဂဏန်းများ] ခွေပူးအာ [ကြေး]',
    exampleInput: '1234 ခွေပူးr 500',
    exampleOutput: 'ခွေအာ ၁၂ ကွက် + အပူး ၄ ကွက် = စုစုပေါင်း ၁၆ ကွက် (၅၀၀ စီ)',
    description: 'ဂဏန်းရိုက်ပြီး "ခွေပူးr" နှိပ်ပါက ခွေအာ ၁၂ ကွက် နှင့် အပူး ၄ ကွက် အကုန်ပါ ၁၆ ကွက် ဂဏန်းကွက်ထဲ တိုက်ရိုက်ပေါ်လာပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-2d-ratio-slash',
    module: '2d',
    name: 'ဒဲ့ နှင့် အာ သီးသန့်ခွဲထိုးခြင်း [၈၀၀/၂၀၀]',
    syntaxPattern: '[ဂဏန်းများ] [ဒဲ့ကြေး]/[အာကြေး]',
    exampleInput: '၂၃ ၄၅ ၂၆ ၈၀၀/၂၀၀',
    exampleOutput: '၂၃=၈၀၀, ၄၅=၈၀၀, ၂၆=၈၀၀ (ဒဲ့) ၊ ၃၂=၂၀၀, ၅၄=၂၀၀, ၆၂=၂၀၀ (အာ)',
    description: 'ရိုက်ထည့်ထားသော ဂဏန်းများကို ပထမထိုးကြေး (၈၀၀) ဖြင့် ဒဲ့ယူပြီး၊ ၎င်းတို့၏ ပြန်လှည့် (အာ) ဂဏန်းများကို ဒုတိယထိုးကြေး (၂၀၀) ဖြင့် သီးခြားခွဲယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'ratio'
  },

  // 3D Rules
  {
    id: 'rule-3d-ratio-slash',
    module: '3d',
    name: 'ဒဲ့ နှင့် ပတ်လည်ကျန် ခွဲထိုးခြင်း [၁၀၀၀/၅၀၀]',
    syntaxPattern: '[ဂဏန်း]=[ဒဲ့ကြေး]r[ကျန်ပတ်ကြေး] သို့ [ဂဏန်း]-[ဒဲ့ကြေး]-R[ကျန်ပတ်ကြေး]',
    exampleInput: '108=5000r2000 သို့ 121=5000r2500 သို့ ၃၁၂-၅၀၀၀-R200',
    exampleOutput: '108=5000 (ဒဲ့)၊ ကျန် ၅ ကွက်=2000 စီ / 121=5000 (ဒဲ့)၊ ကျန် ၂ ကွက်=2500 စီ',
    description: '၃ လုံးဂဏန်းကို ရှေ့ထိုးကြေးဖြင့် ဒဲ့ယူပြီး၊ နောက်ထိုးကြေးကို ကျန်ပတ်လည်ဂဏန်းများအတွက်သာ ခွဲယူပါသည် (=, -, /, r, R, @ အားလုံး အတူတူဖြစ်သည်)',
    isCustom: false,
    isEnabled: true,
    category: 'ratio'
  },
  {
    id: 'rule-3d-rumble-all',
    module: '3d',
    name: 'ပတ်လည် / အာ / R (Permutation ခွေအားလုံး)',
    syntaxPattern: '[ဂဏန်းများ]-R[ကြေး] သို့ [ဂဏန်း] -R[ကြေး] သို့ [ဂဏန်းများ] R [ကြေး]',
    exampleInput: '၉၅၂ ၉၀၇-၅၂၇-၄၂၇-၄၂၈-၄၂၉-R200 သို့ ၉၅၂ -R500',
    exampleOutput: 'ဂဏန်းအားလုံး၏ ပတ်လည်ခွေအကုန် တစ်ကွက်လျှင် သတ်မှတ်ကြေးစီ',
    description: '၃ လုံးဂဏန်းများ၏ ဖြစ်နိုင်သမျှ အလှည့်အားလုံး (၆ ခွေ သို့မဟုတ် အပူးပါပါက ၃ ခွေ) ကို အပြည့်အဝ စာရင်းသွင်းယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },
  {
    id: 'rule-3d-straight-batch',
    module: '3d',
    name: 'ဒဲ့ သီးသန့် / အစက်ခံ / ကွင်းစကွင်းပိတ် အမြန်စာရင်းသွင်းခြင်း',
    syntaxPattern: '[ဂဏန်း].[ဂဏန်း].([ကြေး]) သို့ [ဂဏန်း]===[ကြေး] [အမည်]',
    exampleInput: '111.222.333.(300)\n777.(1000)\n685===1000. ကိုမျိုးကို',
    exampleOutput: '111,222,333=300 စီ၊ 777=1000၊ 685=1000 (နောက်ဆက်တွဲအမည်များကို အလိုအလျောက် ကျော်ပေးသည်)',
    description: 'အစက်(.)/မျဉ်းတို(--)/ညီမျှခြင်း(===) ခံ၍ ရေးသော ဂဏန်းများ၊ နောက်လိုင်းကွင်းစကွင်းပိတ် (300) ထိုးကြေးများနှင့် အဆုံးသတ် customer အမည်ပါ စာသားများကို တိကျစွာ ဖတ်ယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'combination'
  },

  // Football Rules
  {
    id: 'rule-fb-body-single',
    module: 'football',
    name: 'ဘော်ဒီ အမြန်ထိုးခြင်း (Body Bet Command)',
    syntaxPattern: '[အသင်းအမည်] [ကြေး] သို့မဟုတ် [အသင်းအမည်] Body [ကြေး]',
    exampleInput: 'မန်ယူ 5000',
    exampleOutput: 'မန်ယူ (Body) - ၅,၀၀၀ ကျပ်',
    description: 'ပွဲစဉ်များထဲမှ သက်ဆိုင်ရာ အသင်းအမည်ကို အလိုအလျောက် ရှာဖွေပြီး အဆိုပါအသင်း၏ ဘော်ဒီထိုးကြေးအဖြစ် တိုက်ရိုက်ယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'football'
  },
  {
    id: 'rule-fb-over-under',
    module: 'football',
    name: 'ဂိုးပေါင်း အပေါ် / အောက် (Over / Under Command)',
    syntaxPattern: '[အသင်းအမည်] Over/အပေါ် [ကြေး] သို့မဟုတ် [အသင်းအမည်] Under/အောက် [ကြေး]',
    exampleInput: 'မန်ယူ Over 5000\nChelsea အောက် 3000',
    exampleOutput: 'မန်ယူပွဲ ဂိုးပေါင်း အပေါ် ၅၀၀၀၊ Chelsea ပွဲ ဂိုးပေါင်း အောက် ၃၀၀၀',
    description: 'သတ်မှတ်ပွဲစဉ်၏ သတ်မှတ်ဂိုးပေါင်းလိုင်းအတိုင်း အပေါ် (Over) သို့မဟုတ် အောက် (Under) ကို ရွေးချယ်စာရင်းသွင်းယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'football'
  },
  {
    id: 'rule-fb-parlay-maung',
    module: 'football',
    name: 'မောင်းအတွဲလိုက် အမြန်ထိုးခြင်း (Mix Parlay Command)',
    syntaxPattern: '[အသင်း၁] [အသင်း၂] [အသင်း၃] [ကြေး]',
    exampleInput: 'မန်ယူ ချဲလ်ဆီး အာဆင်နယ် 3000',
    exampleOutput: '၃ သင်းမောင်း (မန်ယူ + ချဲလ်ဆီး + အာဆင်နယ်) - ၃,၀၀၀ ကျပ်',
    description: 'အသင်းအမည်များစွာကို တစ်ကြောင်းတည်း ရိုက်ထည့်၍ မောင်းတွဲပြီး ထိုးကြေးကို တိုက်ရိုက်စာရင်းသွင်းယူပါသည်',
    isCustom: false,
    isEnabled: true,
    category: 'football'
  }
];

export function loadCommandRules(): CommandRule[] {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_COMMAND_RULES;
    const raw = localStorage.getItem(STORAGE_KEY_COMMAND_RULES);
    if (!raw) return DEFAULT_COMMAND_RULES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_COMMAND_RULES;

    // Merge any missing default rules into loaded array
    const loadedIds = new Set(parsed.map((r: CommandRule) => r.id));
    const merged = [...parsed];
    for (const def of DEFAULT_COMMAND_RULES) {
      if (!loadedIds.has(def.id)) {
        merged.push(def);
      }
    }
    return merged;
  } catch {
    return DEFAULT_COMMAND_RULES;
  }
}

export function saveCommandRules(rules: CommandRule[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_COMMAND_RULES, JSON.stringify(rules));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(COMMAND_RULES_UPDATED_EVENT));
    }
  } catch (err) {
    console.error('Failed to save command rules to localStorage:', err);
  }
}

export function resetCommandRulesToDefault(): CommandRule[] {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY_COMMAND_RULES);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(COMMAND_RULES_UPDATED_EVENT));
    }
  } catch {}
  return DEFAULT_COMMAND_RULES;
}

// ====================================================
// EXECUTABLE CUSTOM COMMAND RULES ENGINE
// ====================================================

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extracts a usable trigger keyword for a custom rule, falling back gracefully for legacy custom rules.
 */
export function extractCustomRuleTrigger(rule: CommandRule): string {
  const explicit = (rule.triggerKeyword || '').trim();
  if (explicit) return convertMyanmarToEnglishDigits(explicit);

  // Fallback for older custom rules created before triggerKeyword was added
  const rawPattern = convertMyanmarToEnglishDigits((rule.syntaxPattern || '').trim());
  if (!rawPattern) return '';
  // Take first non-bracket token if pattern is e.g. "မွေးဂဏန်း [ကြေး]" or plain "မွေးဂဏန်း"
  const stripped = rawPattern.replace(/\[[^\]]*\]/g, ' ').replace(/[=:/,\-]/g, ' ').trim();
  const firstToken = stripped.split(/\s+/).filter(Boolean)[0] || '';
  if (!firstToken || /^\d+$/.test(firstToken)) return '';
  return firstToken;
}

/**
 * Normalizes target numbers string/array into padded 2D or 3D numbers.
 */
export function parseTargetNumbersForModule(
  raw: string | string[] | undefined,
  module: '2d' | '3d'
): string[] {
  const tokens = Array.isArray(raw)
    ? raw
    : convertMyanmarToEnglishDigits(String(raw || ''))
        .replace(/[,;:\-/\s]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

  const digitLen = module === '3d' ? 3 : 2;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokens) {
    const clean = convertMyanmarToEnglishDigits(String(tok)).replace(/\D/g, '');
    if (!clean || clean.length > digitLen) continue;
    const padded = clean.padStart(digitLen, '0');
    if (padded.length === digitLen && !seen.has(padded)) {
      seen.add(padded);
      out.push(padded);
    }
  }
  return out;
}

function buildTriggerRegex(keyword: string): RegExp {
  const escaped = escapeRegExp(keyword);
  const isPureAsciiLetters = /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(keyword);
  if (isPureAsciiLetters) {
    return new RegExp(`(?<![a-zA-Z])${escaped}(?![a-zA-Z])`, 'gi');
  }
  return new RegExp(escaped, 'gi');
}

export function getActiveCustomRules(
  mode: '2d' | '3d' | 'football',
  overrideRules?: CommandRule[]
): CommandRule[] {
  const all = overrideRules || loadCommandRules();
  return all.filter(
    (r) =>
      r &&
      r.isCustom &&
      r.isEnabled &&
      (r.module === mode || r.module === 'all')
  );
}

/**
 * Checks whether a text snippet mentions any active custom rule trigger keyword for the given module.
 */
export function textContainsCustomRule(
  text: string,
  mode: '2d' | '3d' | 'football',
  overrideRules?: CommandRule[]
): boolean {
  const clean = convertMyanmarToEnglishDigits(text || '').trim();
  if (!clean) return false;
  const rules = getActiveCustomRules(mode, overrideRules);
  for (const rule of rules) {
    const trigger = extractCustomRuleTrigger(rule);
    if (!trigger || /^\d+$/.test(trigger)) continue;
    const regex = buildTriggerRegex(trigger);
    if (regex.test(clean)) return true;
  }
  return false;
}

/**
 * Rewrites matching custom 'alias_replace' keywords in a line into standard parser syntax.
 * Runs longest triggers first to avoid partial shadowing.
 */
export function applyCustomAliasRules(
  line: string,
  mode: '2d' | '3d' | 'football',
  overrideRules?: CommandRule[]
): string {
  if (!line || !line.trim()) return line;
  const rules = getActiveCustomRules(mode, overrideRules)
    .map((r) => {
      const action: CustomRuleActionType =
        r.ruleAction ||
        (r.targetNumbers && r.targetNumbers.length > 0 ? 'number_set' : 'alias_replace');
      const trigger = extractCustomRuleTrigger(r);
      const replacement = (r.replacementText || '').trim();
      return { rule: r, action, trigger, replacement };
    })
    .filter((x) => x.action === 'alias_replace' && x.trigger && x.replacement)
    .sort((a, b) => b.trigger.length - a.trigger.length);

  let out = line;
  for (const { trigger, replacement } of rules) {
    const regex = buildTriggerRegex(trigger);
    out = out.replace(regex, ` ${replacement} `);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export interface ExpandedCustomRuleItem {
  number: string;
  amount: number;
  isRumble: boolean;
  betType: 'straight' | 'rumble';
  originalInput: string;
  groupId?: string;
  originalNumber?: string;
  originalAmount?: number;
  permutations?: string[];
}

export interface CustomNumberSetExpansionResult {
  matched: boolean;
  items: ExpandedCustomRuleItem[];
  warning?: string;
}

/**
 * Expands a line matching an active custom 'number_set' rule (or legacy custom rule with targetNumbers/numbers in output).
 */
export function tryExpandCustomNumberSetRule(
  rawLine: string,
  mode: '2d' | '3d',
  defaultAmount: number = 0,
  overrideRules?: CommandRule[]
): CustomNumberSetExpansionResult {
  const line = convertMyanmarToEnglishDigits(rawLine || '').trim();
  if (!line) return { matched: false, items: [] };

  const candidates = getActiveCustomRules(mode, overrideRules)
    .map((r) => {
      const trigger = extractCustomRuleTrigger(r);
      const explicitNums = parseTargetNumbersForModule(r.targetNumbers, mode);
      const fallbackNums =
        explicitNums.length > 0
          ? explicitNums
          : r.ruleAction === 'number_set'
          ? parseTargetNumbersForModule(r.exampleOutput, mode)
          : [];
      const action: CustomRuleActionType =
        r.ruleAction || (fallbackNums.length > 0 ? 'number_set' : 'alias_replace');
      return { rule: r, trigger, numbers: fallbackNums, action };
    })
    .filter((c) => c.action === 'number_set' && c.trigger && c.numbers.length > 0)
    .sort((a, b) => b.trigger.length - a.trigger.length);

  for (const { rule, trigger, numbers } of candidates) {
    const triggerRegex = buildTriggerRegex(trigger);
    if (!triggerRegex.test(line)) continue;

    // Strip the matched keyword to inspect modifiers & amounts cleanly
    const remainder = line
      .replace(buildTriggerRegex(trigger), ' ')
      .replace(/[=:,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // 1. Check split straight/rumble ratio e.g. "1000/200", "1000@200", "1000r200"
    const ratioMatch = remainder.match(/^(\d{2,})\s*(?:\/|@|r|R|အာ)\s*(\d+)$/);
    if (ratioMatch) {
      const straightAmt = parseInt(ratioMatch[1], 10);
      const rumbleAmt = parseInt(ratioMatch[2], 10);
      if (straightAmt > 0 && rumbleAmt > 0) {
        const items: ExpandedCustomRuleItem[] = [];
        for (const num of numbers) {
          items.push({
            number: num,
            amount: straightAmt,
            isRumble: false,
            betType: 'straight',
            originalInput: `${rule.name} (${num})`
          });
          if (mode === '2d') {
            const revs = getTwoDReversal(num);
            const revNum = revs.length > 1 ? revs[1] : revs[0];
            items.push({
              number: revNum,
              amount: rumbleAmt,
              isRumble: true,
              betType: 'rumble',
              originalInput: `${rule.name} အာ (${num})`
            });
          } else {
            const remainingPerms = getPermutations(num).filter((p) => p !== num);
            if (remainingPerms.length > 0) {
              const groupId = `r3d-custom-${generateUUID()}`;
              remainingPerms.forEach((p) => {
                items.push({
                  number: p,
                  amount: rumbleAmt,
                  isRumble: true,
                  betType: 'rumble',
                  groupId,
                  originalNumber: num,
                  originalAmount: rumbleAmt,
                  permutations: remainingPerms,
                  originalInput: `${rule.name} R (${num})`
                });
              });
            }
          }
        }
        return { matched: true, items };
      }
    }

    // 2. Determine amount (inline digit token -> caller defaultAmount -> rule.defaultAmount)
    const digitTokens = remainder.match(/\d+/g);
    const inlineAmt = digitTokens && digitTokens.length > 0 ? parseInt(digitTokens[digitTokens.length - 1], 10) : 0;
    const amt =
      inlineAmt > 0
        ? inlineAmt
        : defaultAmount > 0
        ? defaultAmount
        : rule.defaultAmount && rule.defaultAmount > 0
        ? rule.defaultAmount
        : 0;

    if (!amt || isNaN(amt) || amt <= 0) {
      return {
        matched: true,
        items: [],
        warning: `[${rawLine}] ထိုးကြေးပမာဏ မပါရှိပါ`
      };
    }

    // 3. Straight vs Rumble
    const forceStraight = /ဒဲ့|တဲ့|တည့်/i.test(remainder);
    const hasRumbleMod = /r|R|အာ|ပတ်လည်|ပတ်/i.test(remainder);
    const useRumble = !forceStraight && (Boolean(rule.isRumble) || hasRumbleMod);

    const items: ExpandedCustomRuleItem[] = [];
    if (useRumble) {
      const seen = new Set<string>();
      for (const num of numbers) {
        if (mode === '2d') {
          const revs = getTwoDReversal(num);
          const groupId = `r2d-custom-${generateUUID()}`;
          for (const r of revs) {
            if (!seen.has(r)) {
              seen.add(r);
              items.push({
                number: r,
                amount: amt,
                isRumble: true,
                betType: 'rumble',
                groupId,
                originalNumber: num,
                originalAmount: amt,
                permutations: revs,
                originalInput: `${rule.name} R (${num})`
              });
            }
          }
        } else {
          const perms = getPermutations(num);
          const groupId = `r3d-custom-${generateUUID()}`;
          for (const p of perms) {
            if (!seen.has(p)) {
              seen.add(p);
              items.push({
                number: p,
                amount: amt,
                isRumble: true,
                betType: 'rumble',
                groupId,
                originalNumber: num,
                originalAmount: amt,
                permutations: perms,
                originalInput: `${rule.name} R (${num})`
              });
            }
          }
        }
      }
    } else {
      for (const num of numbers) {
        items.push({
          number: num,
          amount: amt,
          isRumble: false,
          betType: 'straight',
          originalInput: `${rule.name} (${num})`
        });
      }
    }

    return { matched: true, items };
  }

  return { matched: false, items: [] };
}

/**
 * Generates a clean, immediately runnable test string for the Playground from any rule card.
 */
export function getRuleQuickTestInput(rule: CommandRule): string {
  if (rule.isCustom) {
    const trigger = extractCustomRuleTrigger(rule);
    if (rule.ruleAction === 'number_set' && trigger) {
      const amt = rule.defaultAmount && rule.defaultAmount > 0 ? rule.defaultAmount : (rule.module === '3d' ? 1000 : 500);
      return `${trigger} ${amt}`;
    }
    if (rule.exampleInput && rule.exampleInput.trim()) {
      return rule.exampleInput.split(/\s+သို့\s+/)[0].trim();
    }
    if (trigger && rule.replacementText) {
      return rule.module === 'football' ? `${trigger} 5000` : `${trigger} 500`;
    }
  }
  const ex = (rule.exampleInput || '').trim();
  if (!ex) return '';
  return ex.split(/\s+သို့\s+/)[0].trim();
}
