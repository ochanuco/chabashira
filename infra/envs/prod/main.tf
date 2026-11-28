provider "google" {
  project = var.project_id
  region  = var.region
}

data "google_project" "this" {}

locals {
  # SA は ochanuco/chabatake が管理する（gcp/app_chanoma.tf）
  chanoma_publisher_member = "serviceAccount:chanoma-pubsub@${var.project_id}.iam.gserviceaccount.com"
  pubsub_agent_member      = "serviceAccount:service-${data.google_project.this.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

# Home Assistant（chanoma）の状態の変化。HA の google_pubsub 連携が送る
resource "google_pubsub_topic" "chanoma_events" {
  name = "chanoma-events"
}

resource "google_pubsub_topic_iam_member" "chanoma_publisher" {
  topic  = google_pubsub_topic.chanoma_events.name
  role   = "roles/pubsub.publisher"
  member = local.chanoma_publisher_member
}

resource "google_bigquery_dataset" "chanoma_raw" {
  dataset_id  = "chanoma_raw"
  description = "Home Assistant の状態の変化。Pub/Sub の BigQuery サブスクリプションが書く。append-only"
  location    = var.region
}

# メッセージの形は HA の連携が決め、文書に無い。表の形を合わせず、本体を data に丸ごと入れる
resource "google_bigquery_table" "chanoma_events" {
  dataset_id          = google_bigquery_dataset.chanoma_raw.dataset_id
  table_id            = "events"
  schema              = file("${path.module}/schemas/chanoma_events.json")
  deletion_protection = true

  time_partitioning {
    type  = "DAY"
    field = "publish_time"
  }
}

# Pub/Sub のサービスエージェントが表に書く。書けるのはこの表だけ
resource "google_bigquery_table_iam_member" "pubsub_chanoma_events" {
  for_each = toset(["roles/bigquery.dataEditor", "roles/bigquery.metadataViewer"])

  dataset_id = google_bigquery_table.chanoma_events.dataset_id
  table_id   = google_bigquery_table.chanoma_events.table_id
  role       = each.value
  member     = local.pubsub_agent_member
}

resource "google_pubsub_subscription" "chanoma_events_bq" {
  name  = "chanoma-events-bq"
  topic = google_pubsub_topic.chanoma_events.id

  bigquery_config {
    table            = "${var.project_id}.${google_bigquery_table.chanoma_events.dataset_id}.${google_bigquery_table.chanoma_events.table_id}"
    use_table_schema = false
    write_metadata   = true
  }

  depends_on = [google_bigquery_table_iam_member.pubsub_chanoma_events]
}
