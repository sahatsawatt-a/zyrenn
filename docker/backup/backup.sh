#!/bin/sh
# Backups of everything ZyrenN keeps: the database AND the Drive's files.
#
# A database dump alone is not a backup of this app. Drive files, pictures in
# notes and boards live on disk (storage/app/private), and the rows only point
# at them -- when drive/1 was wiped, every dump still held rows for files that
# no longer existed anywhere.
#
# Each run writes one folder, both halves together:
#
#     auto-20260930-140000/db.dump      pg_dump custom format (pg_restore)
#     auto-20260930-140000/files/       storage/app/private, as plain files
#
# A file unchanged since the previous run (same size and modified time) is a
# hard link to that run's copy, so it takes no more disk however many runs hold
# it, and every run still reads as a whole copy. Nothing is compressed: most of
# the bytes are video, which gzip spent a core on and barely shrank. Links mean
# one stored copy: if it is damaged, every run sharing it is too. Older runs may
# hold files.tar.gz instead; they restore the old way and rotate like the rest.
#
# and only then removes old ones: folders named auto-* older than
# BACKUP_KEEP_DAYS, never the newest BACKUP_KEEP_MIN whatever their age, and
# nothing else in the folder -- hand-made dumps next to them are left alone.
#
#   backup.sh         run for ever, one backup every BACKUP_INTERVAL_HOURS
#   backup.sh once    one backup now, then exit
set -eu

OUT=${BACKUP_OUT:-/backups}
SRC=${BACKUP_SRC:-/storage/private}
INTERVAL_HOURS=${BACKUP_INTERVAL_HOURS:-6}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
KEEP_MIN=${BACKUP_KEEP_MIN:-3}
# Space to leave free after a run; a run that would go below it does not start
RESERVE_MB=${BACKUP_RESERVE_MB:-2048}

log() {
    echo "[backup $(date '+%Y-%m-%d %H:%M:%S')] $*"
}

# Is regular file $1 unchanged in the earlier run's folder $2?
unchanged() {
    [ -n "$2" ] && [ -f "$SRC/$1" ] && [ ! -L "$SRC/$1" ] && [ -f "$2/$1" ] && [ ! -L "$2/$1" ] \
        && [ "$(stat -c '%s %Y' "$SRC/$1")" = "$(stat -c '%s %Y' "$2/$1")" ]
}

# Refuse to start without room, rather than fill the disk and retry every ten
# minutes. Counts only what this run has to copy.
check_space() {
    need=$(while IFS= read -r f; do
        unchanged "$f" "$1" || stat -c '%s' "$SRC/$f" 2>/dev/null || true
    done <"$list" | awk '{ s += $1 } END { printf "%d", s / 1048576 + 1 }')
    free=$(df -Pm "$OUT" | awk 'NR == 2 { print $4 }')
    if [ "$((need + RESERVE_MB))" -gt "$free" ]; then
        log "not enough space: this run needs ${need} MB plus ${RESERVE_MB} MB spare, ${free} MB free"
        return 1
    fi
}

# Copies $SRC into $work/files, linking what $1 already holds
copy_files() {
    dest="$work/files"
    copied=0
    linked=0
    (cd "$SRC" && find . -type d) >"$work/.dirs" || return 1
    while IFS= read -r d; do
        mkdir -p "$dest/$d" || return 1
    done <"$work/.dirs"
    while IFS= read -r f; do
        # Removed from the Drive since the list was made
        [ -e "$SRC/$f" ] || [ -L "$SRC/$f" ] || continue
        if unchanged "$f" "$1"; then
            ln "$1/$f" "$dest/$f" || return 1
            linked=$((linked + 1))
        else
            cp -a "$SRC/$f" "$dest/$f" || return 1
            copied=$((copied + 1))
        fi
    done <"$list"
    # A backup that does not hold what it says is not one
    [ "$(find "$dest" ! -type d | wc -l)" -eq "$((copied + linked))" ] || return 1
    rm -f "$work/.dirs" "$list"
}

# Every step says `|| return 1` because `set -e` does not reach inside a
# function called as `run || ...` -- without it a failed pg_dump would carry on
# and be named a finished backup.
backup() {
    stamp=$(date +%Y%m%d-%H%M%S)
    work="$OUT/.auto-$stamp.partial"
    list="$work/.list"
    rm -rf "$work"
    mkdir -p "$work" || return 1

    # The newest run in this format; old files.tar.gz runs have nothing to link
    previous=$(ls -1d "$OUT"/auto-*/files 2>/dev/null | sort -r | head -n 1 || true)

    (cd "$SRC" && find . ! -type d) >"$list" || return 1
    check_space "$previous" || return 1

    pg_dump -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -Fc -f "$work/db.dump" || return 1
    copy_files "$previous" || return 1

    # A backup that cannot be read back is not one: check it before it counts,
    # and before anything older is removed on its account
    pg_restore --list "$work/db.dump" >/dev/null || return 1

    # Named auto-* only once complete, so a run killed halfway never passes
    # for a backup (and its leftovers are cleared at the next start)
    mv "$work" "$OUT/auto-$stamp" || return 1
    log "wrote auto-$stamp: db $(du -h "$OUT/auto-$stamp/db.dump" | cut -f1), files: $copied copied, $linked unchanged"
}

rotate() {
    # Newest first; the first KEEP_MIN are kept whatever their age
    ls -1d "$OUT"/auto-* 2>/dev/null | sort -r | tail -n +"$((KEEP_MIN + 1))" | while read -r dir; do
        if [ -n "$(find "$dir" -maxdepth 0 -mmin +"$((KEEP_DAYS * 1440))")" ]; then
            rm -rf "$dir"
            log "removed $(basename "$dir") (older than $KEEP_DAYS days)"
        fi
    done
}

run() {
    backup || return 1
    rotate
}

# Leftovers of a run that was stopped halfway
rm -rf "$OUT"/.auto-*.partial

if [ "${1:-}" = "once" ]; then
    if ! run; then
        rm -rf "$OUT"/.auto-*.partial
        log "FAILED -- nothing older was removed"
        exit 1
    fi
    exit 0
fi

interval=$((INTERVAL_HOURS * 3600))
log "every ${INTERVAL_HOURS}h into $OUT, keeping ${KEEP_DAYS} days (at least ${KEEP_MIN})"

while true; do
    # A restart does not mean a backup is due: wait out what is left of the
    # interval since the newest one, so `docker compose up` all day long does
    # not fill the disk
    newest=$(ls -1d "$OUT"/auto-* 2>/dev/null | sort -r | head -n 1 || true)
    if [ -n "$newest" ]; then
        age=$(($(date +%s) - $(stat -c %Y "$newest")))
        if [ "$age" -lt "$interval" ]; then
            sleep $((interval - age))
        fi
    fi

    # A failed run is logged and retried in ten minutes, not fatal to the loop
    if ! run; then
        rm -rf "$OUT"/.auto-*.partial
        log "FAILED -- nothing older was removed; trying again in 10 minutes"
        sleep 600
    fi
done
