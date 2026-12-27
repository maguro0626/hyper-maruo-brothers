# CREDITS

## ハイパーマルオブラザーズ HYPER MARUO BROTHERS

- 企画・プログラム・3Dモデル（手続き生成）・レベルデザイン・効果音（手続き生成）:
  本プロジェクト（オリジナル）
- 主人公マルオをはじめ、キャラクター、世界観、ステージ構成はすべてオリジナルです。
  既存作品の名称・素材・レイアウト・楽曲は使用していません。
- ボイス: ユーザー本人の録音（`audio/voice/`、未収録の間は無音）

## BGM

| スロット | 曲 | 作曲 | ライセンス | 出典 |
|---|---|---|---|---|
| title / overworld / underground / beach / castle / boss / boss_climax / map / athletic / snow / ending | "8bit Action" set | MintoDog | CC0 | OpenGameArt.org（各ページで2026-12-27確認） |
| water | "Sailor Waltz with Water Effects C64 Style" | skrjablin | CC-BY 3.0 https://creativecommons.org/licenses/by/3.0/ | OpenGameArt.org（MP3へ変換） |
| night | "Music Box: Cute Tune" | Aureolus_Omicron | CC0 | OpenGameArt.org |

ジングル（クリア／ゲームオーバー／パワーアップ等）は手続き生成のオリジナルです。
ゲーム内クレジット画面にも同じ内容を表示します（`js/bgm-manifest.js` から生成）。

## 使用ライブラリ

- [Three.js](https://threejs.org/) 0.160.0 — MIT License
  （`js/vendor/three.module.js` に同梱、ライセンス全文は
  `js/vendor/three-LICENSE.txt`）

## 開発・検証ツール（配布物には含まれません）

- [Playwright](https://playwright.dev/) — Apache-2.0（自動試玩テスト）
- Node.js `node:test`（ユニットテスト）

## 知見の出典

ゲームフィール、カメラ、モバイルUI、WebAudio、レベルデザイン等の
手法は、公開されたゲーム制作知見と参考リポジトリを調査して取り入れました。
出典と実装対応表は [RESEARCH.md](RESEARCH.md) にまとめています。
