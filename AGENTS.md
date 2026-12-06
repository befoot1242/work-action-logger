# AGENTS.md

このリポジトリで作業するコーディングエージェント（Claude Code / GitHub Copilot など）向けの前提情報です。
ここには更新ルールとフォルダ構成だけを書きます。設計・使い方・ログの読み方は docs/ の各ファイルを読んでください。

## このリポジトリでやること

- ブラウザ操作を記録する Chrome / Edge 拡張機能「Work Action Logger」の開発
- その拡張機能で書き出したログ（`logs/`）の解析と、そこから作る自動化（Playwright スクリプト、Agent Skill）

## 更新ルール

- コードやドキュメントを変更したら、作業の区切りごとにコミットして origin（GitHub）へ push する。
- コミットメッセージには変更内容を簡潔に書く。
- 秘密情報（.env、認証情報）と書き出したログ（`logs/` の中身）はコミットしない。
- 設計上の決まりは [docs/design.md](docs/design.md) の「守るべき設計方針」に従う。方針を変えるときは、ユーザーに確認したうえで design.md も更新する。
- 内容を変えたら、対応するドキュメントも合わせて更新する。
  - 実装・設計・イベントスキーマ → docs/design.md
  - 操作手順・設定項目 → docs/usage.md
  - ログの形式（AI用テキストの行、JSONL の項目、マスク表記） → docs/log-format.md
- ドキュメントの役割を混ぜない。AGENTS.md には更新ルールとフォルダ構成だけを書く。

## フォルダ構成

```
AGENTS.md             エージェント向け：更新ルールとフォルダ構成（このファイル）
CLAUDE.md             AGENTS.md を読み込むだけ
README.md             概要と docs/ への案内（ユーザー向けの入口）
docs/
  design.md           設計：目的、実装の内訳、守るべき設計方針、イベントスキーマ、テスト方法、TODO
  usage.md            使い方：インストール、設定、記録、書き出し、AIへの渡し方、制約
  log-format.md       ログの読み方：AI用テキストの凡例、マスク表記、JSONL の項目、解析の手順
manifest.json         拡張機能の定義（MV3）
src/
  content.js          ページ内の操作を記録（settings.js の一部を複製して内蔵）
  background.js       service worker：保存、遷移・タブ・ダウンロードの記録、記録ON/OFF、自動削除
  popup.*             ツールバーのポップアップ
  options.*           設定画面（記録モード、対象サイト、書き出し先、期間指定の書き出し、全削除）
  ui.css              popup / options 共通のスタイル
  lib/
    settings.js       設定、URLフィルタ、マスク処理
    db.js             IndexedDB
    format.js         JSONL / AI用テキストへの変換（Node からも使う）
    export.js         書き出し
    outdir.js         書き出し先フォルダ（File System Access API）
icons/                拡張機能のアイコン
tools/
  summarize.js        JSONL → AI用テキスト（Node 18以上）
logs/                 書き出したログの置き場所。README.md 以外は .gitignore で除外
package.json          tools/ 用（type: module）。拡張機能の読み込みには不要
```

## ログの解析を頼まれたとき

1. 先に [docs/log-format.md](docs/log-format.md) を読み、記号・マスク表記・記録されないものを把握する。
2. 対象のログは `logs/` にある（ユーザーが別の場所を指定したらそれに従う）。`*_ai.txt` を優先して読み、詳細が必要なときだけ `*.jsonl` を見る。
3. 解析の進め方は log-format.md の「解析の手順」に従う。
4. 解析結果のうち業務データや資格情報を含むものは `logs/` の下に保存し、コミットしない。
