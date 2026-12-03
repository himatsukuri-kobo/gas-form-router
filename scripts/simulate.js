#!/usr/bin/env node
/**
 * Google アカウントなしで、サンプルの回答25件を振り分けロジックに通して結果を出す。
 *
 *   node scripts/simulate.js                      # 割り振りの一覧 + 通知の中身（最初の数件）
 *   node scripts/simulate.js --all                # 全件の通知の中身を出す
 *   node scripts/simulate.js --strategy=件数が少ない人   # 割り振り方式を変えて試す
 *   node scripts/simulate.js --digest             # 12/3 10:00 時点の「毎朝のまとめ」を出す
 */
'use strict';
const { runSample, applySnapshot, SAMPLE_NOW, SAMPLE_SHEET_URL, R } = require('./lib.js');

const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const strategyArg = args.find((a) => a.startsWith('--strategy='));
const strategy = strategyArg ? strategyArg.split('=')[1] : undefined;

const { staff, settings, entries } = runSample({ strategy });
const opts = { sheetUrl: SAMPLE_SHEET_URL };

const pad = (s, n) => {
  const str = String(s);
  const width = [...str].reduce((w, ch) => w + (ch.charCodeAt(0) > 0xff ? 2 : 1), 0);
  return str + ' '.repeat(Math.max(0, n - width));
};

console.log('割り振り方式: ' + settings.strategy + ' / 重複とみなす分数: ' + settings.duplicateMinutes + '分 / 送信モード: ' + settings.mode);
console.log('');
console.log([pad('受付番号', 17), pad('受付日時', 24), pad('種別', 9), pad('優先', 5), pad('担当', 11), pad('通知先', 16), 'チェック・メモ'].join(''));
console.log('-'.repeat(110));
for (const e of entries) {
  const channels = R.shouldNotify(e) ? R.channelsFor(e.category, settings).join('+') : '（通知しない）';
  const memo = [e.notes, e.skipped.length ? '休みで飛ばした: ' + e.skipped.join('・') : '', e.categoryReason.startsWith('キーワード「') ? e.categoryReason : '']
    .filter(Boolean).join(' / ');
  console.log([pad(e.receiptNo, 17), pad(R.formatDateTime(e.receivedAt), 24), pad(e.category, 9), pad(e.priority, 5),
    pad(e.assignee || '未割当', 11), pad(channels, 16), memo].join(''));
}

// 集計
const counts = {};
entries.filter((e) => e.status !== '重複').forEach((e) => { counts[e.assignee || '未割当'] = (counts[e.assignee || '未割当'] || 0) + 1; });
console.log('');
console.log('担当ごとの件数（重複を除く）: ' + Object.entries(counts).map(([k, v]) => k + ' ' + v + '件').join(' / '));
console.log('重複: ' + entries.filter((e) => e.status === '重複').length + '件 / メール形式エラー: ' + entries.filter((e) => !e.emailValid).length + '件 / 優先度「高」: ' + entries.filter((e) => e.priority === '高').length + '件');

if (flag('digest')) {
  console.log('\n==================== 毎朝のまとめ（' + R.formatDateTime(SAMPLE_NOW) + ' 時点） ====================');
  for (const d of R.buildDigests(applySnapshot(entries), staff, SAMPLE_NOW, Object.assign({ sheetUrl: SAMPLE_SHEET_URL }, settings))) {
    console.log('\n宛先: ' + d.email + '\n件名: ' + d.subject + '\n' + d.body);
  }
  process.exit(0);
}

const shown = flag('all') ? entries : entries.filter((e) => ['F-20261201-0001', 'F-20261201-0004', 'F-20261203-0003'].includes(e.receiptNo));
for (const e of shown) {
  if (!R.shouldNotify(e)) continue;
  console.log('\n==================== ' + e.receiptNo + '（' + e.category + '） ====================');
  for (const ch of R.channelsFor(e.category, settings)) {
    if (ch === 'slack') {
      console.log('--- Slack（Incoming Webhook に POST する JSON） ---');
      console.log(JSON.stringify(R.buildSlackPayload(e, opts), null, 2));
    } else {
      const req = R.buildChatworkRequest(settings.chatworkRooms[e.category], R.buildChatworkMessage(e, opts));
      console.log('--- Chatwork（POST ' + req.url + '） ---');
      console.log(req.payload.body);
    }
  }
  if (R.shouldAutoReply(e)) {
    const m = R.buildAutoReply(e, settings);
    console.log('--- 自動返信メール（宛先: ' + m.to + '） ---');
    console.log('件名: ' + m.subject + '\n\n' + m.body);
  }
}
if (!flag('all')) console.log('\n（全件の通知を見るときは --all、毎朝のまとめは --digest）');
