/**
 * 入口（メニュー・トリガー）
 *
 * - onOpen: スプレッドシートを開くと「受付」メニューが出る
 * - handleFormSubmit: フォームが送られるたびに動く（インストール型トリガー）。整理 → 割り振り → 通知 → 自動返信
 * - onEdit: 受付一覧の「状態」を変えたら、対応開始・完了の日時を入れる（シンプルトリガー）
 * - sendDailyDigest: 毎朝 9時台に、担当ごとの未対応まとめを送る（時間トリガー）
 */

var SUBMIT_HANDLER = 'handleFormSubmit';
var DIGEST_HANDLER = 'sendDailyDigest';
var DIGEST_HOUR = 9; // 9時台のどこかで動く（GAS の時間トリガーは1時間の幅がある）

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('受付')
    .addItem('はじめの設定（シートを作る）', 'setupSheets')
    .addSeparator()
    .addItem('フォームの自動振り分けをオンにする', 'installTriggers')
    .addItem('自動振り分け・毎朝のまとめをオフにする', 'removeTriggers')
    .addSeparator()
    .addItem('最後の回答をもう一度振り分ける（試し）', 'menuReplayLastResponse')
    .addItem('未対応のまとめを今すぐ送る', 'menuSendDigestNow')
    .addItem('受付一覧の色分けを付け直す', 'menuRefreshFormatting')
    .addSeparator()
    .addItem('Slack の Webhook URL を登録…', 'menuSetSlackWebhook')
    .addItem('Chatwork の API トークンを登録…', 'menuSetChatworkToken')
    .addToUi();
}

// ---------------------------------------------------------------------------
// フォーム送信
// ---------------------------------------------------------------------------

/** フォーム送信トリガーから呼ばれる。e.namedValues に「質問文 → 回答」が入っている */
function handleFormSubmit(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  routeResponse_(ss, e.namedValues, new Date().getTime());
}

/**
 * 回答1件を受付にする。同時に2件来ても受付番号や順番がずれないよう、ロックをかけて順に処理する。
 */
function routeResponse_(ss, namedValues, now) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var result;
  var settings;
  try {
    settings = loadSettings_(ss);
    var props = PropertiesService.getScriptProperties();
    var last = JSON.parse(props.getProperty(PROP.ROUND_ROBIN) || '{}');
    result = processResponse(namedValues, {
      staff: loadStaff_(ss),
      recent: loadEntries_(ss),
      lastByCategory: last,
      settings: settings,
      now: now,
    });
    appendEntry_(ss, result.entry);
    props.setProperty(PROP.ROUND_ROBIN, JSON.stringify(result.lastByCategory));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  // 通知とメールはロックの外で（時間がかかるので、次の回答を待たせない）
  var entry = result.entry;
  if (shouldNotify(entry)) notifyEntry_(ss, entry, settings);
  if (settings.autoReply && shouldAutoReply(entry)) sendAutoReply_(ss, entry, settings);
  return entry;
}

/** フォーム送信と毎朝のまとめのトリガーをつける（2重にならないよう先に外す） */
function installTriggers() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  deleteTriggers_();
  ScriptApp.newTrigger(SUBMIT_HANDLER).forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger(DIGEST_HANDLER).timeBased().everyDays(1).atHour(DIGEST_HOUR).create();
  toast_('フォームが送られたら自動で振り分けます。毎朝 ' + DIGEST_HOUR + '時台に未対応のまとめを送ります。');
}

function removeTriggers() {
  var n = deleteTriggers_();
  toast_(n > 0 ? '自動振り分けと毎朝のまとめをオフにしました。' : 'もともとオフです。');
}

function deleteTriggers_() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var h = t.getHandlerFunction();
    if (h === SUBMIT_HANDLER || h === DIGEST_HANDLER) {
      ScriptApp.deleteTrigger(t);
      n++;
    }
  });
  return n;
}

// ---------------------------------------------------------------------------
// 状態の変更（シンプルトリガー）
// ---------------------------------------------------------------------------

/** 受付一覧の「状態」列が変わったら、対応開始・完了の日時を入れる */
function onEdit(e) {
  var range = e && e.range;
  if (!range) return;
  var sh = range.getSheet();
  if (sh.getName() !== SHEET.LIST) return;
  if (range.getColumn() > COL.STATUS || range.getLastColumn() < COL.STATUS) return;
  var firstRow = Math.max(range.getRow(), 2);
  var lastRow = range.getLastRow();
  if (lastRow < firstRow) return;

  var n = lastRow - firstRow + 1;
  var statuses = sh.getRange(firstRow, COL.STATUS, n, 1).getValues();
  var times = sh.getRange(firstRow, COL.STARTED, n, 2).getValues();
  var now = new Date().getTime();
  var out = statuses.map(function (s, i) {
    var cur = { startedAt: toEpoch(times[i][0]), doneAt: toEpoch(times[i][1]) };
    var next = applyStatusChange(cur, String(s[0]), now);
    return [next.startedAt ? new Date(next.startedAt) : '', next.doneAt ? new Date(next.doneAt) : ''];
  });
  sh.getRange(firstRow, COL.STARTED, n, 2).setValues(out);
}

// ---------------------------------------------------------------------------
// 毎朝のまとめ（時間トリガー）
// ---------------------------------------------------------------------------

function sendDailyDigest() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  sendDigests_(ss, loadSettings_(ss), new Date().getTime());
}

// ---------------------------------------------------------------------------
// メニュー（手動）
// ---------------------------------------------------------------------------

/** 「フォームの回答 1」の最後の行を、もう一度振り分ける（設定やテンプレートを試すため） */
function menuReplayLastResponse() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var values = readValues_(ss, SHEET.FORM);
  if (values.length < 2) {
    SpreadsheetApp.getUi().alert('「' + SHEET.FORM + '」シートに回答がありません。フォームから1件送ってください。');
    return;
  }
  var header = values[0];
  var last = values[values.length - 1];
  var named = {};
  header.forEach(function (h, i) { named[h] = last[i]; });
  var entry = routeResponse_(ss, named, new Date().getTime());
  toast_(entry.receiptNo + ' を「' + entry.category + '」として ' + (entry.assignee || '未割当') + ' さんに割り振りました。');
}

function menuSendDigestNow() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var settings = loadSettings_(ss);
  var n = sendDigests_(ss, settings, new Date().getTime());
  toast_(n + ' 人分のまとめを' + (settings.testMode ? '「送信ログ」に書きました（テストモード）。' : '送りました。'));
}

function menuRefreshFormatting() {
  applyListFormatting_(SpreadsheetApp.getActiveSpreadsheet());
  toast_('受付一覧の色分けを付け直しました。');
}

function menuSetSlackWebhook() {
  promptSecret_(PROP.SLACK_WEBHOOK, 'Slack の Incoming Webhook URL', 'https://hooks.slack.com/services/… の形の URL を貼ってください。');
}

function menuSetChatworkToken() {
  promptSecret_(PROP.CHATWORK_TOKEN, 'Chatwork の API トークン', 'Chatwork の「サービス連携 → API トークン」で出る文字列を貼ってください。');
}

/** 秘密の値をスクリプト プロパティに入れる（シートには書かないので、シートを共有しても見えない） */
function promptSecret_(key, title, help) {
  var ui = SpreadsheetApp.getUi();
  var has = prop_(key) ? '（登録ずみ。入れ直すと上書きします）' : '（まだ登録されていません）';
  var res = ui.prompt(title, help + '\n' + has, ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  var v = res.getResponseText().trim();
  if (!v) return;
  PropertiesService.getScriptProperties().setProperty(key, v);
  toast_(title + ' を登録しました。');
}

// ---------------------------------------------------------------------------
// 共通
// ---------------------------------------------------------------------------

function toast_(msg) {
  SpreadsheetApp.getActiveSpreadsheet().toast(msg, '受付', 6);
}
