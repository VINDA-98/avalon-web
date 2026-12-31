#!/usr/bin/env bash
# Never revive rooms or old sessions during disaster recovery.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
dir=/var/backups/avalon
exec 9>"$dir/backup.lock"
flock -n 9 || exit 0
if [ "$(df -Pm "$dir" | awk 'NR==2{print $4}')" -lt 2048 ]; then
  echo "Avalon backup skipped: insufficient disk" >&2
  exit 1
fi
tmp=$(mktemp "$dir/.encrypted.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
docker --host unix:///var/run/docker.sock exec avalon-db-1 pg_dump -U postgres -d avalon -Fc \
  --no-owner --no-acl --exclude-table-data=public.rooms --exclude-table-data=public.members --exclude-table-data=public.sessions --exclude-table-data=public.admin_sessions --exclude-table-data=public.close_notices \
  | openssl cms -encrypt -binary -stream -aes-256-gcm -outform DER -out "$tmp" /etc/avalon/backup.crt
test -s "$tmp"
mv "$tmp" "$dir/avalon-$(date -u +%Y%m%dT%H%M%SZ).cms"
find "$dir" -maxdepth 1 -type f -name 'avalon-????????T??????Z.cms' -mmin +10080 -delete
