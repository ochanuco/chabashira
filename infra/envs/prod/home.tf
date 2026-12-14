# 家を主語にした stg と mart。stg は raw の上の view、mart の表は intervals の Worker が stg から作り直す（CREATE OR REPLACE）ので tofu では持たない
resource "google_bigquery_dataset" "home_stg" {
  dataset_id  = "home_stg"
  description = "家の記録を、出どころごとに型をそろえ重複を除いたもの"
  location    = var.region
}

resource "google_bigquery_dataset" "home_mart" {
  dataset_id  = "home_mart"
  description = "家の記録の、使う側が読む表"
  location    = var.region
}

resource "google_bigquery_dataset_iam_member" "ingest_home_mart" {
  dataset_id = google_bigquery_dataset.home_mart.dataset_id
  role       = "roles/bigquery.dataEditor"
  member     = local.ingest_member
}

resource "google_bigquery_table" "home_stg_room_air" {
  dataset_id          = google_bigquery_dataset.home_stg.dataset_id
  table_id            = "room_air"
  description         = "部屋ごとの CO2 と温度（co2mini）。部屋と分ごとに 1 行"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/home_stg_room_air.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.chanoma_events]
}

# lifelog の sleep・steps と同じく、chanoma_raw を直接読ませず、この view を authorized view にする
resource "google_bigquery_dataset_access" "chanoma_raw_home_stg_room_air" {
  dataset_id = google_bigquery_dataset.chanoma_raw.dataset_id

  view {
    project_id = google_bigquery_table.home_stg_room_air.project
    dataset_id = google_bigquery_table.home_stg_room_air.dataset_id
    table_id   = google_bigquery_table.home_stg_room_air.table_id
  }
}

resource "google_bigquery_table" "home_stg_temperature_humidity" {
  dataset_id          = google_bigquery_dataset.home_stg.dataset_id
  table_id            = "temperature_humidity"
  description         = "置き場所ごとの温度と湿度（switchbot-meter）。置き場所と分ごとに 1 行"
  deletion_protection = false

  view {
    query          = templatefile("${path.module}/sql/home_stg_temperature_humidity.sql", { project_id = var.project_id })
    use_legacy_sql = false
  }

  depends_on = [google_bigquery_table.chanoma_events]
}

resource "google_bigquery_dataset_access" "chanoma_raw_home_stg_temperature_humidity" {
  dataset_id = google_bigquery_dataset.chanoma_raw.dataset_id

  view {
    project_id = google_bigquery_table.home_stg_temperature_humidity.project
    dataset_id = google_bigquery_table.home_stg_temperature_humidity.dataset_id
    table_id   = google_bigquery_table.home_stg_temperature_humidity.table_id
  }
}

resource "google_bigquery_table_iam_member" "ingest_home_stg" {
  for_each = {
    room_air             = google_bigquery_table.home_stg_room_air.table_id
    temperature_humidity = google_bigquery_table.home_stg_temperature_humidity.table_id
  }

  dataset_id = google_bigquery_dataset.home_stg.dataset_id
  table_id   = each.value
  role       = "roles/bigquery.dataViewer"
  member     = local.ingest_member
}
