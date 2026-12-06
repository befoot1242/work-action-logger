# ログの読み方

Work Action Logger が書き出すログ（AI用テキスト / JSONL）の読み方です。
人が読むときにも、AI（Claude Code など）がログを解析するときにも、このファイルを前提にしてください。

## 1. ファイルの種類

| ファイル | 中身 | 主な用途 |
|---|---|---|
| `YYYY-MM-DD_ai.txt`（期間指定なら `YYYY-MM-DD_YYYY-MM-DD_ai.txt`） | AI用テキスト。1操作を1行に圧縮したもの | 定型作業の抽出、手順の把握 |
| `YYYY-MM-DD.jsonl`（同上） | 1行1イベントのJSON。全項目を含む | スクリプト生成、集計、AI用テキストにない情報（CSSパス等）の確認 |

AI用テキストは JSONL から機械的に作られています（`src/lib/format.js` の `toText`）。JSONL から `node tools/summarize.js` で同じ形式を作り直せます。

## 2. AI用テキストの凡例

```
# Work Action Log
# events: 42

## 2026-12-06
### session 20261206-0900-ab12
08:59:58 ##### 記録開始 #####
09:00:10 ===== task_start: 月次CSV出力 =====
@ https://portal.example.co.jp/orders
09:01:05 [t12] INPUT textbox "取引先名" in 枠「検索条件」 = "ああああ" (len 4)
         ⤷ getByLabel('取引先名')
09:01:07 [t12] CLICK button "検索"
         ⤷ getByTestId('search-btn')
09:01:09 [t12] CLICK link "あああ" in 行「9999」 (×3)
09:01:12 [t12] CLICK button "CSV出力"
09:01:13 [t12] DOWNLOAD完了 orders_20261206.csv
09:01:20 --- ブラウザ外（他アプリ）へ ---
09:03:02 --- ブラウザに戻る ---
09:03:10 ===== task_end:  =====
```

| 記号・見出し | 意味 |
|---|---|
| `## 2026-12-06` | 日付の区切り |
| `### session <ID>` | 記録セッション（「記録開始」〜「停止」の1回分）。ID は `YYYYMMDD-HHMM-ランダム4文字` |
| `HH:MM:SS` | 操作した時刻。行と行の間隔が、その手順にかかった時間の目安になる |
| `[tN]` | タブID。同じ番号なら同じタブでの操作 |
| `@ URL` | 以降の行が行われたページ。ページが変わったときだけ出る。`(iframe)` 付きは iframe 内の操作 |
| `⤷ ...` | 直前の操作対象を指す Playwright のロケータ候補（`page.` を付ければそのまま使える） |
| `(×N)` | 同じ行が N 回続いた |
| `role "名前"` | 操作対象。role は button / link / textbox / combobox / checkbox / cell など。名前はボタンの文言、ラベル、placeholder など |
| `in 枠「…」 / dialog「…」 / 行「…」` | 操作対象の文脈。枠＝fieldset の legend、dialog＝ダイアログのタイトル、行＝表の行の先頭セル |

### 行の種類

| 行 | 意味 |
|---|---|
| `NAV <URL> (transition/qualifiers)` | ページ遷移。transition は `link`（リンク）、`typed`（URL入力）、`auto_bookmark`（ブックマーク）、`form_submit`、`reload`、`generated`（検索候補など）など。qualifiers は `forward_back`（戻る・進む）、`from_address_bar`、`client_redirect`、`server_redirect` など |
| `NAV(SPA) <URL>` | ページを読み込み直さない画面遷移（Vue Router / React Router など） |
| `PAGE 「タイトル」 h1「見出し」 (navType)` | ページの表示。navType は `reload` / `back_forward` / `back_forward_cache` のときだけ出る |
| `CLICK <対象> [mod]` | クリック。`[ctrl]` などは押していた修飾キー |
| `INPUT <対象> = "値" (len N)` | 入力欄の確定値（フォーカスを外した、または change が起きた時点の値）。N は元の文字数 |
| `SELECT <対象> = "選んだ項目"` | プルダウンの選択 |
| `CHECK / UNCHECK <対象>` | チェックボックス・ラジオボタン |
| `FILE <対象> (N件: 拡張子)` | ファイル選択。ファイル名は記録しない |
| `SUBMIT <対象>` | フォーム送信 |
| `KEY Enter / Escape on <対象>` | Enter・Esc キー |
| `SHORTCUT ctrl+s など` | Ctrl / Alt / F キーのショートカット |
| `COPY / CUT / PASTE on <対象> (N文字) = "中身"` | クリップボード操作。中身は「資格情報も記録する」がONのときだけ |
| `TAB切替 → URL 「タイトル」` | タブの切り替え。記録対象外のサイトなら `[対象外]` |
| `TAB作成 (from tN)` / `TABを閉じる` | タブを開いた（どのタブから開いたか）・閉じた |
| `--- ブラウザ外（他アプリ）へ ---` / `--- ブラウザに戻る ---` | Excel など他のアプリに移った・戻った。この間はブラウザ外の作業 |
| `DOWNLOAD開始 URL (MIME)` / `DOWNLOAD完了 ファイル名` | ダウンロード。定型作業の終点になりやすい |
| `===== task_start: 作業名 =====` / `task_end` / `note` | ユーザーが入れた作業の区切り（マーカー）。`note: ショートカットで挿入` は Alt+Shift+M |
| `##### 記録開始 #####` / `##### 記録停止 #####` | 記録のON/OFF |

補足：入力欄をクリックした直後にその欄へ入力した場合、AI用テキストではクリックの行を省いています（JSONL には残っています）。

## 3. 値の読み方（マスク）

記録時の設定によって、値は次のように残ります。

| 表記 | 意味 |
|---|---|
| `9` / `a` / `A` / `あ` | 「形だけ記録」モード。それぞれ数字・英小文字・英大文字・全角などの非ASCII文字を表す。例：`9999-99-99` は日付、`AA999999` は英字2桁＋数字6桁のコード |
| `(値は記録しない設定)` | 「記録しない」モード。どの欄に入力したかだけがわかる |
| `[REDACTED]` | パスワード等の機微な欄（「資格情報も記録する」がOFF） |
| URL の `xxx=REDACTED` / `#REDACTED` | token / session / code / key などのパラメータを伏せたもの |
| URL の `xxx=*` | 「記録しない」モードでのクエリ値 |
| `"…"`（そのままの値） | 「そのまま記録」モード、または「資格情報も記録する」がONのときの機微な欄 |

- 「形だけ」モードでは、URL のクエリ値と、パスにあるID（3桁以上の数字・UUID）も形だけになります（例：`/orders/9999999`）。
- 表のセル内のリンク文字列（顧客名など）は形だけになります（JSONL では `nameMasked: true`）。ただし「詳細」「編集」のように他の行にも同じ文言があるものは、UI文言としてそのまま残ります。

同じ欄に毎回違う形・長さの値が入っていれば「毎回変わる値（パラメータ）」、毎回同じなら「固定値」と判断できます。

## 4. JSONL の項目

1行が1イベントです。全イベント共通の項目：

| 項目 | 意味 |
|---|---|
| `id` | 連番（保存順） |
| `type` | イベントの種類（AI用テキストの行の種類に対応。`navigate`、`click`、`input` など） |
| `ts` | 時刻（UNIXミリ秒） |
| `session` | 記録セッションID |
| `tabId` / `windowId` | タブ・ウィンドウのID |
| `url` / `title` | 操作したページのURL（マスク済み）とタイトル |
| `inFrame` / `frameId` | iframe 内の操作のとき |

`target`（操作対象の要素）の項目：

| 項目 | 意味 |
|---|---|
| `tag` / `role` | HTMLタグと役割 |
| `name` | アクセシブルな名前（ボタンの文言、ラベルなど）。`nameMasked: true` なら形だけにしたもの |
| `label` / `placeholder` | 入力欄のラベル・placeholder |
| `id` / `nameAttr` / `type` / `testId` | id属性（自動生成っぽいものは除外）、name属性、type属性、data-testid 等 |
| `href` | リンク先（マスク済み） |
| `sensitive` | パスワード等の機微な欄と判定された |
| `css` | CSSセレクタ（最大6階層。Shadow DOM 内なら先頭に `(shadow)`） |
| `locator` | Playwright のロケータ候補。優先順は testId > role+name > label > placeholder > text > css |
| `context` | `{dialog, fieldset, row, rowIndex}`：ダイアログ名、枠名、表の行の先頭セル、行番号 |

イベントごとの項目：

| type | 項目 |
|---|---|
| `navigate` | `transition`, `qualifiers` |
| `page_view` | `navType`, `h1` |
| `click` | `target`, `mod` |
| `input` | `target`, `value`, `length`, `sensitive` |
| `select` | `target`, `value` |
| `toggle` | `target`, `checked` |
| `file_select` | `target`, `fileCount`, `extensions` |
| `submit` | `target` |
| `key` | `key`, `mod`, `target` |
| `shortcut` | `combo` |
| `clipboard` | `action`（copy / cut / paste）, `target`, `selectionLength`, `text`（資格情報も記録する がONのときだけ） |
| `tab_activate` | `url`, `title` |
| `tab_open` | `openerTabId` |
| `download_start` | `downloadId`, `url`, `mime` |
| `download_complete` | `downloadId`, `filename` |
| `marker` | `markType`（task_start / task_end / note）, `label` |

## 5. 記録されないもの

ログに無いからといって、その操作をしていないとは限りません。

- キー入力の途中経過（確定値だけが残る）
- 画面の本文、表示されたデータ、スクリーンショット
- 記録対象外のサイトでの操作、`chrome://` などの拡張機能が入れないページ、PDFビューア
- canvas で描画されたUIの細かい操作、独自のドラッグ操作
- ブラウザ外（Excel など）での作業内容（`--- ブラウザ外 ---` の間）
- ファイル選択のファイル名

## 6. 解析の手順（AI向け）

このリポジトリでログを解析するときは、次の順で進めます。

1. `logs/` にある `*_ai.txt` を読む。JSONL しかなければ `node tools/summarize.js logs/<file>.jsonl > logs/<name>_ai.txt` で変換する（期間・セッションは `--from` / `--to` / `--session` で絞る）。
2. `task_start` 〜 `task_end` のマーカーがあれば、それを1つの作業として切り出す。無ければ、URL・操作の並びが繰り返している区間を作業の候補とする。
3. 同じ作業の複数回分を並べ、毎回同じ操作（固定の手順）と、毎回変わる値（パラメータ）を分ける。値の形（`9999-99-99` など）と長さで判断する。
4. 作業ごとに、頻度、1回あたりの所要時間（時刻の差。ブラウザ外の時間は分けて示す）、手順、パラメータ、終点（ダウンロード、送信など）をまとめる。
5. 自動化するときは、`⤷` / `target.locator` のロケータを優先して使い、足りなければ JSONL の `css` や `context` を参照する。
6. 結果に業務データや資格情報が含まれる場合は、`logs/` の下（コミットされない場所）に保存する。
