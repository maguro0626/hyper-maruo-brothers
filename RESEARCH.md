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

## 12. グラフィック強化（v2）— 3D表現の再調査と実装対応

初版の見た目（単色の箱・球の雲・単色の空）が物足りないとの指摘を受け、
X・GitHub・Webで3D表現を9分野（①X等の3D/スタイライズド表現の投稿
②トゥーン/輪郭線/リムライト ③空・雲・大気 ④地形・草木・水氷の素材表現
⑤キャラ造形とアニメーション ⑥パーティクル/発光/ポスト ⑦色彩設計
⑧CC0/非商用素材リポジトリ ⑨モバイルWebGL性能）で調べ直し、
効果の大きい順に実装しました。コードは `js/art.js`（アート基盤）と
`js/main.js` のステージ構築・描画同期に集約しています。

| 知見・出典（代表） | ライセンス | 実装箇所 |
|---|---|---|
| [Three.js 公式 examples](https://threejs.org/examples/)（webgl_materials_toon / shader / postprocessing 等） | MIT | トゥーン素材・空シェーダー・発光の土台 |
| Three.js addons `RoundedBoxGeometry` / `BufferGeometryUtils`（r160） | MIT | **同梱して採用**（`js/vendor/addons/`）。角丸スラブ、ジオメトリ結合 |
| セルシェーディングのランプ（gradientMap, NearestFilter）と段差の作り方 | 手法 | `art.js` RAMPS（main/soft/character の3段ランプ） |
| フレネル・リムライト（pow(1-NdotV,3)）を onBeforeCompile で注入 | 手法 | `art.js` toon()。主人公・敵・コインは強め、背景は弱め |
| 逆ハル法（BackSide を少し膨らませる）輪郭線 | 手法 | `art.js` addOutline()。主人公・敵・宝石・パワーアップ・スプリング |
| グラデーション空ドーム＋太陽円盤/ハロー＋ディザ（バンディング対策） | 手法 | `art.js` makeSkyMaterial()。3ストップ＋月（夜ワールド） |
| フォグ色＝地平線色で遠景を空に溶かす大気遠近法 | 手法 | ワールド別 atmosphere（天頂/中間/地平線/フォグ/太陽/雲3色/露出） |
| 雲は「平たい楕円」ではなく面取りした塊＋3層パララックス＋雲海 | 手法 | InstancedMesh 168個、層別色（lit/mid/shade）、ドリフト＋ラップ |
| 遠景シルエットはワールド別モチーフ（浮島/メサ/雪峰/灯台/煙突/遺跡アーチ） | 手法 | 3層 InstancedMesh、フォグ混色、パララックス係数 0.16/0.3/0.48 |
| 地形は「天板スラブの張り出し＋暗い縁＋テーパーした島の裏側＋地層陰影」 | 手法 | RoundedBox スラブ（上面＝当たり判定上面）、LatheGeometry 裏側、頂点カラー地層/AO |
| 面取り＋頂点ジッター（継ぎ目安全なハッシュ）で手作り感 | 手法 | `art.js` jitterGeometry()。雲・岩・木・敵スパイク等 |
| 256px キャンバス手続きテクスチャ（草/土/岩/雪/砂/木板/石/金属/氷） | 自作 | `art.js` initTextures()。淡色で描き、色は素材/インスタンス色で付ける |
| 散布物の密度（草むら・花・小石・キノコ/結晶・木・樽・木箱・ランタン） | 手法 | InstancedMesh 群、縁に寄せて走路中央を空ける、草は風シェーダーで揺れる |
| 木のアーキタイプ（広葉樹/松/サボテン/ヤシ風/結晶） | 手法 | ワールド別に結合ジオメトリを切替 |
| チビキャラ（2.2頭身・大きな頭・顔をカメラ寄せ・特大シューズ・リュック・マフラー） | 手法 | buildPlayer() 全面改修。瞬き・頬・眉・口・帽子バッジ・手紙 |
| 敵のシルエット差別化と予備動作（キノコ傘/長い耳/翼と嘴/トゲ/背びれ/王冠とマント） | 手法 | buildEnemy() 全面改修。眉で「敵らしさ」、踏める/踏めないを形で伝える |
| 発光はブルームではなく加算スプライト/ビルボードで偽装（モバイルMSAA維持） | 手法 | コインのハロー（InstancedMesh）、宝石/ランタン/太陽のグロー |
| 環境粒子（花粉/雪/蛍/花びら/火の粉）・オーロラ・星・ゴッドレイ | 手法 | ワールド別 Points＋シェーダーリボン＋加算平面 |
| 水面シェーダー（縞のきらめき＋フォグ） | 手法 | `art.js` makeWaterMaterial()（港ワールド） |
| 色彩：意味色は全ワールド共通（金=報酬、珊瑚=危険、ミント=スプリング/チェックポイント） | 手法 | SEMANTIC 定数。トゲは珊瑚色、チェックポイント点灯はミント |
| UIを3Dと同系統に（クリーム色パネル＋インク枠＋影、ワールド色グラデーション） | 手法 | CSS v2、ステージ選択カード、HUDピル、ビネット＋ワールド色ティント、ダメージ赤フラッシュ |
| [KayKit](https://kaylousberg.itch.io/kaykit-platformer) / [Quaternius](https://quaternius.itch.io/ultimate-platformer-pack) / [Kenney](https://kenney-assets.itch.io/platformer-kit) 等 CC0 素材 | CC0 | 評価したが**不採用**。ダウンロード依存と画風の統一、容量（glTF+ローダー）を避け、手続き生成で統一感を優先 |
| Shadertoy 系シェーダー | 既定 CC BY-NC-SA 3.0 | 手法のみ参考。コードはコピーせず自前実装 |
| ND / NoAI / ライセンス不明 / GPL・AGPL 素材 | — | 不使用（従来方針どおり） |

性能の目安（Playwright 縦画面 390×844、影パス込み renderer.info）:
描画コール約84〜91、三角形約19万〜26万。DPR上限1.5＋適応解像度、
InstancedMesh 化、画面外カリング（敵・足場・ランタン等）で抑えています。
ポストプロセス（EffectComposer/ブルーム）はモバイルのMSAAと
フレーム予算を守るため入れず、発光スプライト＋CSSビネットで代替しました。

## ゲーム性オーバーホール（v3、2026-12-27）

ユーザー指摘「ゲーム性が単調すぎる。マリオのゲーム性そのまま再現して。
そのうえでオリジナル要素も追加」への対応。メカニクス／システム／
レベルデザイン文法のみを再現し、名称・素材・レイアウト・楽曲は
すべてオリジナル（マルオ／空島配達）。タイトルは
「ハイパーマルオブラザーズ」に改題、タイトル画面・オープニング
ムービー・ワールドマップ・紹介カード・クリア集計・ゲームオーバー・
エンディングまで演出文法を統一した。

| 取り入れた知見 | 実装 |
|---|---|
| 歩く/ダッシュの二段速度＋慣性＋スリップ、速度連動ジャンプ | tuning.js walk/run、stepSim |
| 三段跳び・幅跳び・スピン・壁キック・ヒップドロップ・しゃがみ・泳ぎ | stepSim、▼/🌀ボタン追加 |
| パワー段階（小→大→火/マント）＋ストック＋むてき＋残機＋スコアチェーン | systems.js（純ロジック、テスト対象） |
| ？/れんが/連続コイン/隠し/音符/Pスイッチ/ON-OFF/POW/ひび割れブロック | levels.js セットピース＋hitBlockFromBelow |
| 甲羅（踏む→蹴る→持つ→投げる→復活） | shellTransition 状態機械 |
| 敵の役割分化（土管の花/投げ手/雲乗り/おばけ/骨/押しつぶし/魚/大砲/ボス段階） | updateEnemies |
| 旗ゴール（高さボーナス＋滑降＋花火）、制限時間＋ hurry-up | flagBonus、bgm.setHurry |
| 全48ステージ異なるアーキタイプ＋introduce→develop→twist | ARCHETYPES 表＋チャンク生成 |
| 土管ボーナス部屋／ドア／鍵＋秘密の出口／スターコイン配置 | levels.js bonus/key/keyhole |
| オリジナル: 荷物配達・マフラー滑空＋風の輪・スタンプラリー・相棒の小鳥 | parcel/scarf/stamp/bird |
| ボイス50ライン（マニフェスト方式、優先度・ダッキング・掛け声スロットル） | js/voice.js（ファイル未収録でも無音・404なし） |
| BGMファイルスロット（遅延読み込み・クロスフェード・実行時キャッシュ） | js/bgm.js。曲はCC0/CC-BY（CREDITS.md） |
