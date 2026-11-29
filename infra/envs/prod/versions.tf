terraform {
  required_version = ">= 1.11"
  # アプリ層の state は chanuco のバケットに置く。CI は WIF だけで読み書きする（バケットと SA は chabatake の gcp/）
  backend "gcs" {
    bucket = "chanuco-chabashira-tfstate"
    prefix = "prod"
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }
}
