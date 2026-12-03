'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/Router.js');
const { runSample, applySnapshot, readCsv, toObjects, parseCsv, SAMPLE_NOW } = require('../scripts/lib.js');

// ---------------------------------------------------------------------------
// テスト用のデータ
// ---------------------------------------------------------------------------

const t = (s) => R.toEpoch(s);

const STAFF_VALUES = [
  ['名前', 'メール', '担当する種別', '状態', '休みの曜日', '休みの日', 'SlackメンバーID', 'ChatworkアカウントID'],
  ['佐藤', 'sato@example.com', '見積・その他', '有効', '水', '', 'U1', '101'],
  ['鈴木', 'suzuki@example.com', '見積、資料請求', '有効', '', '2026/12/03', 'U2', '102'],
  ['田中', 'tanaka@example.com', '見積', '休み', '', '', '', ''],
  ['伊藤', 'ito@example.com', 'すべて', '有効', '土,日', '', '', ''],
];
const staff = R.parseStaff(STAFF_VALUES);
const settings = R.resolveSettings({});

function raw(over) {
  return Object.assign({
    'タイムスタンプ': '2026/12/01 10:00:00',
    'お名前': '山本 一郎',
    '会社名': '(株)青葉製作所',
    'メールアドレス': 'yamamoto@example.com',
    '電話番号': '03-0000-0000',
    'お問い合わせの種別': '見積依頼',
    'お問い合わせ内容': '概算のお見積りをお願いします。',
  }, over || {});
}

// ---------------------------------------------------------------------------
// 日時
// ---------------------------------------------------------------------------

test('toEpoch: いろいろな書き方の日時を日本時間として読む', () => {
  assert.equal(t('2026/12/03 9:05:12'), Date.UTC(2026, 11, 3, 0, 5, 12));
  assert.equal(t('2026-12-03 09:05'), Date.UTC(2026, 11, 3, 0, 5));
  assert.equal(t('2026-12-03T09:05'), Date.UTC(2026, 11, 3, 0, 5));
  assert.equal(t('2026/12/03'), Date.UTC(2026, 11, 2, 15, 0));
  assert.equal(R.toEpoch(new Date(Date.UTC(2026, 0, 1))), Date.UTC(2026, 0, 1));
  assert.equal(R.toEpoch('12/03'), null);
  assert.equal(R.toEpoch(''), null);
});

test('dateKeyOf / weekdayOf: 日本時間の日付と曜日（夜0時前後）', () => {
  assert.equal(R.dateKeyOf(t('2026/12/03 0:30')), '2026-12-03');
  assert.equal(R.dateKeyOf(t('2026/12/02 23:59')), '2026-12-02');
  assert.equal(R.weekdayOf(t('2026/12/02 23:59')), 3); // 水
  assert.equal(R.weekdayOf(t('2026/12/03 0:00')), 4); // 木
});

test('formatDateTime / formatElapsed: 表示', () => {
  assert.equal(R.formatDateTime(t('2026/12/03 9:05')), '2026/12/03（木） 09:05');
  assert.equal(R.formatElapsed(0.4), '24分');
  assert.equal(R.formatElapsed(3.2), '3時間');
  assert.equal(R.formatElapsed(24), '1日');
  assert.equal(R.formatElapsed(26.5), '1日2時間');
});

// ---------------------------------------------------------------------------
// 正規化
// ---------------------------------------------------------------------------

test('toHalfWidth: 全角の英数字・記号・空白を半角に', () => {
  assert.equal(R.toHalfWidth('ＡＢＣ１２３＠ｅｘａｍｐｌｅ．ｃｏｍ'), 'ABC123@example.com');
  assert.equal(R.toHalfWidth('Ａ　Ｂ'), 'A B');
  assert.equal(R.toHalfWidth('かな漢字'), 'かな漢字'); // かな・漢字はそのまま
  assert.equal(R.toHalfWidth(null), '');
});

test('normalizeEmail: 全角・大文字・空白をそろえる', () => {
  assert.equal(R.normalizeEmail(' ＹＯＳＨＩＤＡ＠ｅｘａｍｐｌｅ．ｃｏｍ '), 'yoshida@example.com');
  assert.equal(R.normalizeEmail('Sato @Example.com'), 'sato@example.com');
});

test('normalizePhone: 全角・いろいろなハイフン・括弧をそろえる', () => {
  assert.equal(R.normalizePhone('０３－００００－００００'), '03-0000-0000');
  assert.equal(R.normalizePhone('03(0000)0000'), '03-0000-0000');
  assert.equal(R.normalizePhone('090ー0000ー0000'), '090-0000-0000');
  assert.equal(R.normalizePhone('03 0000 0000'), '0300000000');
  assert.equal(R.normalizePhone('TEL: 03−0000−0000'), '03-0000-0000');
  assert.equal(R.normalizePhone(''), '');
});

test('normalizeCompany: 「株式会社」の表記ゆれをそろえる', () => {
  assert.equal(R.normalizeCompany('(株)青葉製作所'), '株式会社青葉製作所');
  assert.equal(R.normalizeCompany('㈱こだま物流'), '株式会社こだま物流');
  assert.equal(R.normalizeCompany('清水不動産（株）'), '清水不動産株式会社');
  assert.equal(R.normalizeCompany('株式会社　みどり商会'), '株式会社みどり商会');
  assert.equal(R.normalizeCompany('ＡＢＣ商事　株式会社'), 'ABC商事株式会社');
  assert.equal(R.normalizeCompany('（有）さくら工務店'), '有限会社さくら工務店');
  assert.equal(R.normalizeCompany('(同)もりのこ'), '合同会社もりのこ');
  assert.equal(R.normalizeCompany(' 吉田会計事務所 '), '吉田会計事務所');
});

test('cleanText: 前後の空白・続く空白・多すぎる改行', () => {
  assert.equal(R.cleanText('  こんにちは　　世界  '), 'こんにちは 世界');
  assert.equal(R.cleanText('1行目\r\n\r\n\r\n\r\n2行目'), '1行目\n\n2行目');
});

test('isValidEmail: メール形式の判定', () => {
  assert.ok(R.isValidEmail('sato@example.com'));
  assert.ok(R.isValidEmail('a.b+tag@mail.example.co.jp'));
  assert.ok(!R.isValidEmail('yamada@example'));
  assert.ok(!R.isValidEmail('example.com'));
  assert.ok(!R.isValidEmail('a@@example.com'));
  assert.ok(!R.isValidEmail('a..b@example.com'));
  assert.ok(!R.isValidEmail(''));
});

test('normalizeResponse: GAS の namedValues（値が配列）も読める', () => {
  const named = {};
  Object.entries(raw({ 'メールアドレス': 'ＹＡＭＡＭＯＴＯ＠ｅｘａｍｐｌｅ．ｃｏｍ' })).forEach(([k, v]) => { named[k] = [v]; });
  const r = R.normalizeResponse(named);
  assert.equal(r.email, 'yamamoto@example.com');
  assert.equal(r.company, '株式会社青葉製作所');
  assert.equal(r.receivedAt, t('2026/12/01 10:00'));
  assert.equal(r.emailValid, true);
});

// ---------------------------------------------------------------------------
// 重複・種別・優先度
// ---------------------------------------------------------------------------

test('findDuplicate: 同じメール・同じ内容で10分以内なら重複', () => {
  const recent = [{ receiptNo: 'F-1', receivedAt: t('2026/12/01 10:00'), email: 'a@example.com', message: 'カタログを送ってください。' }];
  const rec = (time, email, message) => ({ receivedAt: t(time), email, message });
  // 句読点・空白・全角半角の違いは同じとみなす
  assert.equal(R.findDuplicate(rec('2026/12/01 10:09', 'a@example.com', 'カタログを 送ってください'), recent, 10).receiptNo, 'F-1');
  assert.equal(R.findDuplicate(rec('2026/12/01 10:10', 'a@example.com', 'カタログを送ってください。'), recent, 10).receiptNo, 'F-1');
  assert.equal(R.findDuplicate(rec('2026/12/01 10:11', 'a@example.com', 'カタログを送ってください。'), recent, 10), null); // 11分後
  assert.equal(R.findDuplicate(rec('2026/12/01 10:05', 'b@example.com', 'カタログを送ってください。'), recent, 10), null); // 別の人
  assert.equal(R.findDuplicate(rec('2026/12/01 10:05', 'a@example.com', '資料を送ってください。'), recent, 10), null); // 別の内容
});

test('categorize: 選択肢で決まればそれ、決まらなければキーワード', () => {
  const c = (kind, message) => R.categorize({ kind, message }).category;
  assert.equal(c('見積依頼', 'よろしくお願いします'), '見積');
  assert.equal(c('資料請求', '料金表と資料を送ってください'), '資料請求'); // 選択肢が先
  assert.equal(c('採用について', ''), '採用');
  assert.equal(c('お問い合わせ', '費用はどのくらいですか'), '見積');
  assert.equal(c('お問い合わせ', 'パンフレットがほしい'), '資料請求');
  assert.equal(c('その他', 'インターンの受け入れについて'), '採用');
  assert.equal(c('お問い合わせ', '打ち合わせの日程を調整したい'), 'その他');
  assert.match(R.categorize({ kind: 'お問い合わせ', message: '予算は30万円' }).reason, /キーワード「予算」/);
});

test('decidePriority: 至急・今日中は「高」、見積は「中」、ほかは「低」', () => {
  assert.equal(R.decidePriority({ message: '至急ご連絡ください' }, 'その他').priority, '高');
  assert.equal(R.decidePriority({ message: '本日中に概算がほしい' }, '見積').priority, '高');
  assert.equal(R.decidePriority({ message: '明日までに稟議に出したい' }, '見積').priority, '高');
  assert.equal(R.decidePriority({ message: '概算をください' }, '見積').priority, '中');
  assert.equal(R.decidePriority({ message: '資料をください' }, '資料請求').priority, '低');
});

// ---------------------------------------------------------------------------
// 担当の割り振り
// ---------------------------------------------------------------------------

test('parseStaff: 担当シートを読む（区切りは・、, どれでもよい）', () => {
  assert.equal(staff.length, 4);
  assert.deepEqual(staff[0].categories, ['見積', 'その他']);
  assert.deepEqual(staff[1].categories, ['見積', '資料請求']);
  assert.deepEqual(staff[0].offWeekdays, [3]);
  assert.deepEqual(staff[3].offWeekdays, [6, 0]);
  assert.deepEqual(staff[1].offDates, ['2026-12-03']);
  assert.equal(staff[2].active, false);
  assert.equal(staff[0].slackId, 'U1');
});

test('parseStaff: 列の順番が違っても見出しで読む・空行は飛ばす', () => {
  const list = R.parseStaff([['状態', '名前', '担当する種別'], ['休み', '山田', '採用'], ['', '', ''], ['', '川口', '見積']]);
  assert.deepEqual(list.map((s) => [s.name, s.active]), [['山田', false], ['川口', true]]);
});

test('isAvailable: 状態「休み」・休みの曜日・休みの日', () => {
  const tue = t('2026/12/01 10:00'); // 火
  const wed = t('2026/12/02 10:00'); // 水
  const thu = t('2026/12/03 10:00'); // 木
  assert.ok(R.isAvailable(staff[0], tue));
  assert.ok(!R.isAvailable(staff[0], wed)); // 水曜休み
  assert.ok(!R.isAvailable(staff[1], thu)); // 12/3 は休み
  assert.ok(R.isAvailable(staff[1], wed));
  assert.ok(!R.isAvailable(staff[2], tue)); // 状態が休み
});

test('assignRoundRobin: 種別ごとに順番に回す', () => {
  const tue = t('2026/12/01 10:00');
  let last = {};
  const names = [];
  for (let i = 0; i < 4; i++) {
    const r = R.assignRoundRobin('見積', staff, last, tue);
    names.push(r.assignee.name);
    last = Object.assign({}, last, { 見積: r.assignee.name });
  }
  // 見積の担当: 佐藤・鈴木・田中（休み）・伊藤（すべて）
  assert.deepEqual(names, ['佐藤', '鈴木', '伊藤', '佐藤']);
  // 別の種別の順番には影響しない
  assert.equal(R.assignRoundRobin('資料請求', staff, last, tue).assignee.name, '鈴木');
});

test('assignRoundRobin: 休みの人を飛ばし、飛ばした人を返す', () => {
  const wed = t('2026/12/02 10:00'); // 佐藤は水曜休み
  const r = R.assignRoundRobin('見積', staff, { 見積: '伊藤' }, wed);
  assert.equal(r.assignee.name, '鈴木');
  assert.deepEqual(r.skipped, ['佐藤']);
});

test('assignRoundRobin: だれも対応できないときは null', () => {
  const sat = t('2026/12/05 10:00'); // 土: 伊藤は休み
  const thu = t('2026/12/03 10:00');
  const onlySuzuki = staff.filter((s) => s.name === '鈴木');
  assert.equal(R.assignRoundRobin('資料請求', onlySuzuki, {}, thu).assignee, null);
  assert.equal(R.assignRoundRobin('採用', staff.filter((s) => s.name === '伊藤'), {}, sat).assignee, null);
  assert.equal(R.assignRoundRobin('採用', [], {}, thu).assignee, null);
});

test('assignRoundRobin: 前回の担当がシートから消えていても先頭から回す', () => {
  const r = R.assignRoundRobin('見積', staff, { 見積: 'もういない人' }, t('2026/12/01 10:00'));
  assert.equal(r.assignee.name, '佐藤');
});

test('assignLeastLoaded: 最近の担当件数が少ない人。同じならシートの上の人', () => {
  const tue = t('2026/12/01 10:00');
  assert.equal(R.assignLeastLoaded('見積', staff, { 佐藤: 3, 鈴木: 1, 伊藤: 2 }, tue).assignee.name, '鈴木');
  assert.equal(R.assignLeastLoaded('見積', staff, { 佐藤: 1, 鈴木: 1, 伊藤: 1 }, tue).assignee.name, '佐藤');
  assert.equal(R.assignLeastLoaded('見積', staff, { 佐藤: 0, 鈴木: 5 }, t('2026/12/02 10:00')).assignee.name, '伊藤'); // 佐藤は水曜休み
});

test('countRecentAssignments: 直近の日数だけ・重複は数えない', () => {
  const now = t('2026/12/10 10:00');
  const entries = [
    { assignee: '佐藤', status: '完了', receivedAt: t('2026/12/09 10:00') },
    { assignee: '佐藤', status: '重複', receivedAt: t('2026/12/09 10:05') },
    { assignee: '鈴木', status: '未対応', receivedAt: t('2026/12/01 10:00') }, // 9日前
    { assignee: '', status: '未対応', receivedAt: t('2026/12/09 11:00') },
  ];
  assert.deepEqual(R.countRecentAssignments(entries, now, 7), { 佐藤: 1 });
});

// ---------------------------------------------------------------------------
// 受付番号
// ---------------------------------------------------------------------------

test('受付番号: F-YYYYMMDD-連番。日が変わると1から', () => {
  const at = t('2026/12/03 9:00');
  assert.equal(R.formatReceiptNo(at, 1), 'F-20261203-0001');
  assert.equal(R.nextReceiptNo([], at), 'F-20261203-0001');
  assert.equal(R.nextReceiptNo(['F-20261202-0007', 'F-20261203-0001', 'F-20261203-0002'], at), 'F-20261203-0003');
  assert.equal(R.nextReceiptNo(['F-20261202-0007'], at), 'F-20261203-0001');
  // 行を消して番号が飛んでいても、いちばん大きい番号の次
  assert.equal(R.nextReceiptNo(['F-20261203-0005', 'F-20261203-0002'], at), 'F-20261203-0006');
  // 日本時間の0時をまたぐ
  assert.equal(R.nextReceiptNo([], t('2026/12/04 0:01')), 'F-20261204-0001');
});

// ---------------------------------------------------------------------------
// 1件の処理
// ---------------------------------------------------------------------------

test('processResponse: 整理・種別・優先度・担当・受付番号がそろう', () => {
  const { entry, lastByCategory } = R.processResponse(raw({ 'お問い合わせ内容': '至急お見積りをお願いします' }), { staff, recent: [], settings });
  assert.equal(entry.receiptNo, 'F-20261201-0001');
  assert.equal(entry.category, '見積');
  assert.equal(entry.priority, '高');
  assert.equal(entry.assignee, '佐藤');
  assert.equal(entry.status, '未対応');
  assert.equal(entry.company, '株式会社青葉製作所');
  assert.equal(lastByCategory['見積'], '佐藤');
  assert.ok(R.shouldNotify(entry));
  assert.ok(R.shouldAutoReply(entry));
});

test('processResponse: 重複は前の担当のまま・通知も自動返信もしない', () => {
  const first = R.processResponse(raw(), { staff, recent: [], settings });
  const second = R.processResponse(raw({ 'タイムスタンプ': '2026/12/01 10:03:00' }), { staff, recent: [first.entry], lastByCategory: first.lastByCategory, settings });
  assert.equal(second.entry.status, '重複');
  assert.equal(second.entry.assignee, '佐藤');
  assert.equal(second.entry.receiptNo, 'F-20261201-0002');
  assert.match(second.entry.notes, /重複（F-20261201-0001）/);
  assert.deepEqual(second.lastByCategory, first.lastByCategory); // 順番は進まない
  assert.ok(!R.shouldNotify(second.entry));
  assert.ok(!R.shouldAutoReply(second.entry));
});

test('processResponse: メール形式エラーは通知するが自動返信はしない', () => {
  const { entry } = R.processResponse(raw({ 'メールアドレス': 'yamada@example' }), { staff, recent: [], settings });
  assert.equal(entry.emailValid, false);
  assert.match(entry.notes, /メール形式エラー/);
  assert.ok(R.shouldNotify(entry));
  assert.ok(!R.shouldAutoReply(entry));
});

test('processResponse: 「件数が少ない人」方式', () => {
  const s = R.resolveSettings({ 割り振り方式: '件数が少ない人' });
  const recent = [
    { receiptNo: 'F-20261201-0001', receivedAt: t('2026/12/01 9:00'), assignee: '佐藤', status: '完了', email: 'x@example.com', message: 'x' },
    { receiptNo: 'F-20261201-0002', receivedAt: t('2026/12/01 9:10'), assignee: '佐藤', status: '未対応', email: 'y@example.com', message: 'y' },
    { receiptNo: 'F-20261201-0003', receivedAt: t('2026/12/01 9:20'), assignee: '伊藤', status: '未対応', email: 'z@example.com', message: 'z' },
  ];
  const { entry } = R.processResponse(raw(), { staff, recent, settings: s });
  assert.equal(entry.assignee, '鈴木');
  assert.equal(entry.receiptNo, 'F-20261201-0004');
});

// ---------------------------------------------------------------------------
// 通知の中身
// ---------------------------------------------------------------------------

function sampleEntry(over) {
  return Object.assign(R.processResponse(raw({ 'お問い合わせ内容': '至急、勤怠集計の自動化について概算をお願いします。<script>' }), { staff, recent: [], settings }).entry, over || {});
}

test('buildSlackPayload: Block Kit（見出し・種別・優先度・担当・要約・リンク）', () => {
  const p = R.buildSlackPayload(sampleEntry(), { sheetUrl: 'https://docs.google.com/spreadsheets/d/X/edit' });
  assert.match(p.text, /【見積】新しい受付 F-20261201-0001/);
  assert.equal(p.blocks[0].type, 'header');
  const fields = p.blocks[1].fields.map((f) => f.text);
  assert.ok(fields.includes('*種別*\n見積'));
  assert.ok(fields.some((f) => /\*優先度\*\n:red_circle: 高/.test(f)));
  assert.ok(fields.includes('*担当*\n<@U1>')); // Slack のメンション
  assert.match(p.blocks[2].text.text, /&lt;script&gt;/); // < > は逃がす
  const actions = p.blocks.find((b) => b.type === 'actions');
  assert.equal(actions.elements[0].url, 'https://docs.google.com/spreadsheets/d/X/edit');
  assert.equal(actions.elements[0].style, 'danger');
  // Slack の上限: fields は10個まで、header は150文字まで
  assert.ok(p.blocks[1].fields.length <= 10);
  assert.ok(p.blocks[0].text.text.length <= 150);
});

test('buildSlackPayload: メンバーIDがなければ名前、注意があれば context に出す', () => {
  const p = R.buildSlackPayload(sampleEntry({ assigneeStaff: null, assignee: '', notes: '担当者なし' }), {});
  assert.ok(p.blocks[1].fields.includes(p.blocks[1].fields.find((f) => f.text === '*担当*\n未割当')));
  assert.ok(p.blocks.some((b) => b.type === 'context' && /担当者なし/.test(b.elements[0].text)));
  assert.ok(!p.blocks.some((b) => b.type === 'actions')); // URL がなければボタンなし
});

test('buildChatworkMessage / buildChatworkRequest: [To] と [info] の形', () => {
  const m = R.buildChatworkMessage(sampleEntry(), { sheetUrl: 'https://example.com/sheet' });
  assert.match(m.body, /^\[To:101\]佐藤さん\n\[info\]\[title\]【見積】新しい受付 F-20261201-0001\[\/title\]/);
  assert.match(m.body, /優先度: 高（キーワード「至急」）/);
  assert.match(m.body, /受付一覧: https:\/\/example.com\/sheet\[\/info\]$/);
  const req = R.buildChatworkRequest('12345', m);
  assert.equal(req.url, 'https://api.chatwork.com/v2/rooms/12345/messages');
  assert.equal(req.method, 'post');
  assert.equal(req.payload.body, m.body);
  assert.ok(!JSON.stringify(req).includes('Token')); // トークンは中身に入れない
});

test('summarize: 改行をつなぎ、長ければ … で切る', () => {
  assert.equal(R.summarize('1行目\n2行目', 60), '1行目 2行目');
  assert.equal(R.summarize('あいうえおかきくけこ', 5), 'あいうえ…');
});

test('channelsFor: 種別ごとの通知先', () => {
  const s = R.resolveSettings({ '通知先:見積': '両方', '通知先:資料請求': 'Slack', '通知先:採用': 'Chatwork', '通知先:その他': 'なし' });
  assert.deepEqual(R.channelsFor('見積', s), ['slack', 'chatwork']);
  assert.deepEqual(R.channelsFor('資料請求', s), ['slack']);
  assert.deepEqual(R.channelsFor('採用', s), ['chatwork']);
  assert.deepEqual(R.channelsFor('その他', s), []);
});

test('withRetry: 1回目に失敗したら1回だけやり直す', () => {
  let calls = 0;
  let waits = 0;
  const ok = R.withRetry(() => { calls++; if (calls === 1) throw new Error('timeout'); return 'sent'; }, 1, () => { waits++; });
  assert.deepEqual([ok.ok, ok.attempts, ok.value, waits], [true, 2, 'sent', 1]);

  calls = 0;
  const ng = R.withRetry(() => { calls++; throw new Error('HTTP 500'); }, 1);
  assert.deepEqual([ng.ok, ng.attempts, calls, ng.error], [false, 2, 2, 'HTTP 500']);

  const first = R.withRetry(() => 'ok');
  assert.equal(first.attempts, 1);
});

// ---------------------------------------------------------------------------
// 自動返信・状態・期限・まとめ
// ---------------------------------------------------------------------------

test('buildAutoReply: 種別ごとの文面と受付番号', () => {
  const e = sampleEntry();
  const m = R.buildAutoReply(e, settings);
  assert.equal(m.to, 'yamamoto@example.com');
  assert.equal(m.subject, '【ひまつくり工房（デモ）】お問い合わせを受け付けました（受付番号 F-20261201-0001）');
  assert.match(m.body, /^山本 一郎 様/);
  assert.match(m.body, /お見積りのご依頼ありがとうございます/);
  assert.ok(!/\{\{/.test(m.body)); // 置きかえ忘れがない
  const custom = R.resolveSettings({ '自動返信:見積': '{{受付番号}} を確認します。' });
  assert.match(R.buildAutoReply(e, custom).body, /F-20261201-0001 を確認します。/);
});

test('renderText: 知らない名前はそのまま残す', () => {
  assert.equal(R.renderText('{{a}} と {{ b }} と {{c}}', { a: 1, b: '二' }), '1 と 二 と {{c}}');
});

test('isSlaBreached: 未対応で24時間を超えたら期限切れ', () => {
  const now = t('2026/12/03 10:00');
  assert.ok(R.isSlaBreached({ status: '未対応', receivedAt: t('2026/12/02 9:59') }, now, 24));
  assert.ok(!R.isSlaBreached({ status: '未対応', receivedAt: t('2026/12/02 10:00') }, now, 24)); // ちょうど24時間
  assert.ok(!R.isSlaBreached({ status: '対応中', receivedAt: t('2026/11/01 9:00') }, now, 24));
  assert.ok(R.isSlaBreached({ status: '未対応', receivedAt: t('2026/12/03 7:00') }, now, 2));
});

test('applyStatusChange: 対応開始・完了の日時を入れる', () => {
  const t1 = t('2026/12/03 10:00');
  const t2 = t('2026/12/03 15:00');
  assert.deepEqual(R.applyStatusChange({}, '対応中', t1), { startedAt: t1, doneAt: null });
  assert.deepEqual(R.applyStatusChange({ startedAt: t1 }, '完了', t2), { startedAt: t1, doneAt: t2 });
  assert.deepEqual(R.applyStatusChange({}, '完了', t2), { startedAt: t2, doneAt: t2 }); // いきなり完了
  assert.deepEqual(R.applyStatusChange({ startedAt: t1, doneAt: t2 }, '対応中', t2), { startedAt: t1, doneAt: null }); // 完了を戻す
  assert.deepEqual(R.applyStatusChange({ startedAt: t1, doneAt: t2 }, '未対応', t2), { startedAt: null, doneAt: null });
});

test('buildDigests: 担当ごとに未対応・対応中をまとめ、期限切れと優先度の高い順', () => {
  const now = t('2026/12/03 9:00');
  const entries = [
    { receiptNo: 'A', status: '未対応', priority: '低', category: 'その他', assignee: '佐藤', company: 'A社', message: 'a', receivedAt: t('2026/12/03 8:00') },
    { receiptNo: 'B', status: '未対応', priority: '低', category: 'その他', assignee: '佐藤', company: 'B社', message: 'b', receivedAt: t('2026/12/01 8:00') },
    { receiptNo: 'C', status: '対応中', priority: '高', category: '見積', assignee: '佐藤', company: 'C社', message: 'c', receivedAt: t('2026/12/03 7:00') },
    { receiptNo: 'D', status: '完了', priority: '高', category: '見積', assignee: '佐藤', company: 'D社', message: 'd', receivedAt: t('2026/12/03 7:00') },
    { receiptNo: 'E', status: '未対応', priority: '中', category: '資料請求', assignee: '', company: 'E社', message: 'e', receivedAt: t('2026/12/03 7:00') },
  ];
  const ds = R.buildDigests(entries, staff, now, R.resolveSettings({ 管理者メール: 'admin@example.com' }));
  assert.deepEqual(ds.map((d) => d.assignee), ['佐藤', '未割当']);
  assert.deepEqual(ds[0].items.map((x) => x.entry.receiptNo), ['B', 'C', 'A']);
  assert.equal(ds[0].email, 'sato@example.com');
  assert.equal(ds[0].subject, '【未対応まとめ】佐藤 さん 未対応2件（24時間超え 1件）');
  assert.match(ds[0].body, /\[期限切れ\] B 未対応/);
  assert.equal(ds[1].email, 'admin@example.com'); // 担当のいない受付は管理者へ
});

// ---------------------------------------------------------------------------
// 設定・シートの行
// ---------------------------------------------------------------------------

test('resolveSettings: 既定値と間違いの検出', () => {
  const s = R.resolveSettings({});
  assert.equal(s.mode, 'テスト');
  assert.equal(s.testMode, true);
  assert.equal(s.strategy, '順番');
  assert.equal(s.duplicateMinutes, 10);
  assert.equal(s.slaHours, 24);
  assert.equal(s.autoReply, true);
  const bad = R.resolveSettings({ 送信モード: 'ほんばん', 重複とみなす分数: '０', '通知先:見積': 'LINE', 割り振り方式: 'くじ' });
  assert.equal(bad.errors.length, 4);
  assert.equal(bad.mode, 'テスト'); // 間違っていたら安全な「テスト」に
  assert.equal(R.resolveSettings({ 重複とみなす分数: '１５' }).duplicateMinutes, 15); // 全角の数字も読める
});

test('parseSettings: 設定シートの値を読む', () => {
  const s = R.parseSettings([['項目', '値', '説明'], ['送信モード', '本番', ''], ['', '', ''], ['ChatworkルームID:採用', '999', '']]);
  assert.deepEqual(s, { 送信モード: '本番', 'ChatworkルームID:採用': '999' });
  assert.equal(R.resolveSettings(s).chatworkRooms['採用'], '999');
});

test('entryToRow / rowToEntry: 受付一覧の1行と行き来できる', () => {
  const e = sampleEntry({ startedAt: t('2026/12/01 11:00') });
  const row = R.entryToRow(e);
  assert.equal(row.length, R.LIST_HEADER.length);
  assert.ok(row[1] instanceof Date);
  const back = R.rowToEntry(row);
  assert.equal(back.receiptNo, e.receiptNo);
  assert.equal(back.receivedAt, e.receivedAt);
  assert.equal(back.startedAt, t('2026/12/01 11:00'));
  assert.equal(back.doneAt, null);
  assert.equal(back.assignee, '佐藤');
});

// ---------------------------------------------------------------------------
// 同梱のサンプルデータ
// ---------------------------------------------------------------------------

test('parseCsv: ダブルクォート・カンマ・改行を含む値', () => {
  assert.deepEqual(parseCsv('a,b\n"x,1","He said ""hi""\nbye"\n'), [['a', 'b'], ['x,1', 'He said "hi"\nbye']]);
});

test('サンプル: 25件すべて処理でき、重複2件・メール形式エラー1件・未割当1件', () => {
  const { entries } = runSample();
  assert.equal(entries.length, 25);
  assert.equal(entries.filter((e) => e.status === '重複').length, 2);
  assert.equal(entries.filter((e) => !e.emailValid).length, 1);
  assert.deepEqual(entries.filter((e) => e.status !== '重複' && !e.assignee).map((e) => e.receiptNo), ['F-20261203-0004']);
  // 受付番号は日ごとに1から
  assert.deepEqual(entries.filter((e) => e.receiptNo.endsWith('-0001')).length, 3);
  // 同じ人・同じ内容でも1日後なら重複にしない（中村さんの2回目）
  const nakamura = entries.filter((e) => e.name === '中村 さくら');
  assert.deepEqual(nakamura.map((e) => e.status), ['未対応', '未対応']);
});

test('サンプル: 休みの人には割り振られない', () => {
  const { staff: list, entries } = runSample();
  const byName = Object.fromEntries(list.map((s) => [s.name, s]));
  for (const e of entries) {
    if (e.status === '重複' || !e.assignee) continue;
    assert.ok(R.isAvailable(byName[e.assignee], e.receivedAt), e.receiptNo + ' → ' + e.assignee);
    assert.ok(R.handlesCategory(byName[e.assignee], e.category), e.receiptNo);
  }
});

test('サンプル: 見本の時点（12/3 10:00）で期限切れは2件', () => {
  const { settings: s, entries } = runSample();
  const snap = applySnapshot(entries);
  const late = snap.filter((e) => R.isSlaBreached(e, SAMPLE_NOW, s.slaHours)).map((e) => e.receiptNo);
  assert.deepEqual(late, ['F-20261201-0010', 'F-20261201-0011']);
  assert.equal(toObjects(readCsv('staff.csv')).length, 6);
});
