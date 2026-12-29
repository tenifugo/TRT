import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dayKey,
  mondayOfWeek,
  addDays,
  summarize,
  filterPeriod,
  dailySeries,
  weeklySeries,
  groupStats,
} from '../js/stats.js';

function isoLocal(y, m, d, h = 12, min = 0) {
  return new Date(y, m - 1, d, h, min, 0, 0).toISOString();
}

test('dayKey usa data LOCAL (não UTC), mesmo perto da meia-noite', () => {
  const lateNight = new Date(2026, 11, 29, 23, 55, 0, 0);
  const earlyMorning = new Date(2026, 11, 30, 0, 5, 0, 0);
  assert.equal(dayKey(lateNight), '2026-12-29');
  assert.equal(dayKey(earlyMorning), '2026-12-30');
  assert.equal(dayKey(lateNight.toISOString()), '2026-12-29');
});

test('summarize calcula total, acertos, erros e taxa arredondada em 1 casa', () => {
  const evs = [
    { correct: true },
    { correct: true },
    { correct: false },
  ];
  assert.deepEqual(summarize(evs), { total: 3, correct: 2, wrong: 1, accuracy: 66.7 });
  assert.deepEqual(summarize([]), { total: 0, correct: 0, wrong: 0, accuracy: 0 });
});

test('filterPeriod inclui hoje e dias anteriores dentro da janela de N dias', () => {
  const now = new Date(2026, 11, 29, 15, 0, 0, 0); // 29/12/2026
  const evs = [
    { id: 'hoje', correct: true, answered_at: isoLocal(2026, 12, 29, 8) },
    { id: '6dias', correct: true, answered_at: isoLocal(2026, 12, 23, 23, 59) },
    { id: '7dias', correct: false, answered_at: isoLocal(2026, 12, 22, 23, 59) },
    { id: 'antigo', correct: false, answered_at: isoLocal(2026, 10, 1, 12) },
  ];
  const last7 = filterPeriod(evs, 7, now);
  assert.deepEqual(last7.map((e) => e.id).sort(), ['6dias', 'hoje']);
  assert.equal(filterPeriod(evs, 0, now).length, 4); // 0 = tudo
});

test('dailySeries gera N dias consecutivos terminando hoje com dias vazios zerados', () => {
  const now = new Date(2026, 11, 29, 10, 0, 0, 0); // terça 29/12/2026
  const evs = [
    { correct: true, answered_at: isoLocal(2026, 12, 29, 23, 30) },
    { correct: false, answered_at: isoLocal(2026, 12, 29, 0, 15) },
    { correct: true, answered_at: isoLocal(2026, 12, 28, 12, 0) },
    { correct: true, answered_at: isoLocal(2026, 12, 15, 12, 0) }, // fora da janela de 14 dias
  ];
  const serie = dailySeries(evs, 14, now);
  assert.equal(serie.length, 14);
  assert.equal(serie[13].key, '2026-12-29');
  assert.equal(serie[13].total, 2);
  assert.equal(serie[13].correct, 1);
  assert.equal(serie[13].wrong, 1);
  assert.equal(serie[12].key, '2026-12-28');
  assert.equal(serie[12].accuracy, 100);
  assert.equal(serie[0].key, '2026-12-16');
  assert.equal(serie[5].total, 0);
});

test('mondayOfWeek e weeklySeries agrupam de segunda a domingo corretamente', () => {
  // 27/12/2026 é domingo; 28/12/2026 é segunda-feira
  assert.equal(dayKey(mondayOfWeek(new Date(2026, 11, 27, 18))), '2026-12-21');
  assert.equal(dayKey(mondayOfWeek(new Date(2026, 11, 28, 0, 1))), '2026-12-28');

  const now = new Date(2026, 11, 29, 9, 0); // segunda 29/12/2026
  const evs = [
    { correct: true, answered_at: isoLocal(2026, 12, 27, 23, 50) }, // domingo -> semana de 21/12
    { correct: true, answered_at: isoLocal(2026, 12, 28, 0, 10) }, // segunda -> semana de 28/12
    { correct: false, answered_at: isoLocal(2026, 12, 29, 8, 0) }, // hoje -> semana de 28/12
    { correct: true, answered_at: isoLocal(2026, 11, 30, 12, 0) }, // segunda 30/11 (5ª semana atrás)
  ];
  const sem = weeklySeries(evs, 8, now);
  assert.equal(sem.length, 8);
  assert.equal(sem[sem.length - 1].isCurrent, true);
  assert.equal(sem[sem.length - 1].key, '2026-12-28');
  assert.equal(sem[sem.length - 1].total, 2);
  assert.equal(sem[sem.length - 1].correct, 1);
  assert.equal(sem[sem.length - 1].accuracy, 50);
  assert.equal(sem[sem.length - 2].key, '2026-12-21');
  assert.equal(sem[sem.length - 2].total, 1);
  assert.equal(sem[sem.length - 2].label, '21/12 a 27/12');
  assert.equal(sem[sem.length - 5].key, '2026-11-30');
  assert.equal(sem[sem.length - 5].total, 1);
});

test('addDays lida com virada de mês e ano', () => {
  const d = addDays(new Date(2026, 11, 31, 14, 0), 1);
  assert.equal(dayKey(d), '2027-01-01');
});

test('groupStats agrupa por chave arbitrária', () => {
  const g = groupStats(
    [
      { materia: 'Java', correct: true },
      { materia: 'Java', correct: false },
      { materia: 'SQL', correct: true },
    ],
    (e) => e.materia
  );
  assert.deepEqual(g.get('Java'), { total: 2, correct: 1, wrong: 1, accuracy: 50 });
  assert.equal(g.get('SQL').accuracy, 100);
});
