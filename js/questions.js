// Funções puras de validação, normalização e filtro do banco de questões.
// Sem acesso ao DOM — rodam tanto no navegador quanto no Node (testes).

const LETRAS = 'ABCDEFGH';

export function letterAt(i) {
  return LETRAS[i] || String(i + 1);
}

export function slugify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function hashId(text) {
  // FNV-1a 32 bits — estável entre sessões para gerar id quando o usuário não informa "id".
  let h = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return 'q-' + (h >>> 0).toString(16).padStart(8, '0');
}

export function stripAccents(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizeTipo(raw) {
  const t = String(raw ?? '').trim().toUpperCase();
  if (t === 'CE' || t === 'C/E' || t === 'CERTO/ERRADO' || t === 'CERTO OU ERRADO') return 'CE';
  if (t === 'MC' || t === 'MÚLTIPLA ESCOLHA' || t === 'MULTIPLA ESCOLHA' || t === '') return 'MC';
  return null;
}

function normalizeGabaritoCE(g) {
  if (g === true) return 'C';
  if (g === false) return 'E';
  const s = String(g ?? '').trim().toUpperCase();
  if (s === 'C' || s === 'CERTO') return 'C';
  if (s === 'E' || s === 'ERRADO') return 'E';
  return null;
}

/**
 * Valida e normaliza uma questão vinda de JSON.
 * Lança Error com mensagem clara em português se algo estiver inválido.
 */
export function parseQuestion(raw, { source = 'repo' } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Cada item deve ser um objeto JSON de questão.');
  }

  const enunciado = String(raw.enunciado ?? '').trim();
  if (!enunciado) throw new Error('Campo "enunciado" obrigatório e não vazio.');

  const materia = String(raw.materia ?? '').trim();
  if (!materia) throw new Error(`Campo "materia" obrigatório (enunciado: "${enunciado.slice(0, 45)}...").`);

  const assunto = String(raw.assunto ?? '').trim() || 'Geral';
  const tipo = normalizeTipo(raw.tipo ?? (raw.alternativas ? 'MC' : ''));
  if (!tipo) throw new Error(`"tipo" inválido ("${raw.tipo}"). Use "MC" ou "CE" (${materia}).`);

  let alternativas = [];
  let gabarito;

  if (tipo === 'MC') {
    let alts = raw.alternativas;
    if (alts && !Array.isArray(alts) && typeof alts === 'object') {
      alts = Object.keys(alts)
        .sort()
        .map((k) => alts[k]);
    }
    if (!Array.isArray(alts) || alts.length < 2 || alts.length > 8) {
      throw new Error(`Questão MC precisa de "alternativas" (array com 2 a 8 textos) — ${materia}: "${enunciado.slice(0, 35)}...".`);
    }
    alternativas = alts.map((a) => String(a ?? '').trim());
    if (alternativas.some((a) => !a)) {
      throw new Error(`Há alternativa vazia em "${enunciado.slice(0, 35)}...".`);
    }
    const g = String(raw.gabarito ?? '').trim().toUpperCase();
    const idx = LETRAS.indexOf(g);
    if (idx < 0 || idx >= alternativas.length) {
      throw new Error(`"gabarito" inválido ("${raw.gabarito}") para ${alternativas.length} alternativas — "${enunciado.slice(0, 35)}...". Use A, B, C...`);
    }
    gabarito = g;
  } else {
    gabarito = normalizeGabaritoCE(raw.gabarito);
    if (!gabarito) {
      throw new Error(`Questão CE precisa de "gabarito": "C" ou "E" (recebido: "${raw.gabarito}").`);
    }
  }

  const idRaw = raw.id !== undefined && raw.id !== null ? String(raw.id).trim() : '';
  const id = idRaw || hashId(`${materia}|${assunto}|${enunciado}`);
  const anoRaw = raw.ano;
  const ano = anoRaw === undefined || anoRaw === null || anoRaw === '' ? '' : String(anoRaw).trim();

  return {
    id,
    materia,
    assunto,
    banca: String(raw.banca ?? '').trim(),
    ano,
    concurso: String(raw.concurso ?? '').trim(),
    tipo,
    enunciado,
    alternativas,
    gabarito,
    comentario: String(raw.comentario ?? '').trim(),
    exemplo: Boolean(raw.exemplo),
    source, // 'repo' (arquivo do GitHub) ou 'custom' (cadastrada/importada no app)
  };
}

export function toRawQuestion(q) {
  const out = {
    id: q.id,
    materia: q.materia,
    assunto: q.assunto,
    banca: q.banca,
    ano: q.ano ? Number(q.ano) || q.ano : undefined,
    tipo: q.tipo,
    enunciado: q.enunciado,
    gabarito: q.gabarito,
    comentario: q.comentario || '',
  };
  if (q.concurso) out.concurso = q.concurso;
  if (q.tipo === 'MC') out.alternativas = [...q.alternativas];
  // Limpa chaves undefined para JSON bonito
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export function extractQuestionArray(json) {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object' && Array.isArray(json.questoes)) return json.questoes;
  if (json && typeof json === 'object' && json.enunciado) return [json];
  throw new Error('O JSON deve ser uma lista [ ... ] de questões ou um objeto { "questoes": [ ... ] }.');
}

export function buildStatusMap(events) {
  const map = new Map();
  for (const ev of events) {
    const prev = map.get(ev.question_id);
    if (!prev || String(ev.answered_at) >= String(prev.answered_at)) {
      map.set(ev.question_id, {
        selected: ev.selected,
        correct: Boolean(ev.correct),
        answered_at: ev.answered_at,
        attempts: (prev?.attempts || 0) + 1,
      });
    } else {
      prev.attempts++;
    }
  }
  return map;
}

/**
 * filters:
 *  - materias: string[] (vazio = todas)
 *  - assuntos: string[] (vazio = todos da matéria)
 *  - banca: string ('' = todas)
 *  - ano: string ('' = todos)
 *  - tipo: '' | 'MC' | 'CE'
 *  - situacao: 'all' | 'unanswered' | 'wrong' | 'correct'
 *  - busca: string
 *  - ocultarExemplo: boolean
 */
export function filterQuestions(list, filters = {}, statusMap = new Map()) {
  const materias = new Set(filters.materias || []);
  const assuntos = new Set(filters.assuntos || []);
  const banca = String(filters.banca || '').toLowerCase();
  const ano = String(filters.ano || '');
  const tipo = filters.tipo || '';
  const situacao = filters.situacao || 'all';
  const busca = stripAccents(String(filters.busca || '').trim());
  const buscaTokens = busca ? busca.split(/\s+/).filter(Boolean) : [];
  const escopo = filters.escopoObj || null;
  const hasEscopo = Boolean(escopo && Object.keys(escopo).length);

  return list.filter((q) => {
    if (filters.ocultarExemplo && q.exemplo) return false;
    if (hasEscopo) {
      const regra = escopo[q.materia];
      if (regra === undefined) return false;
      if (Array.isArray(regra) && !regra.includes(q.assunto)) return false;
    }
    if (materias.size && !materias.has(q.materia)) return false;
    if (assuntos.size && !assuntos.has(q.assunto)) return false;
    if (banca && q.banca.toLowerCase() !== banca) return false;
    if (ano && String(q.ano) !== ano) return false;
    if (tipo && q.tipo !== tipo) return false;

    if (situacao !== 'all') {
      const st = statusMap.get(q.id);
      if (situacao === 'unanswered' && st) return false;
      if (situacao === 'wrong' && (!st || st.correct)) return false;
      if (situacao === 'correct' && (!st || !st.correct)) return false;
    }

    if (buscaTokens.length) {
      const hay = stripAccents(`${q.enunciado} ${q.materia} ${q.assunto} ${q.comentario}`);
      if (!buscaTokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

export function shuffle(arr, rng = Math.random) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
