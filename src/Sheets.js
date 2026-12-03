/**
 * シートの読み書き（GAS の API を使う部分）
 */

var SHEET = {
  FORM: 'フォームの回答 1', // Google フォームをつなぐと自動でできるシート
  LIST: '受付一覧',
  STAFF: '担当',
  SETTINGS: '設定',
  LOG: '送信ログ',
};

/** 受付一覧の列番号（1 はじまり） */
var COL = { STATUS: 3, STARTED: 13, DONE: 14 };

/** 状態ごとの色（受付一覧の行の背景） */
var STATUS_COLORS = { '未対応': '#fff8e1', '対応中': '#e3f2fd', '完了': '#e8f5e9', '重複': '#eeeeee' };
var SLA_COLOR = '#f8d7da';

/** 設定シートの初期値（項目, 値, 説明） */
var DEFAULT_SETTINGS_ROWS = [
  ['項目', '値', '説明'],
  ['送信モード', 'テスト', '「テスト」は Slack・Chatwork・メールに送らず「送信ログ」シートに中身を書く。「本番」で実際に送る'],
  ['割り振り方式', '順番', '「順番」= 種別ごとに順番に回す。「件数が少ない人」= 最近の担当件数が少ない人に回す'],
  ['件数を数える日数', 7, '「件数が少ない人」のとき、何日前までの件数を数えるか'],
  ['重複とみなす分数', 10, '同じメールアドレス・同じ内容が、この分数の中に2回来たら「重複」にする'],
  ['対応期限（時間）', 24, '未対応のままこの時間を過ぎたら、受付一覧で赤くし、毎朝のまとめで先頭に出す'],
  ['通知先:見積', '両方', 'Slack / Chatwork / 両方 / なし'],
  ['通知先:資料請求', 'Slack', 'Slack / Chatwork / 両方 / なし'],
  ['通知先:採用', 'Chatwork', 'Slack / Chatwork / 両方 / なし'],
  ['通知先:その他', 'Slack', 'Slack / Chatwork / 両方 / なし'],
  ['ChatworkルームID', '', '通知するルームの ID（ルームの URL の #!rid の後ろの数字）。種別ごとに分けるときは「ChatworkルームID:採用」の行を足す'],
  ['自動返信', 'する', '「する」/「しない」。送り主に受付番号つきのメールを返す'],
  ['自動返信の件名', DEFAULT_REPLY_SUBJECT, '{{受付番号}} {{会社名表記}} などが使える'],
  ['自動返信:見積', DEFAULT_REPLY_BODIES['見積'], '見積のときのメール本文（前後のあいさつは自動で付く）'],
  ['自動返信:資料請求', DEFAULT_REPLY_BODIES['資料請求'], ''],
  ['自動返信:採用', DEFAULT_REPLY_BODIES['採用'], ''],
  ['自動返信:その他', DEFAULT_REPLY_BODIES['その他'], ''],
  ['差出人の表記', 'ひまつくり工房（デモ）', 'メールの件名と署名に出る名前'],
  ['管理者メール', '', '担当が決まらなかった受付の、毎朝のまとめを送る先'],
];

var STAFF_HEADER = ['名前', 'メール', '担当する種別', '状態', '休みの曜日', '休みの日', 'SlackメンバーID', 'ChatworkアカウントID'];
var LOG_HEADER = ['日時', '送り先', '受付番号', '結果', '試行回数', '宛先', '中身'];

/**
 * はじめの設定: 受付一覧・担当・設定・送信ログのシートを作る。
 * すでにあるシートはさわらない（お客さんが直した内容を消さないため）。
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var made = [];

  if (!ss.getSheetByName(SHEET.SETTINGS)) {
    var s = ss.insertSheet(SHEET.SETTINGS);
    s.getRange(1, 1, DEFAULT_SETTINGS_ROWS.length, 3).setValues(DEFAULT_SETTINGS_ROWS);
    styleHeader_(s.getRange('A1:C1'));
    s.getRange('B2:B').setWrap(true).setVerticalAlignment('top');
    s.getRange('C2:C').setFontColor('#5f6368').setWrap(true);
    s.setColumnWidth(1, 170).setColumnWidth(2, 380).setColumnWidth(3, 440);
    s.setFrozenRows(1);
    var list = function (items) { return SpreadsheetApp.newDataValidation().requireValueInList(items, true).build(); };
    s.getRange('B2').setDataValidation(list(['テスト', '本番']));
    s.getRange('B3').setDataValidation(list(['順番', '件数が少ない人']));
    s.getRange('B7:B10').setDataValidation(list(['Slack', 'Chatwork', '両方', 'なし']));
    s.getRange('B12').setDataValidation(list(['する', 'しない']));
    made.push(SHEET.SETTINGS);
  }

  if (!ss.getSheetByName(SHEET.STAFF)) {
    var st = ss.insertSheet(SHEET.STAFF);
    st.getRange(1, 1, 1, STAFF_HEADER.length).setValues([STAFF_HEADER]);
    styleHeader_(st.getRange(1, 1, 1, STAFF_HEADER.length));
    st.getRange('D2:D').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['有効', '休み'], true).build()
    );
    st.setFrozenRows(1);
    made.push(SHEET.STAFF + '（README の手順で担当者を入れてください）');
  }

  if (!ss.getSheetByName(SHEET.LIST)) {
    var l = ss.insertSheet(SHEET.LIST, 0);
    l.getRange(1, 1, 1, LIST_HEADER.length).setValues([LIST_HEADER]);
    styleHeader_(l.getRange(1, 1, 1, LIST_HEADER.length));
    l.setFrozenRows(1);
    l.setColumnWidth(1, 140).setColumnWidth(2, 130).setColumnWidth(11, 360).setColumnWidth(12, 180);
    applyListFormatting_(ss);
    made.push(SHEET.LIST);
  }

  if (!ss.getSheetByName(SHEET.LOG)) {
    var log = ss.insertSheet(SHEET.LOG);
    log.getRange(1, 1, 1, LOG_HEADER.length).setValues([LOG_HEADER]);
    styleHeader_(log.getRange(1, 1, 1, LOG_HEADER.length));
    log.setFrozenRows(1);
    log.setColumnWidth(7, 600);
    made.push(SHEET.LOG);
  }

  var msg = made.length ? made.join('・') + ' のシートを作りました。' : '必要なシートはそろっています。';
  SpreadsheetApp.getUi().alert('はじめの設定', msg, SpreadsheetApp.getUi().ButtonSet.OK);
}

function styleHeader_(range) {
  range.setFontWeight('bold').setBackground('#e8eaed');
}

/**
 * 受付一覧の見た目: 状態のプルダウン、状態ごとの色、期限切れ（未対応で N 時間超え）を赤に。
 * 期限は「設定」の対応期限（時間）を使う。設定を変えたらメニューの「色分けを付け直す」で直る。
 */
function applyListFormatting_(ss) {
  var sh = ss.getSheetByName(SHEET.LIST);
  var settings = loadSettings_(ss);
  var range = sh.getRange('A2:N1000');
  sh.getRange('C2:C1000').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build()
  );
  sh.getRange('B2:B1000').setNumberFormat('yyyy/mm/dd hh:mm');
  sh.getRange('M2:N1000').setNumberFormat('yyyy/mm/dd hh:mm');

  // 先に足したルールほど強い。期限切れ → 状態の色の順に入れる
  var rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($C2="未対応",$B2<>"",NOW()-$B2>' + settings.slaHours + '/24)')
      .setBackground(SLA_COLOR).setFontColor('#a50e0e').setBold(true)
      .setRanges([range]).build(),
  ];
  Object.keys(STATUS_COLORS).forEach(function (status) {
    rules.push(SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=$C2="' + status + '"')
      .setBackground(STATUS_COLORS[status])
      .setRanges([range]).build());
  });
  sh.setConditionalFormatRules(rules);
  // NOW() を1時間ごとに計算し直す（期限切れの色が、だれも触らなくても付くように）
  ss.setRecalculationInterval(SpreadsheetApp.RecalculationInterval.HOUR);
}

/** シートの値を読む。シートがなければ空の配列 */
function readValues_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() === 0) return [];
  return sh.getDataRange().getValues();
}

function loadSettings_(ss) {
  return resolveSettings(parseSettings(readValues_(ss, SHEET.SETTINGS)));
}

function loadStaff_(ss) {
  return parseStaff(readValues_(ss, SHEET.STAFF));
}

/** 受付一覧の全行を受付の形で読む（見出しを除く） */
function loadEntries_(ss) {
  return readValues_(ss, SHEET.LIST).slice(1).filter(function (r) { return r[0]; }).map(rowToEntry);
}

function appendEntry_(ss, entry) {
  var sh = ss.getSheetByName(SHEET.LIST);
  sh.appendRow(entryToRow(entry));
  return sh.getLastRow();
}

/** 送信ログに1行足す。中身（JSON やメール本文）は長いので 4万文字で切る */
function appendSendLog_(ss, item) {
  var sh = ss.getSheetByName(SHEET.LOG);
  if (!sh) return;
  sh.appendRow([
    new Date(), item.channel, item.receiptNo || '', item.result, item.attempts || 0, item.target || '',
    String(item.content || '').slice(0, 40000),
  ]);
}

/** 受付一覧へのリンク（通知に入れる） */
function listUrl_(ss) {
  var sh = ss.getSheetByName(SHEET.LIST);
  return ss.getUrl() + (sh ? '#gid=' + sh.getSheetId() : '');
}
