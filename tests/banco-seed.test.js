import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQuestion } from '../js/questions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const qDir = path.join(root, 'data/questoes');

test('manifest.json referencia todos os JSON de questões e todas as 17 matérias do edital têm questões', () => {
  const catalogo = JSON.parse(fs.readFileSync(path.join(root, 'data/catalogo.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(qDir, 'manifest.json'), 'utf8'));
  const files = manifest.arquivos;
  assert.ok(Array.isArray(files) && files.length > 0);

  const diskFiles = fs.readdirSync(qDir).filter((f) => f.endsWith('.json') && f !== 'manifest.json');
  for (const f of diskFiles) assert.ok(files.includes(f), `${f} deve estar listado no manifest.json`);

  const ids = new Set();
  const materiasVistas = new Set();
  let countMC = 0;
  let countCE = 0;

  for (const f of files) {
    const arr = JSON.parse(fs.readFileSync(path.join(qDir, f), 'utf8'));
    for (const raw of arr) {
      const q = parseQuestion(raw, { source: 'repo' });
      assert.ok(!ids.has(q.id), `ID duplicado ${q.id}`);
      ids.add(q.id);
      assert.ok(q.comentario.length > 10, `Questão ${q.id} precisa de comentário útil`);
      materiasVistas.add(q.materia);
      if (q.tipo === 'MC') countMC++;
      else countCE++;
    }
  }

  assert.equal(materiasVistas.size, catalogo.materias.length);
  assert.ok(countMC > 0 && countCE > 0, 'Banco inicial deve conter MC e Certo/Errado');
});
