export function groupBuckets(buckets) {
    const groups = new Map();
    for (const bucket of buckets) {
        if (!groups.has(bucket.group))
            groups.set(bucket.group, []);
        groups.get(bucket.group).push(bucket);
    }
    return [...groups].map(([name, entries]) => ({name, buckets: entries}));
}

export function windowLabel(bucket) {
    if (bucket.window === '5h')
        return '5h';
    if (bucket.window === 'weekly')
        return 'Weekly';
    return bucket.window && bucket.window !== 'unknown' ? bucket.window : bucket.name;
}

const GROUP_LABELS = {
    '3p': 'Claude/GPT',
    gemini: 'Gemini',
};

export function displayGroupLabel(group) {
    const stripped = String(group ?? '').replace(/^CLI quota ·\s*/, '').trim() || String(group ?? '');
    return GROUP_LABELS[stripped.toLowerCase()] ?? stripped;
}

export function selectPanelBucket(buckets, selectedId = '', window = '5h') {
    if (!buckets.length)
        return null;
    if (selectedId) {
        const selected = buckets.find(bucket => bucket.id === selectedId);
        if (selected)
            return selected;
    }
    const candidates = window === 'all'
        ? buckets
        : buckets.filter(bucket => bucket.window === window);
    const pool = candidates.length ? candidates : buckets;
    return pool.reduce((lowest, bucket) =>
        bucket.remaining < lowest.remaining ? bucket : lowest, pool[0]);
}

export function panelLabel(buckets, selectedId = '', window = '5h', mode = 'left') {
    const bucket = selectPanelBucket(buckets, selectedId, window);
    if (!bucket)
        return '--';
    return percentLabel(bucket.remaining, mode);
}

export function percentLabel(remaining, mode = 'left') {
    const clamped = Math.max(0, Math.min(1, Number(remaining) || 0));
    const value = mode === 'used' ? 1 - clamped : clamped;
    const rounded = Math.round(value * 100);
    return `${rounded}% ${mode === 'used' ? 'used' : 'left'}`;
}

export function resetLabel(resetAt, now = Date.now()) {
    if (!resetAt || !Number.isFinite(Date.parse(resetAt)))
        return 'Reset time unavailable';
    const difference = Date.parse(resetAt) - now;
    if (difference <= 0)
        return 'Reset due — refresh to confirm';
    const minutes = Math.ceil(difference / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    const remainder = minutes % 60;
    const duration = days ? `${days}d ${hours}h` : hours ? `${hours}h ${remainder}m` : `${remainder}m`;
    return `Resets in ${duration}`;
}

export function bucketLabel(bucket) {
    const group = displayGroupLabel(bucket.group);
    const window = windowLabel(bucket);
    return group && group !== window ? `${group} · ${window}` : window;
}

export function resetDetails(resetAt, now = Date.now()) {
    const relative = resetLabel(resetAt, now);
    if (!resetAt || !Number.isFinite(Date.parse(resetAt)))
        return relative;
    const formatted = new Date(resetAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
    return `${relative} · ${formatted}`;
}

export function sourceLabel(snapshot) {
    return snapshot.source === 'cli' ? 'CLI (latest session)' :
        snapshot.source === 'import' ? 'Imported response (manual capture)' : `PID ${snapshot.sourcePid}`;
}

export function updatedLabel(fetchedAt) {
    return new Date(fetchedAt).toLocaleString([], {dateStyle: 'short', timeStyle: 'short'});
}
