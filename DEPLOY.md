# FamilyHouse3DMock Cloud Run + IAP

### Step 0: 使用する `gcloud` コマンドの確認

実行環境でオプション差分がないか、最初にヘルプを確認します。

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
$PROJECT_ID       = "<YOUR_GCP_PROJECT_ID>"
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

専用のGoogle Cloudプロジェクトを使用する。既定のFirestoreデータベースをNativeモードで作成し、ブラウザからの直接アクセスは許可しない。Claudeを使用する場合はSecret Managerで $SECRET_NAME にキーを登録する。

```powershell
gcloud config set project $PROJECT_ID
gcloud services enable firestore.googleapis.com iap.googleapis.com compute.googleapis.com
gcloud iam service-accounts create familyhouse-backend-sa
gcloud iam service-accounts create familyhouse-frontend-sa
$BE = "familyhouse-backend-sa@$PROJECT_ID.iam.gserviceaccount.com"
$FE = "familyhouse-frontend-sa@$PROJECT_ID.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding $PROJECT_ID --member="serviceAccount:$BE" --role=roles/datastore.user
gcloud secrets add-iam-policy-binding $SECRET_NAME --member="serviceAccount:$BE" --role=roles/secretmanager.secretAccessor
```

フロント用にはデータベースやシークレットの権限を付与しない。AIを使わない場合はSecret関連のコマンドと下記の --set-secrets を省略する。

### Step 5 ビルドと非公開デプロイ

リポジトリ直下で実行する。初回はAPI用のグローバルバックエンドサービスを先に作り、IDを取得する。ドメインとサービス名は実環境に合わせる。

```powershell
$Domain = "example.com"
$ApiService = "familyhouse-api"
$Number = gcloud projects describe $PROJECT_ID --format="value(projectNumber)"
$Id = gcloud compute backend-services describe $ApiService --global --format="value(id)"
if (!$Number -or !$Id) { throw "IAP audience missing" }
$Aud = "/projects/$Number/global/backendServices/$Id"
gcloud auth configure-docker "$REGION-docker.pkg.dev"
docker build -f backend/Dockerfile -t "$IMAGE_BASE/backend" .
docker build -t "$IMAGE_BASE/frontend" frontend
docker push "$IMAGE_BASE/backend"
docker push "$IMAGE_BASE/frontend"
gcloud run deploy backend --image="$IMAGE_BASE/backend" --region=$REGION --service-account=$BE --no-allow-unauthenticated --ingress=internal-and-cloud-load-balancing --set-env-vars="AUTH_MODE=iap,IAP_AUDIENCE=$Aud,ALLOWED_EMAIL_DOMAINS=$Domain,FIRESTORE_PROJECT=$PROJECT_ID" --set-secrets="ANTHROPIC_API_KEY=${SECRET_NAME}:latest"
gcloud run deploy frontend --image="$IMAGE_BASE/frontend" --region=$REGION --service-account=$FE --no-allow-unauthenticated --ingress=internal-and-cloud-load-balancing
```

### Step 6 HTTPSロードバランサーとIAP

1. グローバル外部Application Load Balancerに証明書と社内用ホスト名を設定する。Cloud Runごとに同一リージョンのサーバーレスNEGを作り、別々のバックエンドサービスに接続する。
2. /api/* は上記のAPI用サービス、その他はフロント用サービスに送る。パスは書き換えない。NginxはAPIを中継しない。
3. 両バックエンドサービスでIAPを有効化し、利用対象の社内グループだけに roles/iap.httpsResourceAccessor を付与する。Cloud Run側にIAPを重複設定しない。
4. IAPサービスエージェント作成後、両方のCloud Runで呼び出し権限を付与する。既存の公開権限や不要な呼び出し権限も確認する。

```powershell
foreach ($Service in @("backend","frontend")) {
  gcloud run services add-iam-policy-binding $Service --region=$REGION --member="serviceAccount:service-${Number}@gcp-sa-iap.iam.gserviceaccount.com" --role=roles/run.invoker
}
```

[Google IAPとCloud Run](https://cloud.google.com/iap/docs/enabling-cloud-run) と [署名付きヘッダーの検証](https://cloud.google.com/iap/docs/signed-headers-howto) を参照。

### Step 7 受け入れ確認

- 未ログイン時は認証画面、対象外アカウントは拒否、許可ユーザーは画面とAPIの両方にアクセスできること。Cloud Run URLへの直接アクセスも確認する。
- 二人の許可ユーザーで、他人の案件が一覧に出ず、個別取得・更新もできないこと。再デプロイ後も自分の案件が残ること。
- IAPの署名済みsubをハッシュ化し、staff/{hash}/projects/{id} に案件ごとに全履歴をまとめて保存する。ローカルJSONは自動移行しない。[Firestoreの文書上限](https://cloud.google.com/firestore/quotas) は1 MiB。大規模な案件では版ごとの分割が必要。
- ローカル開発ではAUTH_MODE未設定で127.0.0.1限定の認証なし。開発用Viteプロキシも外部に公開しない。Cloud Runでは認証設定不足やoffを起動時に拒否する。
