#!/bin/sh

cd /volume1/web/_deploy || exit 1

git pull origin main

rsync -rltD --delete --no-group --no-owner \
  --exclude='.git' \
  --exclude='.github' \
  --exclude='@eaDir' \
  --exclude='.vs' \
  --exclude='Thumbs.db' \
  --exclude='_deploy' \
  --exclude='deploy.sh' \
  --exclude='deploy-webhook.php' \
  /volume1/web/_deploy/ /volume1/web/