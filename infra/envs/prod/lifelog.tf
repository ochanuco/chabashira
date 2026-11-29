# 自分を主語にした stg と mart。stg は raw の上の view、mart の表は Worker が stg から作り直す（CREATE OR REPLACE）ので tofu では持たない
resource "google_bigquery_dataset" "lifelog_stg" {
  dataset_id  = "lifelog_stg"
  description = "自分の記録を、出どころごとに型をそろえ重複を除いたもの"
  location    = var.region
}

resource "google_bigquery_dataset" "lifelog_mart" {
  dataset_id  = "lifelog_mart"
  description = "自分の記録の、使う側が読む表"
  location    = var.region
}

resource "google_bigquery_table" "lifelog_stg_wellness" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "wellness"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_wellness.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.intervals_wellness]
}

# view を読むと元の raw も読む。raw の wellness は ingest_intervals の dataEditor で読める
resource "google_bigquery_table_iam_member" "ingest_lifelog_stg_wellness" {
  dataset_id = google_bigquery_table.lifelog_stg_wellness.dataset_id
  table_id   = google_bigquery_table.lifelog_stg_wellness.table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}

# mart の表を作り直すので dataset に書ける
resource "google_bigquery_dataset_iam_member" "ingest_lifelog_mart" {
  dataset_id = google_bigquery_dataset.lifelog_mart.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = local.ingest_member
}

resource "google_bigquery_table" "lifelog_stg_sleep" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "sleep"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_sleep.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.chanoma_events]
}

# chanoma_raw.events には住所を含むセンサーも入るので、ingest の SA には raw を読ませない。
# この view を chanoma_raw の authorized view にし、SA には view だけを読ませる
resource "google_bigquery_dataset_access" "chanoma_raw_lifelog_stg_sleep" {
  dataset_id = google_bigquery_dataset.chanoma_raw.dataset_id

  view {
    project_id = google_bigquery_table.lifelog_stg_sleep.project
    dataset_id = google_bigquery_table.lifelog_stg_sleep.dataset_id
    table_id   = google_bigquery_table.lifelog_stg_sleep.table_id
  }
}

resource "google_bigquery_table_iam_member" "ingest_lifelog_stg_sleep" {
  dataset_id = google_bigquery_table.lifelog_stg_sleep.dataset_id
  table_id   = google_bigquery_table.lifelog_stg_sleep.table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}

resource "google_bigquery_table" "lifelog_stg_activities" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "activities"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_activities.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.intervals_activities]
}

# view を読むと元の raw も読む。raw の activities は ingest_intervals の dataEditor で読める
resource "google_bigquery_table_iam_member" "ingest_lifelog_stg_activities" {
  dataset_id = google_bigquery_table.lifelog_stg_activities.dataset_id
  table_id   = google_bigquery_table.lifelog_stg_activities.table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}

resource "google_bigquery_table" "lifelog_stg_steps" {
  dataset_id          = google_bigquery_dataset.lifelog_stg.dataset_id
  table_id            = "steps"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/lifelog_stg_steps.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.chanoma_events]
}

# sleep と同じく、ingest の SA には chanoma_raw を読ませず、この view を authorized view にする
resource "google_bigquery_dataset_access" "chanoma_raw_lifelog_stg_steps" {
  dataset_id = google_bigquery_dataset.chanoma_raw.dataset_id

  view {
    project_id = google_bigquery_table.lifelog_stg_steps.project
    dataset_id = google_bigquery_table.lifelog_stg_steps.dataset_id
    table_id   = google_bigquery_table.lifelog_stg_steps.table_id
  }
}

resource "google_bigquery_table_iam_member" "ingest_lifelog_stg_steps" {
  dataset_id = google_bigquery_table.lifelog_stg_steps.dataset_id
  table_id   = google_bigquery_table.lifelog_stg_steps.table_id
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}
