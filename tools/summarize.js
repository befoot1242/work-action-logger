#!/usr/bin/env node
// 書き出したJSONLを「AI用テキスト」に変換する（拡張機能のAI用テキスト書き出しと同じ形式）。
// 使い方: node tools/summarize.js work-action-log/2026-12-06.jsonl [more.jsonl ...] > summary.txt
//   --from 2026-12-01 --to 2026-12-05   期間で絞り込み（任意）
//   --session <id>                       セッションで絞り込み（任意）
import { readFileSync } from 'node:fs';
import { toText } from '../src/lib/format.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const from = opt('--from'), to = opt('--to'), session = opt('--session');
if (!args.length) { console.error('usage: node tools/summarize.js <file.jsonl...> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--session ID]'); process.exit(1); }

let events = args.flatMap((f) => readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
if (from) events = events.filter((e) => e.ts >= new Date(`${from}T00:00:00`).getTime());
if (to) events = events.filter((e) => e.ts <= new Date(`${to}T23:59:59.999`).getTime());
if (session) events = events.filter((e) => e.session === session);
events.sort((a, b) => a.ts - b.ts || (a.id ?? 0) - (b.id ?? 0));
process.stdout.write(toText(events));
