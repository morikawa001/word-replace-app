# Word Replace App

GitHub Pages で動作する、Wordテンプレート内の「氏名」をCSVの氏名列で置換して一括出力するWebアプリです。

## 重要な制約

GitHub Pages は静的ホスティングのため、サーバーサイドの Word → PDF 変換はできません。
そのため本アプリはブラウザ上で以下を行います：

- DOCXファイルを読み込む
- `word/document.xml` 内の `氏名` を CSV の氏名列で置換する
- 置換後ファイルを ZIP でまとめてダウンロードする

※ 完全な PDF 化が必要な場合は、Cloudflare Workers / Azure Functions / Render などのバックエンド追加が必要です。

## 使い方

1. 日付を `YYYYMMDD` で入力
2. Word テンプレート（`.docx`）を選択
3. `氏名` 列を含む CSV を選択
4. 出力ボタンを押す
5. ZIP をダウンロード

## ファイル名規則

`氏名_様_受講証_日付.docx`

## GitHub Pages

Settings → Pages → Deploy from a branch → `main` / `/root` を選択してください。
