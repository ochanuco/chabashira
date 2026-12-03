# X のシャドウバンの判定。Cloudflare Worker が chatsumi の checkShadowban を読み、応答をまるごと insertAll で書く。
# ポストごとの判定が変わった時刻は stg の view と mart で出す
resource "google_bigquery_dataset" "x_shadowban_raw" {
  dataset_id  = "x_shadowban_raw"
  description = "chatsumi の checkShadowban が返したもの。append-only"
  location    = var.region
}

resource "google_bigquery_dataset" "x_shadowban_ops" {
  dataset_id  = "x_shadowban_ops"
  description = "シャドウバンの判定の取得の実行の記録"
  location    = var.region
}

resource "google_bigquery_table" "x_shadowban_observations" {
  dataset_id          = google_bigquery_dataset.x_shadowban_raw.dataset_id
  table_id            = "observations"
  schema              = file("${path.module}/schemas/x_shadowban_observations.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "observed_at"
  }

  clustering = ["screen_name"]
}

resource "google_bigquery_table" "x_shadowban_runs" {
  dataset_id          = google_bigquery_dataset.x_shadowban_ops.dataset_id
  table_id            = "runs"
  schema              = file("${path.module}/schemas/x_shadowban_runs.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "started_at"
  }
}

resource "google_bigquery_table_iam_member" "ingest_x_shadowban" {
  for_each = {
    observations = { dataset_id = google_bigquery_table.x_shadowban_observations.dataset_id, table_id = google_bigquery_table.x_shadowban_observations.table_id }
    runs         = { dataset_id = google_bigquery_table.x_shadowban_runs.dataset_id, table_id = google_bigquery_table.x_shadowban_runs.table_id }
  }

  dataset_id = each.value.dataset_id
  table_id   = each.value.table_id
  role       = "roles/bigquery.dataEditor"
  member     = local.ingest_member
}

resource "google_bigquery_table" "lifelog_stg_x_posts" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "x_posts"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_x_posts.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.x_shadowban_observations]
}

resource "google_bigquery_table" "lifelog_stg_x_accounts" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "x_accounts"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_x_accounts.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.x_shadowban_observations]
}

# view を読むと元の raw も読む。raw の observations は ingest_x_shadowban の dataEditor で読める
resource "google_bigquery_table_iam_member" "ingest_lifelog_stg_x" {
  for_each = {
    x_posts    = google_bigquery_table.lifelog_stg_x_posts.table_id
    x_accounts = google_bigquery_table.lifelog_stg_x_accounts.table_id
  }

  dataset_id = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id   = each.value
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}
