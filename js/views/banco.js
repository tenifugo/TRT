import { getState, getQuestions, getEditableCustomRaw, saveCustomQuestion, deleteCustomQuestion, isCustomId, importCustomQuestions } from '../store.js';
import { slugify, toRawQuestion, parseQuestion, letterAt, extractQuestionArray } from '../questions.js';
import { CONFIG } from '../config.js';
import { esc, toast, downloadJson, gabaritoTexto, fmtPctAlways } from '../ui.js';
import { summarize } from '../stats.js';
import { getVisibleAnswers } from '../store.js';

let tab = 'explorar'; // 'explorar' | 'cadastrar' | 'importar'
let editingId = null; // id quando editando questão existente
let formDraft = null; // rascunho preservado ao trocar de aba
let filtroBusca = '';
let filtroMateria = '';
let filtroOrigem = 'all'; // 'all' | 'custom' | 'repo'
let filtroTipo = '';
let expandedQ = new Set();
let importPreviewText = '';
let exportMateria = '';

export function abrirCadastroParaMateria(materia) {
  tab = 'cadastrar';
  editingId = null;
  formDraft = { materia: materia || '' };
}

export function abrirExplorar() {
  tab = 'explorar';
}

function coletarFormValores(root) {
  const tipo = root.querySelector('input[name="q-tipo"]:checked')?.value || 'MC';
  const gabCE = root.querySelector('#q-gab-ce')?.value || 'C';
  const gabMC = root.querySelector('#q-gab-mc')?.value || 'A';
  const alts = [0, 1, 2, 3, 4].map((i) => root.querySelector(`#q-alt-${i}`)?.value || '');
  return {
    id: root.querySelector('#q-id')?.value.trim() || '',
    materia: root.querySelector('#q-materia')?.value.trim() || '',
    assunto: root.querySelector('#q-assunto')?.value.trim() || '',
    banca: root.querySelector('#q-banca')?.value.trim() || '',
    ano: root.querySelector('#q-ano')?.value.trim() || '',
    concurso: root.querySelector('#q-concurso')?.value.trim() || '',
    tipo,
    enunciado: root.querySelector('#q-enunciado')?.value || '',
    alternativas: alts,
    gabarito: tipo === 'CE' ? gabCE : gabMC,
    comentario: root.querySelector('#q-comentario')?.value || '',
  };
}

function montarObjetoParaSalvar(v) {
  const altsRaw = v.alternativas.map((s) => s.trim());
  const nonEmpty = altsRaw.filter(Boolean);
  if (v.tipo === 'MC') {
    const firstEmpty = altsRaw.findIndex((s) => !s);
    if (firstEmpty !== -1 && firstEmpty < altsRaw.findLastIndex((s) => Boolean(s))) {
      throw new Error('Não deixe alternativas vazias entre alternativas preenchidas. Remova as vagas do meio ou preencha-as.');
    }
  }
  const obj = {
    materia: v.materia.trim(),
    assunto: v.assunto.trim() || 'Geral',
    banca: v.banca.trim(),
    ano: v.ano.trim(),
    concurso: v.concurso.trim(),
    tipo: v.tipo,
    enunciado: v.enunciado.trim(),
    gabarito: v.gabarito,
    comentario: v.comentario,
  };
  if (v.id) obj.id = v.id;
  if (v.tipo === 'MC') {
    const idxG = 'ABCDEFGH'.indexOf(v.gabarito);
    if (idxG >= nonEmpty.length) {
      throw new Error(`Gabarito ${v.gabarito} escolhido, mas só há ${nonEmpty.length} alternativas preenchidas.`);
    }
    obj.alternativas = nonEmpty;
  }
  return obj;
}

export function render(root, ctx) {
  const st = getState();
  const allQ = getQuestions();
  const catMaterias = st.catalogo.materias || [];
  const materiasBanco = [...new Set([...catMaterias.map((m) => m.nome), ...allQ.map((q) => q.materia)])];
  const qtdCustom = allQ.filter((q) => q.source === 'custom').length;
  const qtdRepo = allQ.filter((q) => q.source !== 'custom').length;
  const qtdExemplo = allQ.filter((q) => q.exemplo).length;

  root.innerHTML = `
    <div class="grid-cards" style="margin-bottom:18px">
      <div class="stat-card"><div class="stat-label">Total disponível</div><div class="stat-value">${allQ.length}</div><div class="stat-sub">${qtdExemplo} marcada(s) como exemplo</div></div>
      <div class="stat-card green"><div class="stat-label">Minhas questões</div><div class="stat-value text-green">${qtdCustom}</div><div class="stat-sub">Cadastradas ou importadas por você</div></div>
      <div class="stat-card purple"><div class="stat-label">Arquivos do projeto</div><div class="stat-value">${qtdRepo}</div><div class="stat-sub">Carregadas de data/questoes/</div></div>
      <div class="stat-card"><div class="stat-label">Matérias cobertas</div><div class="stat-value">${new Set(allQ.map((q) => q.materia)).size}</div><div class="stat-sub">de ${catMaterias.length} matérias do edital</div></div>
    </div>

    ${st.loadErrors.length ? `<div class="alert alert-warn"><div><strong>Atenção — problemas ao carregar arquivos do banco:</strong><ul style="margin:6px 0 0;padding-left:18px">${st.loadErrors.slice(0, 12).map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div></div>` : ''}

    <div class="card" style="padding:14px 18px">
      <div class="seg-group">
        <button class="seg-btn ${tab === 'explorar' ? 'active' : ''}" data-tab="explorar">🔎 Explorar (${allQ.length})</button>
        <button class="seg-btn ${tab === 'cadastrar' ? 'active' : ''}" data-tab="cadastrar">${editingId ? '✏️ Editando questão' : '+ Cadastrar questão'}</button>
        <button class="seg-btn ${tab === 'importar' ? 'active' : ''}" data-tab="importar">⇅ Importar / Exportar JSON</button>
      </div>
    </div>

    <div id="banco-tab-body"></div>

    <datalist id="dl-materias">${materiasBanco.map((m) => `<option value="${esc(m)}"></option>`).join('')}</datalist>
  `;

  const body = root.querySelector('#banco-tab-body');
  root.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (tab === 'cadastrar' && !editingId) formDraft = coletarFormValores(root);
      tab = btn.dataset.tab;
      render(root, ctx);
    });
  });

  if (tab === 'explorar') renderExplorar(body, ctx, allQ, materiasBanco);
  else if (tab === 'cadastrar') renderCadastrar(body, ctx, catMaterias, materiasBanco);
  else renderImportar(body, ctx, allQ, materiasBanco, catMaterias);
}

// =====================================================================
// ABA EXPLORAR
// =====================================================================

function renderExplorar(container, ctx, allQ, materiasBanco) {
  const ansByQ = new Map();
  for (const ev of getVisibleAnswers()) {
    if (!ansByQ.has(ev.question_id)) ansByQ.set(ev.question_id, []);
    ansByQ.get(ev.question_id).push(ev);
  }

  const term = filtroBusca.trim().toLowerCase();
  const list = allQ.filter((q) => {
    if (filtroMateria && q.materia !== filtroMateria) return false;
    if (filtroTipo && q.tipo !== filtroTipo) return false;
    if (filtroOrigem === 'custom' && q.source !== 'custom') return false;
    if (filtroOrigem === 'repo' && q.source !== 'repo') return false;
    if (term && !`${q.enunciado} ${q.assunto} ${q.materia} ${q.comentario}`.toLowerCase().includes(term)) return false;
    return true;
  });

  const pageSize = 40;
  const shown = list.slice(0, pageSize);

  container.innerHTML = `
    <div class="card">
      <div class="tema-toolbar" style="margin-bottom:16px">
        <input type="search" id="exp-busca" placeholder="Buscar no enunciado, assunto ou comentário…" value="${esc(filtroBusca)}" style="max-width:320px" />
        <select id="exp-materia" style="width:auto;max-width:240px">
          <option value="">Todas as matérias</option>
          ${materiasBanco.map((m) => `<option value="${esc(m)}" ${filtroMateria === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
        </select>
        <select id="exp-origem" style="width:auto">
          <option value="all" ${filtroOrigem === 'all' ? 'selected' : ''}>Todas as origens</option>
          <option value="custom" ${filtroOrigem === 'custom' ? 'selected' : ''}>Minhas questões</option>
          <option value="repo" ${filtroOrigem === 'repo' ? 'selected' : ''}>Banco do projeto (arquivos)</option>
        </select>
        <select id="exp-tipo" style="width:auto">
          <option value="" ${filtroTipo === '' ? 'selected' : ''}>MC + Certo/Errado</option>
          <option value="MC" ${filtroTipo === 'MC' ? 'selected' : ''}>Múltipla escolha</option>
          <option value="CE" ${filtroTipo === 'CE' ? 'selected' : ''}>Certo ou Errado</option>
        </select>
        <span class="text-muted" style="font-size:.85rem;margin-left:auto">${list.length} encontrada(s)${list.length > shown.length ? ` · mostrando primeiras ${shown.length}` : ''}</span>
      </div>

      <div id="exp-list">
        ${shown.length ? shown.map((q) => renderQuestionCard(q, ansByQ.get(q.id) || [])).join('') : `<div class="empty-state"><div class="empty-icon">📭</div><h3>Nenhuma questão encontrada</h3><p>Ajuste os filtros ou cadastre/importe suas questões.</p></div>`}
      </div>
    </div>
  `;

  const rebindFilters = (focusId = '') => {
    renderExplorar(container, ctx, getQuestions(), materiasBanco);
    if (focusId) {
      const el = container.querySelector(`#${focusId}`);
      if (el) {
        el.focus();
        if (el.type === 'search' && typeof el.setSelectionRange === 'function') {
          try { el.setSelectionRange(el.value.length, el.value.length); } catch {}
        }
      }
    }
  };

  container.querySelector('#exp-busca').addEventListener('input', (e) => {
    filtroBusca = e.target.value;
    rebindFilters('exp-busca');
  });
  container.querySelector('#exp-materia').addEventListener('change', (e) => {
    filtroMateria = e.target.value;
    rebindFilters();
  });
  container.querySelector('#exp-origem').addEventListener('change', (e) => {
    filtroOrigem = e.target.value;
    rebindFilters();
  });
  container.querySelector('#exp-tipo').addEventListener('change', (e) => {
    filtroTipo = e.target.value;
    rebindFilters();
  });

  container.querySelector('#exp-list').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const id = t.dataset.id;

    if (t.dataset.action === 'toggle') {
      if (expandedQ.has(id)) expandedQ.delete(id);
      else expandedQ.add(id);
      rebindFilters();
    } else if (t.dataset.action === 'edit') {
      editingId = id;
      formDraft = getEditableCustomRaw(id);
      tab = 'cadastrar';
      render(container.parentElement ? document.getElementById('app') : container, ctx);
    } else if (t.dataset.action === 'clone') {
      const q = allQ.find((x) => x.id === id);
      if (!q) return;
      editingId = null;
      const raw = toRawQuestion(q);
      raw.id = `${q.id}-minha`;
      formDraft = raw;
      tab = 'cadastrar';
      render(document.getElementById('app'), ctx);
    } else if (t.dataset.action === 'del') {
      if (confirm(`Excluir a questão "${id}" do seu banco pessoal?`)) {
        deleteCustomQuestion(id);
        toast('Questão excluída.', 'success');
        rebindFilters();
      }
    }
  });
}

function renderQuestionCard(q, evs) {
  const s = summarize(evs);
  const open = expandedQ.has(q.id);
  const gabLetters = q.tipo === 'CE' ? ['C', 'E'] : q.alternativas.map((_, i) => letterAt(i));
  const texts = q.tipo === 'CE' ? ['Certo', 'Errado'] : q.alternativas;

  return `<div class="materia-item" style="padding:14px 16px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;align-items:center">
      <span class="badge badge-blue">${esc(q.materia)}</span>
      <span class="badge badge-purple">${esc(q.assunto)}</span>
      <span class="badge">${q.tipo === 'CE' ? 'Certo/Errado' : 'MC'}</span>
      ${q.banca ? `<span class="badge">${esc(q.banca)}</span>` : ''}
      ${q.ano ? `<span class="badge">${esc(q.ano)}</span>` : ''}
      ${q.source === 'custom' ? '<span class="badge badge-green">Minha questão</span>' : q.exemplo ? '<span class="badge badge-amber">Exemplo inicial</span>' : '<span class="badge">Banco do projeto</span>'}
      ${s.total ? `<span class="badge ${s.accuracy >= 70 ? 'badge-green' : 'badge-red'}" title="Seu histórico nesta questão">${s.correct}/${s.total} acertos (${fmtPctAlways(s.accuracy)})</span>` : ''}
      <span class="text-muted" style="font-size:.75rem;margin-left:auto">ID: ${esc(q.id)}</span>
    </div>
    <div style="font-weight:500;line-height:1.5">${esc(q.enunciado.length > 260 && !open ? q.enunciado.slice(0, 260) + '…' : q.enunciado)}</div>

    ${open ? `<div style="margin-top:12px;display:flex;flex-direction:column;gap:6px">
      ${texts.map((txt, i) => `<div style="padding:8px 12px;border-radius:8px;font-size:.9rem;background:${gabLetters[i] === q.gabarito ? 'var(--green-soft)' : '#f8fafc'};border:1px solid ${gabLetters[i] === q.gabarito ? 'var(--green-border)' : '#e2e8f0'}"><strong>${gabLetters[i]})</strong> ${esc(txt)}</div>`).join('')}
      <div style="margin-top:8px;font-weight:700;color:var(--green)">Gabarito: ${esc(gabaritoTexto(q))}</div>
      <div class="comment-body" style="margin-top:4px;background:#f8fafc;padding:12px;border-radius:8px;border:1px solid var(--border)">${esc(q.comentario || '(sem comentário)')}</div>
    </div>` : ''}

    <div class="btn-row" style="margin-top:12px">
      <button class="btn btn-sm btn-outline" data-action="toggle" data-id="${esc(q.id)}">${open ? 'Ocultar gabarito e comentário' : 'Ver gabarito e comentário'}</button>
      ${q.source === 'custom'
        ? `<button class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${esc(q.id)}">✏️ Editar</button>
           <button class="btn btn-sm btn-outline" data-action="del" data-id="${esc(q.id)}">🗑 Excluir</button>`
        : `<button class="btn btn-sm btn-outline" data-action="clone" data-id="${esc(q.id)}" title="Cria uma cópia editável no seu banco pessoal">Copiar para Meu Banco</button>`}
    </div>
  </div>`;
}

// =====================================================================
// ABA CADASTRAR
// =====================================================================

function defaultDraft(catMaterias, materiasBanco) {
  return {
    id: '',
    materia: formDraft?.materia || catMaterias[catMaterias.length - 1]?.nome || materiasBanco[0] || '',
    assunto: formDraft?.assunto || '',
    banca: formDraft?.banca ?? CONFIG.bancaPadrao ?? 'FUMARC',
    ano: formDraft?.ano ?? String(new Date().getFullYear()),
    concurso: formDraft?.concurso ?? '',
    tipo: formDraft?.tipo || 'MC',
    enunciado: formDraft?.enunciado || '',
    alternativas: formDraft?.alternativas?.length ? formDraft.alternativas.slice(0, 5).concat(['', '', '', '', '']).slice(0, 5) : ['', '', '', '', ''],
    gabarito: formDraft?.gabarito || 'A',
    comentario: formDraft?.comentario || '',
  };
}

function renderCadastrar(container, ctx, catMaterias, materiasBanco) {
  const v = { ...defaultDraft(catMaterias, materiasBanco) };
  const editRec = editingId ? getState().customRecords.find((r) => r.id === editingId) : null;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${editingId ? `Editar questão (${esc(editingId)})` : 'Cadastrar nova questão'}</h2>
          <p class="card-sub">Suas questões ficam salvas no navegador e sincronizam com sua conta quando você está logado.</p>
        </div>
        ${editingId ? `<button class="btn btn-sm btn-outline" id="btn-cancel-edit">Cancelar edição</button>` : ''}
      </div>

      ${editRec && editRec.ownerId && !getState().user ? `<div class="alert alert-info">Esta questão pertence a uma conta. Ao salvar agora, ela ficará associada a ela novamente.</div>` : ''}

      <div class="form-grid">
        <div class="field">
          <label class="label">Matéria *</label>
          <input type="text" id="q-materia" list="dl-materias" value="${esc(v.materia)}" placeholder="Ex.: Banco de Dados" />
        </div>
        <div class="field">
          <label class="label">Assunto / Tópico</label>
          <input type="text" id="q-assunto" list="dl-assuntos" value="${esc(v.assunto)}" placeholder="Ex.: Linguagem SQL" />
          <datalist id="dl-assuntos"></datalist>
        </div>
        <div class="field">
          <label class="label">Tipo de questão</label>
          <div class="seg-group" style="align-self:flex-start">
            <label class="seg-btn ${v.tipo === 'MC' ? 'active' : ''}" style="display:inline-flex;gap:6px;align-items:center">
              <input type="radio" name="q-tipo" value="MC" ${v.tipo === 'MC' ? 'checked' : ''} style="width:auto" /> Múltipla escolha
            </label>
            <label class="seg-btn ${v.tipo === 'CE' ? 'active' : ''}" style="display:inline-flex;gap:6px;align-items:center">
              <input type="radio" name="q-tipo" value="CE" ${v.tipo === 'CE' ? 'checked' : ''} style="width:auto" /> Certo ou Errado
            </label>
          </div>
        </div>
        <div class="field">
          <label class="label">ID (opcional — deixe vazio para gerar)</label>
          <input type="text" id="q-id" value="${esc(v.id)}" ${editingId ? 'readonly' : ''} placeholder="Ex.: banco-dados-004" />
          <span class="text-muted" style="font-size:.75rem">Se o ID já existir no projeto, sua versão tem prioridade.</span>
        </div>
        <div class="field">
          <label class="label">Banca</label>
          <input type="text" id="q-banca" value="${esc(v.banca)}" placeholder="Ex.: FUMARC, FCC, Cespe…" />
        </div>
        <div class="field">
          <label class="label">Ano</label>
          <input type="number" id="q-ano" min="1990" max="2100" value="${esc(v.ano)}" />
        </div>
        <div class="field span-2">
          <label class="label">Concurso / Referência</label>
          <input type="text" id="q-concurso" value="${esc(v.concurso)}" placeholder="Ex.: TRT 3ª Região - Analista Judiciário TI" />
        </div>
        <div class="field span-2">
          <label class="label">Enunciado * (no Certo/Errado, escreva a afirmação)</label>
          <textarea id="q-enunciado" rows="4" style="min-height:110px" placeholder="Digite o enunciado completo da questão…">${esc(v.enunciado)}</textarea>
        </div>
      </div>

      <div id="q-mc-fields" class="${v.tipo === 'CE' ? 'hidden' : ''}" style="margin-top:16px">
        <div class="label" style="margin-bottom:8px">Alternativas (preencha de A até E; para provas com 4 alternativas, deixe E vazia)</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${v.alternativas.slice(0, 5).map((txt, i) => `<div style="display:flex;gap:10px;align-items:center">
            <span class="alt-letter">${letterAt(i)}</span>
            <input type="text" id="q-alt-${i}" value="${esc(txt)}" placeholder="Texto da alternativa ${letterAt(i)}" />
          </div>`).join('')}
        </div>
        <div class="field" style="max-width:260px;margin-top:12px">
          <label class="label">Gabarito (letra) *</label>
          <select id="q-gab-mc">
            ${['A', 'B', 'C', 'D', 'E'].map((l) => `<option value="${l}" ${v.gabarito === l ? 'selected' : ''}>Alternativa ${l}</option>`).join('')}
          </select>
        </div>
      </div>

      <div id="q-ce-fields" class="${v.tipo === 'CE' ? '' : 'hidden'}" style="margin-top:16px">
        <div class="field" style="max-width:300px">
          <label class="label">Gabarito *</label>
          <select id="q-gab-ce">
            <option value="C" ${v.gabarito === 'C' ? 'selected' : ''}>C — Certo</option>
            <option value="E" ${v.gabarito === 'E' ? 'selected' : ''}>E — Errado</option>
          </select>
        </div>
      </div>

      <div class="field" style="margin-top:16px">
        <label class="label">Comentário / Justificativa do gabarito</label>
        <textarea id="q-comentario" rows="3" placeholder="Explique por que o gabarito é esse e comente as demais alternativas (recomendado)…">${esc(v.comentario)}</textarea>
      </div>

      <div class="btn-row" style="margin-top:20px">
        <button class="btn btn-primary btn-lg" id="btn-save-q">${editingId ? '💾 Salvar alterações' : '💾 Salvar questão'}</button>
        ${!editingId ? `<button class="btn btn-success btn-lg" id="btn-save-next">Salvar e cadastrar próxima (mantém matéria/assunto)</button>` : ''}
        <button class="btn btn-outline" id="btn-preview-question">Pré-visualizar</button>
      </div>
      <div id="q-preview-box" style="margin-top:16px"></div>
    </div>

    <div class="card">
      <h3 class="card-title" style="margin-bottom:6px">💡 Como ter um banco grande e de qualidade?</h3>
      <p class="text-muted" style="margin:0;font-size:.9rem">
        Este sistema é preparado para <strong>suas próprias questões</strong> — separadas do QConcursos — em arquivos JSON dentro de <code>data/questoes/</code>.
        Você pode colar lotes inteiros de questões extraídas de PDFs da sua pasta <code>Concursos\TRT</code> usando a aba <strong>Importar / Exportar JSON</strong> ou pedir para um modelo de IA converter seus PDFs no formato JSON documentado ali.
        Ao publicar os arquivos no GitHub, qualquer pessoa com o link (ou só você) terá o banco disponível no site estático.
      </p>
    </div>
  `;

  const root = document.getElementById('app');

  const atualizarAssuntos = () => {
    const m = container.querySelector('#q-materia').value.trim();
    const cat = catMaterias.find((x) => x.nome === m);
    const extras = [...new Set(getQuestions().filter((q) => q.materia === m).map((q) => q.assunto))];
    const setA = [...new Set([...(cat?.assuntos || []), ...extras])];
    container.querySelector('#dl-assuntos').innerHTML = setA.map((a) => `<option value="${esc(a)}"></option>`).join('');
  };
  atualizarAssuntos();
  container.querySelector('#q-materia').addEventListener('input', atualizarAssuntos);

  container.querySelectorAll('input[name="q-tipo"]').forEach((r) => {
    r.addEventListener('change', () => {
      formDraft = coletarFormValores(root);
      container.querySelector('#q-mc-fields').classList.toggle('hidden', r.value !== 'MC');
      container.querySelector('#q-ce-fields').classList.toggle('hidden', r.value !== 'CE');
      container.querySelectorAll('input[name="q-tipo"]').forEach((rr) => {
        rr.closest('label').classList.toggle('active', rr.checked);
      });
    });
  });

  document.getElementById('btn-cancel-edit')?.addEventListener('click', () => {
    editingId = null;
    formDraft = null;
    render(root, ctx);
  });

  const salvar = (manterTema) => {
    try {
      const vals = coletarFormValores(root);
      const obj = montarObjetoParaSalvar(vals);
      const saved = saveCustomQuestion(obj, editingId || null);
      toast(`Questão salva! (${saved.tipo === 'CE' ? 'Certo/Errado' : 'MC'}, gabarito ${saved.gabarito})`, 'success');
      editingId = null;
      if (manterTema) {
        formDraft = { ...vals, id: '', enunciado: '', alternativas: ['', '', '', '', ''], comentario: '' };
        formDraft.gabarito = 'A';
      } else {
        formDraft = { materia: vals.materia, assunto: vals.assunto, banca: vals.banca, ano: vals.ano, concurso: vals.concurso, tipo: vals.tipo };
      }
      render(root, ctx);
    } catch (err) {
      toast(err.message, 'error', 6500);
    }
  };

  document.getElementById('btn-save-q').addEventListener('click', () => salvar(false));
  document.getElementById('btn-save-next')?.addEventListener('click', () => salvar(true));

  document.getElementById('btn-preview-question').addEventListener('click', () => {
    try {
      const vals = coletarFormValores(root);
      const obj = montarObjetoParaSalvar(vals);
      const parsed = parseQuestion({ ...obj, id: obj.id || 'previa' }, { source: 'custom' });
      const alts = parsed.tipo === 'CE' ? [{ l: 'C', t: 'Certo' }, { l: 'E', t: 'Errado' }] : parsed.alternativas.map((t, i) => ({ l: letterAt(i), t }));
      document.getElementById('q-preview-box').innerHTML = `<div class="materia-item" style="padding:18px">
        <div class="quiz-meta-row">
          <span class="badge badge-blue">${esc(parsed.materia)}</span>
          <span class="badge badge-purple">${esc(parsed.assunto)}</span>
          <span class="badge">${parsed.banca ? esc(parsed.banca) : 'Sem banca'} · ${esc(parsed.ano || '—')}</span>
        </div>
        <div class="enunciado" style="font-size:1rem">${esc(parsed.enunciado)}</div>
        <div class="alt-list">${alts.map((a) => `<div class="alt-btn ${a.l === parsed.gabarito ? 'correct' : 'dimmed'}" style="cursor:default"><span class="alt-letter">${a.l}</span><span class="alt-text">${esc(a.t)}</span></div>`).join('')}</div>
        <div class="comment-box" style="margin-top:14px"><div class="comment-title text-green">Gabarito: ${esc(gabaritoTexto(parsed))}</div><div class="comment-body">${esc(parsed.comentario || '(sem comentário)')}</div></div>
      </div>`;
    } catch (err) {
      toast(err.message, 'error', 6000);
    }
  });
}

// =====================================================================
// ABA IMPORTAR / EXPORTAR
// =====================================================================

function renderImportar(container, ctx, allQ, materiasBanco, catMaterias) {
  const customQuestions = allQ.filter((q) => q.source === 'custom');
  const exemploRaw = {
    materia: catMaterias[0]?.nome || 'Língua Portuguesa',
    assunto: 'Crase',
    banca: 'FUMARC',
    ano: 2022,
    concurso: 'TRT 3ª Região — Analista Judiciário TI',
    tipo: 'MC',
    enunciado: 'Texto do enunciado da sua questão…',
    alternativas: ['Alternativa A', 'Alternativa B', 'Alternativa C', 'Alternativa D', 'Alternativa E'],
    gabarito: 'B',
    comentario: 'Explicação da resposta correta…',
  };
  const exemploCE = {
    materia: catMaterias[4]?.nome || 'Direito Administrativo',
    assunto: 'Atos administrativos',
    banca: 'Autoral',
    ano: 2026,
    tipo: 'CE',
    enunciado: 'Ato administrativo legítimo pode ser revogado por conveniência e oportunidade.',
    gabarito: 'C',
    comentario: 'C = Certo (ou true / "Certo"). Use E ou false ou "Errado" para Errado.',
  };

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h2 class="card-title" style="margin-bottom:6px">📥 Importar questões (JSON)</h2>
        <p class="card-sub" style="margin-bottom:14px">Cole um array de questões ou um arquivo <code>.json</code>. Se o item já existir (mesmo <code>id</code>), ele será atualizado.</p>

        <div class="field" style="margin-bottom:12px">
          <label class="label">Escolher arquivo .json</label>
          <input type="file" id="imp-file" accept=".json,application/json" />
        </div>

        <div class="field" style="margin-bottom:12px">
          <label class="label">Ou cole o JSON aqui</label>
          <textarea id="imp-text" rows="9" placeholder='[ { "materia": "…", "tipo": "CE", "enunciado": "…", "gabarito": "C", "comentario": "…" } ]'>${esc(importPreviewText)}</textarea>
        </div>

        <div class="field" style="margin-bottom:14px">
          <label class="label">Matéria padrão (usada só se algum item vier sem "materia")</label>
          <select id="imp-materia-padrao">
            <option value="">— Não forçar matéria —</option>
            ${materiasBanco.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('')}
          </select>
        </div>

        <div class="btn-row">
          <button class="btn btn-primary" id="btn-do-import">Importar para o Meu Banco</button>
          <button class="btn btn-outline btn-sm" id="btn-fill-sample">Ver exemplo de formato no campo</button>
        </div>
        <div id="imp-result" style="margin-top:14px"></div>
      </div>

      <div class="card">
        <h2 class="card-title" style="margin-bottom:6px">📤 Exportar para publicar no GitHub</h2>
        <p class="card-sub" style="margin-bottom:14px">Baixe arquivos no formato oficial de <code>data/questoes/</code>. Coloque-os na pasta do projeto, inclua o nome no <code>manifest.json</code> e suba para o GitHub Pages.</p>

        <div class="field" style="margin-bottom:12px">
          <label class="label">Matéria para exportar (inclui questões suas e do banco dessa matéria)</label>
          <select id="exp-mat-select">
            ${materiasBanco.map((m) => `<option value="${esc(m)}" ${exportMateria === m ? 'selected' : ''}>${esc(m)} (${allQ.filter((q) => q.materia === m).length}q)</option>`).join('')}
          </select>
        </div>
        <div class="btn-row" style="margin-bottom:18px">
          <button class="btn btn-outline-primary" id="btn-export-materia">⬇ Baixar JSON desta matéria</button>
          <button class="btn btn-outline btn-sm" id="btn-export-manifest">⬇ Baixar manifest.json</button>
        </div>

        <hr class="hr-sep" />

        <div class="btn-row">
          <button class="btn btn-outline" id="btn-export-mine">⬇ Exportar só minhas questões (${customQuestions.length})</button>
        </div>

        <details class="help-details" style="margin-top:16px" open>
          <summary>Formato oficial do JSON (copie para usar com IA ou scripts)</summary>
          <div style="font-size:.82rem;margin-top:8px">
            <p style="margin:6px 0"><strong>Múltipla escolha:</strong></p>
            <pre class="code-block" style="max-height:240px">${esc(JSON.stringify([exemploRaw], null, 2))}</pre>
            <p style="margin:6px 0"><strong>Certo ou Errado (FUMARC/Cespe):</strong></p>
            <pre class="code-block" style="max-height:240px">${esc(JSON.stringify([exemploCE], null, 2))}</pre>
            <p class="text-muted" style="font-size:.8rem;margin:6px 0 0">
              Regras: <code>tipo</code> = <code>"MC"</code> ou <code>"CE"</code>. No MC, <code>gabarito</code> = <code>"A"</code>…<code>"E"</code> conforme a posição em <code>alternativas</code>. No CE, <code>gabarito</code> = <code>"C"</code> (Certo) ou <code>"E"</code> (Errado) — também aceita <code>true</code>/<code>false</code> ou <code>"Certo"</code>/<code>"Errado"</code>. O campo <code>id</code> é opcional (o sistema gera automaticamente a partir da matéria, assunto e enunciado). Para marcar questões de exemplo iniciais, use <code>"exemplo": true</code>.
            </p>
            <button class="btn btn-sm btn-outline" id="btn-copy-sample" style="margin-top:8px">Copiar exemplo JSON</button>
          </div>
        </details>
      </div>
    </div>
  `;

  const impFile = document.getElementById('imp-file');
  const impText = document.getElementById('imp-text');

  impFile.addEventListener('change', async () => {
    const file = impFile.files?.[0];
    if (!file) return;
    try {
      importPreviewText = await file.text();
      impText.value = importPreviewText;
      toast(`Arquivo "${file.name}" lido. Clique em "Importar para o Meu Banco".`, 'info');
    } catch (err) {
      toast('Erro ao ler arquivo: ' + err.message, 'error');
    }
  });

  impText.addEventListener('input', () => {
    importPreviewText = impText.value;
  });

  document.getElementById('btn-fill-sample').addEventListener('click', () => {
    impText.value = JSON.stringify([exemploRaw, exemploCE], null, 2);
    importPreviewText = impText.value;
  });

  document.getElementById('btn-do-import').addEventListener('click', () => {
    const txt = impText.value.trim();
    if (!txt) {
      toast('Cole o JSON ou escolha um arquivo antes de importar.', 'error');
      return;
    }
    try {
      const json = JSON.parse(txt);
      const arr = extractQuestionArray(json);
      const materiaPadrao = document.getElementById('imp-materia-padrao').value;
      const res = importCustomQuestions(arr, { materiaPadrao });
      importPreviewText = '';
      const box = document.getElementById('imp-result');
      box.innerHTML = `<div class="alert ${res.errors.length ? 'alert-warn' : 'alert-success'}">
        <div><strong>${res.imported} questão(ões) importada(s) com sucesso!</strong>
        ${res.errors.length ? `<div style="margin-top:6px;font-size:.82rem">${res.errors.length} item(ns) com erro:</div><ul style="margin:4px 0 0;padding-left:18px;font-size:.8rem">${res.errors.slice(0, 15).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
        </div>
      </div>`;
      toast(`${res.imported} questão(ões) importada(s)!`, 'success');
    } catch (err) {
      toast('JSON inválido: ' + err.message, 'error', 6500);
    }
  });

  document.getElementById('btn-export-materia').addEventListener('click', () => {
    const mat = document.getElementById('exp-mat-select').value || materiasBanco[0];
    exportMateria = mat;
    const list = allQ.filter((q) => q.materia === mat).map((q) => {
      const r = toRawQuestion(q);
      if (!q.exemplo) delete r.exemplo;
      else r.exemplo = true;
      return r;
    });
    const filename = `${slugify(mat)}.json`;
    downloadJson(filename, list);
    toast(`Baixado ${filename} (${list.length} questões). Coloque em data/questoes/`, 'success', 6500);
  });

  document.getElementById('btn-export-manifest').addEventListener('click', () => {
    fetch('data/questoes/manifest.json')
      .then((r) => (r.ok ? r.json() : { arquivos: [] }))
      .catch(() => ({ arquivos: [] }))
      .then((m) => {
        const files = new Set(Array.isArray(m) ? m : m.arquivos || []);
        for (const mat of materiasBanco) {
          if (allQ.some((q) => q.materia === mat)) files.add(`${slugify(mat)}.json`);
        }
        downloadJson('manifest.json', { arquivos: [...files].sort() });
        toast('manifest.json baixado com todas as matérias presentes no banco.', 'success');
      });
  });

  document.getElementById('btn-export-mine').addEventListener('click', () => {
    downloadJson('minhas-questoes-trt.json', customQuestions.map((q) => toRawQuestion(q)));
  });

  document.getElementById('btn-copy-sample').addEventListener('click', async () => {
    const { copyText } = await import('../ui.js');
    const ok = await copyText(JSON.stringify([exemploRaw, exemploCE], null, 2));
    toast(ok ? 'Exemplo copiado para a área de transferência!' : 'Não foi possível copiar automaticamente.', ok ? 'success' : 'error');
  });
}
