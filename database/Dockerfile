FROM postgres:16-alpine

COPY init/ /docker-entrypoint-initdb.d/
COPY scripts/backup.sh /usr/local/bin/retina-backup.sh
RUN chmod +x /usr/local/bin/retina-backup.sh

EXPOSE 5432
