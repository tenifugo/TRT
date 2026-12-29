// Cálculos puros de estatísticas de desempenho (datas locais do navegador, não UTC).

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function dayKey(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function dayLabelFromKey(key) {
  const [, m, d] = key.split('-');
  return `${d}/${m}`;
}

export function fullDateLabelFromKey(key) {
  const [y, m, d] = key.split('-');
  return `${d}/${m}/${y}`;
}

export function startOfLocalDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function addDays(d, n) {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  out.setDate(out.getDate() + n);
  return out;
}

export function mondayOfWeek(d) {
  const base = startOfLocalDay(d);
  const dow = (base.getDay() + 6) % 7; // segunda = 0 ... domingo = 6
  return addDays(base, -dow);
}

export function summarize(events) {
  let correct = 0;
  for (const ev of events) if (ev.correct) correct++;
  const total = events.length;
  const wrong = total - correct;
  const accuracy = total ? Math.round((correct / total) * 1000) / 10 : 0;
  return { total, correct, wrong, accuracy };
}

export function filterPeriod(events, days, now = new Date()) {
  if (!days) return [...events];
  const minDate = addDays(now, -(days - 1));
  return events.filter((ev) => new Date(ev.answered_at) >= minDate);
}

export function dailySeries(events, days = 14, now = new Date()) {
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(now, -i);
    const key = dayKey(d);
    buckets.set(key, { key, label: dayLabelFromKey(key), total: 0, correct: 0, wrong: 0, accuracy: 0 });
  }
  for (const ev of events) {
    const key = dayKey(ev.answered_at);
    const b = buckets.get(key);
    if (!b) continue;
    b.total++;
    if (ev.correct) b.correct++;
    else b.wrong++;
  }
  for (const b of buckets.values()) {
    b.accuracy = b.total ? Math.round((b.correct / b.total) * 1000) / 10 : 0;
  }
  return [...buckets.values()];
}

export function weeklySeries(events, weeks = 8, now = new Date()) {
  const thisMonday = mondayOfWeek(now);
  const buckets = new Map();
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisMonday, -7 * i);
    const end = addDays(start, 6);
    const key = dayKey(start);
    buckets.set(key, {
      key,
      label: `${dayLabelFromKey(key)} a ${dayLabelFromKey(dayKey(end))}`,
      isCurrent: i === 0,
      total: 0,
      correct: 0,
      wrong: 0,
      accuracy: 0,
    });
  }
  for (const ev of events) {
    const key = dayKey(mondayOfWeek(new Date(ev.answered_at)));
    const b = buckets.get(key);
    if (!b) continue;
    b.total++;
    if (ev.correct) b.correct++;
    else b.wrong++;
  }
  for (const b of buckets.values()) {
    b.accuracy = b.total ? Math.round((b.correct / b.total) * 1000) / 10 : 0;
  }
  return [...buckets.values()];
}

export function groupStats(events, keyFn) {
  const groups = new Map();
  for (const ev of events) {
    const k = keyFn(ev);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(ev);
  }
  const out = new Map();
  for (const [k, list] of groups) out.set(k, summarize(list));
  return out;
}
