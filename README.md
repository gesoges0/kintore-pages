# kintore-pages

筋トレの記録アプリ kintore-memo の「グラフ」画面を、GitHub Pages で誰でも見られるようにしたページです。

グラフの描き方（SVG・色・チップ・ツールチップ・「表で見る」）は kintore-memo と同じです。記録の入力・ログイン・画像の共有などはなく、見るだけのページです。

## 見られるグラフ

上の期間（1か月・3か月・半年・1年。週単位で今週を含む）のチップで切り替えます。選んだ期間やチップはブラウザに覚えます。

- 期間の要約（トレーニング日数・筋トレ時間・総ボリューム・週あたりの日数）
- 総ボリューム・筋トレ時間の縦棒（毎日・週ごと・月ごと）
- 毎日のセット数（合計と部位 1 つ）
- 毎日の筋トレ時間
- 部位ごとの毎日の積み上げ（セット数・総ボリューム）
- 部位ごとのセット数・総ボリューム
- 部位ごとの総ボリュームの推移
- 種目の推移（最大重量・推定1RM・総重量）
- ジョギングなど有酸素（時間・距離・カロリー）

## データの流れ

1. 毎日 7:00 JST に kintore-memo の Cloud Run Job が、公開用の集計 `kintore.json` を GCS のバケットに書き出す
2. 毎日 8:00 JST にこのリポジトリの GitHub Actions（`.github/workflows/fetch.yml`）がそれを取得し、`data/kintore.json` としてコミットする
   - GCP への認証は Workload Identity 連携（サービスアカウントの鍵は使わない）
   - 中身が `generatedAt` 以外変わっていなければコミットしない
3. GitHub Pages が `index.html` と `data/kintore.json` を配信し、`graphs.js` がブラウザで描く

`data/kintore.json` がまだ無いときや読めないときは「まだデータがありません」と出ます。

## 公開しないもの

`kintore.json` に入るのは、日付・種目名・部位・セットの重量と回数・筋トレ時間（秒）・有酸素の時間/距離/カロリーだけです。次のものは入りません。

- 体重（自重の種目は重量を `null` にするので、総ボリュームや最大重量には数えません）
- メモ
- 開始・終了・一時停止の時刻
- メールアドレスなどのアカウント情報
- 写真・メーカー・Spotify の記録

## 設定

リポジトリの Variables（Settings → Secrets and variables → Actions → Variables）に次の 2 つを登録します。値は kintore-memo の terraform の outputs から取ります。

| 名前 | 中身 |
| --- | --- |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | Workload Identity プロバイダのリソース名（`projects/<番号>/locations/global/workloadIdentityPools/<プール>/providers/<プロバイダ>`） |
| `KINTORE_PAGES_BUCKET` | `kintore.json` を置くバケット名（`gs://` は付けない） |

GitHub Pages は Settings → Pages で「Deploy from a branch」、ブランチ `main`、フォルダ `/`（root）にします。

取得を今すぐ試すときは Actions の「kintore.json を取得」から Run workflow で手動実行できます。

## 手元で見る

```sh
mkdir -p /tmp/kintore-site/data
cp index.html style.css graphs.js icon.svg /tmp/kintore-site/
cp tests/fixture.json /tmp/kintore-site/data/kintore.json   # 合成データ
python3 -m http.server 8000 --directory /tmp/kintore-site
```

`tests/fixture.json` は作り物のデータです。実際の記録ではありません。

## テスト

```sh
node --check graphs.js
node --test tests/graphs.test.js
```

CI（`.github/workflows/ci.yml`）でも pull request と main への push で同じものを動かします。
