/**
 * 通知とメール（UrlFetchApp・MailApp を使う部分）
 *
 * - Slack の Webhook URL と Chatwork の API トークンは「スクリプト プロパティ」に入れる。コードやシートには書かない
 * - テストモードでは送らずに、送るはずだった中身を「送信ログ」シートに書く
 * - 送るのに失敗したら、少し待って1回だけやり直す。結果はすべて送信ログに残す
 */

var PROP = {
  SLACK_WEBHOOK: 'SLACK_WEBHOOK_URL',
  CHATWORK_TOKEN: 'CHATWORK_API_TOKEN',
  ROUND_ROBIN: 'ROUND_ROBIN_STATE',
};
var RETRY_TIMES = 1;
var RETRY_WAIT_MS = 2000;

function prop_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}

/** 1件の受付を、種別ごとの通知先（Slack・Chatwork）に知らせる */
function notifyEntry_(ss, entry, settings) {
  var opts = { sheetUrl: listUrl_(ss) };
  channelsFor(entry.category, settings).forEach(function (ch) {
    if (ch === 'slack') {
      var payload = buildSlackPayload(entry, opts);
      deliver_(ss, settings, {
        channel: 'Slack', receiptNo: entry.receiptNo, target: 'Incoming Webhook',
        content: JSON.stringify(payload, null, 2),
        send: function () { postSlack_(payload); },
      });
    } else if (ch === 'chatwork') {
      var roomId = settings.chatworkRooms[entry.category];
      var req = buildChatworkRequest(roomId || '(ルームID未設定)', buildChatworkMessage(entry, opts));
      deliver_(ss, settings, {
        channel: 'Chatwork', receiptNo: entry.receiptNo, target: 'room ' + (roomId || '未設定'),
        content: req.payload.body,
        send: function () {
          if (!roomId) throw new Error('設定シートに ChatworkルームID がありません');
          postChatwork_(req);
        },
      });
    }
  });
}

/** 受付番号つきの自動返信を、送り主に送る */
function sendAutoReply_(ss, entry, settings) {
  var mail = buildAutoReply(entry, settings);
  deliver_(ss, settings, {
    channel: '自動返信', receiptNo: entry.receiptNo, target: mail.to,
    content: '件名: ' + mail.subject + '\n\n' + mail.body,
    send: function () { MailApp.sendEmail({ to: mail.to, subject: mail.subject, body: mail.body, name: settings.senderName }); },
  });
}

/** 毎朝のまとめを担当ごとに送る */
function sendDigests_(ss, settings, now) {
  var staff = loadStaff_(ss);
  var digests = buildDigests(loadEntries_(ss), staff, now, Object.assign({ sheetUrl: listUrl_(ss) }, settings));
  digests.forEach(function (d) {
    deliver_(ss, settings, {
      channel: '毎朝のまとめ', receiptNo: d.items.length + '件', target: d.email || '(宛先なし)',
      content: '件名: ' + d.subject + '\n\n' + d.body,
      send: function () {
        if (!d.email) throw new Error(d.assignee + ' のメールアドレスがありません（担当シート・管理者メール）');
        MailApp.sendEmail({ to: d.email, subject: d.subject, body: d.body, name: settings.senderName });
      },
    });
  });
  return digests.length;
}

/**
 * 送る（テストモードなら送らずに記録だけ）。失敗したら1回やり直し、結果を送信ログに書く。
 * 失敗しても例外は投げない（ほかの通知や受付の記録を止めないため）。
 */
function deliver_(ss, settings, item) {
  if (settings.testMode) {
    appendSendLog_(ss, { channel: item.channel, receiptNo: item.receiptNo, result: 'テスト（送信せず）', attempts: 0, target: item.target, content: item.content });
    return true;
  }
  var r = withRetry(item.send, RETRY_TIMES, function () { Utilities.sleep(RETRY_WAIT_MS); });
  appendSendLog_(ss, {
    channel: item.channel, receiptNo: item.receiptNo, attempts: r.attempts, target: item.target,
    result: r.ok ? (r.attempts > 1 ? '成功（やり直しで）' : '成功') : '失敗: ' + r.error,
    content: item.content,
  });
  return r.ok;
}

function postSlack_(payload) {
  var url = prop_(PROP.SLACK_WEBHOOK);
  if (!url) throw new Error('スクリプト プロパティ ' + PROP.SLACK_WEBHOOK + ' がありません');
  var res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('Slack ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
}

function postChatwork_(req) {
  var token = prop_(PROP.CHATWORK_TOKEN);
  if (!token) throw new Error('スクリプト プロパティ ' + PROP.CHATWORK_TOKEN + ' がありません');
  var res = UrlFetchApp.fetch(req.url, {
    method: req.method, headers: { 'X-ChatWorkToken': token }, payload: req.payload, muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('Chatwork ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 200));
}
