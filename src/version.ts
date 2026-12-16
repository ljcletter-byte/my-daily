export const APP_NAME = 'My Daily';
export const APP_VERSION = 'v0.9.8';
export const BUILD_CHANNEL = 'GitHub Pages';

export function getSeoulDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function shiftSeoulDateKey(baseDateKey: string, deltaDays: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  if (!y || !m || !d) return getSeoulDateKey();
  const utcNoon = Date.UTC(y, m - 1, d, 12, 0, 0) + deltaDays * 86_400_000;
  return getSeoulDateKey(new Date(utcNoon));
}

export function formatSeoulDisplayDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    weekday: 'short',
  }).format(dt);
  return `${y}. ${String(m).padStart(2, '0')}. ${String(d).padStart(2, '0')} (${weekday})`;
}

export function getSeoulTimestamp(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}
