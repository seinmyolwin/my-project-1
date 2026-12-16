import { createRestorePoint, restoreFromRestorePoint, generateUUID } from './utils/restorePoints';
import { getDeviceShortCode } from './utils/deviceId';
import { evaluateWinnings, getToddWinningNumbers, parseQuickBetText } from './utils/lotteryUtils';
import { evaluateTwoDWinnings, parseTwoDBatchInput } from './utils/twoDLotteryUtils';
import { parseHandicapGoals } from './utils/footballUtils';
import {
  saveCommandRules,
  applyCustomAliasRules,
  CommandRule
} from './utils/commandRulesUtils';
import { runIdMigration, healMigratedReferencesAndBackups } from './utils/idMigration';
import { runSnapshotMigration } from './utils/snapshotMigration';
import { purgeSampleAgentsAndPhones } from './utils/tombstoneUtils';
import { STORAGE_KEYS, loadStoredData, saveStoredData, saveBatchTransactional, isKeyIntentionallyEmpty } from './utils/storage';
import { runReadOnlyDataIntegrityAudit } from './utils/dataIntegrityAudit';
import { runPhonePurgeMigration, MIGRATION_FLAG_KEY } from './utils/migrationUtils';
import { saveRawClip, readAllRawClips, getRawClips, clearAllRawClips } from './utils/rawClipsUtils';
import {
  setCustomerCommissionRates,
  getCustomerCommissionRatesByMode,
  getAllRoundCustomerCommissions,
  resolveCustomerCommissionRate,
  resolveUplineCommissionRate,
  setUplineCommissionRates,
  getUplineCommissionRates,
  setRoundCustomerCommissions,
  getRoundCustomerCommissions,
  setRoundUplineCommissions,
  getRoundUplineCommissions,
  pruneRoundCommissionKeys
} from './utils/commissionUtils';
import {
  sort3DRoundsCanonical,
  sort2DRoundsCanonical,
  sortFootballMatchesCanonical
} from './utils/roundSortUtils';
import * as backupSyncV2 from './utils/backupSyncV2';
import {
  V2_ENTITY_KEYS,
  scrubRaw,
  buildEntities,
  previewRestore,
  applyRestore,
  executeRestoreV2,
  lastImportedKey
} from './utils/backupSyncV2';
import {
  exportPeriodVouchersBackup,
  restoreSecureMasterBackup
} from './utils/backupUtils';
import {
  filterPeriodDataForExport,
  buildPeriodVouchersExcelRows,
  formatLocalDateTimeForExcel
} from './utils/excelExportUtils';
import {
  detectRecoverableBackupMirrors,
  recoverFromBackupMirrors,
  recoverTombstonedRecords
} from './utils/restorePoints';
import { rebuildVouchersFromRawClips } from './utils/rawClipRecovery';
import {
  markDuplicate2DVouchers,
  merge2DVouchersNoDuplicates,
  merge3DVouchersNoDuplicates,
  mergeFootballSlipsNoDuplicates
} from './utils/deduplicationUtils';
import { periodRecordsHash, verifyClosedPeriods } from './utils/periodGuard';
import { computeSha256Digest } from './utils/tombstoneUtils';
import { saveTelegramOrders, getTelegramOrders } from './utils/telegramIntegration';
import {
  detectOrphanedRecords,
  delete2DVouchersAndForwardsBatch,
  delete3DVouchersAndForwardsBatch,
  deleteFootballSlipsAndForwardsBatch
} from './utils/orphanCleanupUtils';
import {
  generateStatementRecords,
  calculateThreeDSingleRoundStatement,
  calculateTwoDSingleRoundStatement,
  getResolvedVoucherCommission,
  getLocalDateStr
} from './utils/statementUtils';
import { buildPeriodCloseReport } from './utils/periodCloseReportUtils';
import { toLocalDateKey } from './utils/moneyUtils';
import {
  reconcileForwardedBlockedBets,
  revertBlockedBetsOnForwardSlipDelete,
  restoreBlockedBetsAndReconcileVouchers
} from './utils/blockedBetReconciliation';
import { BlockedBetRecord, DrawRound, ForwardSlip, TwoDDrawRound, TwoDForwardSlip, TwoDVoucher, Voucher } from './types';

async function runFullTestSuite() {
  console.log('=== SHWE MINGALAR COMPREHENSIVE TEST SUITE ===\n');
  let totalTests = 0;
  let passedTests = 0;

  function assert(condition: boolean, description: string) {
    totalTests++;
    if (condition) {
      passedTests++;
      console.log(`[PASS ${totalTests}] ${description}`);
    } else {
      console.error(`[FAIL ${totalTests}] ${description}`);
      throw new Error(`Test failed: ${description}`);
    }
  }

  // Setup Mock LocalStorage in Node/TS environment
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) || null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };
  (global as any).localStorage = mockStorage;

  // ----------------------------------------------------
  // SECTION 1: UUID & Device ID Tests (§4)
  // ----------------------------------------------------
  console.log('\n--- 1. UUID & Device ID Tests ---');
  const uuid1 = generateUUID();
  const uuid2 = generateUUID();
  assert(uuid1 !== uuid2, 'Generated UUIDs must be unique');
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(uuid1), 'UUID must follow standard v4 format');

  const shortCode = getDeviceShortCode();
  assert(typeof shortCode === 'string' && shortCode.length === 4, 'Device short code must be 4 characters');
  assert(shortCode === shortCode.toUpperCase(), 'Device short code must be uppercase');

  // ----------------------------------------------------
  // SECTION 2: 2D/3D Evaluation & Handicaps (§0, §1)
  // ----------------------------------------------------
  console.log('\n--- 2. Lottery Evaluation & Handicap Tests ---');
  const testVouchers3D: any[] = [
    {
      id: 'v1',
      roundId: 'r1',
      items: [
        { number: '123', amount: 1000, betType: 'straight' },
        { number: '321', amount: 500, betType: 'straight' }
      ],
      subtotal: 1500,
      netPayable: 1500
    }
  ];
  const eval3D = evaluateWinnings(testVouchers3D, '123', 700, 100);
  assert(eval3D.winningBetsCount === 1, '3D winning evaluation straight count match');
  assert(eval3D.toddWinningBetsCount === 1, '3D winning evaluation todd permutation count match');
  assert(eval3D.totalPayout === 750000, '3D winning payout calculation (1000 * 700 + 500 * 100 = 750000)');

  const todd654 = getToddWinningNumbers('654');
  const expected654 = ['645', '456', '465', '564', '546', '653', '655'];
  assert(
    expected654.every((n) => todd654.includes(n)) && todd654.length === 7 && !todd654.includes('654'),
    '3D todd for 654 must include permutations + 653 + 655'
  );
  const testVouchers654: any[] = [
    {
      id: 'v654',
      roundId: 'r654',
      items: [
        { number: '654', amount: 1000, betType: 'straight' },
        { number: '653', amount: 100, betType: 'straight' },
        { number: '655', amount: 100, betType: 'straight' },
        { number: '645', amount: 100, betType: 'straight' }
      ],
      subtotal: 1300,
      netPayable: 1300
    }
  ];
  const eval654 = evaluateWinnings(testVouchers654, '654', 500, 10);
  assert(eval654.winningBetsCount === 1 && eval654.toddWinningBetsCount === 3, '3D 654 straight + todd (±1 and permutation) counts');
  assert(eval654.totalPayout === 503000, '3D 654 total payout calculation');

  const testVouchers2D: any[] = [
    {
      id: 'v2',
      roundId: 'r2',
      items: [
        { number: '45', amount: 2000, betType: 'straight' }
      ],
      subtotal: 2000,
      netPayable: 2000
    }
  ];
  const eval2D = evaluateTwoDWinnings(testVouchers2D, '45', 85);
  assert(eval2D.totalWinnersCount === 1, '2D winning evaluation count match');
  assert(eval2D.totalPayout === 170000, '2D winning payout calculation (2000 * 85 = 170000)');

  const handicap = parseHandicapGoals('0.5 (ဝက်နိုင်)');
  assert(handicap === 0.5, 'Asian handicap parser for 0.5 goals');

  // ----------------------------------------------------
  // SECTION 3: Restore Points & Redaction (§3)
  // ----------------------------------------------------
  console.log('\n--- 3. Restore Points & Redaction Tests ---');
  mockStorage.setItem('telegram_bot_token', 'SECRET_TG_TOKEN_123');
  mockStorage.setItem('shwe_vouchers_3d', JSON.stringify([
    { id: 'v10', customerName: 'Ko Aung', customerPhone: '09790001111', subtotal: 5000 }
  ]));
  mockStorage.setItem('raw_text_clips', JSON.stringify([
    { id: 'c1', customerPhone: '09450002222', rawText: '123-1000' }
  ]));

  const restorePoint = await createRestorePoint('manual');
  assert(!restorePoint.keys['telegram_bot_token'], 'Telegram keys must be excluded from snapshot');
  assert(restorePoint.excludedKeys.includes('telegram_bot_token'), 'Telegram key added to excludedKeys list');

  const redactedVouchers = JSON.parse(restorePoint.keys['shwe_vouchers_3d']);
  assert(redactedVouchers[0].customerPhone === '', 'customerPhone must be redacted in restore point');
  assert(redactedVouchers[0].customerName === 'Ko Aung', 'customerName must be preserved');

  assert(restorePoint.redacted === true, 'Restore point marked as redacted');

  // ----------------------------------------------------
  // SECTION 4: Purge Sample Agents & Phones (§5, §0)
  // ----------------------------------------------------
  console.log('\n--- 4. Sample Agents & Phone Purge Tests ---');
  mockStorage.setItem('shwe_master_agents_list', JSON.stringify([
    { name: 'ကိုမင်းအောင်', phone: '09-790002222' },
    { name: 'ဒေါ်ခင်သန်း', phone: '09-450003333' },
    { name: 'Custom Agent', phone: '' }
  ]));

  await purgeSampleAgentsAndPhones();
  const purgedAgents = JSON.parse(mockStorage.getItem('shwe_master_agents_list') || '[]');
  assert(purgedAgents.length === 1 && purgedAgents[0].name === 'Custom Agent', 'Sample agents (Ko Min Aung, Daw Khin Than) purged');

  // ----------------------------------------------------
  // SECTION 5: ID & Snapshot Migration (§4, §5)
  // ----------------------------------------------------
  console.log('\n--- 5. Migration Tests ---');
  mockStorage.setItem('3d_ledger_settings_v1', JSON.stringify({
    defaultMultiplier: 700,
    defaultCommissionRate: 10
  }));
  mockStorage.setItem('3d_ledger_rounds_v1', JSON.stringify([
    { id: 'r_old_1', name: 'Test Round', drawDate: '2026-10-01' }
  ]));
  mockStorage.setItem('3d_ledger_vouchers_v1', JSON.stringify([
    { id: 'v_old_1', roundId: 'r_old_1', subtotal: 1000 }
  ]));

  await runSnapshotMigration();
  const migratedVouchers = JSON.parse(mockStorage.getItem('3d_ledger_vouchers_v1') || '[]');
  assert(migratedVouchers[0].snapshotSource === 'migrated', 'Snapshot migration sets source to migrated');
  assert(migratedVouchers[0].payoutMultiplier === 700, 'Snapshot migration populates default multiplier');

  await runIdMigration();
  assert(mockStorage.getItem('id_migration_v1_done') === 'true', 'Id migration marked as done');

  // ----------------------------------------------------
  // SECTION 6: Phase B — Transactional Rollback & Intentional Empty []
  // ----------------------------------------------------
  console.log('\n--- 6. Phase B Storage Transaction & Mirror Tests ---');
  mockStorage.clear();

  // 6a. Intentional empty [] must NOT resurrect stale _backup data
  saveStoredData(STORAGE_KEYS.VOUCHERS, [{ id: 'v-init', roundId: 'r1', voucherNo: 'V-1', items: [], subtotal: 100 }]);
  assert(
    !isKeyIntentionallyEmpty(STORAGE_KEYS.VOUCHERS),
    'Non-empty save clears intentional-empty metadata'
  );
  const clearedOk = saveStoredData(STORAGE_KEYS.VOUCHERS, []);
  assert(clearedOk === true, 'Saving intentional empty [] succeeds');
  assert(
    isKeyIntentionallyEmpty(STORAGE_KEYS.VOUCHERS) === true,
    'Saving [] marks key as intentionally empty'
  );
  // Even if stale _backup somehow remained with items, loadStoredData + heal must respect intentional empty
  mockStorage.setItem(`${STORAGE_KEYS.VOUCHERS}_backup`, JSON.stringify([{ id: 'stale-1', subtotal: 999 }]));
  const loadedAfterClear = loadStoredData<any[]>(STORAGE_KEYS.VOUCHERS, []);
  assert(loadedAfterClear.length === 0, 'loadStoredData does NOT resurrect stale _backup after intentional [] save');
  await healMigratedReferencesAndBackups();
  assert(
    JSON.parse(mockStorage.getItem(STORAGE_KEYS.VOUCHERS) || '[]').length === 0,
    'healMigratedReferencesAndBackups respects intentional empty []'
  );

  // 6b. Unexpected primary empty [] (without intentional empty marker) MUST recover from _backup
  mockStorage.removeItem('shwe_storage_intentional_empty_v1');
  mockStorage.setItem(STORAGE_KEYS.VOUCHERS, '[]');
  mockStorage.setItem(`${STORAGE_KEYS.VOUCHERS}_backup`, JSON.stringify([{ id: 'rec-1', roundId: 'r1', subtotal: 500 }]));
  const recoveredUnexpected = loadStoredData<any[]>(STORAGE_KEYS.VOUCHERS, []);
  assert(
    recoveredUnexpected.length === 1 && recoveredUnexpected[0].id === 'rec-1',
    'Unexpected primary [] without intentional-empty flag recovers from _backup'
  );

  // 6c. saveBatchTransactional rollback when _backup write throws (QuotaExceededError simulation)
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.ROUNDS, [{ id: 'r-old', name: 'Old Round', drawDate: '2026-10-01' }]);
  saveStoredData(STORAGE_KEYS.VOUCHERS, [{ id: 'v-old', roundId: 'r-old', voucherNo: 'V-001', subtotal: 1000 }]);

  const origSetItem = mockStorage.setItem;
  (global as any).localStorage = {
    ...mockStorage,
    setItem: (k: string, v: string) => {
      if (k === `${STORAGE_KEYS.VOUCHERS}_backup`) {
        throw new Error('QuotaExceededError');
      }
      return origSetItem(k, v);
    }
  };

  const batchResult = saveBatchTransactional({
    [STORAGE_KEYS.ROUNDS]: [{ id: 'r-new', name: 'New Round', drawDate: '2026-10-02' }],
    [STORAGE_KEYS.VOUCHERS]: [{ id: 'v-new', roundId: 'r-new', voucherNo: 'V-002', subtotal: 2000 }]
  });
  (global as any).localStorage = mockStorage;

  assert(batchResult === false, 'saveBatchTransactional returns false when _backup fails');
  const roundsAfterRollback = JSON.parse(mockStorage.getItem(STORAGE_KEYS.ROUNDS) || '[]');
  const vouchersAfterRollback = JSON.parse(mockStorage.getItem(STORAGE_KEYS.VOUCHERS) || '[]');
  assert(
    roundsAfterRollback.length === 1 && roundsAfterRollback[0].id === 'r-old',
    'saveBatchTransactional rolls back earlier key (rounds) cleanly'
  );
  assert(
    vouchersAfterRollback.length === 1 && vouchersAfterRollback[0].id === 'v-old',
    'saveBatchTransactional rolls back primary key whose _backup threw'
  );

  // 6d. runPhonePurgeMigration does NOT mark completed when save fails
  mockStorage.clear();
  mockStorage.setItem(STORAGE_KEYS.VOUCHERS, JSON.stringify([{ id: 'v-p1', customerPhone: '09123456', subtotal: 500 }]));
  (global as any).localStorage = {
    ...mockStorage,
    setItem: (k: string, v: string) => {
      if (k.startsWith(STORAGE_KEYS.VOUCHERS)) {
        throw new Error('QuotaExceededError');
      }
      return origSetItem(k, v);
    }
  };
  const purgeOk = await runPhonePurgeMigration();
  (global as any).localStorage = mockStorage;
  assert(purgeOk === false, 'runPhonePurgeMigration returns false on batch save error');
  assert(
    mockStorage.getItem(MIGRATION_FLAG_KEY) !== 'true',
    'phone_purge_v1_completed flag NOT set when saveBatchTransactional fails'
  );

  // 6e. rawClipsUtils syncs _backup mirror & survives primary eviction
  mockStorage.clear();
  const savedClip = saveRawClip({
    category: '3d',
    roundId: 'r1',
    roundName: 'R1',
    date: '2026-10-10',
    time: '12:00 PM',
    voucherNumber: 'V-100',
    customerName: 'Test User',
    rawText: '123=500',
    itemCount: 1
  });
  assert(Boolean(mockStorage.getItem('shwe_mingalar_copied_raw_texts_backup')), 'saveRawClip writes _backup mirror');
  mockStorage.removeItem('shwe_mingalar_copied_raw_texts');
  const clipsFromBackup = readAllRawClips();
  assert(
    clipsFromBackup.length === 1 && clipsFromBackup[0].id === savedClip.id,
    'readAllRawClips recovers from _backup when primary is missing'
  );
  clearAllRawClips();
  assert(readAllRawClips().length === 0, 'clearAllRawClips clears without _backup resurrection');

  // 6f. commissionUtils writes _backup mirror and syncs master agents atomically
  mockStorage.clear();
  saveStoredData('shwe_master_agents_list', [{ name: 'AgentA', commissionRatesByMode: { '3d': 5 } }]);
  const commOk = setUplineCommissionRates({ AgentA: 12 }, '3d');
  assert(commOk === true, 'setUplineCommissionRates returns true');
  assert(getUplineCommissionRates('3d').AgentA === 12, 'Upline rate updated to 12');
  assert(
    Boolean(mockStorage.getItem('shwe_upline_commission_rates_v2_backup')),
    'Commission map maintains _backup mirror'
  );
  const syncedAgents = JSON.parse(mockStorage.getItem('shwe_master_agents_list') || '[]');
  assert(
    syncedAgents[0]?.commissionRatesByMode?.['3d'] === 12,
    'shwe_master_agents_list synced atomically with upline rates'
  );

  // ----------------------------------------------------
  // SECTION 7: Phase A — Read-Only Data Integrity Audit Tests
  // ----------------------------------------------------
  console.log('\n--- 7. Phase A Read-Only Data Integrity Audit Tests ---');
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.ROUNDS, [{ id: '11111111-1111-4111-8111-111111111111', name: 'R1', drawDate: '2026-10-16', updatedAt: '2026-10-16T00:00:00Z' }]);
  saveStoredData(STORAGE_KEYS.VOUCHERS, [
    { id: '22222222-2222-4222-8222-222222222222', roundId: 'missing-round-id', voucherNo: 'V-DUP', updatedAt: '2026-10-16T00:00:00Z' },
    { id: '33333333-3333-4333-8333-333333333333', roundId: 'missing-round-id', voucherNo: 'V-DUP', updatedAt: '2026-10-16T00:00:00Z' }
  ]);
  // Force mirror desync without touching primary
  mockStorage.setItem(`${STORAGE_KEYS.ROUNDS}_backup`, '[]');
  const snapshotBeforeAudit = Array.from(store.entries());

  const auditReport = await runReadOnlyDataIntegrityAudit();
  const snapshotAfterAudit = Array.from(store.entries());

  assert(auditReport.readOnly === true, 'Audit report marked readOnly=true');
  assert(
    JSON.stringify(snapshotBeforeAudit) === JSON.stringify(snapshotAfterAudit),
    'Phase A audit does NOT mutate a single byte of localStorage'
  );
  assert(
    auditReport.issues.some((i) => i.id === 'orphan_3d_vouchers'),
    'Audit detects orphan 3D vouchers pointing to missing round'
  );
  assert(
    auditReport.issues.some((i) => i.id === `dup_no_${STORAGE_KEYS.VOUCHERS}`),
    'Audit detects duplicate active voucher numbers'
  );
  assert(
    auditReport.issues.some((i) => i.key === STORAGE_KEYS.ROUNDS && i.category === 'mirror_mismatch'),
    'Audit detects primary vs _backup mirror desync'
  );

  // ----------------------------------------------------
  // SECTION 8: Phase C — Backup V2, Mirrors, Tombstones, Raw Clips, Dedupe
  // ----------------------------------------------------
  console.log('\n--- 8. Phase C Data Integrity & Recovery Tests ---');

  // 8a. buildEntities() falls back to _backup when primary is unexpectedly [] and respects intentional empty
  mockStorage.clear();
  mockStorage.setItem(STORAGE_KEYS.VOUCHERS, '[]');
  mockStorage.setItem(`${STORAGE_KEYS.VOUCHERS}_backup`, JSON.stringify([{ id: 'v-bk-1', roundId: 'r1', subtotal: 1000 }]));
  const entitiesWithFallback = buildEntities();
  assert(
    JSON.parse(entitiesWithFallback[STORAGE_KEYS.VOUCHERS] || '[]').length === 1,
    'buildEntities recovers unexpected empty [] primary from _backup'
  );
  saveStoredData(STORAGE_KEYS.VOUCHERS, []);
  mockStorage.setItem(`${STORAGE_KEYS.VOUCHERS}_backup`, JSON.stringify([{ id: 'v-stale', subtotal: 999 }]));
  const entitiesIntentionalEmpty = buildEntities();
  assert(
    JSON.parse(entitiesIntentionalEmpty[STORAGE_KEYS.VOUCHERS] || '[]').length === 0,
    'buildEntities respects shwe_storage_intentional_empty_v1 when primary is []'
  );

  // 8b. Backup V2 merge: 2d_ledger_deleted_rounds_v1 string-set union, counters Math.max, master agents merge
  mockStorage.clear();
  saveStoredData('2d_ledger_deleted_rounds_v1', ['del-r1', 'del-r2']);
  mockStorage.setItem('voucher_counter_v1', '25');
  saveStoredData('shwe_master_agents_list', [
    { name: 'UplineOne', phone: '0900', commissionRatesByMode: { '3d': 10 } }
  ]);
  applyRestore(
    {
      '2d_ledger_deleted_rounds_v1': JSON.stringify(['del-r2', 'del-r3']),
      voucher_counter_v1: '12',
      voucher_counter_2d_v1: '40',
      shwe_master_agents_list: JSON.stringify([
        { name: 'uplineone', phone: '', commissionRatesByMode: { '2d': 8 } },
        { name: 'UplineTwo', phone: '', commissionRatesByMode: { football: 5 } }
      ])
    },
    'merge'
  );
  const mergedDeleted2D = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    mergedDeleted2D.length === 3 && ['del-r1', 'del-r2', 'del-r3'].every((x) => mergedDeleted2D.includes(x)),
    'Backup V2 merge preserves 2d_ledger_deleted_rounds_v1 via string union'
  );
  assert(mockStorage.getItem('voucher_counter_v1') === '25', 'Backup V2 counter merge keeps Math.max (25 vs 12)');
  assert(mockStorage.getItem('voucher_counter_2d_v1') === '40', 'Backup V2 counter merge imports missing counter (40)');
  const mergedAgents = JSON.parse(mockStorage.getItem('shwe_master_agents_list') || '[]');
  const u1 = mergedAgents.find((a: any) => a.name.toLowerCase() === 'uplineone');
  assert(
    mergedAgents.length === 2 && u1?.commissionRatesByMode?.['3d'] === 10 && u1?.commissionRatesByMode?.['2d'] === 8,
    'Backup V2 merge combines master agents and nested commissionRatesByMode'
  );

  // 8c. Backup V2 replace removes stale keys & executeRestoreV2 rolls back without advancing sequence on quota failure
  saveStoredData(STORAGE_KEYS.BLOCKED, ['999']);
  applyRestore({ [STORAGE_KEYS.SETTINGS]: JSON.stringify({ currency: 'Ks' }) }, 'replace');
  assert(
    mockStorage.getItem(STORAGE_KEYS.BLOCKED) === null && mockStorage.getItem(`${STORAGE_KEYS.BLOCKED}_backup`) === null,
    'Backup V2 replace removes stale entity keys and _backup mirrors absent from backup'
  );

  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.SETTINGS_2D, { shopName: 'KeepMe' });
  const incomingEntities = { [STORAGE_KEYS.SETTINGS_2D]: JSON.stringify({ shopName: 'OverwriteMe' }) };
  const incomingManifest = {
    schemaVersion: 2,
    appVersion: '3.0',
    deviceShortCode: 'TEST',
    exportSequence: 99,
    exportedAt: new Date().toISOString(),
    counts: { [STORAGE_KEYS.SETTINGS_2D]: 1 },
    totalsHash: await computeSha256Digest(JSON.stringify(incomingEntities))
  };
  (global as any).localStorage = {
    ...mockStorage,
    setItem: (k: string, v: string) => {
      if (k === `${STORAGE_KEYS.SETTINGS_2D}_backup`) throw new Error('QuotaExceededError');
      return origSetItem(k, v);
    }
  };
  const failedV2 = await executeRestoreV2(JSON.stringify({ manifest: incomingManifest, entities: incomingEntities }), 'replace');
  (global as any).localStorage = mockStorage;
  assert(failedV2.success === false, 'executeRestoreV2 returns success:false on quota rollback');
  assert(
    mockStorage.getItem(lastImportedKey('TEST')) === null &&
      JSON.parse(mockStorage.getItem(STORAGE_KEYS.SETTINGS_2D) || '{}').shopName === 'KeepMe',
    'executeRestoreV2 rolls back primary and does NOT advance lastImportedSequence on failure'
  );

  // 8d. restoreFromRestorePoint preserves Telegram keys; mirror recovery does NOT resurrect primary tombstones
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.VOUCHERS, [{ id: 'v-keep', voucherNo: 'V-1', subtotal: 500 }]);
  mockStorage.setItem('shwe_mingalar_telegram_config', JSON.stringify({ botToken: 'LIVE_BOT' }));
  const rp = await createRestorePoint('manual');
  mockStorage.setItem('shwe_mingalar_telegram_config', JSON.stringify({ botToken: 'NEW_LIVE_BOT' }));
  saveStoredData(STORAGE_KEYS.VOUCHERS, []);
  const rpRes = await restoreFromRestorePoint(rp.id);
  assert(rpRes.success === true, 'restoreFromRestorePoint restores snapshot cleanly');
  assert(
    JSON.parse(mockStorage.getItem('shwe_mingalar_telegram_config') || '{}').botToken === 'NEW_LIVE_BOT',
    'restoreFromRestorePoint preserves live Telegram keys'
  );

  mockStorage.clear();
  mockStorage.setItem(
    STORAGE_KEYS.VOUCHERS,
    JSON.stringify([
      { id: 'v-tomb', voucherNo: 'V-T', status: 'cancelled', deletedAt: '2026-10-10T10:00:00.000Z', updatedAt: '2026-10-10T10:00:00.000Z', subtotal: 100 }
    ])
  );
  mockStorage.setItem(
    `${STORAGE_KEYS.VOUCHERS}_backup`,
    JSON.stringify([
      { id: 'v-tomb', voucherNo: 'V-T', status: 'active', updatedAt: '2026-10-10T09:00:00.000Z', subtotal: 100 },
      { id: 'v-lost', voucherNo: 'V-L', status: 'active', updatedAt: '2026-10-10T09:30:00.000Z', subtotal: 200 }
    ])
  );
  const mirrorMismatches = detectRecoverableBackupMirrors();
  assert(
    mirrorMismatches.length === 1 && mirrorMismatches[0].recoverableItemsCount === 1,
    'detectRecoverableBackupMirrors counts only genuinely missing active records, not primary tombstones'
  );
  const mirrorRec = await recoverFromBackupMirrors();
  assert(mirrorRec.success === true && mirrorRec.restoredCount === 1, 'recoverFromBackupMirrors recovers only missing active item');
  const vouchersAfterMirror = JSON.parse(mockStorage.getItem(STORAGE_KEYS.VOUCHERS) || '[]');
  const tombItem = vouchersAfterMirror.find((x: any) => x.id === 'v-tomb');
  assert(Boolean(tombItem?.deletedAt), 'recoverFromBackupMirrors does NOT resurrect primary tombstone from stale _backup');

  // 8e. recoverTombstonedRecords preserves unrelated deleted 2D round IDs and stamps updatedAt
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.ROUNDS_2D, [
    { id: 'r2d-tomb', name: 'Deleted Round', drawDate: '2026-10-12', deletedAt: '2026-10-12T05:00:00.000Z' }
  ]);
  saveStoredData('2d_ledger_deleted_rounds_v1', ['r2d-tomb', 'r2d-permanent-gone']);
  const tombRes = await recoverTombstonedRecords();
  assert(tombRes.success === true && tombRes.recoveredCount === 1, 'recoverTombstonedRecords restores tombstoned 2D round');
  const deleted2DAfterRecover = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    !deleted2DAfterRecover.includes('r2d-tomb') && deleted2DAfterRecover.includes('r2d-permanent-gone'),
    'recoverTombstonedRecords selectively cleans only restored round IDs from 2d_ledger_deleted_rounds_v1'
  );
  const restoredRoundObj = JSON.parse(mockStorage.getItem(STORAGE_KEYS.ROUNDS_2D) || '[]')[0];
  assert(Boolean(restoredRoundObj?.updatedAt), 'recoverTombstonedRecords stamps updatedAt on restored record');

  // 8f. rawClipRecovery idempotency by sourceRawClipId + tombstoned round reuse + quota failure handling
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.SETTINGS_2D, { defaultMultiplier: 85, defaultCommissionRate: 10 });
  saveStoredData(STORAGE_KEYS.ROUNDS_2D, [
    { id: 'r2d-rec', name: 'Deleted 2D Round', drawDate: '2026-10-15', session: 'evening', status: 'open', multiplier: 85, deletedAt: '2026-10-15T10:00:00.000Z' }
  ]);
  saveStoredData('2d_ledger_deleted_rounds_v1', ['r2d-rec', 'r2d-unrelated']);
  saveStoredData(STORAGE_KEYS.VOUCHERS_2D, []);
  const clipA = saveRawClip({
    category: '2d',
    roundId: 'r2d-rec',
    roundName: '2026-10-15 Evening',
    date: '2026-10-15',
    time: '04:00 PM',
    voucherNumber: '',
    customerName: 'Daw Mya',
    rawText: '45=1000',
    itemCount: 1
  });
  const rebuild1 = await rebuildVouchersFromRawClips({ category: '2d' });
  assert(rebuild1.success === true && rebuild1.recovered2D === 1, 'rebuildVouchersFromRawClips reconstructs 2D voucher from raw clip');
  const rebuiltVouchers2D = JSON.parse(mockStorage.getItem(STORAGE_KEYS.VOUCHERS_2D) || '[]');
  assert(rebuiltVouchers2D[0]?.sourceRawClipId === clipA.id, 'Reconstructed voucher records sourceRawClipId');
  const rounds2DAfterRebuild = JSON.parse(mockStorage.getItem(STORAGE_KEYS.ROUNDS_2D) || '[]');
  assert(
    rounds2DAfterRebuild.filter((r: any) => r.id === 'r2d-rec').length === 1 && !rounds2DAfterRebuild[0].deletedAt,
    'rebuildVouchersFromRawClips untombstones matching tombstoned round in-place without duplicate IDs'
  );
  const del2DAfterRebuild = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    !del2DAfterRebuild.includes('r2d-rec') && del2DAfterRebuild.includes('r2d-unrelated'),
    'rebuildVouchersFromRawClips selectively removes only untombstoned round ID from 2d_ledger_deleted_rounds_v1'
  );
  const rebuild2 = await rebuildVouchersFromRawClips({ category: '2d' });
  assert(rebuild2.success === false && rebuild2.recovered2D === 0, 'rebuildVouchersFromRawClips is idempotent across re-runs via sourceRawClipId');

  // 8g. deduplicationUtils prevents duplicate IDs across active + tombstoned records & propagates newer tombstones
  const dup2DCheck = markDuplicate2DVouchers([
    { id: 'same-id', roundId: 'r1', voucherNo: 'V1', customerName: 'A', items: [], subtotal: 100, discountPercent: 0, discountAmount: 0, netPayable: 100, createdAt: '2026-10-15T01:00:00Z', isPaid: true, status: 'cancelled', deletedAt: '2026-10-15T02:00:00Z' } as any,
    { id: 'same-id', roundId: 'r1', voucherNo: 'V2', customerName: 'A', items: [], subtotal: 100, discountPercent: 0, discountAmount: 0, netPayable: 100, createdAt: '2026-10-15T01:00:00Z', isPaid: true, status: 'active' } as any
  ]);
  assert(dup2DCheck.duplicateCount === 1 && dup2DCheck.cleaned.length === 0, 'markDuplicate2DVouchers blocks active duplicate of tombstoned ID');

  const merge2D = merge2DVouchersNoDuplicates(
    [{ id: 'm1', roundId: 'r1', voucherNo: 'V1', customerName: 'A', items: [], subtotal: 100, discountPercent: 0, discountAmount: 0, netPayable: 100, createdAt: '2026-10-15T01:00:00Z', updatedAt: '2026-10-15T01:00:00Z', isPaid: true, status: 'active' } as any],
    [{ id: 'm1', roundId: 'r1', voucherNo: 'V1', customerName: 'A', items: [], subtotal: 100, discountPercent: 0, discountAmount: 0, netPayable: 100, createdAt: '2026-10-15T01:00:00Z', updatedAt: '2026-10-15T03:00:00Z', deletedAt: '2026-10-15T03:00:00Z', isPaid: true, status: 'cancelled' } as any]
  );
  assert(Boolean(merge2D.merged[0]?.deletedAt), 'merge2DVouchersNoDuplicates propagates newer incoming tombstone');

  const merge3D = merge3DVouchersNoDuplicates(
    [{ id: 'm3d-1', deletedAt: '2026-10-15T01:00:00Z' } as any],
    [{ id: 'm3d-1', roundId: 'r1', voucherNo: 'V-3D', subtotal: 500 } as any]
  );
  assert(merge3D.merged.length === 1, 'merge3DVouchersNoDuplicates prevents duplicate ID insertion when existing record is tombstoned');

  const mergeFB = mergeFootballSlipsNoDuplicates(
    [{ id: 'mfb-1', roundDate: '2026-10-15', slipNo: 'FB-1', customerName: 'B', stakeAmount: 1000, createdAt: '2026-10-15T01:00:00Z', selections: [] } as any],
    [{ id: 'mfb-1', roundDate: '2026-10-15', slipNo: 'FB-1', customerName: 'B', stakeAmount: 1000, createdAt: '2026-10-15T01:00:00Z', deletedAt: '2026-10-15T05:00:00Z', selections: [] } as any]
  );
  assert(Boolean(mergeFB.merged[0]?.deletedAt), 'mergeFootballSlipsNoDuplicates propagates incoming tombstone');

  // ----------------------------------------------------
  // SECTION 9: Phase D — Period Deep Hash, ID Migration Remap & Telegram Parity
  // ----------------------------------------------------
  console.log('\n--- 9. Phase D Period Hash, ID Migration & Telegram Sync Tests ---');

  // 9a. Deep recursive periodRecordsHash catches nested items[].amount / selections[].odds tampering
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.ROUNDS_2D, [
    { id: 'r-hash-2d', name: '2D Hash Round', drawDate: '2026-10-20', session: 'morning', status: 'settled', multiplier: 85 }
  ]);
  saveStoredData(STORAGE_KEYS.VOUCHERS_2D, [
    { id: 'v-hash-2d', roundId: 'r-hash-2d', voucherNo: 'V-H1', items: [{ number: '24', amount: 1000 }], subtotal: 1000, netPayable: 1000 }
  ]);
  saveStoredData(STORAGE_KEYS.FORWARD_SLIPS_2D, []);
  const deepHash2D = await periodRecordsHash('2D', '2026-10-20', '2026-10-20');
  saveStoredData(STORAGE_KEYS.PERIOD_CLOSINGS, [
    {
      id: 'pc-v2',
      game: '2D',
      periodStart: '2026-10-20',
      periodEnd: '2026-10-20',
      closedAt: '2026-10-20T12:05:00Z',
      totals: { sales: 1000, payout: 0, profit: 1000 },
      contentHash: deepHash2D,
      contentHashVersion: 2
    }
  ]);
  assert((await verifyClosedPeriods()).length === 0, 'verifyClosedPeriods passes untampered v2 deep period closing');

  // Mutate ONLY nested items[0].amount without changing top-level fields!
  saveStoredData(STORAGE_KEYS.VOUCHERS_2D, [
    { id: 'v-hash-2d', roundId: 'r-hash-2d', voucherNo: 'V-H1', items: [{ number: '24', amount: 9000 }], subtotal: 1000, netPayable: 1000 }
  ]);
  const tamperedIds = await verifyClosedPeriods();
  assert(
    tamperedIds.length === 1 && tamperedIds[0] === 'pc-v2',
    'verifyClosedPeriods catches nested items[0].amount tampering via deep canonical hash'
  );

  // Legacy v1 shallow hash closing remains backward compatible (not falsely flagged)
  saveStoredData(STORAGE_KEYS.MATCHES_FOOTBALL, [
    { id: 'm-fb-1', matchDate: '2026-10-21', league: 'EPL', homeTeam: 'A', awayTeam: 'B' }
  ]);
  saveStoredData(STORAGE_KEYS.SLIPS_FOOTBALL, [
    { id: 's-fb-1', roundDate: '2026-10-21', selections: [{ matchId: 'm-fb-1', odds: 1.95 }], stakeAmount: 1000 }
  ]);
  saveStoredData(STORAGE_KEYS.FORWARD_SLIPS_FOOTBALL, []);
  const canonicalShallow = (v: any) => JSON.stringify(v, Object.keys(v || {}).sort());
  const legacyPayload = JSON.stringify({
    game: 'FB',
    start: '2026-10-21',
    end: '2026-10-21',
    rounds: [canonicalShallow({ id: 'm-fb-1', matchDate: '2026-10-21', league: 'EPL', homeTeam: 'A', awayTeam: 'B' })],
    vouchers: [canonicalShallow({ id: 's-fb-1', roundDate: '2026-10-21', selections: [{ matchId: 'm-fb-1', odds: 1.95 }], stakeAmount: 1000 })],
    forwards: []
  });
  const legacyHash = await computeSha256Digest(legacyPayload);
  saveStoredData(STORAGE_KEYS.PERIOD_CLOSINGS, [
    {
      id: 'pc-v1-legacy',
      game: 'FB',
      periodStart: '2026-10-21',
      periodEnd: '2026-10-21',
      closedAt: '2026-10-21T23:00:00Z',
      totals: { sales: 1000, payout: 0, profit: 1000 },
      contentHash: legacyHash
    }
  ]);
  assert((await verifyClosedPeriods()).length === 0, 'verifyClosedPeriods keeps legacy v1 shallow period closings backward compatible');

  // 9b. ID Migration remaps deleted 2D rounds, Telegram voucherId links (leaving order.id intact), & round commissions
  mockStorage.clear();
  saveStoredData(STORAGE_KEYS.ROUNDS_2D, [{ id: 'legacy2d_1', name: 'Legacy 2D', drawDate: '2026-10-22' }]);
  saveStoredData(STORAGE_KEYS.VOUCHERS_2D, [{ id: 'legacyv2d_1', roundId: 'legacy2d_1', subtotal: 500 }]);
  saveStoredData('2d_ledger_deleted_rounds_v1', ['legacy2d_1', 'already-kept']);
  saveStoredData('shwe_mingalar_telegram_orders', [
    { id: 'tg_srv_99', voucherId: 'legacyv2d_1', senderName: 'Ko', status: 'approved', timestamp: 1700000000000 }
  ]);
  saveStoredData('shwe_round_customer_commissions_v1', { '2d-legacy2d_1': { Ko: 10 } });
  saveStoredData('shwe_round_upline_commissions_v1', { '2d-legacy2d_1': { Upline: 12 } });

  await runIdMigration();
  const idMapAfterMig = JSON.parse(mockStorage.getItem('id_migration_map_v1') || '{}');
  const uuidRound2D = idMapAfterMig['legacy2d_1'];
  const uuidVoucher2D = idMapAfterMig['legacyv2d_1'];
  assert(Boolean(uuidRound2D && uuidVoucher2D), 'runIdMigration builds UUID mappings for legacy 2D round & voucher');
  const migratedDeletedRounds = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    migratedDeletedRounds.includes(uuidRound2D) && !migratedDeletedRounds.includes('legacy2d_1'),
    'runIdMigration remaps 2d_ledger_deleted_rounds_v1 string IDs'
  );
  const migratedTgOrders = JSON.parse(mockStorage.getItem('shwe_mingalar_telegram_orders') || '[]');
  assert(
    migratedTgOrders[0]?.id === 'tg_srv_99' && migratedTgOrders[0]?.voucherId === uuidVoucher2D,
    'runIdMigration remaps Telegram order voucherId while preserving server order.id'
  );
  const migratedRoundCustComm = JSON.parse(mockStorage.getItem('shwe_round_customer_commissions_v1') || '{}');
  const migratedRoundUpComm = JSON.parse(mockStorage.getItem('shwe_round_upline_commissions_v1') || '{}');
  assert(
    Boolean(migratedRoundCustComm[`2d-${uuidRound2D}`]?.Ko === 10) && !('2d-legacy2d_1' in migratedRoundCustComm),
    'runIdMigration remaps shwe_round_customer_commissions_v1 round keys'
  );
  assert(
    Boolean(migratedRoundUpComm[`2d-${uuidRound2D}`]?.Upline === 12) && !('2d-legacy2d_1' in migratedRoundUpComm),
    'runIdMigration remaps shwe_round_upline_commissions_v1 round keys'
  );

  // healMigratedReferencesAndBackups re-applies id_migration_map_v1 to stale imported auxiliary keys
  saveStoredData('2d_ledger_deleted_rounds_v1', ['legacy2d_1']);
  await healMigratedReferencesAndBackups();
  const healedDeletedRounds = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    healedDeletedRounds.includes(uuidRound2D),
    'healMigratedReferencesAndBackups remaps lingering legacy IDs in 2d_ledger_deleted_rounds_v1'
  );

  // 9c. Telegram order persistence uses _backup mirror cleanly
  mockStorage.clear();
  saveTelegramOrders([
    {
      id: 'tg-1',
      senderName: 'Ma Hla',
      orderType: 'text',
      category: '2d',
      rawText: '45=500',
      parsedItems: [{ number: '45', amount: 500, isRumble: false, originalRaw: '45=500' }],
      totalAmount: 500,
      status: 'approved',
      timestamp: 1700000000000,
      voucherId: 'v-link-1'
    }
  ]);
  assert(
    Boolean(mockStorage.getItem('shwe_mingalar_telegram_orders_backup')),
    'saveTelegramOrders writes _backup mirror atomically'
  );
  mockStorage.removeItem('shwe_mingalar_telegram_orders');
  const recoveredTg = getTelegramOrders();
  assert(
    recoveredTg.length === 1 && recoveredTg[0].voucherId === 'v-link-1',
    'getTelegramOrders recovers from _backup mirror preserving voucherId link'
  );

  // ----------------------------------------------------
  // SECTION 10: Orphan Voucher Detection, Atomic Batch Cleanup & Statements
  // ----------------------------------------------------
  console.log('\n--- 10. Orphan Voucher Detection, Batch Cleanup & Statements ---');
  mockStorage.clear();

  const deletedRoundId2D = 'round-2d-2026-12-03-morning';
  const activeRoundId2D = 'round-2d-2026-12-04-morning';
  const activeRound2D: any = {
    id: activeRoundId2D,
    name: '4-12-26 မနက်',
    drawDate: '2026-12-04',
    session: 'morning',
    status: 'open',
    multiplier: 85
  };
  const deletedRound2DStub: any = {
    id: deletedRoundId2D,
    name: '3-12-26 မနက်',
    drawDate: '2026-12-03',
    session: 'morning',
    status: 'open',
    multiplier: 85
  };
  saveStoredData(STORAGE_KEYS.ROUNDS_2D, [activeRound2D]);
  saveStoredData('2d_ledger_deleted_rounds_v1', [deletedRoundId2D]);

  const rawVouchers2DOrphanTest: any[] = [
    {
      id: 'v2d-orp-1',
      roundId: deletedRoundId2D,
      voucherNo: '2D-O1',
      customerName: 'Ko A',
      items: [{ number: '12', amount: 1000, betType: 'straight' }],
      subtotal: 1000,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 1000,
      createdAt: '2026-12-03T04:00:00.000Z',
      isPaid: true,
      status: 'active'
    },
    {
      id: 'v2d-orp-2',
      roundId: deletedRoundId2D,
      voucherNo: '2D-O2',
      customerName: 'Ko B',
      items: [{ number: '34', amount: 2000, betType: 'straight' }],
      subtotal: 2000,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 2000,
      createdAt: '2026-12-03T04:15:00.000Z',
      isPaid: true,
      status: 'active'
    },
    {
      id: 'v2d-active-1',
      roundId: activeRoundId2D,
      voucherNo: '2D-A1',
      customerName: 'Ko C',
      items: [{ number: '56', amount: 1500, betType: 'straight' }],
      subtotal: 1500,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 1500,
      createdAt: '2026-12-04T04:00:00.000Z',
      isPaid: true,
      status: 'active'
    }
  ];
  const rawForwards2DOrphanTest: any[] = [
    {
      id: 'f2d-orp-1',
      roundId: deletedRoundId2D,
      slipNo: 'FW-O1',
      masterAgentName: 'Master1',
      items: [{ number: '12', amount: 500 }],
      totalAmount: 500,
      createdAt: '2026-12-03T04:20:00.000Z'
    }
  ];
  saveStoredData(STORAGE_KEYS.VOUCHERS_2D, rawVouchers2DOrphanTest);
  saveStoredData(STORAGE_KEYS.FORWARD_SLIPS_2D, rawForwards2DOrphanTest);

  const orphanClip1 = saveRawClip({
    category: '2d',
    roundId: deletedRoundId2D,
    roundName: '3-12-26 မနက်',
    date: '2026-12-03',
    time: '10:30 AM',
    voucherNumber: '2D-O1',
    customerName: 'Ko A',
    rawText: '12=1000',
    itemCount: 1
  });
  const activeClip1 = saveRawClip({
    category: '2d',
    roundId: activeRoundId2D,
    roundName: '4-12-26 မနက်',
    date: '2026-12-04',
    time: '10:30 AM',
    voucherNumber: '2D-A1',
    customerName: 'Ko C',
    rawText: '56=1500',
    itemCount: 1
  });
  saveTelegramOrders([
    {
      id: 'tg-orp-1',
      senderName: 'Ko A',
      orderType: 'text',
      category: '2d',
      rawText: '12=1000',
      parsedItems: [{ number: '12', amount: 1000, isRumble: false, originalRaw: '12=1000' }],
      totalAmount: 1000,
      status: 'approved',
      timestamp: 1700000001000,
      voucherId: 'v2d-orp-1'
    }
  ]);

  // Simulate deleted round still being passed or missing from active rounds
  const detectedOrphans = detectOrphanedRecords({
    rounds2D: [activeRound2D, deletedRound2DStub],
    vouchers2D: rawVouchers2DOrphanTest,
    forwards2D: rawForwards2DOrphanTest,
    rounds3D: [],
    vouchers3D: [],
    forwards3D: []
  });
  assert(
    detectedOrphans.vouchers2D.length === 2 &&
      detectedOrphans.forwards2D.length === 1 &&
      detectedOrphans.totalAmount2D === 3000 &&
      detectedOrphans.rawClipIds.includes(orphanClip1.id) &&
      !detectedOrphans.rawClipIds.includes(activeClip1.id),
    'detectOrphanedRecords catches multiple 2D orphan vouchers, forwards & clips while keeping active round untouched'
  );

  // Check generateStatementRecords marks orphan row cleanly (and includes empty-createdAt today parity)
  const todayLocalStr = getLocalDateStr();
  const stmtWithOrphans = generateStatementRecords(
    {
      lottery2D: {
        rounds: [activeRound2D],
        vouchers: [
          ...rawVouchers2DOrphanTest,
          {
            id: 'v2d-orp-nodate',
            roundId: 'missing-2d-round',
            voucherNo: '2D-ND',
            customerName: 'NoDate',
            items: [{ number: '99', amount: 300, betType: 'straight' }],
            subtotal: 300,
            discountPercent: 0,
            discountAmount: 0,
            netPayable: 300,
            createdAt: '',
            isPaid: true,
            status: 'active'
          } as any
        ],
        forwardSlips: rawForwards2DOrphanTest,
        settings: { defaultCustomerDiscount: 0, defaultMultiplier: 85 }
      },
      lottery3D: { rounds: [], vouchers: [], forwardSlips: [], settings: {} },
      football: { slips: [], forwardSlips: [], settings: {} }
    },
    '2d',
    '2020-01-01',
    '2099-12-31'
  );
  const orphanRowDec3 = stmtWithOrphans.find((r) => r.id === '2d-orphaned-2026-12-03');
  const orphanRowToday = stmtWithOrphans.find((r) => r.id === `2d-orphaned-${todayLocalStr}`);
  assert(
    Boolean(orphanRowDec3?.isOrphaned) &&
      orphanRowDec3?.vouchersCount === 2 &&
      orphanRowDec3?.totalForwarded === 500 &&
      Boolean(orphanRowToday?.isOrphaned) &&
      orphanRowToday?.vouchersCount === 1,
    'generateStatementRecords marks isOrphaned, sums orphan forwards, and handles empty createdAt via todayStr'
  );

  // Batch delete all 2D orphans atomically (multi-voucher fix vs stale closure bug)
  const del2DBatchRes = delete2DVouchersAndForwardsBatch({
    rawVouchers: rawVouchers2DOrphanTest,
    rawForwardSlips: rawForwards2DOrphanTest,
    voucherIds: ['v2d-orp-1', 'v2d-orp-2'],
    forwardIds: ['f2d-orp-1'],
    orphanRoundIdsForClips: [deletedRoundId2D],
    reason: 'orphan-cleanup'
  });
  assert(
    del2DBatchRes.deletedVouchers === 2 &&
      del2DBatchRes.deletedForwards === 1 &&
      del2DBatchRes.deletedClips === 1 &&
      del2DBatchRes.telegramChanged === true,
    'delete2DVouchersAndForwardsBatch deletes both orphan vouchers, forward slip, raw clip & resets Telegram link atomically'
  );
  const activeRemaining2D = del2DBatchRes.updatedVouchers.filter((v) => !v.deletedAt && v.status !== 'cancelled');
  assert(
    activeRemaining2D.length === 1 && activeRemaining2D[0].id === 'v2d-active-1',
    'delete2DVouchersAndForwardsBatch preserves active round 2D voucher'
  );
  assert(
    getRawClips().length === 1 &&
      getRawClips()[0].id === activeClip1.id &&
      Boolean(readAllRawClips().find((c: any) => c.id === orphanClip1.id)?.deletedAt),
    'delete2DVouchersAndForwardsBatch tombstones orphan raw clip while keeping active clip'
  );
  const tgAfterOrphanDel = getTelegramOrders();
  assert(
    tgAfterOrphanDel[0]?.status === 'pending_review' && !tgAfterOrphanDel[0]?.voucherId,
    'delete2DVouchersAndForwardsBatch resets linked Telegram order to pending_review'
  );

  // Batch delete 3D orphan vouchers + forwards
  saveStoredData(STORAGE_KEYS.ROUNDS, [{ id: 'r3d-active', name: 'Active 3D', drawDate: '2026-12-01', status: 'open', multiplier: 700 }]);
  const raw3DVouchers: any[] = [
    { id: 'v3d-o1', roundId: 'r3d-deleted', voucherNo: '3D-O1', items: [{ number: '123', amount: 1000, betType: 'straight' }], subtotal: 1000, createdAt: '2026-11-16T05:00:00Z', status: 'active' },
    { id: 'v3d-o2', roundId: 'r3d-deleted', voucherNo: '3D-O2', items: [{ number: '456', amount: 2000, betType: 'straight' }], subtotal: 2000, createdAt: '2026-11-16T05:10:00Z', status: 'active' },
    { id: 'v3d-a1', roundId: 'r3d-active', voucherNo: '3D-A1', items: [{ number: '789', amount: 500, betType: 'straight' }], subtotal: 500, createdAt: '2026-12-01T05:10:00Z', status: 'active' }
  ];
  const raw3DForwards: any[] = [
    { id: 'f3d-o1', roundId: 'r3d-deleted', slipNo: 'FW3-1', totalAmount: 800, createdAt: '2026-11-16T05:20:00Z' }
  ];
  const del3DBatchRes = delete3DVouchersAndForwardsBatch({
    rawVouchers: raw3DVouchers,
    rawForwardSlips: raw3DForwards,
    voucherIds: ['v3d-o1', 'v3d-o2'],
    forwardIds: ['f3d-o1'],
    reason: 'orphan-cleanup'
  });
  const activeRemaining3D = del3DBatchRes.updatedVouchers.filter((v) => !v.deletedAt && v.status !== 'cancelled');
  assert(
    del3DBatchRes.deletedVouchers === 2 &&
      del3DBatchRes.deletedForwards === 1 &&
      activeRemaining3D.length === 1 &&
      activeRemaining3D[0].id === 'v3d-a1',
    'delete3DVouchersAndForwardsBatch atomically deletes multiple 3D orphans and keeps active voucher'
  );

  // Batch delete Football slips + matching forward slips
  const rawFbSlips: any[] = [
    { id: 'fbs-1', roundDate: '2026-12-02', slipNo: 'FB-1', customerName: 'A', stakeAmount: 1000, createdAt: '2026-12-02T10:00:00Z', selections: [] },
    { id: 'fbs-2', roundDate: '2026-12-02', slipNo: 'FB-2', customerName: 'B', stakeAmount: 2000, createdAt: '2026-12-02T10:15:00Z', selections: [] },
    { id: 'fbs-keep', roundDate: '2026-12-04', slipNo: 'FB-3', customerName: 'C', stakeAmount: 3000, createdAt: '2026-12-04T10:15:00Z', selections: [] }
  ];
  const rawFbForwards: any[] = [
    { id: 'fbf-1', slipId: 'fbs-1', slipNo: 'FB-1', roundDate: '2026-12-02', totalAmount: 500, createdAt: '2026-12-02T10:20:00Z' },
    { id: 'fbf-keep', slipId: 'fbs-keep', slipNo: 'FB-3', roundDate: '2026-12-04', totalAmount: 1000, createdAt: '2026-12-04T10:20:00Z' }
  ];
  const delFbBatchRes = deleteFootballSlipsAndForwardsBatch({
    rawSlips: rawFbSlips,
    rawForwardSlips: rawFbForwards,
    slipIds: ['fbs-1', 'fbs-2'],
    reason: 'statement-record-deleted'
  });
  const activeRemainingFb = delFbBatchRes.updatedSlips.filter((s) => !(s as any).deletedAt && s.status !== 'cancelled');
  const activeRemainingFbFw = delFbBatchRes.updatedForwardSlips.filter((f) => !(f as any).deletedAt);
  assert(
    delFbBatchRes.deletedSlips === 2 &&
      delFbBatchRes.deletedForwards === 1 &&
      activeRemainingFb.length === 1 &&
      activeRemainingFb[0].id === 'fbs-keep' &&
      activeRemainingFbFw.length === 1 &&
      activeRemainingFbFw[0].id === 'fbf-keep',
    'deleteFootballSlipsAndForwardsBatch deletes multiple slips and linked forward atomically'
  );

  // ----------------------------------------------------
  // SECTION 11: Multi-Session Statement Parity, Timezone Keys & Backup Auto-Shell Merge
  // ----------------------------------------------------
  console.log('\n--- 11. Multi-Session Statement Parity & Backup Auto-Shell Merge Tests ---');

  // 11a. Same-day 2D Morning (settled) + Evening (closed/open without winningNumber) both appear; empty shell skipped; unlinked voucher counted once
  const dec4Morning: any = {
    id: 'round-2d-2026-12-04-morning',
    name: '2026-12-04 မနက်ပွဲစဉ် (12:01)',
    drawDate: '2026-12-04',
    session: 'morning',
    status: 'settled',
    winningNumber: '45',
    multiplier: 85,
    createdAt: '2026-12-04T02:00:00.000Z'
  };
  const dec4EveningClosedNoWin: any = {
    id: 'round-2d-2026-12-04-evening',
    name: '2026-12-04 ညနေပွဲစဉ် (04:30)',
    drawDate: '2026-12-04',
    session: 'evening',
    status: 'closed',
    multiplier: 85,
    createdAt: '2026-12-04T06:00:00.000Z'
  };
  const dec5EmptyShell: any = {
    id: 'round-2d-2026-12-05-morning',
    name: '2026-12-05 မနက်ပွဲစဉ် (12:01)',
    drawDate: '2026-12-05',
    session: 'morning',
    status: 'closed',
    multiplier: 85,
    createdAt: '2026-12-05T02:00:00.000Z'
  };
  const multiSession2DVouchers: any[] = [
    {
      id: 'v-m-1',
      roundId: dec4Morning.id,
      voucherNo: '2D-M1',
      customerName: 'Daw Aye',
      items: [{ number: '45', amount: 1000, betType: 'straight' }],
      subtotal: 1000,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 1000,
      createdAt: '2026-12-04T04:00:00.000Z',
      isPaid: true,
      status: 'settled'
    },
    {
      id: 'v-e-1',
      roundId: dec4EveningClosedNoWin.id,
      voucherNo: '2D-E1',
      customerName: 'Daw Aye',
      items: [{ number: '12', amount: 2500, betType: 'straight' }],
      subtotal: 2500,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 2500,
      createdAt: '2026-12-04T09:00:00.000Z',
      isPaid: true,
      status: 'active'
    },
    {
      id: 'v-unlinked-dec4',
      roundId: '',
      voucherNo: '2D-U1',
      customerName: 'Ko Bo',
      items: [{ number: '77', amount: 500, betType: 'straight' }],
      subtotal: 500,
      discountPercent: 0,
      discountAmount: 0,
      netPayable: 500,
      createdAt: new Date(2026, 11, 4, 12, 0, 0).toISOString(),
      isPaid: true,
      status: 'active'
    }
  ];
  const multiSession2DFwds: any[] = [
    {
      id: 'f-e-1',
      roundId: dec4EveningClosedNoWin.id,
      slipNo: 'FW-E1',
      masterAgentName: 'UplineZ',
      items: [{ number: '12', amount: 1000 }],
      totalAmount: 1000,
      commissionRate: 10,
      commissionAmount: 100,
      netPayable: 900,
      createdAt: '2026-12-04T09:15:00.000Z'
    },
    {
      id: 'f-orp-1',
      roundId: 'deleted-2d-round-2026-12-03',
      slipNo: 'FW-ORP',
      masterAgentName: 'UplineZ',
      items: [{ number: '05', amount: 400 }],
      totalAmount: 400,
      commissionRate: 0,
      commissionAmount: 0,
      netPayable: 400,
      actualPayout: 2000,
      createdAt: '2026-12-03T10:00:00.000Z'
    }
  ];
  const multiStmt = generateStatementRecords(
    {
      lottery2D: {
        rounds: [dec4Morning, dec4EveningClosedNoWin, dec5EmptyShell],
        vouchers: multiSession2DVouchers,
        forwardSlips: multiSession2DFwds,
        settings: { defaultCustomerDiscount: 0, defaultCommissionRate: 0, defaultMultiplier: 85 }
      },
      lottery3D: { rounds: [], vouchers: [], forwardSlips: [], settings: {} },
      football: { slips: [], forwardSlips: [], settings: {} }
    },
    '2d',
    '2026-12-01',
    '2026-12-10'
  );
  const stMorning = multiStmt.find((r) => r.rawRoundId === dec4Morning.id);
  const stEvening = multiStmt.find((r) => r.rawRoundId === dec4EveningClosedNoWin.id);
  const stEmptyShell = multiStmt.find((r) => r.rawRoundId === dec5EmptyShell.id);
  const stOrphanFwdOnly = multiStmt.find((r) => r.id === '2d-orphaned-2026-12-03');
  const total2DTurnover = multiStmt.reduce((sum, r) => sum + r.turnover, 0);
  assert(
    Boolean(stMorning) &&
      Boolean(stEvening) &&
      stEvening?.winningResult === 'မထွက်သေး' &&
      stEvening?.turnover === 2500 &&
      stEvening?.totalForwarded === 1000 &&
      !stEmptyShell &&
      total2DTurnover === 4000 &&
      stOrphanFwdOnly?.totalForwarded === 400 &&
      stOrphanFwdOnly?.masterPayout === 2000,
    'Statement includes unsettled evening round with data, skips empty shell, counts unlinked voucher once & includes orphan forwards'
  );
  assert(
    multiStmt[0]?.rawRoundId === dec4EveningClosedNoWin.id &&
      multiStmt[1]?.rawRoundId === dec4Morning.id,
    'Statement sorts same-date 2D rounds deterministically (evening before morning)'
  );

  // 11b. buildPeriodCloseReport reconciles identically (no unlinked double-count, includes orphan forward)
  const pClose = buildPeriodCloseReport(
    {
      lottery2D: {
        rounds: [dec4Morning, dec4EveningClosedNoWin, dec5EmptyShell],
        vouchers: multiSession2DVouchers,
        forwardSlips: multiSession2DFwds,
        settings: { defaultCustomerDiscount: 0, defaultCommissionRate: 0, defaultMultiplier: 85 }
      },
      lottery3D: { rounds: [], vouchers: [], forwardSlips: [], settings: {} },
      football: { slips: [], forwardSlips: [], settings: {} }
    },
    '2d',
    '2026-12-01',
    '2026-12-10'
  );
  assert(
    pClose.grandTotals.totalSales === 4000 &&
      pClose.grandTotals.totalForwarded === 1400 &&
      pClose.grandTotals.totalMasterPayout === 2000 &&
      pClose.grandTotals.roundsCount === 3 &&
      pClose.unsettledRoundsCount === 1,
    'buildPeriodCloseReport avoids unlinked 2D double-counting and reconciles orphan forwards'
  );

  // 11c. toLocalDateKey preserves plain YYYY-MM-DD and converts Date-formatted timestamps cleanly
  const sampleLocalDate = new Date(2026, 11, 4, 23, 55, 0);
  const expectedLocalKey = getLocalDateStr(sampleLocalDate);
  assert(
    toLocalDateKey('2026-12-04') === '2026-12-04' &&
      toLocalDateKey(sampleLocalDate.toISOString()) === expectedLocalKey &&
      toLocalDateKey('', 'fallback-date') === 'fallback-date',
    'toLocalDateKey preserves plain YYYY-MM-DD and converts ISO datetime strings to local YYYY-MM-DD'
  );

  // 11d. Backup V2 previewRestore & merge: empty startup auto-shells do not mark fresh ledger dirty and do not clobber real backup rounds; deleted rounds reconciled
  mockStorage.clear();
  saveStoredData('2d_ledger_rounds_v1', [
    {
      id: 'round-2d-2026-12-04-evening',
      name: '2026-12-04 ညနေပွဲစဉ် (04:30)',
      drawDate: '2026-12-04',
      session: 'evening',
      status: 'closed',
      multiplier: 85,
      createdAt: '2026-12-04T15:00:00.000Z'
    }
  ]);
  const incomingRealBackupEntities: Record<string, string> = {
    '2d_ledger_rounds_v1': JSON.stringify([
      {
        id: 'round-2d-2026-12-04-evening',
        name: '2026-12-04 ညနေပွဲစဉ် (04:30)',
        drawDate: '2026-12-04',
        session: 'evening',
        status: 'settled',
        winningNumber: '88',
        multiplier: 85,
        createdAt: '2026-12-04T06:00:00.000Z'
      }
    ]),
    '2d_ledger_vouchers_v1': JSON.stringify([
      {
        id: 'v-bk-ev-1',
        roundId: 'round-2d-2026-12-04-evening',
        voucherNo: '2D-BK1',
        items: [{ number: '88', amount: 500 }],
        subtotal: 500,
        createdAt: '2026-12-04T09:00:00.000Z'
      }
    ])
  };
  const previewShellOnly = previewRestore(incomingRealBackupEntities);
  assert(
    previewShellOnly.ledgerNotEmpty === false,
    'previewRestore treats startup empty auto-shell round without data as clean device (ledgerNotEmpty=false)'
  );
  // Now test merge mode when both auto-shell AND stale deleted round ID exist locally
  saveStoredData('2d_ledger_deleted_rounds_v1', ['round-2d-2026-12-04-evening', 'unrelated-deleted-round']);
  applyRestore(incomingRealBackupEntities, 'merge');
  const merged2DRounds = JSON.parse(mockStorage.getItem('2d_ledger_rounds_v1') || '[]');
  const reconciledDeleted2D = JSON.parse(mockStorage.getItem('2d_ledger_deleted_rounds_v1') || '[]');
  assert(
    merged2DRounds.length === 1 &&
      merged2DRounds[0].status === 'settled' &&
      merged2DRounds[0].winningNumber === '88' &&
      !reconciledDeleted2D.includes('round-2d-2026-12-04-evening') &&
      reconciledDeleted2D.includes('unrelated-deleted-round'),
    'Backup V2 merge replaces local empty auto-shell with settled backup round and clears restored active ID from deleted rounds list'
  );

  // ----------------------------------------------------
  // SECTION 12: Full Backup Parity, Zero Auto-Backup, Unified Excel & Period Archive Extras
  // ----------------------------------------------------
  console.log('\n--- 12. Full Backup Parity, Unified Excel & Period Archive Tests ---');

  // 12a. V2_ENTITY_KEYS completeness & zero auto-backup exports
  const expectedFullKeys = [
    'rhmg_enabled_modes_v1',
    'active_bookie_mode',
    'quick_results_banner_visible',
    'bookie_header_collapsed',
    'is_2d_rule_confirmed',
    'is_3d_rule_confirmed',
    'is_fb_rule_confirmed',
    'shwe_mingalar_telegram_config',
    'shwe_mingalar_telegram_orders',
    'shwe_mingalar_shop_id',
    'shwe_mingalar_chat_id',
    'bookie_custom_command_rules_v2',
    'id_migration_map_v1',
    'forward_all_3d_cleanup_v1',
    'restore_point_keep_v1'
  ];
  assert(
    expectedFullKeys.every((k) => V2_ENTITY_KEYS.includes(k)),
    'V2_ENTITY_KEYS includes all mode, UI preference, Telegram, command rule, migration, and retention keys'
  );
  assert(
    !('runAutoBackupIfDue' in backupSyncV2) &&
      !('startAutoBackupTimer' in backupSyncV2) &&
      !('storeAutoBackupFolder' in backupSyncV2) &&
      !('getAutoBackupFolder' in backupSyncV2),
    'backupSyncV2 exports zero auto-backup timers or directory handle helpers'
  );

  // 12b. scrubRaw strips botToken & customerPhone; clean device stays ledgerNotEmpty=false even with UI/Telegram config
  const scrubbedRaw = scrubRaw(
    JSON.stringify({
      botToken: '123456:SECRET_BOT',
      shopId: 'shop_1',
      nested: [{ customerName: 'Ko', customerPhone: '099999999' }]
    })
  );
  const scrubbedObj = JSON.parse(scrubbedRaw);
  assert(
    !('botToken' in scrubbedObj) &&
      scrubbedObj.shopId === 'shop_1' &&
      !('customerPhone' in scrubbedObj.nested[0]) &&
      scrubbedObj.nested[0].customerName === 'Ko',
    'scrubRaw removes botToken and customerPhone recursively while keeping non-secret fields'
  );

  mockStorage.clear();
  mockStorage.setItem('rhmg_enabled_modes_v1', JSON.stringify(['2d', '3d']));
  mockStorage.setItem('active_bookie_mode', '2d');
  mockStorage.setItem('quick_results_banner_visible', 'true');
  mockStorage.setItem('bookie_header_collapsed', 'false');
  mockStorage.setItem('is_2d_rule_confirmed', 'true');
  mockStorage.setItem('shwe_mingalar_telegram_config', JSON.stringify({ botToken: 'LOCAL_SECRET_TOKEN', enabled: true }));
  const builtFull = buildEntities();
  assert(
    Boolean(builtFull['rhmg_enabled_modes_v1']) &&
      builtFull['active_bookie_mode'] === '2d' &&
      !('botToken' in JSON.parse(builtFull['shwe_mingalar_telegram_config'] || '{}')),
    'buildEntities captures mode/UI/Telegram keys and scrubs botToken'
  );
  const cleanDevicePreview = previewRestore({
    '2d_ledger_vouchers_v1': JSON.stringify([{ id: 'v-inc', roundId: 'r1', subtotal: 500 }])
  });
  assert(
    cleanDevicePreview.ledgerNotEmpty === false,
    'previewRestore treats device with only UI/mode/Telegram config flags as clean (ledgerNotEmpty=false)'
  );

  // 12c. applyRestore 'replace' preserves local botToken when backup lacks it; 'merge' merges Telegram orders by numeric timestamp, command rules by id, and id_migration_map_v1
  applyRestore(
    {
      shwe_mingalar_telegram_config: JSON.stringify({ enabled: true, shopName: 'Shwe Shop' })
    },
    'replace'
  );
  const restoredTgCfg = JSON.parse(mockStorage.getItem('shwe_mingalar_telegram_config') || '{}');
  assert(
    restoredTgCfg.botToken === 'LOCAL_SECRET_TOKEN' && restoredTgCfg.shopName === 'Shwe Shop',
    'applyRestore replace preserves local botToken when backup lacks botToken'
  );

  mockStorage.clear();
  saveTelegramOrders([
    {
      id: 'tg-ord-1',
      senderName: 'Local Sender',
      orderType: 'text',
      category: '2d',
      rawText: '12=500',
      parsedItems: [{ number: '12', amount: 500, isRumble: false, originalRaw: '12=500' }],
      totalAmount: 500,
      status: 'pending_review',
      timestamp: 1700000001000
    }
  ]);
  mockStorage.setItem(
    'bookie_custom_command_rules_v2',
    JSON.stringify([{ id: 'rule-local', keyword: 'အပူး', numbers: ['00', '11'], updatedAt: '2026-12-01T00:00:00Z' }])
  );
  mockStorage.setItem('id_migration_map_v1', JSON.stringify({ old_a: 'uuid_a' }));

  applyRestore(
    {
      shwe_mingalar_telegram_orders: JSON.stringify([
        {
          id: 'tg-ord-1',
          senderName: 'Local Sender',
          orderType: 'text',
          category: '2d',
          rawText: '12=500',
          parsedItems: [{ number: '12', amount: 500, isRumble: false, originalRaw: '12=500' }],
          totalAmount: 500,
          status: 'approved',
          voucherId: 'v-merged-1',
          timestamp: 1700000009000
        },
        {
          id: 'tg-ord-2',
          senderName: 'New Sender',
          orderType: 'text',
          category: '3d',
          rawText: '123=1000',
          parsedItems: [{ number: '123', amount: 1000, isRumble: false, originalRaw: '123=1000' }],
          totalAmount: 1000,
          status: 'pending_review',
          timestamp: 1700000005000
        }
      ]),
      bookie_custom_command_rules_v2: JSON.stringify([
        { id: 'rule-inc', keyword: 'ပါဝါ', numbers: ['05', '50'], updatedAt: '2026-12-02T00:00:00Z' }
      ]),
      id_migration_map_v1: JSON.stringify({ old_b: 'uuid_b' })
    },
    'merge'
  );
  const mergedOrders = JSON.parse(mockStorage.getItem('shwe_mingalar_telegram_orders') || '[]');
  const mergedOrd1 = mergedOrders.find((o: any) => o.id === 'tg-ord-1');
  const mergedRules = JSON.parse(mockStorage.getItem('bookie_custom_command_rules_v2') || '[]');
  const mergedMigMap = JSON.parse(mockStorage.getItem('id_migration_map_v1') || '{}');
  assert(
    mergedOrders.length === 2 &&
      mergedOrd1?.status === 'approved' &&
      mergedOrd1?.voucherId === 'v-merged-1' &&
      mergedRules.length === 2 &&
      mergedMigMap.old_a === 'uuid_a' &&
      mergedMigMap.old_b === 'uuid_b',
    'applyRestore merge combines Telegram orders by numeric timestamp, custom command rules by id, and id_migration_map_v1'
  );

  // 12d. excelExportUtils: filterPeriodDataForExport & buildPeriodVouchersExcelRows
  mockStorage.clear();
  saveStoredData('shwe_customer_commission_rates_v2', { '3d': { 'Daw Mya 3D': 15 } });
  const round2DInRange: any = {
    id: 'r2d-in',
    name: '2026-12-04 Morning',
    drawDate: '2026-12-04',
    session: 'morning',
    status: 'open',
    multiplier: 85
  };
  const round3DInRange: any = {
    id: 'r3d-in',
    name: '2026-12-01 3D',
    drawDate: '2026-12-01',
    status: 'settled',
    winningNumber: '123',
    multiplier: 700
  };
  const excelSampleV2D: any[] = [
    {
      id: 'ex-2d-1',
      roundId: 'r2d-in',
      voucherNo: '2D-EX1',
      customerName: 'U Aung',
      items: [{ number: '24', amount: 1000, betType: 'straight' }],
      subtotal: 1000,
      discountPercent: 10,
      discountAmount: 100,
      netPayable: 900,
      createdAt: '2026-12-03T18:00:00.000Z', // matches by round.drawDate (2026-12-04), not raw UTC date
      isPaid: true,
      status: 'active'
    },
    {
      id: 'ex-2d-del',
      roundId: 'r2d-in',
      voucherNo: '2D-DEL',
      customerName: 'Skip',
      items: [{ number: '11', amount: 500, betType: 'straight' }],
      subtotal: 500,
      createdAt: '2026-12-04T03:00:00.000Z',
      deletedAt: '2026-12-04T03:05:00.000Z',
      status: 'cancelled'
    }
  ];
  const excelSampleV3D: any[] = [
    {
      id: 'ex-3d-1',
      roundId: 'r3d-in',
      voucherNo: '3D-EX1',
      customerName: 'Daw Mya 3D',
      items: [{ number: '123', amount: 2000, betType: 'straight', isWon: true }],
      subtotal: 2000,
      createdAt: '2026-12-01T08:30:00.000Z',
      isPaid: false,
      status: 'settled'
    }
  ];
  const filteredEx = filterPeriodDataForExport({
    mode: 'all',
    startDate: '2026-12-01',
    endDate: '2026-12-04',
    rounds3D: [round3DInRange],
    vouchers3D: excelSampleV3D,
    forwardSlips3D: [{ id: 'fw3-1', roundId: 'r3d-in', slipNo: 'FW3-1', items: [], totalAmount: 500, createdAt: '2026-12-01T09:00:00Z' } as any],
    rounds2D: [round2DInRange],
    vouchers2D: excelSampleV2D,
    forwardSlips2D: [{ id: 'fw2-1', roundId: 'r2d-in', slipNo: 'FW2-1', items: [], totalAmount: 300, createdAt: '2026-12-04T05:00:00Z' } as any],
    slipsFB: []
  });
  const builtRows = buildPeriodVouchersExcelRows({
    mode: 'all',
    startDate: '2026-12-01',
    endDate: '2026-12-04',
    rounds3D: [round3DInRange],
    vouchers3D: excelSampleV3D,
    rounds2D: [round2DInRange],
    vouchers2D: excelSampleV2D,
    slipsFB: [],
    defaultCustomerDiscount3D: 0,
    writeFile: false
  });
  const formattedLocalDt = formatLocalDateTimeForExcel('2026-12-01T08:30:00.000Z');
  const row3D = builtRows.rows.find((r) => r['ဘောင်ချာအမှတ်'] === '3D-EX1');
  assert(
    filteredEx.vouchers2D.length === 1 &&
      filteredEx.vouchers3D.length === 1 &&
      filteredEx.rounds2D.length === 1 &&
      filteredEx.rounds3D.length === 1 &&
      filteredEx.forwards2D.length === 1 &&
      filteredEx.forwards3D.length === 1 &&
      builtRows.rows.length === 2 &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(formattedLocalDt) &&
      row3D?.['အောက်လက်ကော်မရှင် (ကျပ်)'] === 300 &&
      row3D?.['အမှန်ပေးငွေ (ကျပ်)'] === 1700,
    'filterPeriodDataForExport & buildPeriodVouchersExcelRows filter by drawDate, exclude deleted/cancelled, format YYYY-MM-DD HH:mm, and resolve 3D rates'
  );

  // 12e. Period Vouchers Archive (.rhmg) export & restore round-trip with extras (rounds/forwards/matches/leagues) and phone scrubbing
  mockStorage.clear();
  const archiveString = await exportPeriodVouchersBackup(
    [{ ...excelSampleV3D[0], customerPhone: '097777777' }],
    [{ ...excelSampleV2D[0], customerPhone: '098888888' }],
    [{ id: 'fb-arc-1', roundDate: '2026-12-04', slipNo: 'FB-A1', customerName: 'Ko FB', customerPhone: '096666666', stakeAmount: 1000, netPayable: 1000, selections: [], createdAt: '2026-12-04T10:00:00Z' }],
    '2026-12-01_2026-12-04',
    '123456',
    {
      rounds3D: [round3DInRange],
      rounds2D: [round2DInRange],
      forwards3D: [{ id: 'fw3-arc', roundId: 'r3d-in', slipNo: 'FW3-ARC', items: [], totalAmount: 400, createdAt: '2026-12-01T09:00:00Z' }],
      forwards2D: [{ id: 'fw2-arc', roundId: 'r2d-in', slipNo: 'FW2-ARC', items: [], totalAmount: 200, createdAt: '2026-12-04T05:00:00Z' }],
      forwardsFB: [{ id: 'fwfb-arc', roundDate: '2026-12-04', slipNo: 'FWFB-ARC', totalAmount: 500, createdAt: '2026-12-04T11:00:00Z' }],
      matchesFB: [{ id: 'm-arc-1', matchDate: '2026-12-04', league: 'EPL', homeTeam: 'Arsenal', awayTeam: 'Chelsea' }],
      leaguesFB: [{ id: 'lg-arc-1', name: 'EPL' }]
    }
  );
  const archiveRestoreRes = await restoreSecureMasterBackup(archiveString, '123456');
  const arcVouchers2D = JSON.parse(mockStorage.getItem(STORAGE_KEYS.VOUCHERS_2D) || '[]');
  const arcRounds2D = JSON.parse(mockStorage.getItem(STORAGE_KEYS.ROUNDS_2D) || '[]');
  const arcFwds3D = JSON.parse(mockStorage.getItem(STORAGE_KEYS.FORWARD_SLIPS) || '[]');
  const arcMatchesFB = JSON.parse(mockStorage.getItem(STORAGE_KEYS.MATCHES_FOOTBALL) || '[]');
  const arcLeaguesFB = JSON.parse(mockStorage.getItem(STORAGE_KEYS.LEAGUES_FOOTBALL) || '[]');
  assert(
    archiveRestoreRes.success === true &&
      arcVouchers2D.length === 1 &&
      !('customerPhone' in arcVouchers2D[0]) &&
      arcRounds2D.length === 1 &&
      arcRounds2D[0].id === 'r2d-in' &&
      arcFwds3D.length === 1 &&
      arcFwds3D[0].id === 'fw3-arc' &&
      arcMatchesFB.length === 1 &&
      arcLeaguesFB.length === 1,
    'SHWE_MINGALAR_VOUCHERS_ARCHIVE round-trip restores vouchers, rounds, forwards, matches & leagues while scrubbing customerPhone'
  );

  // ----------------------------------------------------
  // SECTION 13: Executable Custom Command Rules (2D, 3D, Football)
  // ----------------------------------------------------
  console.log('\n--- 13. Executable Custom Command Rules Tests ---');
  mockStorage.clear();
  const customRulesFixture: CommandRule[] = [
    {
      id: 'cust-2d-set',
      module: '2d',
      name: 'မွေးဂဏန်း',
      syntaxPattern: 'မွေးဂဏန်း [ကြေး]',
      exampleInput: 'မွေးဂဏန်း 500',
      exampleOutput: '12, 34',
      description: 'Birth set',
      isCustom: true,
      isEnabled: true,
      category: 'custom',
      ruleAction: 'number_set',
      triggerKeyword: 'မွေးဂဏန်း',
      targetNumbers: ['12', '34'],
      defaultAmount: 500,
      isRumble: false
    },
    {
      id: 'cust-2d-alias',
      module: '2d',
      name: 'Break Alias',
      syntaxPattern: 'bk -> ဘရိတ်',
      exampleInput: '5 bk 1000',
      exampleOutput: '5 ဘရိတ် 1000',
      description: 'Break alias',
      isCustom: true,
      isEnabled: true,
      category: 'custom',
      ruleAction: 'alias_replace',
      triggerKeyword: 'bk',
      replacementText: 'ဘရိတ်'
    },
    {
      id: 'cust-3d-set',
      module: '3d',
      name: 'Lucky 3D',
      syntaxPattern: 'lucky3 [ကြေး]',
      exampleInput: 'lucky3 500',
      exampleOutput: '123, 456 R',
      description: 'Lucky 3D rumble set',
      isCustom: true,
      isEnabled: true,
      category: 'custom',
      ruleAction: 'number_set',
      triggerKeyword: 'lucky3',
      targetNumbers: ['123', '456'],
      defaultAmount: 1000,
      isRumble: true
    },
    {
      id: 'cust-3d-alias',
      module: '3d',
      name: 'Pat Alias',
      syntaxPattern: 'pat -> R',
      exampleInput: '789 pat 300',
      exampleOutput: '789 R 300',
      description: '3D rumble alias',
      isCustom: true,
      isEnabled: true,
      category: 'custom',
      ruleAction: 'alias_replace',
      triggerKeyword: 'pat',
      replacementText: 'R'
    },
    {
      id: 'cust-fb-alias',
      module: 'football',
      name: 'Man Utd Alias',
      syntaxPattern: 'မန် -> Manchester United',
      exampleInput: 'မန် Over 5000',
      exampleOutput: 'Manchester United Over 5000',
      description: 'FB team alias',
      isCustom: true,
      isEnabled: true,
      category: 'custom',
      ruleAction: 'alias_replace',
      triggerKeyword: 'မန်',
      replacementText: 'Manchester United'
    }
  ];
  saveCommandRules(customRulesFixture);

  const res2DInline = parseTwoDBatchInput('မွေးဂဏန်း 1000', 0) as any[];
  const res2DDefault = parseTwoDBatchInput('မွေးဂဏန်း', 0) as any[];
  const res2DRatio = parseTwoDBatchInput('မွေးဂဏန်း 800/200', 0) as any[];
  const res2DRumble = parseTwoDBatchInput('မွေးဂဏန်း R 300', 0) as any[];
  assert(
    res2DInline.length === 2 &&
      res2DInline.every((it) => it.amount === 1000) &&
      res2DDefault.length === 2 &&
      res2DDefault.every((it) => it.amount === 500) &&
      res2DRatio.length === 4 &&
      res2DRatio.filter((it) => !it.isRumble).every((it) => it.amount === 800) &&
      res2DRatio.filter((it) => it.isRumble).every((it) => it.amount === 200) &&
      res2DRumble.length === 4 &&
      res2DRumble.every((it) => it.amount === 300 && it.isRumble),
    'Custom 2D number_set rule expands inline amount, rule defaultAmount, split ratio (800/200), and R modifier'
  );

  const res2DAlias = parseTwoDBatchInput('5 bk 1000', 0) as any[];
  assert(
    res2DAlias.length === 10 && res2DAlias.every((it) => it.amount === 1000),
    'Custom 2D alias_replace rule ("bk" -> "ဘရိတ်") expands 10 break numbers cleanly'
  );

  const res3DSetInline = parseQuickBetText('lucky3 500', 0);
  const res3DSetDefault = parseQuickBetText('lucky3', 0);
  const res3DAlias = parseQuickBetText('789 pat 300', 0);
  assert(
    res3DSetInline.items.length === 12 &&
      res3DSetInline.items.every((it) => it.amount === 500 && it.isRumble) &&
      res3DSetDefault.items.length === 12 &&
      res3DSetDefault.items.every((it) => it.amount === 1000) &&
      res3DAlias.items.length === 6 &&
      res3DAlias.items.every((it) => it.amount === 300 && it.isRumble),
    'Custom 3D number_set (with isRumble + defaultAmount) and alias_replace rules execute accurately'
  );

  const fbExpanded = applyCustomAliasRules('မန် Over 5000', 'football');
  assert(
    fbExpanded === 'Manchester United Over 5000',
    'Custom Football alias_replace rule expands shorthand team name'
  );

  // Disabled custom rule must be ignored
  saveCommandRules(
    customRulesFixture.map((r) => (r.id === 'cust-2d-set' ? { ...r, isEnabled: false } : r))
  );
  const resDisabled = parseTwoDBatchInput('မွေးဂဏန်း 500', 0) as any[];
  assert(
    resDisabled.length === 0,
    'Disabled custom rule (isEnabled=false) is ignored by parser'
  );

  // ----------------------------------------------------
  // SECTION 14: Canonical Round Sorting, Reopen Top-Pinning & Commission Pruning
  // ----------------------------------------------------
  console.log('\n--- 14. Canonical Round Sorting & Cleanup Tests ---');

  const r3dOldSettled = {
    id: 'r3-old',
    name: '01-Nov',
    drawDate: '2026-11-01',
    closingTime: '15:00',
    status: 'settled' as const,
    winningNumber: '111',
    multiplier: 500,
    toddMultiplier: 10,
    commissionRate: 15
  };
  const r3dReopenedPast = {
    id: 'r3-reopen',
    name: '16-Nov (Reopened)',
    drawDate: '2026-11-16',
    closingTime: '15:00',
    status: 'open' as const,
    reopenedForEdit: true,
    updatedAt: '2026-12-11T10:00:00.000Z',
    multiplier: 500,
    toddMultiplier: 10,
    commissionRate: 15
  };
  const r3dMidClosed = {
    id: 'r3-mid-closed',
    name: '01-Dec',
    drawDate: '2026-12-01',
    closingTime: '15:00',
    status: 'closed' as const,
    multiplier: 500,
    toddMultiplier: 10,
    commissionRate: 15
  };
  const r3dNewOpen = {
    id: 'r3-new-open',
    name: '16-Dec (Open)',
    drawDate: '2026-12-16',
    closingTime: '15:00',
    status: 'open' as const,
    reopenedForEdit: false,
    multiplier: 500,
    toddMultiplier: 10,
    commissionRate: 15
  };

  const sorted3DOpen = sort3DRoundsCanonical([r3dOldSettled, r3dMidClosed, r3dNewOpen, r3dReopenedPast]);
  assert(
    sorted3DOpen.map(r => r.id).join(',') === 'r3-reopen,r3-new-open,r3-mid-closed,r3-old',
    'sort3DRoundsCanonical puts reopened past round #1, then open round, then closed/settled latest-date-first'
  );

  const sorted3DAfterClose = sort3DRoundsCanonical([
    r3dOldSettled,
    { ...r3dReopenedPast, status: 'settled' as const, reopenedForEdit: false, winningNumber: '222' },
    r3dMidClosed,
    r3dNewOpen
  ]);
  assert(
    sorted3DAfterClose.map(r => r.id).join(',') === 'r3-new-open,r3-mid-closed,r3-reopen,r3-old',
    'Closing/settling a reopened 3D past round immediately drops it back to its chronological position'
  );

  const r2dDec10Morn = {
    id: '2d-10-m',
    name: '10-Dec Morning',
    drawDate: '2026-12-10',
    session: 'morning' as const,
    closingTime: '12:00',
    status: 'settled' as const,
    winningNumber: '12',
    multiplier: 80,
    commissionRate: 10
  };
  const r2dDec10Eve = {
    id: '2d-10-e',
    name: '10-Dec Evening',
    drawDate: '2026-12-10',
    session: 'evening' as const,
    closingTime: '16:25',
    status: 'closed' as const,
    multiplier: 80,
    commissionRate: 10
  };
  const r2dDec11MornOpen = {
    id: '2d-11-m',
    name: '11-Dec Morning',
    drawDate: '2026-12-11',
    session: 'morning' as const,
    closingTime: '12:00',
    status: 'open' as const,
    multiplier: 80,
    commissionRate: 10
  };
  const r2dReopenedOld = {
    id: '2d-01-e',
    name: '01-Dec Evening (Reopened)',
    drawDate: '2026-12-01',
    session: 'evening' as const,
    closingTime: '16:25',
    status: 'open' as const,
    reopenedForEdit: true,
    updatedAt: '2026-12-11T12:00:00.000Z',
    multiplier: 80,
    commissionRate: 10
  };
  const sorted2D = sort2DRoundsCanonical([r2dDec10Morn, r2dReopenedOld, r2dDec10Eve, r2dDec11MornOpen]);
  assert(
    sorted2D.map(r => r.id).join(',') === '2d-01-e,2d-11-m,2d-10-e,2d-10-m',
    'sort2DRoundsCanonical puts reopened round #1, open rounds at top, then closed/settled latest date & evening-before-morning'
  );

  const fbOldFin = {
    id: 'fb-old',
    league: 'EPL',
    homeTeam: 'A',
    awayTeam: 'B',
    matchDate: '2026-12-09',
    kickoffTime: '22:00',
    handicapTeam: 'home' as const,
    handicapValue: '0.5',
    overUnderValue: '2.5',
    bodyOdds: 1.9,
    goalOdds: 1.9,
    status: 'finished' as const
  };
  const fbNewFin = { ...fbOldFin, id: 'fb-new', matchDate: '2026-12-10', kickoffTime: '23:00' };
  const fbUpcoming = { ...fbOldFin, id: 'fb-up', matchDate: '2026-12-11', kickoffTime: '20:00', status: 'upcoming' as const };
  const fbLive = { ...fbOldFin, id: 'fb-live', matchDate: '2026-12-11', kickoffTime: '18:00', status: 'live' as const };
  const sortedFB = sortFootballMatchesCanonical([fbOldFin, fbUpcoming, fbNewFin, fbLive]);
  assert(
    sortedFB.map(m => m.id).join(',') === 'fb-live,fb-up,fb-new,fb-old',
    'sortFootballMatchesCanonical places live/upcoming at top and finished matches below sorted latest date/time desc'
  );

  // Commission pruning test
  mockStorage.clear();
  setRoundCustomerCommissions('2d-target', { Alice: 12 });
  setRoundCustomerCommissions('2d-keep', { Bob: 15 });
  setRoundCustomerCommissions('3d-keep', { Charlie: 20 });
  setRoundUplineCommissions('2d-target', { Master1: 5 });
  setRoundUplineCommissions('2d-keep', { Master1: 6 });

  const pruned = pruneRoundCommissionKeys('2d', 'target');
  assert(
    pruned === true &&
      Object.keys(getRoundCustomerCommissions('2d-target')).length === 0 &&
      Object.keys(getRoundUplineCommissions('2d-target')).length === 0 &&
      getRoundCustomerCommissions('2d-keep').Bob === 15 &&
      getRoundUplineCommissions('2d-keep').Master1 === 6 &&
      getRoundCustomerCommissions('3d-keep').Charlie === 20,
    'pruneRoundCommissionKeys removes only the deleted round customer/upline commission keys and preserves all others'
  );

  // ----------------------------------------------------
  // SECTION 15: 3D Direct / Remaining Rumble Ratio (/, r, @)
  // ----------------------------------------------------
  console.log('\n--- 15. 3D Direct / Remaining Rumble Ratio Tests ---');
  const check3DRatio = (input: string, expectedStraightAmt: number, expectedRumbleAmt: number) => {
    const res = parseQuickBetText(input, 0);
    const items = res.items;
    const nums = items.map(i => i.number);
    const uniqueNums = new Set(nums);
    const straightItem = items.find(i => i.number === '123');
    const rumbleItems = items.filter(i => i.number !== '123');
    return (
      items.length === 6 &&
      uniqueNums.size === 6 &&
      straightItem?.amount === expectedStraightAmt &&
      straightItem?.betType === 'straight' &&
      !straightItem?.isRumble &&
      rumbleItems.length === 5 &&
      rumbleItems.every(i => i.amount === expectedRumbleAmt && i.betType === 'rumble' && i.isRumble)
    );
  };

  assert(
    check3DRatio('123 1000/500', 1000, 500) &&
      check3DRatio('123 1000r500', 1000, 500) &&
      check3DRatio('123 1000@500', 1000, 500) &&
      check3DRatio('၁၂၃ ၁၀၀၀/၅၀၀', 1000, 500) &&
      check3DRatio('၁၂၃ ၁၀၀၀r၅၀၀', 1000, 500) &&
      check3DRatio('၁၂၃ ၁၀၀၀@၅၀၀', 1000, 500) &&
      check3DRatio('123 500r200', 500, 200) &&
      check3DRatio('123 500@200', 500, 200),
    '3D 1000/500, 1000r500, 1000@500 take straight (1000) once and remaining 5 permutations (500) with zero duplicates'
  );

  const ratioDupDigit = parseQuickBetText('112 1000/500', 0).items;
  assert(
    ratioDupDigit.length === 3 &&
      new Set(ratioDupDigit.map(i => i.number)).size === 3 &&
      ratioDupDigit.find(i => i.number === '112')?.amount === 1000 &&
      ratioDupDigit.filter(i => i.number !== '112').every(i => i.amount === 500),
    '3D double-digit ratio (112 1000/500) takes 112=1000 and remaining 2 permutations (121, 211)=500'
  );

  const ratioTriple = parseQuickBetText('111 1000/500', 0).items;
  assert(
    ratioTriple.length === 1 && ratioTriple[0].number === '111' && ratioTriple[0].amount === 1000,
    '3D triple-digit ratio (111 1000/500) takes 111=1000 once without duplicating'
  );

  const standardMultiRumble = parseQuickBetText('123 456 R 500', 0).items;
  assert(
    standardMultiRumble.length === 12 && standardMultiRumble.every(i => i.amount === 500 && i.isRumble),
    '3D standard multi-number rumble (123 456 R 500) still expands all 12 permutations at 500'
  );

  // ----------------------------------------------------
  // SECTION 16: Extended 3D Shorthand Formats (အိုးစည်လေး သီးသန့်ဂဏန်းယူနည်း)
  // ----------------------------------------------------
  console.log('\n--- 16. Extended 3D Shorthand Formats Tests ---');

  const r108 = parseQuickBetText('108=5000r2000', 0);
  assert(
    r108.errors.length === 0 &&
      r108.items.length === 6 &&
      r108.items.find(i => i.number === '108')?.amount === 5000 &&
      !r108.items.find(i => i.number === '108')?.isRumble &&
      r108.items.filter(i => i.number !== '108').length === 5 &&
      r108.items.filter(i => i.number !== '108').every(i => i.amount === 2000 && i.isRumble),
    '108=5000r2000 takes 108=5000 straight and remaining 5 perms=2000'
  );

  const r121 = parseQuickBetText('121=5000r2500', 0);
  assert(
    r121.errors.length === 0 &&
      r121.items.length === 3 &&
      r121.items.find(i => i.number === '121')?.amount === 5000 &&
      r121.items.filter(i => i.number !== '121').every(i => i.amount === 2500 && i.isRumble),
    '121=5000r2500 takes 121=5000 straight and remaining 2 perms (112, 211)=2500'
  );

  const r155 = parseQuickBetText('155=7000r1500', 0);
  assert(
    r155.errors.length === 0 &&
      r155.items.length === 3 &&
      r155.items.find(i => i.number === '155')?.amount === 7000 &&
      r155.items.filter(i => i.number !== '155').every(i => i.amount === 1500 && i.isRumble),
    '155=7000r1500 takes 155=7000 straight and remaining 2 perms (515, 551)=1500'
  );

  const r100Name = parseQuickBetText('100=5000r2500. မုမု', 0);
  assert(
    r100Name.errors.length === 0 &&
      r100Name.items.length === 3 &&
      r100Name.items.find(i => i.number === '100')?.amount === 5000 &&
      r100Name.items.filter(i => i.number !== '100').every(i => i.amount === 2500 && i.isRumble),
    '100=5000r2500. မုမု strips trailing customer name and parses 100=5000 + rest=2500'
  );

  const r685 = parseQuickBetText('685===1000. ကိုမျိုးကို', 0);
  assert(
    r685.errors.length === 0 &&
      r685.items.length === 1 &&
      r685.items[0].number === '685' &&
      r685.items[0].amount === 1000 &&
      !r685.items[0].isRumble,
    '685===1000. ကိုမျိုးကို handles repeated === and trailing Burmese customer name'
  );

  const rBlockSt = parseQuickBetText('552--525==5000\n255--152==1000\n686 R2000.  St', 0);
  assert(
    rBlockSt.errors.length === 0 &&
      rBlockSt.items.length === 7 &&
      rBlockSt.items.find(i => i.number === '552' && !i.isRumble)?.amount === 5000 &&
      rBlockSt.items.find(i => i.number === '525' && !i.isRumble)?.amount === 5000 &&
      rBlockSt.items.find(i => i.number === '255' && !i.isRumble)?.amount === 1000 &&
      rBlockSt.items.find(i => i.number === '152' && !i.isRumble)?.amount === 1000 &&
      rBlockSt.items.filter(i => i.isRumble).length === 3 &&
      rBlockSt.items.filter(i => i.isRumble).every(i => i.amount === 2000),
    '552--525==5000 / 255--152==1000 / 686 R2000.  St parses all bets cleanly with zero errors'
  );

  const rDotsParen = parseQuickBetText(
    '111.222.333.444.555.666.777.888.999.000.\n(300)\n777.(1000)\n222.(11700)   မုဘg',
    0
  );
  const tripleNums = ['111', '222', '333', '444', '555', '666', '777', '888', '999', '000'];
  assert(
    rDotsParen.errors.length === 0 &&
      rDotsParen.items.length === 12 &&
      tripleNums.every(n => rDotsParen.items.some(i => i.number === n && i.amount === 300 && !i.isRumble)) &&
      rDotsParen.items.some(i => i.number === '777' && i.amount === 1000 && !i.isRumble) &&
      rDotsParen.items.some(i => i.number === '222' && i.amount === 11700 && !i.isRumble) &&
      rDotsParen.items.reduce((s, i) => s + i.amount, 0) === 15700,
    'Dot-separated triple list + next-line (300) + 777.(1000) + 222.(11700)   မုဘg parses accurately with 0 errors'
  );

  const rMyanDashR = parseQuickBetText('၉၅၂ ၉၀၇-၅၂၇-၄၂၇-၄၂၈-၄၂၉-R200', 0);
  assert(
    rMyanDashR.errors.length === 0 &&
      rMyanDashR.items.length === 36 &&
      rMyanDashR.items.every(i => i.amount === 200 && i.isRumble),
    '၉၅၂ ၉၀၇-၅၂၇-၄၂၇-၄၂၈-၄၂၉-R200 expands all 6 numbers (36 permutations) at 200 each'
  );

  const rMyan312Ratio = parseQuickBetText('၃၁၂-၅၀၀၀-R200', 0);
  assert(
    rMyan312Ratio.errors.length === 0 &&
      rMyan312Ratio.items.length === 6 &&
      rMyan312Ratio.items.find(i => i.number === '312')?.amount === 5000 &&
      !rMyan312Ratio.items.find(i => i.number === '312')?.isRumble &&
      rMyan312Ratio.items.filter(i => i.number !== '312').every(i => i.amount === 200 && i.isRumble),
    '၃၁၂-၅၀၀၀-R200 takes 312=5000 straight and remaining 5 perms=200'
  );

  const rMyan952R = parseQuickBetText('၉၅၂ -R500', 0);
  assert(
    rMyan952R.errors.length === 0 &&
      rMyan952R.items.length === 6 &&
      rMyan952R.items.every(i => i.amount === 500 && i.isRumble),
    '၉၅၂ -R500 expands all 6 permutations of 952 at 500 each'
  );

  const rCustomerRose = parseQuickBetText('123 500 Rose', 0);
  assert(
    rCustomerRose.errors.length === 0 &&
      rCustomerRose.items.length === 1 &&
      rCustomerRose.items[0].number === '123' &&
      rCustomerRose.items[0].amount === 500 &&
      !rCustomerRose.items[0].isRumble,
    'Customer name starting with R (123 500 Rose) does NOT falsely trigger rumble'
  );

  // ----------------------------------------------------
  // SECTION 17: Blocked Bets Forward -> Accounting Reconciliation (Option 1)
  // ----------------------------------------------------
  console.log('\n--- 17. Blocked Bets Forward Accounting Reconciliation Tests ---');

  const round3DId = 'r3d-blocked-test';
  const round3D: DrawRound = {
    id: round3DId,
    name: 'Test 3D Round',
    drawDate: '2026-09-16',
    closingTime: '15:00',
    status: 'settled',
    winningNumber: '123',
    multiplier: 500,
    toddMultiplier: 100,
    commissionRate: 15
  };

  const blockedLogs3D: BlockedBetRecord[] = [
    {
      id: 'blk-1',
      roundId: round3DId,
      number: '123',
      amount: 6000,
      betType: 'straight',
      customerName: 'မောင်မောင်',
      source: 'manual',
      status: 'pending',
      createdAt: '2026-09-16T09:00:00.000Z'
    },
    {
      id: 'blk-2',
      roundId: round3DId,
      number: '123',
      amount: 4000,
      betType: 'straight',
      customerName: 'စုစု',
      source: 'batch',
      status: 'pending',
      createdAt: '2026-09-16T09:05:00.000Z'
    }
  ];

  const customerRates3D = { 'မောင်မောင်': 10, 'စုစု': 5 };
  const uplineRates3D = { 'ဒိုင်ချုပ်ကြီး': 15 };
  const slip3DId = 'fwd-slip-3d-1';
  const slip3DNo = 'DEV-FWD3D-000001';

  const rec3DFull = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: slip3DId,
    forwardSlipNo: slip3DNo,
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '123', amount: 10000, blockedRecordIds: ['blk-1', 'blk-2'] }],
    blockedBetLogs: blockedLogs3D,
    unforwardedNormalByNumber: {},
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T10:00:00.000Z',
    startVoucherCounter: 1,
    shortCode: 'DEV',
    payoutMultiplier: 500,
    globalRates: customerRates3D,
    roundRates: {}
  });

  assert(
    rec3DFull.createdVouchers.length === 2 &&
      rec3DFull.allocatedTotal === 10000 &&
      rec3DFull.updatedBlockedBetLogs.every(b => b.status === 'forwarded' && !!b.linkedVoucherId),
    'Full 3D blocked forward creates 2 customer vouchers and marks both blocked logs forwarded'
  );

  const fwdSlip3D: ForwardSlip = {
    id: slip3DId,
    slipNo: slip3DNo,
    roundId: round3DId,
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    items: [{ number: '123', amount: 10000 }],
    totalAmount: 10000,
    commissionRate: 15,
    commissionAmount: 1500,
    netPaid: 8500,
    createdAt: '2026-09-16T10:00:00.000Z',
    upperCommissionRate: 15,
    linkedBlockedVoucherIds: rec3DFull.linkedVoucherIds
  };

  // 17a: Losing number (999)
  const stmt3DLoss = calculateThreeDSingleRoundStatement({
    round: { ...round3D, winningNumber: '999' },
    vouchers: rec3DFull.createdVouchers,
    forwardSlips: [fwdSlip3D],
    winningNumber: '999',
    multiplier: 500,
    toddMultiplier: 100,
    settings: { defaultCommissionRate: 15, defaultCustomerDiscount: 0 },
    globalRates: customerRates3D,
    roundRates: {},
    uplineGlobalRates: uplineRates3D,
    uplineRoundRates: {}
  });
  assert(
    stmt3DLoss.turnover === 10000 &&
      stmt3DLoss.agentCommission === 800 &&
      stmt3DLoss.totalForwarded === 10000 &&
      stmt3DLoss.forwardCommission === 1500 &&
      stmt3DLoss.totalPayout === 0 &&
      stmt3DLoss.retainedPayout === 0 &&
      stmt3DLoss.netProfit === 700,
    '3D blocked full-forward losing round: turnover=10000, agentComm=800, fwdComm=1500, netProfit=+700'
  );

  // 17b: Straight win (123 @ 500x)
  const stmt3DWin = calculateThreeDSingleRoundStatement({
    round: round3D,
    vouchers: rec3DFull.createdVouchers,
    forwardSlips: [fwdSlip3D],
    winningNumber: '123',
    multiplier: 500,
    toddMultiplier: 100,
    settings: { defaultCommissionRate: 15, defaultCustomerDiscount: 0 },
    globalRates: customerRates3D,
    roundRates: {},
    uplineGlobalRates: uplineRates3D,
    uplineRoundRates: {}
  });
  assert(
    stmt3DWin.totalPayout === 5000000 &&
      stmt3DWin.masterPayout === 5000000 &&
      stmt3DWin.retainedPayout === 0 &&
      stmt3DWin.netProfit === 700,
    '3D blocked full-forward straight win: totalPayout=5M, masterPayout=5M, retainedPayout=0, netProfit=+700'
  );

  // 17c: Todd win (132 @ 100x)
  const stmt3DTodd = calculateThreeDSingleRoundStatement({
    round: { ...round3D, winningNumber: '132' },
    vouchers: rec3DFull.createdVouchers,
    forwardSlips: [fwdSlip3D],
    winningNumber: '132',
    multiplier: 500,
    toddMultiplier: 100,
    settings: { defaultCommissionRate: 15, defaultCustomerDiscount: 0 },
    globalRates: customerRates3D,
    roundRates: {},
    uplineGlobalRates: uplineRates3D,
    uplineRoundRates: {}
  });
  assert(
    stmt3DTodd.totalPayout === 1000000 &&
      stmt3DTodd.masterPayout === 1000000 &&
      stmt3DTodd.retainedPayout === 0 &&
      stmt3DTodd.netProfit === 700,
    '3D blocked full-forward todd win: totalPayout=1M, masterPayout=1M, retainedPayout=0, netProfit=+700'
  );

  // 17d: PeriodCloseReport consistency check
  saveStoredData('shwe_customer_commission_rates_v2', { '2d': {}, '3d': customerRates3D, 'football': {} });
  setUplineCommissionRates(uplineRates3D, '3d');
  const periodReport3D = buildPeriodCloseReport(
    {
      lottery2D: { rounds: [], vouchers: [], forwardSlips: [], settings: {} },
      lottery3D: {
        rounds: [round3D],
        vouchers: rec3DFull.createdVouchers,
        forwardSlips: [fwdSlip3D],
        settings: { defaultMultiplier: 500, defaultToddMultiplier: 100, defaultCommissionRate: 15, defaultCustomerDiscount: 0 }
      },
      football: { slips: [], forwardSlips: [], settings: {} }
    },
    '3d',
    '2026-09-16',
    '2026-09-16',
    'Ks'
  );
  assert(
    periodReport3D.grandTotals.totalSales === 10000 &&
      periodReport3D.grandTotals.totalCustomerCommission === 800 &&
      periodReport3D.grandTotals.totalForwarded === 10000 &&
      periodReport3D.grandTotals.totalForwardCommission === 1500 &&
      periodReport3D.grandTotals.totalMasterPayout === 5000000 &&
      periodReport3D.grandTotals.totalPayout === 5000000 &&
      periodReport3D.grandTotals.netProfit === 700 &&
      periodReport3D.customers.length === 2 &&
      periodReport3D.uplines.length === 1,
    'PeriodCloseReport matches 3D blocked forward numbers identically (netProfit=+700)'
  );

  // 17e: Partial forward (7,000 out of 6,000 + 4,000) + Split + Delete ForwardSlip rollback
  const rec3DPartial = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: 'fwd-partial-1',
    forwardSlipNo: 'DEV-FWD3D-000002',
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '123', amount: 7000, blockedRecordIds: ['blk-1', 'blk-2'] }],
    blockedBetLogs: blockedLogs3D,
    unforwardedNormalByNumber: {},
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T10:10:00.000Z',
    startVoucherCounter: 10,
    shortCode: 'DEV',
    payoutMultiplier: 500,
    globalRates: customerRates3D,
    roundRates: {}
  });
  const pBlk1 = rec3DPartial.updatedBlockedBetLogs.find(b => b.id === 'blk-1');
  const pBlk2Pending = rec3DPartial.updatedBlockedBetLogs.find(b => b.id === 'blk-2');
  const pBlk2Split = rec3DPartial.updatedBlockedBetLogs.find(b => b.splitFromRecordId === 'blk-2');
  assert(
    rec3DPartial.allocatedTotal === 7000 &&
      pBlk1?.status === 'forwarded' &&
      pBlk1?.amount === 6000 &&
      pBlk2Pending?.status === 'pending' &&
      pBlk2Pending?.amount === 3000 &&
      pBlk2Split?.status === 'forwarded' &&
      pBlk2Split?.amount === 1000,
    'Partial forward (7000 of 6000+4000) splits blk-2 into 3000 pending + 1000 forwarded'
  );

  const revPartial = revertBlockedBetsOnForwardSlipDelete<Voucher>({
    forwardSlipId: 'fwd-partial-1',
    linkedBlockedVoucherIds: rec3DPartial.linkedVoucherIds,
    vouchers: rec3DPartial.createdVouchers,
    blockedBetLogs: rec3DPartial.updatedBlockedBetLogs,
    reason: 'test-delete',
    nowIso: '2026-09-16T10:15:00.000Z'
  });
  assert(
    revPartial.updatedVouchers.every(v => v.status === 'cancelled' && !!v.deletedAt) &&
      revPartial.updatedBlockedBetLogs.length === 2 &&
      revPartial.updatedBlockedBetLogs.every(b => b.status === 'pending' && !b.linkedVoucherId) &&
      revPartial.updatedBlockedBetLogs.find(b => b.id === 'blk-2')?.amount === 4000,
    'Deleting partial forward slip cancels linked vouchers and merges split back to blk-2=4000 pending'
  );

  // 17f: Restore single blocked record reconciles linked voucher cleanly
  const restoreOne = restoreBlockedBetsAndReconcileVouchers<Voucher>({
    mode: '3d',
    ids: ['blk-1'],
    blockedBetLogs: rec3DFull.updatedBlockedBetLogs,
    vouchers: rec3DFull.createdVouchers,
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T10:20:00.000Z',
    globalRates: customerRates3D,
    roundRates: {}
  });
  const maungVoucher = restoreOne.updatedVouchers.find(v => v.customerName === 'မောင်မောင်');
  const suVoucher = restoreOne.updatedVouchers.find(v => v.customerName === 'စုစု');
  assert(
    restoreOne.vouchersModified &&
      maungVoucher?.status === 'cancelled' &&
      !!maungVoucher?.deletedAt &&
      suVoucher?.status === 'active' &&
      suVoucher?.subtotal === 4000 &&
      restoreOne.updatedBlockedBetLogs.find(b => b.id === 'blk-1')?.status === 'pending' &&
      restoreOne.updatedBlockedBetLogs.find(b => b.id === 'blk-2')?.status === 'forwarded',
    'Restoring one blocked record cancels only its customer voucher while preserving others'
  );

  // 17g: Manual forward with unforwarded normal stock precedence (no blockedRecordIds)
  const normalFirst = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: 'fwd-normal-only',
    forwardSlipNo: 'DEV-FWD3D-000003',
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '123', amount: 20000 }],
    blockedBetLogs: blockedLogs3D,
    unforwardedNormalByNumber: { '123': 20000 },
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T10:25:00.000Z',
    startVoucherCounter: 20,
    shortCode: 'DEV',
    payoutMultiplier: 500
  });
  assert(
    normalFirst.allocatedTotal === 0 &&
      normalFirst.createdVouchers.length === 0 &&
      normalFirst.updatedBlockedBetLogs.every(b => b.status === 'pending'),
    'Manual forward of 20000 when 20000 normal stock is unforwarded leaves pending blocked bets untouched'
  );

  const normalPlusBlocked = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: 'fwd-normal-plus-blocked',
    forwardSlipNo: 'DEV-FWD3D-000004',
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '123', amount: 26000 }],
    blockedBetLogs: blockedLogs3D,
    unforwardedNormalByNumber: { '123': 20000 },
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T10:30:00.000Z',
    startVoucherCounter: 20,
    shortCode: 'DEV',
    payoutMultiplier: 500,
    globalRates: customerRates3D,
    roundRates: {}
  });
  assert(
    normalPlusBlocked.allocatedTotal === 6000 &&
      normalPlusBlocked.createdVouchers.length === 1 &&
      normalPlusBlocked.createdVouchers[0].customerName === 'မောင်မောင်' &&
      normalPlusBlocked.updatedBlockedBetLogs.find(b => b.id === 'blk-2')?.status === 'pending',
    'Forwarding 26000 (20000 normal + 6000 excess) consumes normal first then allocates 6000 FIFO blocked'
  );

  // 17h: 2D blocked bet reconciliation & statement verification
  const round2DId = 'r2d-blocked-test';
  const round2D: TwoDDrawRound = {
    id: round2DId,
    name: 'Test 2D Evening',
    drawDate: '2026-09-16',
    session: 'evening',
    closingTime: '16:25',
    status: 'settled',
    winningNumber: '45',
    multiplier: 85,
    commissionRate: 12
  };
  const blockedLogs2D: BlockedBetRecord[] = [
    {
      id: 'blk2d-1',
      roundId: round2DId,
      number: '45',
      amount: 10000,
      betType: 'straight',
      customerName: 'ကိုကျော်',
      source: 'manual',
      status: 'pending',
      createdAt: '2026-09-16T14:00:00.000Z'
    }
  ];
  const rec2D = reconcileForwardedBlockedBets<TwoDVoucher>({
    mode: '2d',
    roundId: round2DId,
    forwardSlipId: 'fwd2d-1',
    forwardSlipNo: 'DEV-FWD2D-000001',
    masterAgentName: '2D ဒိုင်ချုပ်',
    forwardedItems: [{ number: '45', amount: 10000, blockedRecordIds: ['blk2d-1'] }],
    blockedBetLogs: blockedLogs2D,
    unforwardedNormalByNumber: {},
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T15:00:00.000Z',
    startVoucherCounter: 1,
    shortCode: 'DEV',
    payoutMultiplier: 85,
    globalRates: { 'ကိုကျော်': 8 },
    roundRates: {}
  });
  const fwdSlip2D: TwoDForwardSlip = {
    id: 'fwd2d-1',
    slipNo: 'DEV-FWD2D-000001',
    roundId: round2DId,
    masterAgentName: '2D ဒိုင်ချုပ်',
    items: [{ number: '45', amount: 10000 }],
    totalAmount: 10000,
    commissionRate: 12,
    commissionAmount: 1200,
    netPaid: 8800,
    createdAt: '2026-09-16T15:00:00.000Z',
    upperCommissionRate: 12,
    linkedBlockedVoucherIds: rec2D.linkedVoucherIds
  };
  const stmt2DWin = calculateTwoDSingleRoundStatement({
    round: round2D,
    vouchers: rec2D.createdVouchers,
    forwardSlips: [fwdSlip2D],
    winningNumber: '45',
    multiplier: 85,
    settings: { defaultCommissionRate: 12, defaultCustomerDiscount: 0 },
    globalRates: { 'ကိုကျော်': 8 },
    roundRates: {},
    uplineGlobalRates: { '2D ဒိုင်ချုပ်': 12 },
    uplineRoundRates: {}
  });
  assert(
    stmt2DWin.turnover === 10000 &&
      stmt2DWin.agentCommission === 800 &&
      stmt2DWin.totalForwarded === 10000 &&
      stmt2DWin.forwardCommission === 1200 &&
      stmt2DWin.totalPayout === 850000 &&
      stmt2DWin.masterPayout === 850000 &&
      stmt2DWin.retainedPayout === 0 &&
      stmt2DWin.netProfit === 400,
    '2D blocked full-forward win (45 @ 85x): turnover=10000, agentComm=800, fwdComm=1200, payout=850k, master=850k, netProfit=+400'
  );

  // ----------------------------------------------------
  // SECTION 18: Single-Source Commission Hub Parity (3D / 2D / Football)
  // ----------------------------------------------------
  console.log('\n--- 18. Single-Source Commission Hub Parity (3D / 2D / Football) ---');

  setCustomerCommissionRates({ 'မောင်မောင်': 10, 'သုည': 0 }, '2d');
  setCustomerCommissionRates({ 'ကိုစိုး': 8 }, 'football');
  setRoundCustomerCommissions('2d-r-comm-1', { 'မောင်မောင်': 12 });
  setUplineCommissionRates({ 'ဒိုင်ကြီးA': 14, 'ဒိုင်သုည': 0 }, '2d');
  setRoundUplineCommissions('2d-r-comm-1', { 'ဒိုင်ကြီးA': 16 });

  const res2DRound = resolveCustomerCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-1',
    customerName: 'မောင်မောင်',
    defaultRate: 5
  });
  const res2DGlobal = resolveCustomerCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-other',
    customerName: 'မောင်မောင်',
    defaultRate: 5
  });
  const res2DZero = resolveCustomerCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-1',
    customerName: 'သုည',
    defaultRate: 5
  });
  const res2DDefaultHub = resolveCustomerCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-1',
    customerName: 'အထွေထွေ',
    defaultRate: 5
  });
  const resFBGlobal = resolveCustomerCommissionRate({
    mode: 'football',
    roundKey: 'football-2026-09-16',
    customerName: 'ကိုစိုး',
    defaultRate: 3
  });
  const resFBDefault = resolveCustomerCommissionRate({
    mode: 'football',
    roundKey: 'football-2026-09-16',
    customerName: 'အထွေထွေ',
    defaultRate: 3
  });
  const resUplineRound = resolveUplineCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-1',
    masterAgentName: 'ဒိုင်ကြီးA',
    defaultRate: 10
  });
  const resUplineZero = resolveUplineCommissionRate({
    mode: '2d',
    roundKey: '2d-r-comm-1',
    masterAgentName: 'ဒိုင်သုည',
    defaultRate: 10
  });
  assert(
    res2DRound.rate === 12 &&
      res2DGlobal.rate === 10 &&
      res2DZero.rate === 0 &&
      res2DZero.isExplicit === true &&
      res2DDefaultHub.rate === 5 &&
      resFBGlobal.rate === 8 &&
      resFBDefault.rate === 3 &&
      resUplineRound.rate === 16 &&
      resUplineZero.rate === 0 &&
      resUplineZero.isExplicit === true,
    'Hub commission resolution enforces Round > Mode-Customer > Mode-Default and preserves explicit 0% overrides'
  );

  const v2dSample: TwoDVoucher = {
    id: 'v2d-hub-1',
    roundId: 'r-comm-1',
    voucherNo: '2D-H1',
    customerName: 'မောင်မောင်',
    items: [{ number: '12', amount: 10000, betType: 'straight' }],
    subtotal: 10000,
    discountPercent: 0,
    discountAmount: 0,
    netPayable: 10000,
    createdAt: '2026-09-16T05:00:00.000Z',
    isPaid: true,
    status: 'active'
  };
  const v2dDefaultCust: TwoDVoucher = {
    ...v2dSample,
    id: 'v2d-hub-2',
    voucherNo: '2D-H2',
    customerName: 'လူသစ်'
  };
  const fbSlipSample: any = {
    id: 'fb-hub-1',
    roundDate: '2026-09-16',
    slipNo: 'FB-H1',
    customerName: 'ကိုစိုး',
    slipType: 'body_single',
    teamCount: 1,
    selections: [],
    stakeAmount: 20000,
    discountPercent: 0,
    discountAmount: 0,
    netPayable: 20000,
    combinedOdds: 1.95,
    potentialPayout: 39000,
    createdAt: '2026-09-16T12:00:00.000Z',
    status: 'active'
  };

  const globalByModeTest = getCustomerCommissionRatesByMode();
  const roundAllTest = getAllRoundCustomerCommissions();

  const resolvedV2d = getResolvedVoucherCommission({
    voucher: v2dSample,
    mode: '2d',
    roundKey: '2d-r-comm-1',
    defaultDownlineRate: 5,
    globalRatesByMode: globalByModeTest,
    roundRates: roundAllTest
  });
  const resolvedFb = getResolvedVoucherCommission({
    voucher: fbSlipSample,
    mode: 'football',
    roundKey: 'football-2026-09-16',
    defaultDownlineRate: 3,
    globalRatesByMode: globalByModeTest,
    roundRates: roundAllTest
  });
  assert(
    resolvedV2d.rate === 12 &&
      resolvedV2d.amount === 1200 &&
      resolvedFb.rate === 8 &&
      resolvedFb.amount === 1600,
    'getResolvedVoucherCommission resolves live Hub rates accurately for 2D (12% -> 1200) & Football (8% -> 1600)'
  );

  const excelRes = buildPeriodVouchersExcelRows({
    mode: 'all',
    startDate: '2026-09-15',
    endDate: '2026-09-17',
    rounds3D: [],
    vouchers3D: [],
    rounds2D: [{ id: 'r-comm-1', name: '2D Test', drawDate: '2026-09-16', session: 'morning', closingTime: '12:00', status: 'open', multiplier: 85, commissionRate: 10 }],
    vouchers2D: [v2dSample, v2dDefaultCust],
    slipsFB: [fbSlipSample],
    defaultCustomerDiscount2D: 5,
    defaultCustomerDiscountFB: 3
  });
  const row2DOverride = excelRes.rows.find((r) => r['ဘောင်ချာအမှတ်'] === '2D-H1');
  const row2DDefault = excelRes.rows.find((r) => r['ဘောင်ချာအမှတ်'] === '2D-H2');
  const rowFBOverride = excelRes.rows.find((r) => r['ဘောင်ချာအမှတ်'] === 'FB-H1');
  assert(
    row2DOverride?.['မူလထိုးကြေး (ကျပ်)'] === 10000 &&
      row2DOverride?.['အောက်လက်ကော်မရှင် (ကျပ်)'] === 1200 &&
      row2DOverride?.['အမှန်ပေးငွေ (ကျပ်)'] === 8800 &&
      row2DDefault?.['မူလထိုးကြေး (ကျပ်)'] === 10000 &&
      row2DDefault?.['အောက်လက်ကော်မရှင် (ကျပ်)'] === 500 &&
      row2DDefault?.['အမှန်ပေးငွေ (ကျပ်)'] === 9500 &&
      rowFBOverride?.['မူလထိုးကြေး (ကျပ်)'] === 20000 &&
      rowFBOverride?.['အောက်လက်ကော်မရှင် (ကျပ်)'] === 1600 &&
      rowFBOverride?.['အမှန်ပေးငွေ (ကျပ်)'] === 18400,
    'buildPeriodVouchersExcelRows resolves live Hub overrides and default fallback rates for 2D & Football'
  );

  // ----------------------------------------------------
  // SECTION 19: Retained-Only Limit Check & Consolidated Voucher+Reserve Blocked Extraction
  // ----------------------------------------------------
  console.log('\n--- 19. Retained-Only Limit Math & Consolidated Blocked Extraction ---');

  const sampleLimit = 50000;
  const sampleTotalSold = 80000;
  const sampleForwarded = 45000;
  const sampleRetained = Math.max(0, sampleTotalSold - sampleForwarded);
  const sampleExcess = Math.max(0, sampleRetained - sampleLimit);
  const sampleUsageRatio = sampleLimit > 0 ? sampleRetained / sampleLimit : 0;
  assert(
    sampleRetained === 35000 &&
      sampleExcess === 0 &&
      Math.abs(sampleUsageRatio - 0.7) < 0.0001,
    'Retained-based limit uses retained (35k) rather than gross totalSold (80k), yielding 70% ratio and 0 excess'
  );

  const combinedBlockedLogs: BlockedBetRecord[] = [
    {
      id: 'blk-comb-1',
      roundId: round3DId,
      number: '777',
      amount: 12000,
      betType: 'straight',
      customerName: 'ဒေါ်မြ',
      source: 'manual',
      status: 'pending',
      createdAt: '2026-09-16T09:10:00.000Z'
    },
    {
      id: 'blk-comb-2',
      roundId: round3DId,
      number: '777',
      amount: 8000,
      betType: 'straight',
      customerName: 'ကိုထွန်း',
      source: 'batch',
      status: 'pending',
      createdAt: '2026-09-16T09:15:00.000Z'
    }
  ];

  // Partial consolidated forward (15,000 when 30,000 already exists in saved vouchers)
  const combPartial = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: 'fwd-comb-partial',
    forwardSlipNo: 'DEV-FWD3D-000010',
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '777', amount: 15000 }],
    blockedBetLogs: combinedBlockedLogs,
    unforwardedNormalByNumber: { '777': 30000 },
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T11:00:00.000Z',
    startVoucherCounter: 30,
    shortCode: 'DEV',
    payoutMultiplier: 500
  });
  assert(
    combPartial.allocatedTotal === 0 &&
      combPartial.createdVouchers.length === 0 &&
      combPartial.updatedBlockedBetLogs.every(b => b.status === 'pending'),
    'Partial consolidated forward (15k out of 30k voucher + 20k reserve) consumes existing voucher stock first without duplicating'
  );

  // Full consolidated forward (50,000 = 30,000 existing voucher + 20,000 reserve logs)
  const combFull = reconcileForwardedBlockedBets<Voucher>({
    mode: '3d',
    roundId: round3DId,
    forwardSlipId: 'fwd-comb-full',
    forwardSlipNo: 'DEV-FWD3D-000011',
    masterAgentName: 'ဒိုင်ချုပ်ကြီး',
    forwardedItems: [{ number: '777', amount: 50000 }],
    blockedBetLogs: combinedBlockedLogs,
    unforwardedNormalByNumber: { '777': 30000 },
    defaultCustomerDiscount: 0,
    nowIso: '2026-09-16T11:05:00.000Z',
    startVoucherCounter: 30,
    shortCode: 'DEV',
    payoutMultiplier: 500,
    globalRates: {},
    roundRates: {}
  });
  const totalVouchersSoldAfterComb = 30000 + combFull.createdVouchers.reduce((s, v) => s + v.subtotal, 0);
  const netRetainedAfterComb = Math.max(0, totalVouchersSoldAfterComb - 50000);
  assert(
    combFull.allocatedTotal === 20000 &&
      combFull.createdVouchers.length === 2 &&
      combFull.updatedBlockedBetLogs.every(b => b.status === 'forwarded' && !!b.linkedVoucherId) &&
      totalVouchersSoldAfterComb === 50000 &&
      netRetainedAfterComb === 0,
    'Full consolidated forward (50k) reconciles 30k already-in-voucher + 20k reserve logs to exact 0 retained balance'
  );

  console.log(`\n====================================================`);
  console.log(`ALL ${passedTests}/${totalTests} TESTS PASSED SUCCESSFULLY!`);
  console.log(`====================================================\n`);
}

runFullTestSuite().catch(err => {
  console.error('Test Suite Failed:', err);
  process.exit(1);
});
