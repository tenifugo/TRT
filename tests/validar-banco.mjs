// Valida todos os arquivos de questões referenciados em data/questoes/manifest.json.
// Uso: npm run validate:banco
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseQuestion } from '../js/questions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const qDir = path.resolve(__dirname, '../data/questoes');
const manifestPath = path.join(qDir, 'manifest.json');
const catalogoPath = path.resolve(__dirname, '../data/catalogo.json');

let errors = [];
const ids = new Set();
let total = 0;

const catalogo = JSON.parse(fs.readFileSync(catalogoPath, 'utf8'));
const materiasConhecidas = new Set(catalogo.materias.map((m) => m.nome));

if (!fs.existsSync(manifestPath)) {
  console.error('ERRO: manifest.json não encontrado em data/questoes/.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const arquivos = Array.isArray(manifest) ? manifest : manifest.arquivos || [];

if (!arquivos.length) errors.push('manifest.json não lista nenhum arquivo em "arquivos".');

// Verifica também se há arquivos .json soltos na pasta que não estão no manifest
const jsonSoltos = fs.readdirSync(qDir).filter((f) => f.endsWith('.json') && f !== 'manifest.json');
for (const solto of jsonSoltos) {
  if (!arquivos.includes(solto)) {
    console.warn(`AVISO: arquivo ${solto} existe em data/questoes/ mas NÃO está em manifest.json (o site não vai carregá-lo).`);
  }
}

for (const file of arquivos) {
  const fp = path.join(qDir, file);
  if (!fs.existsSync(fp)) {
    errors.push(`${file}: arquivo referenciado no manifest não existe.`);
    continue;
  }
  let json;
  try {
    json = JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch (err) {
    errors.push(`${file}: JSON inválido — ${err.message}`);
    continue;
  }
  const arr = Array.isArray(json) ? json : json.questoes;
  if (!Array.isArray(arr)) {
    errors.push(`${file}: conteúdo deve ser um array [ ] de questões.`);
    continue;
  }

  arr.forEach((raw, idx) => {
    try {
      const q = parseQuestion(raw, { source: 'repo' });
      if (ids.has(q.id)) errors.push(`${file} #${idx + 1}: ID duplicado "${q.id}".`);
      ids.add(q.id);
      if (!materiasConhecidas.has(q.materia)) {
        console.warn(`AVISO: ${file} #${idx + 1} usa matéria "${q.materia}" fora do catalogo.json (funciona, mas confira o nome).`);
      }
      total++;
    } catch (err) {
      errors.push(`${file} #${idx + 1}: ${err.message}`);
    }
  });
  console.log(`✔ ${file}: ${arr.length} questões`);
}

if (errors.length) {
  console.error(`\n${errors.length} erro(s) encontrado(s):`);
  errors.forEach((e) => console.error('  ✘ ' + e));
  process.exit(1);
}

console.log(`\nBanco válido! ${total} questões únicas em ${arquivos.length} arquivos.`);
