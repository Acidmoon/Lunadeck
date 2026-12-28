#!/usr/bin/env python3
"""Aggregate Nginx combined logs without retaining request details."""

import datetime as dt
import functools
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time

LINE = re.compile(rb'\[(\d\d/\w{3}/\d{4}:\d\d):\d\d:\d\d ([+-]\d{4})\] "[^"]*" \d{3} (\d+|-) ')
UTC = dt.timezone.utc


@functools.lru_cache(4096)
def date_for(hour, zone):
    date = dt.datetime.strptime((hour + b' ' + zone).decode('ascii'), '%d/%b/%Y:%H %z')
    return date.astimezone(UTC).date()


class Site:
    def __init__(self, name, files):
        self.name = name
        self.files = [Path(f) for f in files]
        self.parts = {}

    def snapshot(self, today):
        start = today - dt.timedelta(days=29)
        active = {}
        for path in self.files:
            try:
                stream = path.open('rb')
            except FileNotFoundError:
                continue
            with stream:
                stat = os.fstat(stream.fileno())
                key = stat.st_dev, stat.st_ino
                offset, totals = self.parts.get(key, (0, {}))
                if offset > stat.st_size:
                    offset, totals = 0, {}
                stream.seek(offset)
                for line in stream:
                    if not line.endswith(b'\n'):
                        break
                    offset += len(line)
                    match = LINE.search(line)
                    if not match:
                        continue
                    try:
                        day = date_for(*match.groups()[:2])
                    except ValueError:
                        continue
                    if start <= day <= today:
                        row = totals.setdefault(day, [0, 0])
                        row[0] += 1
                        if match[3] != b'-':
                            row[1] += int(match[3])
                active[key] = offset, {d:v for d,v in totals.items() if d >= start}
        self.parts = active
        dates = [d for _, totals in active.values() for d in totals]
        days = []
        if dates:
            for i in range((today - min(dates)).days + 1):
                day = min(dates) + dt.timedelta(days=i)
                counts = [rows.get(day, (0, 0)) for _, rows in active.values()]
                days.append(dict(day=day.isoformat(), requests=sum(c[0] for c in counts), bytes=sum(c[1] for c in counts)))
        return dict(name=self.name, days=days)


def main():
    os.umask(0o027)
    sites = [Site(name, files) for name, files in json.loads(Path(sys.argv[1]).read_text()).items()]
    dest = Path(sys.argv[2])
    while True:
        today = dt.datetime.now(UTC).date()
        payload = dict(sites=[s.snapshot(today) for s in sites], at=int(time.time()*1000))
        with tempfile.NamedTemporaryFile(dir=dest.parent, mode='w', delete=False) as temp:
            json.dump(payload, temp)
            os.fchmod(temp.fileno(), 0o640)
        os.replace(temp.name, dest)
        if '--once' in sys.argv:
            return
        time.sleep(300)


if __name__ == '__main__':
    main()
