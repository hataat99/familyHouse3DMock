# FamilyHouse3DMock Cloud Run 1サービス + 直接IAP

画面とAPIを、ルートの [Dockerfile](Dockerfile) で1つのイメージにまとめ、Cloud Runの `familyhouse-app` 1サービスで配信します。独自ドメイン・ロードバランサーは不要です。既に作成済みのリソースは再作成せず、変数の設定は実行してください。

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
$SECRET_NAME      = "anthropic-api-key"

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
$BE = "familyhouse-backend-sa@$PROJECT_ID.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$BE" --role=roles/datastore.user --quiet

# 案件の保存先。(default) が一覧にない場合だけ作成する（場所は後から変更できない）
gcloud firestore databases list --project=$PROJECT_ID --format="table(name,type,locationId)"
gcloud firestore databases create --location=$REGION --type=firestore-native --project=$PROJECT_ID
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

AIを使わない場合は上記の Secret 関連コマンドと Step 5 の `--set-secrets` を省略する。

### Step 5 統合イメージをビルドしてデプロイ

PowerShellでリポジトリ直下から実行します。各コマンドが失敗したら中断してください。Docker DesktopのLinuxコンテナを使用します。初回は新規サービス名を使います。メールドメインはログイン用です。gmail.com を指定する場合も、Step 6 で個人単位の許可が必要です。

```powershell
$Service = "familyhouse-app"
$Domain = "gmail.com"
$Number = gcloud projects describe $PROJECT_ID --format="value(projectNumber)"
if (!$Number) { throw "Project number missing" }
$Aud = "/projects/$Number/locations/$REGION/services/$Service"
$Image = "$IMAGE_BASE/${Service}:$(Get-Date -Format yyyyMMddHHmmss)"
gcloud auth configure-docker "$REGION-docker.pkg.dev"
docker build --platform linux/amd64 -t $Image .
if ($LASTEXITCODE) { throw "Build failed" }
docker push $Image
if ($LASTEXITCODE) { throw "Push failed" }
gcloud run deploy $Service `
  --project=$PROJECT_ID --region=$REGION --image=$Image `
  --service-account=$BE --ingress=all --no-allow-unauthenticated --iap `
  --set-env-vars="AUTH_MODE=iap,IAP_AUDIENCE=$Aud,ALLOWED_EMAIL_DOMAINS=$Domain,FIRESTORE_PROJECT=$PROJECT_ID" `
  --set-secrets="ANTHROPIC_API_KEY=${SECRET_NAME}:latest"
```

AI未使用なら最後の行と直前行の末尾のバッククォートを省きます。ルートのDockerfileが画面とサンプルの絶対パスを設定します。画面とAPIは同じリビジョンで更新・ロールバックします。

### Step 6 直接IAPと利用者の許可

組織なしのプロジェクトで初回のOAuth設定が必要な場合、Google CloudコンソールのCloud Runで対象サービスを選び、セキュリティ設定からIAPを有効化してOAuthの設定を完了します。必要ならStep 5のデプロイを再実行します。未認証公開には切り替えません。

```powershell
gcloud beta services identity create --service=iap.googleapis.com --project=$PROJECT_ID
gcloud run services add-iam-policy-binding $Service --region=$REGION --project=$PROJECT_ID --member="serviceAccount:service-${Number}@gcp-sa-iap.iam.gserviceaccount.com" --role=roles/run.invoker
$Email = Read-Host "許可するGoogleアカウントのメールアドレス"
gcloud iap web add-iam-policy-binding --resource-type=cloud-run --service=$Service --region=$REGION --project=$PROJECT_ID --member="user:$Email" --role=roles/iap.httpsResourceAccessor
gcloud run services describe $Service --region=$REGION --project=$PROJECT_ID --format="value(status.url)"
```

出力された標準URLをブラウザで開きます。追加ユーザーにはメール入力とIAP権限付与のみ繰り返します。プロジェクトから継承された権限も確認してください。[直接IAPの設定](https://cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run) と [JWTの宛先](https://cloud.google.com/iap/docs/signed-headers-howto) を参照してください。

### トラブルシューティング（よくあるエラー）

| エラー・症状 | 原因と対処 |
| --- | --- |
| `gcloud help ...` の画面から戻れない | ヘルプのページャー表示。**`q`** キー（または `Ctrl + C`）で閉じられる。エラーではない |
| `404 Secret [projects/.../secrets/anthropic-api-key] not found` | Secret が未作成。Step 4 の `gcloud secrets create` と `gcloud secrets versions add` を先に実行する（AI未使用なら `--set-secrets` を省略） |
| 画面は出るが「内部エラー」になる | 案件の保存先（Firestore）を読めていない可能性が高い。ログの `request failed` の `error` を確認する。`NotFound` ならデータベース未作成、`PermissionDenied` なら `roles/datastore.user` の不足かAPIの無効化。いずれもStep 4で対処し、再デプロイは不要 |
| ログイン後に403 | IAPの利用権限、メールドメイン、Cloud Runサービス名を含むAudience、IAPサービスエージェントの呼び出し権限を確認します。 |
| `Service account service-...@gcp-sa-iap.iam.gserviceaccount.com does not exist` | IAPサービスエージェントが未作成。Step 6 の `gcloud beta services identity create --service=iap.googleapis.com` を実行し、30秒〜1分ほど待ってから再実行する |

#### Cloud Run で `PORT=8080` の待ち受けに失敗する

このメッセージだけでは原因を特定できません。今回の失敗も実際の起動ログは未確認です。Step 1 の変数を設定し、失敗したリビジョンの時刻とログを照合します。

```powershell
gcloud run services describe $Service --region=$REGION --project=$PROJECT_ID --format="yaml(status.latestCreatedRevisionName,status.latestReadyRevisionName,status.conditions)"
gcloud run services logs read $Service --region=$REGION --project=$PROJECT_ID --limit=50
```

| ログ・症状 | 確認と対処 |
| --- | --- |
| `failed to initialize store` と `sample-project.json` の読み込み失敗 | 現行の [main.go](backend/cmd/server/main.go) はIAP環境でも起動時にサンプルを読み込みます。[Dockerfile](Dockerfile) の配置先を絶対パスで指定します。統合イメージに反映済みです。 |
| `security configuration` | 続くエラーを確認します。必須設定の不足なら Step 5 の `AUTH_MODE=iap`、`IAP_AUDIENCE`、`ALLOWED_EMAIL_DOMAINS`、`FIRESTORE_PROJECT` を再確認します。Firestore関連ならプロジェクト、認証情報、実行用アカウントを確認します。 |
| Secret の取得失敗、アプリの起動ログがない | Step 4 でシークレットの有効なバージョンとバックエンド実行用アカウントの参照権限を確認します。 |
| Docker の `docker_engine` に接続できない | Docker Desktop を起動し、`docker version` で Server 情報も表示されてからビルドを再実行します。 |

既存イメージにサンプルが含まれ、パスだけが原因の場合は、次の更新で他の環境変数を維持したまま新しいリビジョンを作れます。更新後に上記の `describe` で最新リビジョンが Ready になったことを確認します。

```powershell
gcloud run services update $Service --region=$REGION --project=$PROJECT_ID --update-env-vars="SAMPLE_FIXTURE_PATH=/shared/fixtures/sample-project.json"
```

参考資料は [Cloud Run のトラブルシューティング](https://cloud.google.com/run/docs/troubleshooting) です。

#### 使わなくなったGoogle Cloudリソースの削除（1回だけ）

以前の `backend` / `frontend` サービスとロードバランサー用の部品は使いません。`familyhouse-app` で案件の作成と再表示ができることを確認してから、1行ずつ実行します。存在しないものは `not found` になりますが、そのまま次へ進めます。

```powershell
gcloud compute forwarding-rules delete familyhouse-https --global --project=$PROJECT_ID
gcloud compute target-https-proxies delete familyhouse-proxy --global --project=$PROJECT_ID
gcloud compute url-maps delete familyhouse-map --global --project=$PROJECT_ID
gcloud compute backend-services delete familyhouse-api --global --project=$PROJECT_ID
gcloud compute backend-services delete familyhouse-web --global --project=$PROJECT_ID
gcloud compute network-endpoint-groups delete api-neg --region=$REGION --project=$PROJECT_ID
gcloud compute network-endpoint-groups delete web-neg --region=$REGION --project=$PROJECT_ID
gcloud compute ssl-certificates delete familyhouse-cert --global --project=$PROJECT_ID
gcloud compute addresses delete familyhouse-ip --global --project=$PROJECT_ID
gcloud run services delete backend --region=$REGION --project=$PROJECT_ID
gcloud run services delete frontend --region=$REGION --project=$PROJECT_ID
```

次のものは `familyhouse-app` が使うため、**削除しません**: Firestore、Secret、Artifact Registry、サービスアカウント `familyhouse-backend-sa`（名前は以前のままですが現役です）。

#### ローカルの Docker で「接続が拒否されました」と出る

認証なしのローカル実行では、安全のためコンテナ内の `127.0.0.1` だけで待ち受けます。[README](README.md) の「Dockerで起動する場合」のとおり、`-e LISTEN_ADDR=0.0.0.0` と `-p 127.0.0.1:8080:8080` を両方指定します。Cloud Runでは `LISTEN_ADDR` の設定は不要です。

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
