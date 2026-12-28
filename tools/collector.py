#!/usr/bin/env python3
"""Linux node reporter. Only four metrics and the per-node key leave this machine."""

import http.client
import json
import os
from pathlib import Path
import sys
import time
from urllib.parse import urlsplit


def sample_cpu():
    fields = Path('/proc/stat').read_text().splitlines()[0].split()[1:9]
    ticks = [int(n) for n in fields]
    return sum(ticks), ticks[3] + ticks[4]


def percent(busy, total):
    return round(max(0, min(100, 100 * busy / max(1, total))), 1)


def stats(mount, before, after):
    memory = {}
    for line in Path('/proc/meminfo').read_text().splitlines():
        key, value = line.split(':', 1)
        if key in ('MemTotal', 'MemAvailable'):
            memory[key] = int(value.split()[0])
    total = after[0] - before[0]
    disk = None
    try:
        info = os.statvfs(mount)
        disk = percent(info.f_blocks - info.f_bavail, info.f_blocks)
    except OSError:
        pass
    return dict(
        cpu=percent(total - after[1] + before[1], total) if total else None,
        memory=percent(memory['MemTotal'] - memory['MemAvailable'], memory['MemTotal']),
        disk=disk,
        uptime=int(float(Path('/proc/uptime').read_text().split()[0]))
    )


def main():
    config = json.loads(Path(sys.argv[1]).read_text())
    server = urlsplit(config['origin'])
    if server.scheme != 'https' or not server.hostname or server.username or server.path not in ('', '/') or server.query or server.fragment:
        raise ValueError('Expected an HTTPS origin')
    headers = {'X-Lunadeck': 'collector', 'Content-Type': 'application/json', 'X-Node-Key': config['key']}
    prev = sample_cpu()
    time.sleep(1)
    while True:
        current = sample_cpu()
        payload = stats(config.get('mount', '/'), prev, current)
        prev = current
        conn = http.client.HTTPSConnection(server.hostname, server.port, timeout=10)
        try:
            conn.request('POST', '/api/collect', json.dumps(payload), headers)
            status = conn.getresponse().status
            if status != 200:
                print('Report rejected', status, file=sys.stderr)
            if '--once' in sys.argv:
                return int(status != 200)
        except (OSError, http.client.HTTPException):
            print('Report unavailable', file=sys.stderr)
            if '--once' in sys.argv:
                return 1
        finally:
            conn.close()
        time.sleep(30)


if __name__ == '__main__':
    sys.exit(main())
