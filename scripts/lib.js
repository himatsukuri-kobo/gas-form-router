/**
 * simulate.js と render-mockups.js で使う共通の処理（Node 用）。
 * GAS の「フォーム送信 → 受付一覧に1行」の流れを、サンプルの CSV で順に再現する。
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const R = require('../src/Router.js');

const SAMPLE_DIR = path.join(__dirname, '..', 'sample-data');

/** ダブルクォートつきの値も読める、小さな CSV の読み込み */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}

const readCsv = (name) => parseCsv(fs.readFileSync(path.join(SAMPLE_DIR, name), 'utf8'));

/** 見出しつきの表 → オブジェクトの配列 */
function toObjects(rows) {
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

/** サンプルの回答を順に処理して、受付の一覧を返す */
function runSample(options = {}) {
  const staff = R.parseStaff(readCsv('staff.csv'));
  const rawSettings = R.parseSettings(readCsv('settings.csv'));
  if (options.strategy) rawSettings['割り振り方式'] = options.strategy;
  const settings = R.resolveSettings(rawSettings);
  const responses = toObjects(readCsv('responses.csv'));
  const entries = [];
  let last = {};
  for (const raw of responses) {
    const { entry, lastByCategory } = R.processResponse(raw, {
      staff, recent: entries, lastByCategory: last, settings, now: R.toEpoch(raw['タイムスタンプ']),
    });
    last = lastByCategory;
    entries.push(entry);
  }
  return { staff, settings, entries };
}

/** status-snapshot.csv の状態を当てる（「12/3 10:00 の時点ではこうなっていた」という見本） */
function applySnapshot(entries) {
  const snap = new Map(toObjects(readCsv('status-snapshot.csv')).map((s) => [s['受付番号'], s]));
  return entries.map((e) => {
    const s = snap.get(e.receiptNo);
    if (!s || e.status === '重複') return e;
    return Object.assign({}, e, {
      status: s['状態'],
      startedAt: s['対応開始'] ? R.toEpoch(s['対応開始']) : null,
      doneAt: s['完了'] ? R.toEpoch(s['完了']) : null,
    });
  });
}

/** 見本の「いま」: 2026/12/03 10:00 */
const SAMPLE_NOW = R.toEpoch('2026/12/03 10:00');
const SAMPLE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/EXAMPLE_SHEET_ID/edit#gid=0';

module.exports = { parseCsv, readCsv, toObjects, runSample, applySnapshot, SAMPLE_NOW, SAMPLE_SHEET_URL, R };
