#!/usr/bin/env node
/**
 * 実績用の画像のもとになる HTML を作る（docs/mockups/）。
 * 中身は、サンプルの回答を本物のロジックに通して作った Slack・Chatwork の送信データと受付一覧。
 * 見た目は「〜風」の一般的なデザインで、各サービスのロゴや画面そのものは使わない。
 *
 *   node scripts/render-mockups.js       # HTML を作る
 *   sh scripts/screenshots.sh            # HTML を headless Chrome で PNG にする（docs/screenshots/）
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { runSample, applySnapshot, SAMPLE_NOW, SAMPLE_SHEET_URL, R } = require('./lib.js');

const OUT = path.join(__dirname, '..', 'docs', 'mockups');
fs.mkdirSync(OUT, { recursive: true });

const { staff, settings, entries } = runSample();
const byNo = Object.fromEntries(entries.map((e) => [e.receiptNo, e]));
const opts = { sheetUrl: SAMPLE_SHEET_URL };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hhmm = (t) => R.formatDateTime(t).slice(-5);

const BASE_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic", sans-serif; color: #1d1c1d; -webkit-font-smoothing: antialiased; }
  .label { display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: .04em; padding: 4px 10px; border-radius: 999px; background: #fff3cd; color: #6b4f00; border: 1px solid #f0d78c; }
  .credit { font-size: 12px; color: #8a8a8a; }
`;

// ---------------------------------------------------------------------------
// 1. Slack 風
// ---------------------------------------------------------------------------

const slackNames = Object.fromEntries(staff.filter((s) => s.slackId).map((s) => [s.slackId, s.name]));
const EMOJI = {
  ':red_circle:': '<span class="dot" style="background:#e01e5a"></span>',
  ':large_yellow_circle:': '<span class="dot" style="background:#ecb22e"></span>',
  ':white_circle:': '<span class="dot" style="background:#fff;border:1px solid #bbb"></span>',
  ':warning:': '<span class="warn">!</span>',
};

/** Slack の mrkdwn の一部（*太字* > 引用 <@ID> <url|文字> :絵文字:）を HTML にする */
function mrkdwn(text) {
  const lines = String(text).split('\n').map((line) => {
    const quote = line.startsWith('>');
    let h = line.replace(/^>/, '');
    // Slack の文字列は & < > が逃がしてあるので、そのまま HTML に使える。<@ID> と <url|text> だけ先に置きかえる
    h = h.replace(/<@([A-Z0-9]+)>/g, (_, id) => '<span class="mention">@' + esc(slackNames[id] || id) + '</span>')
      .replace(/<(https?:[^|>]+)\|([^>]+)>/g, (_, u, t) => '<a>' + t + '</a>')
      .replace(/\*([^*]+)\*/g, '<b>$1</b>')
      .replace(/:[a-z_]+:/g, (m) => EMOJI[m] || '');
    return quote ? '<div class="quote">' + h + '</div>' : h;
  });
  return lines.join('<br>').replace(/<br><div class="quote">/g, '<div class="quote">');
}

function renderBlocks(blocks) {
  return blocks.map((b) => {
    if (b.type === 'header') return '<div class="b-header">' + esc(b.text.text) + '</div>';
    if (b.type === 'section' && b.fields) return '<div class="b-fields">' + b.fields.map((f) => '<div>' + mrkdwn(f.text) + '</div>').join('') + '</div>';
    if (b.type === 'section') return '<div class="b-section">' + mrkdwn(b.text.text) + '</div>';
    if (b.type === 'context') return '<div class="b-context">' + b.elements.map((e) => mrkdwn(e.text)).join(' ') + '</div>';
    if (b.type === 'actions') return '<div class="b-actions">' + b.elements.map((e) => '<span class="btn ' + (e.style || '') + '">' + esc(e.text.text) + '</span>').join('') + '</div>';
    if (b.type === 'divider') return '<hr>';
    return '';
  }).join('\n');
}

function slackHtml() {
  const nos = ['F-20261203-0001', 'F-20261203-0003'];
  const msgs = nos.map((no) => {
    const e = byNo[no];
    const p = R.buildSlackPayload(e, opts);
    return `<div class="msg">
      <div class="avatar">受</div>
      <div class="body">
        <div class="meta"><span class="name">フォーム振り分け</span><span class="app">アプリ</span><span class="time">${hhmm(e.receivedAt)}</span></div>
        <div class="card">${renderBlocks(p.blocks)}</div>
      </div>
    </div>`;
  }).join('\n');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Slack風の表示イメージ</title><style>${BASE_CSS}
  body { background: #e9e6ee; padding: 28px; width: 1036px; }
  .frame { background: #fff; border-radius: 10px; box-shadow: 0 4px 18px rgba(0,0,0,.12); overflow: hidden; }
  .top { display: flex; align-items: center; justify-content: space-between; padding: 12px 20px; border-bottom: 1px solid #e3e3e3; }
  .channel { font-weight: 800; font-size: 17px; }
  .channel small { font-weight: 400; color: #616061; font-size: 13px; margin-left: 10px; }
  .msgs { padding: 8px 0 18px; }
  .day { text-align: center; font-size: 12px; font-weight: 700; color: #616061; margin: 10px 0 2px; }
  .msg { display: flex; gap: 12px; padding: 10px 20px; }
  .avatar { flex: 0 0 38px; height: 38px; border-radius: 8px; background: #2f6f5e; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 17px; }
  .body { flex: 1; min-width: 0; }
  .meta { font-size: 15px; margin-bottom: 4px; }
  .name { font-weight: 800; }
  .app { font-size: 10px; background: #e8e8e8; color: #616061; padding: 1px 4px; border-radius: 3px; margin: 0 6px; vertical-align: 2px; }
  .time { font-size: 12px; color: #616061; }
  .card { border-left: 4px solid #d6d6d6; padding: 2px 0 2px 14px; font-size: 15px; line-height: 1.55; }
  .b-header { font-size: 18px; font-weight: 800; margin: 2px 0 8px; }
  .b-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin-bottom: 10px; }
  .b-section { margin-bottom: 10px; }
  .quote { border-left: 4px solid #ddd; padding-left: 10px; color: #333; margin-top: 2px; }
  .b-context { font-size: 12.5px; color: #616061; margin: 4px 0 8px; }
  .b-actions { margin: 2px 0 8px; }
  .btn { display: inline-block; font-size: 14px; font-weight: 700; padding: 6px 14px; border-radius: 6px; border: 1px solid #ccc; }
  .btn.primary { background: #007a5a; color: #fff; border-color: #007a5a; }
  .btn.danger { background: #c4314b; color: #fff; border-color: #c4314b; }
  .mention { background: #e8f5fa; color: #1264a3; border-radius: 3px; padding: 0 3px; }
  .dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; margin-right: 6px; vertical-align: -1px; }
  .warn { display: inline-block; width: 15px; height: 15px; line-height: 15px; text-align: center; border-radius: 3px; background: #ecb22e; color: #fff; font-weight: 800; font-size: 11px; margin-right: 4px; }
  .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; }
  </style></head><body>
  <div class="frame">
    <div class="top"><div class="channel"># お問い合わせ通知<small>フォームの新しい受付が届くチャンネル</small></div><span class="label">Slack風の表示イメージ（実際の画面ではありません）</span></div>
    <div class="msgs">
      <div class="day">12月3日（木）</div>
      ${msgs}
    </div>
  </div>
  <div class="foot"><span class="credit">送っている JSON は scripts/simulate.js の出力と同じ（Block Kit）。会社名・人名・連絡先はすべて架空です。</span><span class="credit">ひまつくり工房</span></div>
  </body></html>`;
}

// ---------------------------------------------------------------------------
// 2. Chatwork 風
// ---------------------------------------------------------------------------

const cwNames = Object.fromEntries(staff.filter((s) => s.chatworkId).map((s) => [s.chatworkId, s.name]));

/** Chatwork の記法（[To:ID] [info][title] [hr]）を HTML にする */
function chatworkToHtml(body) {
  let h = esc(body);
  h = h.replace(/\[To:(\d+)\]([^\n]*)\n?/g, (_, id, name) => '<div class="to"><span class="to-chip">TO</span>' + esc(cwNames[id] || '') + (name ? ' ' + name.replace(esc(cwNames[id] || ''), '').trim() : '') + '</div>');
  h = h.replace(/\[info\]\[title\]([\s\S]*?)\[\/title\]([\s\S]*?)\[\/info\]/g, (_, title, inner) =>
    '<div class="info"><div class="info-title"><span class="i">i</span>' + title + '</div><div class="info-body">' + inner + '</div></div>');
  h = h.replace(/\[hr\]/g, '<hr>');
  h = h.replace(/(https?:\/\/[^\s<]+)/g, '<span class="link">$1</span>');
  return h.replace(/\n/g, '<br>').replace(/<hr><br>|<br><hr>/g, '<hr>');
}

function chatworkHtml() {
  const nos = ['F-20261203-0002', 'F-20261203-0006'];
  const msgs = nos.map((no) => {
    const e = byNo[no];
    const m = R.buildChatworkMessage(e, opts);
    return `<div class="msg">
      <div class="avatar">受</div>
      <div class="body">
        <div class="meta"><span class="name">フォーム振り分け（ボット）</span><span class="time">2026年12月3日 ${hhmm(e.receivedAt)}</span></div>
        <div class="text">${chatworkToHtml(m.body)}</div>
      </div>
    </div>`;
  }).join('\n');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>Chatwork風の表示イメージ</title><style>${BASE_CSS}
  body { background: #dfe6ec; padding: 28px; width: 1036px; }
  .frame { background: #fff; border-radius: 8px; box-shadow: 0 4px 18px rgba(0,0,0,.12); overflow: hidden; }
  .top { display: flex; align-items: center; justify-content: space-between; padding: 12px 20px; background: #f3f6f8; border-bottom: 1px solid #dde3e8; }
  .room { font-weight: 700; font-size: 16px; color: #23313f; }
  .room small { font-weight: 400; color: #6b7a88; font-size: 12.5px; margin-left: 10px; }
  .msgs { padding: 6px 0 12px; }
  .msg { display: flex; gap: 12px; padding: 14px 20px; border-bottom: 1px solid #eef1f4; }
  .msg:last-child { border-bottom: 0; }
  .avatar { flex: 0 0 40px; height: 40px; border-radius: 50%; background: #c8522a; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 17px; }
  .body { flex: 1; min-width: 0; }
  .meta { display: flex; justify-content: space-between; font-size: 13px; color: #6b7a88; margin-bottom: 6px; }
  .name { font-weight: 700; color: #23313f; font-size: 14px; }
  .text { font-size: 14.5px; line-height: 1.7; color: #23313f; }
  .to { margin-bottom: 6px; }
  .to-chip { display: inline-block; font-size: 11px; font-weight: 800; background: #2a9d8f; color: #fff; border-radius: 3px; padding: 0 6px; margin-right: 6px; vertical-align: 1px; }
  .info { border: 1px solid #c9d6e2; border-radius: 4px; overflow: hidden; }
  .info-title { background: #eaf1f7; padding: 6px 12px; font-weight: 700; border-bottom: 1px solid #c9d6e2; }
  .i { display: inline-block; width: 17px; height: 17px; line-height: 17px; text-align: center; border-radius: 50%; background: #4a90c2; color: #fff; font-size: 11px; font-style: italic; font-family: Georgia, serif; margin-right: 8px; vertical-align: 1px; }
  .info-body { padding: 8px 12px; }
  .info-body hr { border: 0; border-top: 1px solid #dfe6ec; margin: 8px 0; }
  .link { color: #2f6fb0; text-decoration: underline; word-break: break-all; }
  .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; }
  </style></head><body>
  <div class="frame">
    <div class="top"><div class="room">お問い合わせ対応<small>見積・採用の受付が届くグループチャット</small></div><span class="label">Chatwork風の表示イメージ（実際の画面ではありません）</span></div>
    <div class="msgs">${msgs}</div>
  </div>
  <div class="foot"><span class="credit">送っている本文は scripts/simulate.js の出力と同じ（API の body）。会社名・人名・連絡先はすべて架空です。</span><span class="credit">ひまつくり工房</span></div>
  </body></html>`;
}

// ---------------------------------------------------------------------------
// 3. 受付一覧シート
// ---------------------------------------------------------------------------

const STATUS_BG = { '未対応': '#fff8e1', '対応中': '#e3f2fd', '完了': '#e8f5e9', '重複': '#eeeeee' };
const PRIORITY_STYLE = { '高': 'color:#c62828;font-weight:800', '中': 'color:#9a6700;font-weight:700', '低': 'color:#5f6368' };

function listHtml() {
  const rows = applySnapshot(entries);
  const fmt = (t) => (t == null ? '' : R.formatDateTime(t).replace(/（.）/, '').slice(5));
  const cols = [
    ['受付番号', 132], ['受付日時', 92], ['状態', 64], ['優先度', 52], ['種別', 70], ['担当', 82], ['会社名', 170], ['お名前', 84],
    ['お問い合わせ内容', 300], ['チェック', 170], ['対応開始', 92], ['完了', 92],
  ];
  const letters = 'ABCDEFGHIJKLMN';
  const pick = (e) => [e.receiptNo, fmt(e.receivedAt), e.status, e.priority, e.category, e.assignee || '未割当', e.company, e.name,
    R.summarize(e.message, 26), e.notes, fmt(e.startedAt), fmt(e.doneAt)];
  const late = rows.filter((e) => R.isSlaBreached(e, SAMPLE_NOW, settings.slaHours)).length;
  const counts = Object.fromEntries(R.STATUSES.map((s) => [s, rows.filter((e) => e.status === s).length]));
  const body = rows.map((e, i) => {
    const breached = R.isSlaBreached(e, SAMPLE_NOW, settings.slaHours);
    const bg = breached ? '#f8d7da' : STATUS_BG[e.status];
    const cells = pick(e).map((v, c) => {
      let style = '';
      if (c === 3) style = PRIORITY_STYLE[v] || '';
      if (c === 5 && !e.assignee) style = 'color:#c62828';
      if (c === 9 && v) style = 'color:#9a3412';
      if (c === 2) return `<td class="st"><span class="chip ${breached ? 'late' : ''}">${esc(v)}${breached ? ' ⚠' : ''}</span></td>`;
      return `<td style="${style}">${esc(v)}</td>`;
    }).join('');
    return `<tr class="${breached ? 'late' : ''}" style="background:${bg}"><th>${i + 2}</th>${cells}</tr>`;
  }).join('\n');
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>受付一覧（イメージ）</title><style>${BASE_CSS}
  body { background: #f1f3f4; padding: 20px; width: 1682px; font-family: Arial, "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif; }
  .frame { background: #fff; border: 1px solid #dadce0; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 10px rgba(0,0,0,.08); }
  .bar { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; border-bottom: 1px solid #e0e0e0; }
  .title { font-size: 17px; color: #202124; }
  .title b { font-weight: 700; }
  .title .menu { font-size: 13px; color: #444; margin-left: 18px; }
  .title .menu span { margin-right: 14px; }
  .title .menu .mine { background: #e8f0fe; color: #1a56c4; padding: 2px 8px; border-radius: 4px; font-weight: 700; }
  .sum { display: flex; gap: 8px; padding: 8px 16px; border-bottom: 1px solid #e0e0e0; font-size: 13px; align-items: center; }
  .sum .chip { font-size: 12.5px; }
  table { border-collapse: collapse; table-layout: fixed; width: 100%; font-size: 12.5px; }
  th, td { border: 1px solid #e2e3e5; padding: 0 6px; height: 25px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
  thead th { background: #f8f9fa; color: #5f6368; font-weight: 400; text-align: center; font-size: 11.5px; height: 20px; }
  tbody th { background: #f8f9fa; color: #5f6368; font-weight: 400; text-align: center; width: 38px; font-size: 11.5px; }
  tr.head td { background: #e8eaed; font-weight: 700; color: #202124; }
  tr.late td { color: #a50e0e; font-weight: 700; }
  td.st { text-align: center; }
  .chip { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700; background: rgba(0,0,0,.06); }
  .chip.late { background: #c62828; color: #fff; }
  .c-未対応 { background: #fff8e1; border: 1px solid #f2d27a; }
  .c-対応中 { background: #e3f2fd; border: 1px solid #9cc7ef; }
  .c-完了 { background: #e8f5e9; border: 1px solid #a5d6a7; }
  .c-重複 { background: #eeeeee; border: 1px solid #ccc; }
  .c-late { background: #f8d7da; border: 1px solid #e8a3aa; color: #a50e0e; }
  .tabs { display: flex; gap: 2px; padding: 0 12px; background: #f8f9fa; border-top: 1px solid #e0e0e0; font-size: 13px; }
  .tabs span { padding: 8px 16px; color: #444; }
  .tabs .on { background: #fff; color: #1a73e8; font-weight: 700; border-bottom: 3px solid #1a73e8; }
  .foot { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; }
  </style></head><body>
  <div class="frame">
    <div class="bar">
      <div class="title"><b>お問い合わせ受付（デモ）</b><span class="menu"><span>ファイル</span><span>編集</span><span>表示</span><span>挿入</span><span>表示形式</span><span>データ</span><span>拡張機能</span><span class="mine">受付</span></span></div>
      <span class="label">スプレッドシートの表示イメージ（2026/12/03 10:00 時点）</span>
    </div>
    <div class="sum">
      <span>状態:</span>
      <span class="chip c-未対応">未対応 ${counts['未対応']}件</span>
      <span class="chip c-late">うち 24時間超え ${late}件（赤）</span>
      <span class="chip c-対応中">対応中 ${counts['対応中']}件</span>
      <span class="chip c-完了">完了 ${counts['完了']}件</span>
      <span class="chip c-重複">重複 ${counts['重複']}件</span>
      <span style="margin-left:auto;color:#5f6368">状態を「対応中」「完了」に変えると、対応開始・完了の日時が自動で入ります</span>
    </div>
    <table>
      <colgroup><col style="width:38px">${cols.map((c) => `<col style="width:${c[1]}px">`).join('')}</colgroup>
      <thead><tr><th></th>${cols.map((c, i) => `<th>${letters[i]}</th>`).join('')}</tr></thead>
      <tbody>
        <tr class="head"><th>1</th>${cols.map((c) => `<td>${c[0]}</td>`).join('')}</tr>
        ${body}
      </tbody>
    </table>
    <div class="tabs"><span class="on">受付一覧</span><span>フォームの回答 1</span><span>担当</span><span>設定</span><span>送信ログ</span></div>
  </div>
  <div class="foot"><span class="credit">サンプルの回答25件を、実際の振り分けロジックに通した結果です（メール・電話の列は省略）。会社名・人名はすべて架空です。</span><span class="credit">ひまつくり工房</span></div>
  </body></html>`;
}

const files = {
  '01-slack-message.html': slackHtml(),
  '02-chatwork-message.html': chatworkHtml(),
  '03-list-sheet.html': listHtml(),
};
for (const [name, html] of Object.entries(files)) {
  fs.writeFileSync(path.join(OUT, name), html);
  console.log('docs/mockups/' + name);
}
