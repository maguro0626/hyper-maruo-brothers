# RESEARCH — 調査した知見と実装対応表

このゲームは、X等のゲーム制作知見と、3D表現・UI・サウンド・システムに関する
参考リポジトリを幅広く調べ、その手法を取り入れて作りました。
コードや素材の丸ごとコピーはせず、**手法・定数・設計パターン**を
オリジナル実装に落とし込んでいます（ライセンスは各項に記載）。

出発点は @MarkBaii さんのX投稿（2026-12-22）で紹介された
AIエージェント向けゲーム制作リポジトリ15件です。

## 1. X投稿（@MarkBaii, 2026-12-22）の15リポジトリと採否

投稿の三原則を制作プロセスに採用しました:
①最初は「1本の通り（1ステージ）」を視覚基準まで磨く
②グレーボックスで遊びが成立する前に素材へ投資しない
③「遊べるデモ」とスクリプト録画・動画を区別する
→ 本作では移動・ジャンプ・衝突を先に成立させ、Playwright自動試玩で
「実際に遊べる」ことを検証しています（`tests/smoke.mjs`）。

| # | リポジトリ | ライセンス | 判断 | 取り入れた点 |
|---|---|---|---|---|
| 1 | [Donchitos/Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) | MIT | 手法のみ | 役割分担（企画/実装/検証）とワークフローの考え方 |
| 2 | [gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills) | Apache-2.0 | 手法のみ | ゲームフィール/レベルデザイン等のスキル分類を調査項目に |
| 3 | [rehan-remade/universal-modder](https://github.com/rehan-remade/universal-modder) | MIT | 見送り | 既存PCゲームのMod用。本作は新規ブラウザゲームのため不要 |
| 4 | [htdt/godogen](https://github.com/htdt/godogen) | MIT | 手法のみ | 生成→スクリーンショット自己確認のループを自動試玩に転用 |
| 5 | [nexu-io/opengame](https://github.com/nexu-io/opengame) | Apache-2.0 | 見送り | Unity/Unreal向けエージェント。本作はWeb技術で完結 |
| 6 | [CoplayDev/unity-mcp](https://github.com/CoplayDev/unity-mcp) | MIT | 見送り | Unityエディタ操作用。エンジン不使用のため不要 |
| 7 | [hi-godot/godot-ai](https://github.com/hi-godot/godot-ai) | MIT | 見送り | Godot用ツールキット |
| 8 | [EpicGames/unreal-engine-skills-for-claude-code-plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin) | MIT | 見送り | Unreal公式プラグイン |
| 9 | [ZSeven-W/dsh-game-studio](https://github.com/ZSeven-W/dsh-game-studio) | MIT | 手法のみ | テンプレートから2D/3Dゲームを作る構成・書き出しの考え方 |
| 10 | [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) | GPL-3.0 | 見送り | Blender操作用。本作の3Dはコード生成プリミティブで完結 |
| 11 | [arjun988/blender-skills](https://github.com/arjun988/blender-skills) | MIT | 見送り | Blenderスキル集 |
| 12 | [scenario-labs/skills](https://github.com/scenario-labs/skills) | MIT / 利用規約 | 見送り | 生成AI素材サービス連携。素材は手続き生成で代替 |
| 13 | [ACE-Music/ACE-Step-1.5](https://github.com/ACE-Music/ACE-Step-1.5) | MIT | 手法のみ | 音楽生成の発想→WebAudio手続き生成BGMとして実装 |
| 14 | [microsoft/playwright](https://github.com/microsoft/playwright) | Apache-2.0 | **採用** | 自動試玩スモークテスト（縦画面・キー/タッチ入力・スクショ・エラー検出） |
| 15 | [op7418/guizang-game-skill](https://github.com/op7418/guizang-game-skill) | AGPL-3.0 | 手法のみ | ブラウザ3Dアクションの構成参考。AGPLのためコードは不使用 |

投稿の推奨導入順（2→4→1、全部一度に入れない）に従い、
「スキル集で観点を洗い出し→生成と自己確認→役割分担」という順で進めました。

## 2. ゲームフィール（プラットフォームアクションの定石）

参考: ゲームフィール解説記事・講演で広く共有される定数群
（coyote time / jump buffering / variable jump height / apex hang 等）。

| 知見 | 実装 |
|---|---|
| コヨーテタイム 120–130ms | `TUNING.coyoteTime = 0.125`（js/tuning.js） |
| ジャンプ入力バッファ 140–150ms | `TUNING.jumpBufferTime = 0.145` |
| 可変ジャンプ（離すと vy×0.45–0.5） | `jumpCutMult = 0.47`、キー/タッチ両対応 |
| 頂点付近で重力半減（滞空感） | `apexGravityMult = 0.5` |
| ジャンプ高 ~3.2u・頂点到達 ~0.37s | `jumpHeight 3.1 / jumpTimeToApex 0.36` から g と初速を導出 |
| 落下重力 1.55倍 | `fallGravityMult = 1.55` |
| 加速は速く、停止は90–140ms | `groundAccel 60 / groundDecel 55` |
| 空中制御 0.65倍 | `airAccel = 39` |
| 方向転換ブースト | `turnBoost = 1.9` |
| 天井角のすり抜け補正 ~0.2u | `cornerCorrection = 0.22` |
| 踏みつけは寛容に、長押しで高く跳ねる | 判定を広めに、`stompBounce 10.5 / Held 15.5` |
| ヒットストップ 35–90ms | 踏み45ms / 被弾90ms / 宝石35ms |
| チェックポイントは20–30秒ごと、復帰600ms以内、残機なし | 約8足場ごと、`respawnDelay 0.55`、ハートはチェックポイントで回復 |
| 必須ジャンプの隙間は最大跳躍の80%以下 | 生成器が隙間≤3.1u・上昇≤1.9uに制限し、検証器が全ステージ保証 |

## 3. カメラ

- 進行方向にプレイヤーを画面左寄り（約38%）に置き、先読み約1.6uをイージング
  （`cameraPlayerScreenX / cameraLookahead`）
- Yは最後に接地した足場にアンカーし、小さな跳躍で画面が上下に揺れない
- 画面揺れは trauma² 方式（被弾・ボス着地・ダッシュで加算、指数減衰）
- 縦画面でも水平視野10.6uを維持するようFOVをアスペクトから逆算

## 4. Three.js / WebGL モバイル最適化

参考: [Three.js](https://threejs.org/) 公式ドキュメント・examples（MIT）。
本作は 0.160.0 を `js/vendor/` に同梱（CDN障害・オフラインでも動作）。

- DPR上限1.5＋FPS監視で自動調整（弱いGPUでは解像度を落として60fps死守）
- ライトは半球光＋平行光1灯、影は1024px・プレイヤー追従のタイトな視錐台
  ＋接地感のためのブロブシャドウ併用
- 空に合わせたフォグ、sRGB出力＋ACESトーンマッピング
- 静的足場・コイン・木・花・雲・背景島・トゲは InstancedMesh、
  パーティクルはプール済み Points（GC・ドローコール抑制）
- ポストプロセスなし（モバイルの帯域節約）。色とフォグとライティングで画作り
- 固定60Hzシミュレーションと描画を分離、dtクランプ、タブ非表示で自動ポーズ
- ステージ切替時にジオメトリを破棄

## 5. スマホ縦画面UI / タッチ操作

- DOM UIをcanvasに重ね、HUDは上部のみ、親指ゾーン（下部左右）に大ボタン
- 左下 ◀▶（指を滑らせて切替可能）、右下に大きなジャンプ＋ダッシュ
- Pointer Events + pointerId管理 + setPointerCapture で
  移動しながらジャンプ等の同時押しに対応、pointerdownで即反応
- `viewport-fit=cover` / `100dvh` / safe-area inset / `touch-action:none` /
  overscroll無効化、aria-label付与
- 設定: 左利き配置、ボタン大きさ・濃さ、振動（navigator.vibrate、対応端末のみ）、
  動きを減らす（OSの prefers-reduced-motion も尊重）
- 1-1で「やって覚える」チュートリアル表示、新ワールドでは仕掛けを紹介

## 6. サウンド（WebAudio手続き生成）

参考: Web Audio API の一般的なゲーム実装パターン
（バス構成、ルックアヘッド・スケジューリング、自動再生制限への対処）。

- 音声ファイルなし。効果音もBGMも全て手続き生成のオリジナル
- music / sfx / ui バス → マスター → コンプレッサー（リミッター）
- 最初のタップで AudioContext をアンロック
- コインはコンボでピッチが上がる音階ラダー、位置でステレオパン
- BGMはオーディオクロック基準のルックアヘッド・スケジューラで
  ワールドごとにテンポ・音階・ルート音を変更
- ミュート・音量はセーブに永続化、同時発音数とクールダウンで破綻防止

## 7. システム / アーキテクチャ

- シミュレーションとThree.js描画を分離、軸分離AABB衝突（X解決→Y解決）
- 一方通行足場、動く足場の搬送、スプリング、崩れる足場、コンベア、
  風・上昇気流ゾーン、氷の摩擦、トゲ、浮き足場、低重力ワールド
- 敵: 歩行 / 飛行 / 跳躍 / トゲ（踏めない）/ 追跡 / ボス（3回踏む）
- パワーアップ: バリア / コイン磁石 / ジャンプ強化 / 滑空 ＋常時エアダッシュ
- 明示的な状態機械（title / select / playing / paused / clear）
- レベルはチャンク生成＋シードRNGでデータ駆動、到達可能性を検証器で保証
  （隙間・上昇・チェックポイント間隔・ゴール・宝石3つ）
- セーブはバージョン付きlocalStorage（デフォルトマージ・移行・書き出し/読み込み/消去）

## 8. ジュース（気持ちよさの演出）

- 足元アンカーのスカッシュ＆ストレッチ、着地ダスト、ダッシュ残像パーティクル
- コイン磁石吸引＋HUDへ飛ぶアニメーション＋カウンタのパンチ
- スコアポップアップ（プール）、コンボピッチラダー
- キャラの手続きアニメーション（走りボブ/傾き、空中傾斜、
  マフラーのバネ追従、まばたき、耳）
- 敵の予備動作（追跡敵の接近で脈動、ボスの跳躍前溜め）、ゴールで紙吹雪

## 9. コンテンツ量とレベルデザイン

- 6ワールド×8ステージ=48面。各ワールドに固有の仕掛けを段階導入
  （起承転結: 1面で紹介→中盤で発展→8面ボスで総まとめ）
  1. はじまりの空島（基本/スプリング/動く足場）
  2. 夕焼けキャニオン（風・上昇気流）
  3. こおりの雲海（滑る床・崩れる足場）
  4. うみかぜ港（浮き沈み足場）
  5. 雲の工場（コンベア・磁石）
  6. 星ふる遺跡（低重力・総まとめ）
- 1ステージ45–100秒目安、難易度はワールド内/間で緩やかに上昇
- 宝石3つ/面、スター3種、ベストタイム、タイムアタック表示（ステージ選択に記録）
- エンドレス（シード生成・距離スコア）とデイリー（日付シード）で無限に遊べる

## 10. プロダクション品質

- PWA（manifest + Service Workerでシェルをキャッシュ、オフライン可）
- GitHub Pages対応（相対パスのみ、ビルド不要）
- `?debug=1` デバッグ表示（fps/ドローコール/座標/速度/接地/coyote/buffer）
- エラーオーバーレイ、WebGLコンテキストロスト検知
- 自動テスト: node:test ユニットテスト＋Playwright自動試玩スモークテスト

## 11. 非商用素材の検討（採用しなかったもの含む）

商用利用しない前提で、非商用ライセンス素材も検討しました。
ただし取得の安定性（ログイン必須・リンク切れ等）と権利表記の確実性を優先し、
最終的には**全て手続き生成のオリジナル素材**にしました。検討した候補:

| 候補 | ライセンス | 判断 |
|---|---|---|
| Three.js | MIT | **採用**（同梱、LICENSE同封） |
| KayKit / Quaternius / Kenney の3D素材 | CC0 | 候補。プリミティブ生成で世界観が統一できたため未使用 |
| AzurineCrafts ダンジョン素材 | CC BY-NC 4.0 | 候補。空島テーマと合わず未使用 |
| Freesound のジャンプ/コイン音 | CC BY-NC 4.0 等 | 候補。取得に認証が必要な場合があり、手続き生成で代替 |
| Shadertoy シェーダ | 既定 CC BY-NC-SA 3.0 | 候補。空のグラデーションは自作シェーダで十分だった |
| OpenGameArt のループ曲 | CC BY-SA 等 | 候補。手続き生成BGMでワールド別変化を実現 |

避けたもの: ND（改変禁止）、NoAIタグ付き、ライセンス不明、
NCS（NoCopyrightSounds）やPixabay単体素材など条件が曖昧なもの。
