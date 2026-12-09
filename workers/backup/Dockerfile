# Nightly database backup for the self-host stack (BUILD_PROMPT §8.12):
# pg_dump → gzip → the private storage bucket under backups/, keeping 14 days.
FROM postgres:17-alpine
RUN apk add --no-cache minio-client tzdata
COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh && adduser -D -u 10002 backup
USER backup
CMD ["/usr/local/bin/backup.sh"]
