# FamilyHouse3DMock Cloud Run + IAP

### Step 0: 使用する `gcloud` コマンドの確認（任意）

実行環境でオプション差分がないか確認したい場合のみ実行します。
ヘルプ画面（ページャー）が開いたら **`q`** キー（戻らない場合は `Ctrl + C`）で閉じられます。通常はスキップして Step 1 から始めて構いません。

```powershell
gcloud help auth login
gcloud help artifacts repositories create
gcloud help secrets create
gcloud help builds submit
gcloud help run deploy
gcloud help run services describe
```

### Step 1: 変数の設定と認証確認

以下の `<...>` をご自身の環境に置き換えて実行します。

```powershell
$PROJECT_ID       = "familyhouse3dmock"
$REGION           = "asia-northeast1"
$REPO             = "familyhouse3dmock"
$BACKEND_SERVICE  = "familyhouse-backend"
$FRONTEND_SERVICE = "familyhouse-frontend"
$SECRET_NAME      = "anthropic-api-key"
$ANTHROPIC_MODEL  = "claude-opus-5-6"

$IMAGE_BASE = "$REGION-docker.pkg.dev/$PROJECT_ID/$REPO"
```

ログイン状態を確認し、未ログインならログインします。

```powershell
gcloud auth login
gcloud projects list --limit=5 --format="table(projectId,name)" --quiet
```

### Step 2: 必要なAPIを有効化（管理者承認後に実行）

すでに有効化済みの場合はスキップできます。

```powershell
gcloud services enable `
  run.googleapis.com `
  artifactregistry.googleapis.com `
  cloudbuild.googleapis.com `
  secretmanager.googleapis.com `
  --project=$PROJECT_ID `
  --quiet
```

### Step 3: Artifact Registry リポジトリを作成

```powershell
gcloud artifacts repositories create $REPO `
  --repository-format=docker `
  --location=$REGION `
  --description="FamilyHouse3DMock container images" `
  --project=$PROJECT_ID `
  --quiet
```

すでに作成済みの場合は `ALREADY_EXISTS` が返るので、そのまま次へ進んで問題ありません。

### Step 4 専用サービスアカウントと保存先

専用のGoogle Cloudプロジェクトを使用する。既定のFirestoreデータベースをNativeモードで作成し、ブラウザからの直接アクセスは許可しない。

```powershell
gcloud config set project $PROJECT_ID
gcloud services enable firestore.googleapis.com iap.googleapis.com compute.googleapis.com --project=$PROJECT_ID --quiet
gcloud iam service-accounts create familyhouse-backend-sa --project=$PROJECT_ID --quiet
gcloud iam service-accounts create familyhouse-frontend-sa --project=$PROJECT_ID --quiet
$BE = "familyhouse-backend-sa@$PROJECT_ID.iam.gserviceaccount.com"
$FE = "familyhouse-frontend-sa@$PROJECT_ID.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$BE" --role=roles/datastore.user --quiet
```

Claude API を使用する場合は、**先に Secret の作成とキー登録を行ってから** 参照権限を付与します（作成前に `add-iam-policy-binding` を実行すると `404 Secret not found` になります）。

```powershell
# 1. Secret 本体を作成（既に作成済みなら ALREADY_EXISTS なのでスキップ可）
gcloud secrets create $SECRET_NAME `
  --replication-policy=automatic `
  --project=$PROJECT_ID `
  --quiet

# 2. Claude API キーを登録（入力後に Enter）
$API_KEY = Read-Host "ANTHROPIC_API_KEY を入力してください"
$API_KEY | gcloud secrets versions add $SECRET_NAME `
  --data-file=- `
  --project=$PROJECT_ID `
  --quiet
Remove-Variable API_KEY

# 3. backend 用サービスアカウントへ参照権限を付与
gcloud secrets add-iam-policy-binding $SECRET_NAME `
  --member="serviceAccount:$BE" `
  --role=roles/secretmanager.secretAccessor `
  --project=$PROJECT_ID `
  --quiet
```

フロント用にはデータベースやシークレットの権限を付与しない。AIを使わない場合は上記の Secret 関連コマンドと Step 5 の `--set-secrets` を省略する。

### Step 5 ビルドと非公開デプロイ

リポジトリ直下で実行する。

- `$Domain` はWebサイトのドメインではなく、**ログインを許可するGoogleアカウントのメールドメイン**（`@` より後ろ）です。`"gmail.com"` を使う場合は全Gmailアカウントがドメイン制限を通るため、Step 6 の IAP（`roles/iap.httpsResourceAccessor`）で許可ユーザーを必ず限定してください。
- 初回は `familyhouse-api`（グローバルバックエンドサービス）が未作成だと `describe` が失敗し `IAP audience missing` になるため、先に作成します。
- `docker build` はローカルで **Docker Desktop** が起動している必要があります。

```powershell
$Domain = "gmail.com"   # 社内Google Workspaceがあればそのドメインに変更
$ApiService = "familyhouse-api"

# 初回のみ: API用のグローバルバックエンドサービスを作成（作成済みならスキップ可）
gcloud compute backend-services create $ApiService `
  --global `
  --load-balancing-scheme=EXTERNAL_MANAGED `
  --project=$PROJECT_ID `
  --quiet

$Number = gcloud projects describe $PROJECT_ID --format="value(projectNumber)" --quiet
$Id = gcloud compute backend-services describe $ApiService --global --format="value(id)" --project=$PROJECT_ID --quiet
if (!$Number -or !$Id) { throw "IAP audience missing" }
$Aud = "/projects/$Number/global/backendServices/$Id"
Write-Host "Aud = $Aud"

gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet
docker build -f backend/Dockerfile -t "$IMAGE_BASE/backend" .
docker build -t "$IMAGE_BASE/frontend" frontend
docker push "$IMAGE_BASE/backend"
docker push "$IMAGE_BASE/frontend"

gcloud run deploy backend `
  --image="$IMAGE_BASE/backend" `
  --region=$REGION `
  --service-account=$BE `
  --no-allow-unauthenticated `
  --ingress=internal-and-cloud-load-balancing `
  --set-env-vars="AUTH_MODE=iap,IAP_AUDIENCE=$Aud,ALLOWED_EMAIL_DOMAINS=$Domain,FIRESTORE_PROJECT=$PROJECT_ID,SAMPLE_FIXTURE_PATH=/shared/fixtures/sample-project.json" `
  --set-secrets="ANTHROPIC_API_KEY=${SECRET_NAME}:latest" `
  --project=$PROJECT_ID `
  --quiet

gcloud run deploy frontend `
  --image="$IMAGE_BASE/frontend" `
  --region=$REGION `
  --service-account=$FE `
  --no-allow-unauthenticated `
  --ingress=internal-and-cloud-load-balancing `
  --project=$PROJECT_ID `
  --quiet
```

### Step 6 HTTPSロードバランサーとIAP

1. グローバル外部Application Load Balancerに証明書と社内用ホスト名を設定する。Cloud Runごとに同一リージョンのサーバーレスNEGを作り、別々のバックエンドサービスに接続する（API側は Step 5 で作成した `$ApiService` を使用）。
2. `/api/*` は上記のAPI用サービス、その他はフロント用サービスに送る。パスは書き換えない。NginxはAPIを中継しない。
3. 両バックエンドサービスでIAPを有効化し、利用対象の社内グループ（または検証用アカウント）だけに `roles/iap.httpsResourceAccessor` を付与する。Cloud Run側にIAPを重複設定しない。
4. IAPサービスエージェントを作成してから、両方のCloud Runで呼び出し権限を付与する。未作成のまま実行すると `Service account service-<番号>@gcp-sa-iap.iam.gserviceaccount.com does not exist` になる。

```powershell
# IAP サービスエージェントを作成（作成済みならスキップ可）
gcloud beta services identity create `
  --service=iap.googleapis.com `
  --project=$PROJECT_ID `
  --quiet
```

※`beta` コンポーネントがない場合は、Google Cloud コンソールで「セキュリティ → Identity-Aware Proxy」を開くか、バックエンドサービスで IAP を一度有効化すると自動作成されます。作成直後は IAM 反映に30秒〜1分ほどかかることがあります。

```powershell
foreach ($Service in @("backend","frontend")) {
  gcloud run services add-iam-policy-binding $Service `
    --region=$REGION `
    --project=$PROJECT_ID `
    --member="serviceAccount:service-${Number}@gcp-sa-iap.iam.gserviceaccount.com" `
    --role=roles/run.invoker `
    --quiet
}
```

[Google IAPとCloud Run](https://cloud.google.com/iap/docs/enabling-cloud-run) と [署名付きヘッダーの検証](https://cloud.google.com/iap/docs/signed-headers-howto) を参照。

### トラブルシューティング（よくあるエラー）

| エラー・症状 | 原因と対処 |
| --- | --- |
| `gcloud help ...` の画面から戻れない | ヘルプのページャー表示。**`q`** キー（または `Ctrl + C`）で閉じられる。エラーではない |
| `404 Secret [projects/.../secrets/anthropic-api-key] not found` | Secret が未作成。Step 4 の `gcloud secrets create` と `gcloud secrets versions add` を先に実行する（AI未使用なら `--set-secrets` を省略） |
| `backendServices/familyhouse-api was not found` / `IAP audience missing` | `familyhouse-api` が未作成。Step 5 の `gcloud compute backend-services create` を先に実行する |
| `Service account service-...@gcp-sa-iap.iam.gserviceaccount.com does not exist` | IAPサービスエージェントが未作成。Step 6 の `gcloud beta services identity create --service=iap.googleapis.com` を実行し、30秒〜1分ほど待ってから再実行する |

#### Cloud Run で `PORT=8080` の待ち受けに失敗する

このメッセージだけでは原因を特定できません。今回の失敗も実際の起動ログは未確認です。Step 1 の変数を設定し、失敗したリビジョンの時刻とログを照合します。

```powershell
gcloud run services describe backend --region=$REGION --project=$PROJECT_ID --format="yaml(status.latestCreatedRevisionName,status.latestReadyRevisionName,status.conditions)"
gcloud run services logs read backend --region=$REGION --project=$PROJECT_ID --limit=50
```

| ログ・症状 | 確認と対処 |
| --- | --- |
| `failed to initialize store` と `sample-project.json` の読み込み失敗 | 現行の [main.go](backend/cmd/server/main.go) はIAP環境でも起動時にサンプルを読み込みます。[Dockerfile](backend/Dockerfile) の配置先を絶対パスで指定します。Step 5 に反映済みです。 |
| `security configuration` | 続くエラーを確認します。必須設定の不足なら Step 5 の `AUTH_MODE=iap`、`IAP_AUDIENCE`、`ALLOWED_EMAIL_DOMAINS`、`FIRESTORE_PROJECT` を再確認します。Firestore関連ならプロジェクト、認証情報、実行用アカウントを確認します。 |
| Secret の取得失敗、アプリの起動ログがない | Step 4 でシークレットの有効なバージョンとバックエンド実行用アカウントの参照権限を確認します。 |
| Docker の `docker_engine` に接続できない | Docker Desktop を起動し、`docker version` で Server 情報も表示されてからビルドを再実行します。 |

既存イメージにサンプルが含まれ、パスだけが原因の場合は、次の更新で他の環境変数を維持したまま新しいリビジョンを作れます。更新後に上記の `describe` で最新リビジョンが Ready になったことを確認します。

```powershell
gcloud run services update backend --region=$REGION --project=$PROJECT_ID --update-env-vars="SAMPLE_FIXTURE_PATH=/shared/fixtures/sample-project.json"
```

参考資料は [Cloud Run のトラブルシューティング](https://cloud.google.com/run/docs/troubleshooting) です。

#### `familyhouse-proxy was not found` または証明書が `PROVISIONING` のまま

前回はバックエンドサービスが2件作成済みで、URLマップとHTTPSプロキシが未作成でした。転送ルールを再実行する前に、現在の状態を確認します。

```powershell
gcloud compute backend-services list --project=$PROJECT_ID
gcloud compute url-maps list --project=$PROJECT_ID
gcloud compute target-https-proxies list --project=$PROJECT_ID
gcloud compute forwarding-rules list --project=$PROJECT_ID
gcloud compute ssl-certificates describe familyhouse-cert --global --project=$PROJECT_ID --format="yaml(managed)"
gcloud compute addresses describe familyhouse-ip --global --project=$PROJECT_ID --format="yaml(address,status,users)"
```

1. **ホスト名を決める。** 前回の `familyhouse.example.com` は説明用です。待っても自社用には使えません。Step 5 のメールドメインと区別し、自社でDNSを設定できるホスト名を使います。既存ドメインのサブドメインでも構いません。用意できない場合はここで止め、下記のローカル手順に進みます。
2. **Step 6 の振り分けを作る。** `familyhouse-map` の既定を `familyhouse-web`、実ホスト名の `/api/*` を `familyhouse-api` に設定します。両サービスのNEGとIAP設定も確認します。
3. **HTTPSの入口を作る。** 実ホスト名用の証明書を別名で作成し、URLマップとともに `familyhouse-proxy` に関連付けます。その後でグローバル転送ルール `familyhouse-https` を予約IPのTCP 443に設定します。既存リソースは参照先を確認してから変更します。
4. **DNSと証明書を確認する。** 実ホスト名のAレコードを転送ルールのIPv4アドレスに向け、AAAAレコードがある場合も接続先を確認します。上の証明書確認コマンドで名前を新しい証明書名に替え、ドメインの状態と `ACTIVE` を確認します。[Google管理証明書の確認手順](https://cloud.google.com/load-balancing/docs/ssl-certificates/google-managed-certs)

公開を保留する場合も、未使用の予約外部IPには料金が発生します。[料金表](https://cloud.google.com/vpc/network-pricing) を確認し、DNSや他の設定で使っておらず、同じIPを維持する必要もない場合に限り解放を検討してください。

#### ローカルで Vite が `ECONNREFUSED 127.0.0.1:8080` を出す

`/api/projects`、`/api/perspectives`、`/api/health` が同時に失敗したときは、Viteの転送先を確認します。前回は8080番でAPIが待ち受けていませんでした。ローカル確認には独自ドメインもロードバランサーも不要です。

リポジトリ直下からPowerShellを2つ開きます。1つ目でAPIを起動し、`backend server listening` が出るまで待ちます。

```powershell
Set-Location backend
$env:PORT = "8080"
go run ./cmd/server
```

2つ目で疎通を確認し、成功したら画面を起動します。

```powershell
Invoke-RestMethod http://127.0.0.1:8080/api/health -ErrorAction Stop
Set-Location frontend
# 初回または依存関係を入れ直す場合のみ npm ci を実行
npm run dev
```

`status` が `ok` ならAPIは応答しています。`ai: false` はAI機能が無効な状態です。両方の端末を開いたまま [ローカル画面](http://localhost:5173) を開きます。疎通に失敗した場合は1つ目の端末の起動エラーを確認してください。終了時は各端末で Ctrl+C を押します。

### Step 7 受け入れ確認

- 未ログイン時は認証画面、対象外アカウントは拒否、許可ユーザーは画面とAPIの両方にアクセスできること。Cloud Run URLへの直接アクセスも確認する。
- 二人の許可ユーザーで、他人の案件が一覧に出ず、個別取得・更新もできないこと。再デプロイ後も自分の案件が残ること。
- IAPの署名済みsubをハッシュ化し、staff/{hash}/projects/{id} に案件ごとに全履歴をまとめて保存する。ローカルJSONは自動移行しない。[Firestoreの文書上限](https://cloud.google.com/firestore/quotas) は1 MiB。大規模な案件では版ごとの分割が必要。
- ローカル開発ではAUTH_MODE未設定で127.0.0.1限定の認証なし。開発用Viteプロキシも外部に公開しない。Cloud Runでは認証設定不足やoffを起動時に拒否する。
