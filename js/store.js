import { parseQuestion, toRawQuestion, letterAt } from './questions.js';
import {
  getSupabaseClient,
  getSessionUser,
  isSupabaseConfigured,
  watchAuth,
  signInWithPassword,
  signUpWithPassword,
  signOut,
} from './supabase.js';

const LS_ANSWERS = 'trt_answers_v1';
const LS_CUSTOM = 'trt_custom_q_v1';
const LS_META = 'trt_meta_v1';

function readLS(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

function writeLS(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

const state = {
  ready: false,
  catalogo: { grupos: [], materias: [], editalReferencia: '' },
  repoQuestions: [],
  loadErrors: [],
  customRecords: readLS(LS_CUSTOM, []), // [{ id, data, ownerId, updatedAt, deleted, dirty }]
  answers: readLS(LS_ANSWERS, []), // [{ id, user_id, question_id, selected, correct, answered_at, materia, assunto, demo, synced }]
  meta: readLS(LS_META, { lastSyncAt: null, hideExamples: false }),
  user: null,
  syncing: false,
  lastSyncError: null,
};

const listeners = new Set();
let syncTimer = null;
let syncPromise = null;
let authHandlerRegistered = false;

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(type = 'change') {
  for (const fn of listeners) {
    try {
      fn(type, state);
    } catch (err) {
      console.error('Erro em listener do store:', err);
    }
  }
}

function saveAnswers() {
  try {
    writeLS(LS_ANSWERS, state.answers);
  } catch (err) {
    console.error('Falha ao salvar respostas no navegador:', err);
  }
}

function saveCustom() {
  writeLS(LS_CUSTOM, state.customRecords);
}

function saveMeta() {
  writeLS(LS_META, state.meta);
}

export function getState() {
  return state;
}

export function getVisibleAnswers() {
  const uid = state.user ? state.user.id : null;
  return state.answers.filter((ev) => (ev.user_id || null) === uid);
}

export function hasDemoData() {
  return getVisibleAnswers().some((ev) => ev.demo);
}

export function getGuestAnswerCount() {
  return state.answers.filter((ev) => !ev.user_id && !ev.demo).length;
}

export function getQuestions() {
  const byId = new Map();
  for (const q of state.repoQuestions) byId.set(q.id, q);

  const uid = state.user ? state.user.id : null;
  for (const rec of state.customRecords) {
    if (rec.deleted) {
      byId.delete(rec.id);
      continue;
    }
    const visible = rec.ownerId === null || (uid && rec.ownerId === uid);
    if (!visible) continue;
    try {
      const q = parseQuestion({ ...rec.data, id: rec.id, exemplo: false }, { source: 'custom' });
      byId.set(rec.id, q);
    } catch (err) {
      console.error('Questão personalizada inválida ignorada:', rec.id, err);
    }
  }
  return [...byId.values()];
}

export function getMateriasCatalogo() {
  return state.catalogo.materias || [];
}

export function setHideExamples(flag) {
  state.meta.hideExamples = Boolean(flag);
  saveMeta();
  emit('bank');
}

export function getHideExamples() {
  return Boolean(state.meta.hideExamples);
}

export async function loadData() {
  const base = (rel) => new URL(rel, import.meta.url).href;

  try {
    const catResp = await fetch(base('../data/catalogo.json'), { cache: 'no-cache' });
    if (catResp.ok) state.catalogo = await catResp.json();
    else state.loadErrors.push(`catálogo.json não encontrado (HTTP ${catResp.status}).`);
  } catch (err) {
    state.loadErrors.push(`Erro ao ler data/catalogo.json: ${err.message}`);
  }

  try {
    const manResp = await fetch(base('../data/questoes/manifest.json'), { cache: 'no-cache' });
    if (!manResp.ok) throw new Error(`HTTP ${manResp.status}`);
    const manifest = await manResp.json();
    const arquivos = Array.isArray(manifest) ? manifest : manifest.arquivos || [];

    const results = await Promise.all(
      arquivos.map(async (file) => {
        try {
          const safe = String(file).replace(/^data\/questoes\//, '').replace(/^\/+/, '');
          const r = await fetch(new URL(`../data/questoes/${safe}`, import.meta.url).href, { cache: 'no-cache' });
          if (!r.ok) throw new Error(`arquivo não encontrado (HTTP ${r.status})`);
          const json = await r.json();
          const arr = Array.isArray(json) ? json : json.questoes;
          if (!Array.isArray(arr)) throw new Error('JSON deve conter uma lista [ ] de questões.');
          const parsed = [];
          arr.forEach((raw, idx) => {
            try {
              parsed.push(parseQuestion(raw, { source: 'repo' }));
            } catch (e) {
              state.loadErrors.push(`${file} — questão #${idx + 1}: ${e.message}`);
            }
          });
          return parsed;
        } catch (err) {
          state.loadErrors.push(`${file}: ${err.message}`);
          return [];
        }
      })
    );

    const seen = new Set();
    const flat = [];
    for (const group of results) {
      for (const q of group) {
        if (seen.has(q.id)) {
          state.loadErrors.push(`ID duplicado "${q.id}" encontrado em mais de um arquivo (mantida a 1ª ocorrência).`);
          continue;
        }
        seen.add(q.id);
        flat.push(q);
      }
    }
    state.repoQuestions = flat;
  } catch (err) {
    state.loadErrors.push(`Falha ao carregar manifest.json das questões: ${err.message}. Você abriu via servidor HTTP (localhost) e não por file://?`);
  }

  state.ready = true;
}

export async function initStore() {
  loadDataFromLS();
  await loadData();

  if (isSupabaseConfigured()) {
    try {
      state.user = await getSessionUser();
    } catch (err) {
      console.warn('Erro ao obter sessão Supabase:', err);
    }
    setupAuthListener();
  }

  window.addEventListener('online', () => {
    if (state.user) scheduleSync(500);
  });

  emit('init');
  if (state.user) scheduleSync(300);
}

function loadDataFromLS() {
  // Garante tipos corretos caso localStorage tenha dados antigos/corrompidos
  if (!Array.isArray(state.answers)) state.answers = [];
  if (!Array.isArray(state.customRecords)) state.customRecords = [];
}

function setupAuthListener() {
  watchAuth(async (newUser) => {
    const prevUid = state.user?.id || null;
    const newUid = newUser?.id || null;
    state.user = newUser;
    emit('auth');
    if (newUid && newUid !== prevUid) {
      scheduleSync(300);
    }
  }).catch((err) => console.warn('Erro ao registrar listener de autenticação:', err));

  if (authHandlerRegistered) return;
  authHandlerRegistered = true;
}

export async function login(email, password) {
  const u = await signInWithPassword(email, password);
  state.user = u;
  state.lastSyncError = null;
  emit('auth');
  scheduleSync(200);
  return u;
}

export async function registerAccount(email, password) {
  return signUpWithPassword(email, password);
}

export async function logout() {
  await signOut();
  state.user = null;
  state.lastSyncError = null;
  emit('auth');
}

export async function reconnectSupabase() {
  setupAuthListener();
  if (isSupabaseConfigured()) {
    try {
      state.user = await getSessionUser();
    } catch {
      state.user = null;
    }
  } else {
    state.user = null;
  }
  emit('auth');
  if (state.user) scheduleSync(300);
}

// =====================================================================
// Registro de respostas
// =====================================================================

export function recordAnswer(question, selectedLetter, answeredAt = new Date()) {
  const ev = {
    id: crypto.randomUUID(),
    user_id: state.user ? state.user.id : null,
    question_id: question.id,
    selected: selectedLetter,
    correct: selectedLetter === question.gabarito,
    answered_at: (answeredAt instanceof Date ? answeredAt : new Date(answeredAt)).toISOString(),
    materia: question.materia,
    assunto: question.assunto,
    demo: false,
    synced: false,
  };
  state.answers.push(ev);
  saveAnswers();
  emit('answers');
  scheduleSync(1200);
  return ev;
}

function scheduleSync(delay = 1200) {
  if (!state.user || !isSupabaseConfigured()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncNow().catch((err) => {
      state.lastSyncError = err.message;
      emit('sync');
    });
  }, delay);
}

// =====================================================================
// Questões personalizadas (banco próprio do usuário)
// =====================================================================

function cleanRawQuestion(parsed) {
  const raw = toRawQuestion(parsed);
  if (parsed.concurso) raw.concurso = parsed.concurso;
  return raw;
}

export function saveCustomQuestion(rawInput, existingId = null) {
  const id =
    existingId ||
    (rawInput.id && String(rawInput.id).trim()) ||
    `cq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const parsed = parseQuestion({ ...rawInput, id }, { source: 'custom' });
  const nowIso = new Date().toISOString();
  const existing = state.customRecords.find((r) => r.id === id);

  const rec = {
    id,
    data: cleanRawQuestion(parsed),
    ownerId: state.user ? state.user.id : existing?.ownerId || null,
    updatedAt: nowIso,
    deleted: false,
    dirty: true,
  };

  if (existing) {
    Object.assign(existing, rec);
  } else {
    state.customRecords.push(rec);
  }
  saveCustom();
  emit('bank');
  scheduleSync(800);
  return parsed;
}

export function deleteCustomQuestion(id) {
  const rec = state.customRecords.find((r) => r.id === id);
  if (!rec) return false;
  rec.deleted = true;
  rec.dirty = true;
  rec.updatedAt = new Date().toISOString();
  saveCustom();
  emit('bank');
  scheduleSync(800);
  return true;
}

export function isCustomId(id) {
  return state.customRecords.some((r) => r.id === id && !r.deleted);
}

export function getEditableCustomRaw(id) {
  const rec = state.customRecords.find((r) => r.id === id && !r.deleted);
  if (!rec) return null;
  return JSON.parse(JSON.stringify(rec.data));
}

export function importCustomQuestions(rawArray, { materiaPadrao } = {}) {
  const list = Array.isArray(rawArray) ? rawArray : [];
  let imported = 0;
  const errors = [];

  list.forEach((raw, idx) => {
    try {
      const input = { ...raw };
      if (materiaPadrao && !input.materia) input.materia = materiaPadrao;
      const tentativeId =
        (input.id && String(input.id).trim()) || `cq-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
      const parsed = parseQuestion({ ...input, id: tentativeId }, { source: 'custom' });
      const nowIso = new Date().toISOString();
      const existing = state.customRecords.find((r) => r.id === parsed.id);
      const rec = {
        id: parsed.id,
        data: cleanRawQuestion(parsed),
        ownerId: state.user ? state.user.id : existing?.ownerId || null,
        updatedAt: nowIso,
        deleted: false,
        dirty: true,
      };
      if (existing) Object.assign(existing, rec);
      else state.customRecords.push(rec);
      imported++;
    } catch (err) {
      errors.push(`Item #${idx + 1}: ${err.message}`);
    }
  });

  if (imported) {
    saveCustom();
    emit('bank');
    scheduleSync(1000);
  }
  return { imported, errors };
}

// =====================================================================
// Sincronização com Supabase
// =====================================================================

export function syncNow() {
  if (!state.user || !isSupabaseConfigured()) return Promise.resolve({ skipped: true });
  if (syncPromise) return syncPromise;
  syncPromise = doSync()
    .then((res) => {
      state.lastSyncError = null;
      return res;
    })
    .catch((err) => {
      state.lastSyncError = err.message;
      throw err;
    })
    .finally(() => {
      state.syncing = false;
      syncPromise = null;
      emit('sync');
    });
  state.syncing = true;
  emit('sync');
  return syncPromise;
}

async function doSync() {
  const sb = await getSupabaseClient();
  if (!sb || !state.user) return { skipped: true };
  const uid = state.user.id;

  // 1) Sobe respostas pendentes (ignora dados de demonstração)
  const pending = state.answers.filter((ev) => ev.user_id === uid && !ev.demo && !ev.synced);
  for (let i = 0; i < pending.length; i += 500) {
    const slice = pending.slice(i, i + 500).map((ev) => ({
      id: ev.id,
      user_id: uid,
      question_id: ev.question_id,
      selected: ev.selected,
      correct: Boolean(ev.correct),
      answered_at: ev.answered_at,
      materia: ev.materia || '',
      assunto: ev.assunto || '',
    }));
    const { error } = await sb.from('answers').upsert(slice, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw friendlySbError('enviar respostas', error);
  }

  // 2) Baixa todas as respostas do usuário (paginado de 1000 em 1000)
  const cloudRows = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from('answers')
      .select('id,question_id,selected,correct,answered_at,materia,assunto')
      .eq('user_id', uid)
      .order('answered_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw friendlySbError('baixar respostas', error);
    const batch = data || [];
    cloudRows.push(...batch);
    if (batch.length < PAGE) break;
  }

  const byId = new Map(state.answers.map((ev) => [ev.id, ev]));
  for (const row of cloudRows) {
    if (!byId.has(row.id)) {
      byId.set(row.id, { ...row, user_id: uid, demo: false, synced: true });
    } else {
      const loc = byId.get(row.id);
      if (!loc.demo) loc.synced = true;
    }
  }
  state.answers = [...byId.values()];
  saveAnswers();

  // 3) Sincroniza questões personalizadas (upsert por chave composta user_id + id)
  const pushDirtyCustom = async () => {
    const dirty = state.customRecords.filter((r) => r.ownerId === uid && r.dirty);
    for (let i = 0; i < dirty.length; i += 200) {
      const slice = dirty.slice(i, i + 200).map((r) => ({
        id: r.id,
        user_id: uid,
        data: r.data,
        updated_at: r.updatedAt,
        deleted: Boolean(r.deleted),
      }));
      const { error } = await sb.from('custom_questions').upsert(slice, { onConflict: 'user_id,id' });
      if (error) throw friendlySbError('enviar questões personalizadas', error);
      for (const r of dirty.slice(i, i + 200)) r.dirty = false;
    }
  };

  await pushDirtyCustom();

  const { data: cqRows, error: cqErr } = await sb.from('custom_questions').select('*').eq('user_id', uid);
  if (cqErr) throw friendlySbError('baixar questões personalizadas', cqErr);

  const customMap = new Map(state.customRecords.map((r) => [r.id, r]));
  for (const row of cqRows || []) {
    const local = customMap.get(row.id);
    if (!local || (!local.dirty && new Date(row.updated_at) >= new Date(local.updatedAt))) {
      const merged = {
        id: row.id,
        data: row.data,
        ownerId: row.user_id,
        updatedAt: row.updated_at,
        deleted: Boolean(row.deleted),
        dirty: false,
      };
      customMap.set(row.id, merged);
    }
  }
  state.customRecords = [...customMap.values()];
  await pushDirtyCustom();
  saveCustom();

  state.meta.lastSyncAt = new Date().toISOString();
  saveMeta();
  emit('bank');
  return { ok: true };
}

function friendlySbError(acao, error) {
  const msg = error.message || String(error);
  if (/relation .* does not exist|Could not find the table/i.test(msg)) {
    return new Error(`Erro ao ${acao}: tabela não existe no Supabase. Rode o conteúdo de supabase/schema.sql no SQL Editor do seu projeto.`);
  }
  if (/row-level security/i.test(msg)) {
    return new Error(`Erro ao ${acao} (bloqueado por segurança/RLS): confira se o SQL de policies em supabase/schema.sql foi executado por completo.`);
  }
  return new Error(`Erro ao ${acao}: ${msg}`);
}

export async function moveGuestAnswersToAccount() {
  if (!state.user) throw new Error('Entre na sua conta antes de importar respostas locais.');
  const uid = state.user.id;
  let count = 0;
  for (const ev of state.answers) {
    if (!ev.user_id && !ev.demo) {
      ev.user_id = uid;
      ev.synced = false;
      count++;
    }
  }
  saveAnswers();
  emit('answers');
  await syncNow();
  return count;
}

export async function clearMyHistory() {
  const uid = state.user ? state.user.id : null;
  state.answers = state.answers.filter((ev) => (ev.user_id || null) !== uid);
  saveAnswers();
  emit('answers');
  if (state.user && isSupabaseConfigured()) {
    const sb = await getSupabaseClient();
    const { error } = await sb.from('answers').delete().eq('user_id', uid);
    if (error) throw friendlySbError('apagar histórico na nuvem', error);
  }
}

export function exportBackup() {
  const cleanEv = getVisibleAnswers()
    .filter((ev) => !ev.demo)
    .map((ev) => ({
      id: ev.id,
      question_id: ev.question_id,
      selected: ev.selected,
      correct: ev.correct,
      answered_at: ev.answered_at,
      materia: ev.materia,
      assunto: ev.assunto,
    }));

  const uid = state.user ? state.user.id : null;
  const customs = state.customRecords
    .filter((r) => !r.deleted && (r.ownerId === null || r.ownerId === uid))
    .map((r) => r.data);

  return {
    app: 'trt-questoes',
    versao: 1,
    exportadoEm: new Date().toISOString(),
    respostas: cleanEv,
    questoesPersonalizadas: customs,
  };
}

export function importBackup(json) {
  if (!json || typeof json !== 'object') throw new Error('Arquivo de backup inválido.');
  const uid = state.user ? state.user.id : null;
  const existingIds = new Set(state.answers.map((e) => e.id));
  let respostas = 0;

  for (const ev of json.respostas || (Array.isArray(json) ? json : [])) {
    if (!ev || !ev.question_id || ev.selected === undefined || typeof ev.correct !== 'boolean' || !ev.answered_at) continue;
    const id = existingIds.has(ev.id) ? crypto.randomUUID() : ev.id || crypto.randomUUID();
    existingIds.add(id);
    state.answers.push({
      id,
      user_id: uid,
      question_id: String(ev.question_id),
      selected: String(ev.selected),
      correct: Boolean(ev.correct),
      answered_at: new Date(ev.answered_at).toISOString(),
      materia: String(ev.materia || ''),
      assunto: String(ev.assunto || ''),
      demo: false,
      synced: false,
    });
    respostas++;
  }
  saveAnswers();
  emit('answers');

  let questoes = { imported: 0, errors: [] };
  if (Array.isArray(json.questoesPersonalizadas)) {
    questoes = importCustomQuestions(json.questoesPersonalizadas);
  }
  scheduleSync(800);
  return { respostas, questoes };
}

// =====================================================================
// Dados de demonstração (apenas locais, nunca enviados ao Supabase)
// =====================================================================

export function generateDemoData(days = 28) {
  const pool = state.repoQuestions;
  if (!pool.length) throw new Error('Banco de questões vazio para gerar demonstração.');

  const uid = state.user ? state.user.id : null;
  const targetAccByMateria = new Map();
  for (const q of pool) {
    if (!targetAccByMateria.has(q.materia)) {
      let h = 0;
      for (const ch of q.materia) h = (h * 31 + ch.charCodeAt(0)) % 997;
      targetAccByMateria.set(q.materia, 0.5 + (h % 40) / 100); // 50% a 89%
    }
  }

  const now = new Date();
  const demoEvents = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    // Alguns dias de descanso (~20%) e dia atual com movimento garantido
    if (offset !== 0 && Math.random() < 0.2) continue;
    const baseD = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const volume = offset === 0 ? 18 : 8 + Math.floor(Math.random() * 22);
    for (let k = 0; k < volume; k++) {
      const q = pool[Math.floor(Math.random() * pool.length)];
      const hit = Math.random() < targetAccByMateria.get(q.materia);
      let selected = q.gabarito;
      if (!hit) {
        const wrongPool =
          q.tipo === 'CE'
            ? ['C', 'E'].filter((x) => x !== q.gabarito)
            : q.alternativas.map((_, i) => letterAt(i)).filter((x) => x !== q.gabarito);
        selected = wrongPool[Math.floor(Math.random() * wrongPool.length)] || q.gabarito;
      }
      const stamp = new Date(baseD.getFullYear(), baseD.getMonth(), baseD.getDate(), 8 + Math.floor(Math.random() * 13), Math.floor(Math.random() * 60), 0, 0);
      demoEvents.push({
        id: crypto.randomUUID(),
        user_id: uid,
        question_id: q.id,
        selected,
        correct: hit,
        answered_at: stamp.toISOString(),
        materia: q.materia,
        assunto: q.assunto,
        demo: true,
        synced: true, // nunca sobe para a nuvem
      });
    }
  }

  state.answers.push(...demoEvents);
  saveAnswers();
  emit('answers');
  return demoEvents.length;
}

export function removeDemoData() {
  state.answers = state.answers.filter((ev) => !ev.demo);
  saveAnswers();
  emit('answers');
}
