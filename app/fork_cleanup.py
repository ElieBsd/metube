"""Fork-only disk cleanup, run as a sidecar container next to MeTube.

MeTube's own CLEAR_COMPLETED_AFTER keeps its timers in memory, so every
container restart (Watchtower updates) forgets them. This loop instead asks the
running MeTube for its history, every INTERVAL_HOURS:

1. Completed or failed entries older than MAX_AGE_DAYS are deleted through
   MeTube's API. With DELETE_FILE_ON_TRASHCAN=true, MeTube removes their files
   too, so the list and the disk stay consistent.
2. Files under DOWNLOAD_DIR older than MAX_AGE_DAYS that no remaining entry
   points to (partial downloads, entries cleared by hand before files were
   deleted) are removed. MeTube's state directory is never touched.

Standard library only. Settings come from the environment, see deploy/docker-compose.yml.
"""

import json
import logging
import os
import sys
import time
import urllib.request

METUBE_URL = os.environ.get('METUBE_URL', 'http://metube:8081').rstrip('/')
DOWNLOAD_DIR = os.environ.get('DOWNLOAD_DIR', '/downloads')
STATE_DIR = os.environ.get('STATE_DIR', os.path.join(DOWNLOAD_DIR, '.metube'))
MAX_AGE_DAYS = float(os.environ.get('MAX_AGE_DAYS', '7'))
INTERVAL_HOURS = float(os.environ.get('INTERVAL_HOURS', '6'))
DRY_RUN = os.environ.get('DRY_RUN', '').lower() in ('1', 'true', 'yes')
RETRY_SECONDS = 60

log = logging.getLogger('fork_cleanup')


def api(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        f'{METUBE_URL}/{path}', data=data,
        headers={'Content-Type': 'application/json'} if data else {},
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode() or 'null')


def expire_entries(history, cutoff_ns):
    old = [
        item['url'] for item in history.get('done', [])
        if item.get('url') and (item.get('timestamp') or 0) < cutoff_ns
    ]
    if not old:
        return 0
    log.info('Deleting %d entries older than %g days', len(old), MAX_AGE_DAYS)
    if not DRY_RUN:
        # Batches keep each request small on a long backlog.
        for i in range(0, len(old), 50):
            api('delete', {'where': 'done', 'ids': old[i:i + 50], 'delete_files': True})
    return len(old)


def sweep_orphans(history, cutoff_s):
    keep = set()
    for section in ('done', 'queue', 'pending'):
        for item in history.get(section, []):
            name = item.get('filename')
            if name:
                keep.add(os.path.normpath(os.path.join(DOWNLOAD_DIR, item.get('folder') or '', name)))
            for chapter in item.get('chapter_files') or []:
                if chapter.get('filename'):
                    keep.add(os.path.normpath(os.path.join(DOWNLOAD_DIR, item.get('folder') or '', chapter['filename'])))

    state = os.path.normpath(STATE_DIR)
    removed = 0
    for root, dirs, files in os.walk(DOWNLOAD_DIR):
        dirs[:] = [d for d in dirs if os.path.normpath(os.path.join(root, d)) != state]
        for name in files:
            path = os.path.normpath(os.path.join(root, name))
            if path in keep:
                continue
            try:
                if os.path.getmtime(path) >= cutoff_s:
                    continue
                log.info('Removing orphan file %s', os.path.relpath(path, DOWNLOAD_DIR))
                if not DRY_RUN:
                    os.remove(path)
                removed += 1
            except FileNotFoundError:
                pass
    return removed


def run_once():
    now = time.time()
    cutoff_s = now - MAX_AGE_DAYS * 86400
    history = api('history')
    expired = expire_entries(history, int(cutoff_s * 1e9))
    if expired:
        history = api('history')
    orphans = sweep_orphans(history, cutoff_s)
    log.info('Cleanup done: %d entries expired, %d orphan files removed%s',
             expired, orphans, ' (dry run)' if DRY_RUN else '')


def main():
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(name)s: %(message)s', stream=sys.stdout)
    log.info('Keeping downloads for %g days, checking every %g hours', MAX_AGE_DAYS, INTERVAL_HOURS)
    while True:
        delay = INTERVAL_HOURS * 3600
        try:
            run_once()
        # MeTube restarting or unreachable (URLError/HTTPError are OSErrors),
        # or an unexpected reply. Both containers restart together on every
        # update, so retry soon rather than a whole interval later.
        except (OSError, ValueError) as exc:
            log.warning('Cleanup skipped, retrying in %d s: %s', RETRY_SECONDS, exc)
            delay = min(delay, RETRY_SECONDS)
        if '--once' in sys.argv:
            return
        time.sleep(delay)


if __name__ == '__main__':
    main()
