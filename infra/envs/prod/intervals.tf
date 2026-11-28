# intervals.icu（Garmin の同期先）のアクティビティとウェルネス。Cloudflare Worker が毎日、直近の範囲を取り直して insertAll で書く。
# 同じ activity・日が取り直しのたびに増えるので、最後の fetched_at を残すのは stg でやる
locals {
  # SA は ochanuco/chabatake が管理する（gcp/app_chabashira.tf）
  ingest_member = "serviceAccount:chabashira-ingest@${var.project_id}.iam.gserviceaccount.com"
}

resource "google_bigquery_dataset" "intervals_raw" {
  dataset_id  = "intervals_raw"
  description = "intervals.icu の API が返したもの。append-only"
  location    = var.region
}

resource "google_bigquery_dataset" "intervals_ops" {
  dataset_id  = "intervals_ops"
  description = "intervals.icu の取得の実行の記録"
  location    = var.region
}

resource "google_bigquery_table" "intervals_activities" {
  dataset_id          = google_bigquery_dataset.intervals_raw.dataset_id
  table_id            = "activities"
  schema              = file("${path.module}/schemas/intervals_activities.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "fetched_at"
  }

  clustering = ["activity_id"]
}

resource "google_bigquery_table" "intervals_wellness" {
  dataset_id          = google_bigquery_dataset.intervals_raw.dataset_id
  table_id            = "wellness"
  schema              = file("${path.module}/schemas/intervals_wellness.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "fetched_at"
  }

  clustering = ["date"]
}

resource "google_bigquery_table" "intervals_runs" {
  dataset_id          = google_bigquery_dataset.intervals_ops.dataset_id
  table_id            = "runs"
  schema              = file("${path.module}/schemas/intervals_runs.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "started_at"
  }
}

# Worker は insertAll だけを行う。鍵が漏れても届くのはこの 3 つの表への書き込みまで
resource "google_bigquery_table_iam_member" "ingest_intervals" {
  # 表のリソースをまるごと渡すと、廃止予定の属性まで読んで警告が出るので、名前だけを渡す
  for_each = {
    activities = { dataset_id = google_bigquery_table.intervals_activities.dataset_id, table_id = google_bigquery_table.intervals_activities.table_id }
    wellness   = { dataset_id = google_bigquery_table.intervals_wellness.dataset_id, table_id = google_bigquery_table.intervals_wellness.table_id }
    runs       = { dataset_id = google_bigquery_table.intervals_runs.dataset_id, table_id = google_bigquery_table.intervals_runs.table_id }
  }

  dataset_id = each.value.dataset_id
  table_id   = each.value.table_id
  role       = "roles/bigquery.dataEditor"
  member     = local.ingest_member
}
