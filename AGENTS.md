# AGENTS.md — Work Action Logger 引き継ぎメモ

このファイルは、このリポジトリで作業するコーディングエージェント（Claude Code / GitHub Copilot など）向けの前提情報です。
ユーザー向けの説明は README.md にあります。

## 目的（全体像）
日々のブラウザ定型作業をAIで自動化する取り組みの第1段階。
①操作を記録（★このリポジトリ） → ②ログをAI（Claude）に渡して定型作業と毎回変わる値を抽出
→ ③Playwrightスクリプト、またはそれを包んだ Agent Skill（SKILL.md + scripts/）を作る → ④手動またはスケジュールで実行。
記録したログを、後でPlaywrightのロケータに変換しやすい形で残すことを重視している。

## 現状（v0.1.0, 2026-12-06）
- Chrome / Edge 用の MV3 拡張機能。ビルド工程なしのプレーンJS（ES Modules）。「パッケージ化されていない拡張機能を読み込む」で読み込む。
- ヘッドレスChromiumでの動作確認済み：クリック、入力、送信、SPA遷移、マスク処理、書き出し。

## 構成
- src/content.js：ページ内の操作を記録（capture フェーズでリッスン）。ES Module ではないので、src/lib/settings.js の一部（URLフィルタ、shape、redactUrl）を複製して内蔵している。**settings.js を変えたら content.js も合わせて変えること。**
- src/background.js（service worker, module）：保存、webNavigation（遷移・SPA遷移）、タブ、ウィンドウフォーカス（ブラウザ外への移動）、ダウンロード、記録ON/OFF、マーカー、alarms による保持期間を過ぎたログの削除。
- src/lib/db.js：IndexedDB（DB名 `work-action-logger`、store `events`、index `ts`）。popup / options も同じオリジンから直接読む。
- src/lib/format.js：toJsonl / toText（AI用の圧縮テキスト）。chrome API を使わないこと（tools/summarize.js から Node でも使うため）。
- src/lib/export.js：書き出し。src/lib/outdir.js で選んだフォルダ（File System Access API、ハンドルは IndexedDB `work-action-logger-fs` に保存）に書き込みが許可されていればそこへ、なければ chrome.downloads で `ダウンロード/work-action-log/` へ。
- logs/：書き出し先として選ぶ想定のフォルダ。中身は .gitignore で除外（ログはコミットしない）。
- src/popup.*：ON/OFF、作業マーカー（task_start / task_end / note）、サイト単位の許可・除外、今日の分の書き出し。
- src/options.*：記録モード、許可・除外リスト、保持期間、書き出し先フォルダの選択、期間を指定した書き出し、全削除（誤操作防止で2回押し）。
- tools/summarize.js：JSONL → AI用テキスト（Node 18以上。ルートの package.json は type: module）。

## 守るべき設計方針（変更しないこと）
- **外部送信なし。** ネットワーク送信のコードを追加しない。
- キー入力を1文字ずつ記録しない。入力は change / focusout 時の確定値だけを記録する。
- パスワード、cc-*、one-time-code、パスワード等の名前やラベルを持つ欄（isSensitive）の値、クリップボードの中身、URLの token / session / code / key などを含むパラメータは、初期設定では記録しない（REDACTED）。
- 設定 `recordSecrets`（初期値 false、オプション画面の「資格情報も記録する」）が true のときだけ、上記をそのまま記録する。isSensitive の値は valueMode に関係なく生の値、クリップボードは `text` に最大1000文字。初期値は false のまま変えないこと。
- 入力値の記録モード（valueMode）は none / shape（初期値）/ raw の3つ。shape は 数字→9、英小文字→a、英大文字→A、非ASCII文字→あ に置き換える。
- 表のセル内のリンク・テキストは業務データとみなしてマスクする。ただしボタン、または他の行にも同じ文言がある要素はUI文言とみなしてマスクしない。
- ページのスクリプトを壊さないよう、イベントハンドラは必ず try/catch で囲む。
- 拡張機能自身が実行したダウンロード（書き出し）は記録しない（byExtensionId で判定）。

## イベントスキーマ（JSONL 1行 = 1イベント）
共通：`type, ts, session, tabId, windowId, url, title, inFrame?, frameId?, id`
- target：`{tag, role, name, nameMasked?, id?, nameAttr?, type?, testId?, placeholder?, href?, label?, sensitive?, css, locator, context?{dialog, fieldset, row, rowIndex}}`
- type：navigate（transition, qualifiers）、spa_navigate、page_view（navType, h1）、click（mod）、input（value, length, sensitive）、select、toggle（checked）、file_select（fileCount, extensions）、submit、key、shortcut（combo）、clipboard（action, selectionLength, text?）、tab_activate / tab_open / tab_close、browser_blur / browser_focus、download_start / download_complete、marker（markType, label）、recording_start / recording_stop
- locator は Playwright のロケータ候補。優先順は testId > role+name > label > placeholder > text > css。

## 作業ルール
- コードやドキュメントを変更したら、作業の区切りごとにコミットして origin（GitHub）へ push する。
- コミットメッセージには変更内容を簡潔に書く。秘密情報（.env、認証情報、書き出したログ）はコミットしない。

## テスト方法
専用のテストスイートはまだない。手動で確認する場合は次の手順：
- Playwright の `chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, args: ['--disable-extensions-except=<path>', '--load-extension=<path>'] })` で拡張を読み込み、`serviceWorkers()[0].url()` から拡張機能IDを取得する。
- `chrome-extension://<id>/src/popup.html` を開いて #toggle をクリックすると記録が始まる。テストページを操作したあと、popup 上で `import('./lib/db.js')` の getEvents() を呼んで記録内容を確認する。
- file:// のページでは「ファイルのURLへのアクセスを許可する」が必要。テストページはローカルのHTTPサーバーで配信すること。

## 今後の候補（TODO）
- 上記の Playwright 手順を tests/ に自動テストとして整備する（npm script 化）。
- TypeScript への移行。移行する場合はビルド工程（Vite 等）を導入する。
- アイドル時間でセッションを区切る、連続する browser_blur / browser_focus のノイズを減らす。
- 記録したログから定型フローを抽出するスクリプト、またはプロンプト（上記②の工程）。
- ②③の成果物として、Playwright スクリプトを含む Agent Skill のひな形を作る。
