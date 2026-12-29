import { getQuestions, getState, getVisibleAnswers, getHideExamples, setHideExamples, recordAnswer } from '../store.js';
import { filterQuestions, shuffle, letterAt, buildStatusMap } from '../questions.js';
import { summarize } from '../stats.js';
import { esc, fmtPct, fmtPctAlways, accColor, toast, fmtDuration, gabaritoTexto } from '../ui.js';

// ---- Estado persistente do módulo (sobrevive a ir ao Dashboard e voltar) ----
let escopoObj = {}; // materia -> null (todos os assuntos) | string[] (assuntos específicos)
let f = {
  banca: '',
  ano: '',
  tipo: '',
  situacao: 'all',
  ordem: 'aleatoria',
  quantidade: '20',
  busca: '',
};
let openSet = null; // Set de matérias abertas na árvore (lazy init)
let session = null; // { list, index, answers: { [qid]: {selected, correct} }, startedAt, finishedAt }

function getOpenSet(bank) {
  if (openSet) return openSet;
  const nomes = [...new Set([...getMateriaNames(bank)])];
  openSet = new Set(nomes.slice(0, 4));
  return openSet;
}

function getMateriaNames(bank) {
  return [...new Set(bank.map((q) => q.materia))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function getBankFilteredByHide() {
  const hide = getHideExamples();
  return getQuestions().filter((q) => !(hide && q.exemplo));
}

function computeFiltered() {
  const statusMap = buildStatusMap(getVisibleAnswers());
  return filterQuestions(
    getQuestions(),
    {
      escopoObj,
      banca: f.banca,
      ano: f.ano,
      tipo: f.tipo,
      situacao: f.situacao,
      busca: f.busca,
      ocultarExemplo: getHideExamples(),
    },
    statusMap
  );
}

function startSessionFromList(list, titulo = '') {
  if (!list.length) {
    toast('Nenhuma questão encontrada com esses filtros.', 'error');
    return false;
  }
  let chosen = f.ordem === 'aleatoria' ? shuffle(list) : [...list];
  const limite = Number(f.quantidade);
  if (limite > 0) chosen = chosen.slice(0, limite);

  session = {
    list: chosen,
    index: 0,
    answers: {},
    startedAt: Date.now(),
    finishedAt: null,
    titulo,
  };
  return true;
}

/** API chamada por outros módulos (ex.: botão "Treinar" do Dashboard) */
export function pedirTreino({ materia = '', assunto = '', openSetup = false } = {}) {
  if (materia) {
    escopoObj = { [materia]: assunto ? [assunto] : null };
    f.situacao = 'all';
    f.banca = '';
    f.ano = '';
    f.tipo = '';
    f.busca = '';
    openSet = new Set([materia]);
  }
  if (openSetup) {
    session = null;
    return;
  }
  const list = computeFiltered();
  if (!list.length) {
    session = null;
    toast('Ainda não há questões desse tema no banco. Filtros liberados para ajuste.', 'error');
    return;
  }
  startSessionFromList(list, materia + (assunto ? ` — ${assunto}` : ''));
}

export function temSessaoAtiva() {
  return Boolean(session);
}

function altObjetos(q) {
  if (q.tipo === 'CE') {
    return [
      { letra: 'C', texto: 'Certo' },
      { letra: 'E', texto: 'Errado' },
    ];
  }
  return q.alternativas.map((t, i) => ({ letra: letterAt(i), texto: t }));
}

// =====================================================================
// RENDER PRINCIPAL
// =====================================================================

export function render(root, ctx) {
  if (session) {
    if (session.finishedAt && session.index === -1) renderResumo(root, ctx);
    else renderQuestao(root, ctx);
  } else {
    renderSetup(root, ctx);
  }
}

// =====================================================================
// MODO SELEÇÃO DE TEMAS
// =====================================================================

function materiaTriState(m) {
  if (!(m in escopoObj)) return 'none';
  return escopoObj[m] === null ? 'all' : 'some';
}

function renderTreeHtml(bank, statusResumoMat, statusResumoAss) {
  const open = getOpenSet(bank);
  const cat = getQuestions();
  // Inclui matérias do catálogo que ainda estejam sem questões? Mostramos só matérias com questões no banco
  // (mais qualquer matéria atualmente selecionada) para a árvore ficar limpa e útil.
  const materiasComQtd = getMateriaNames(bank);
  const materiasFinais = [...new Set([...materiasComQtd, ...Object.keys(escopoObj)])].sort((a, b) => {
    const ma = getQuestions().find((q) => q.materia === a)?.materia || a;
    return ma.localeCompare(b, 'pt-BR');
  });

  const gruposInfo = getStateCatalogoGrupos();
  const htmlPorGrupo = { gerais: '', especificos: '' };

  for (const m of materiasFinais) {
    const qs = bank.filter((q) => q.materia === m);
    const grupo = qs[0]
      ? (getCatalogoMateriaGrupo(qs[0].materia) || 'especificos')
      : 'gerais';

    const tri = materiaTriState(m);
    const stM = statusResumoMat.get(m) || { total: 0, accuracy: 0 };
    const isOpen = open.has(m);

    const assuntosSet = new Set(qs.map((q) => q.assunto));
    // Se há seleção específica, inclui também assuntos marcados que porventura estejam com banco filtrado
    if (Array.isArray(escopoObj[m])) escopoObj[m].forEach((a) => assuntosSet.add(a));
    const assuntos = [...assuntosSet].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    const assHtml = assuntos
      .map((a) => {
        const checked = escopoObj[m] === null || (Array.isArray(escopoObj[m]) && escopoObj[m].includes(a));
        const qtd = qs.filter((q) => q.assunto === a).length;
        const stA = statusResumoAss.get(`${m}\u0001${a}`) || { total: 0, accuracy: 0 };
        return `<label>
          <input type="checkbox" data-assunto="${esc(a)}" data-materia="${esc(m)}" ${checked ? 'checked' : ''} />
          <span>${esc(a)}</span>
          <span class="mini-acc">${qtd}q${stA.total ? ` · ${fmtPctAlways(Math.round(stA.accuracy))}` : ''}</span>
        </label>`;
      })
      .join('');

    const itemHtml = `<div class="tree-materia">
      <div class="tree-materia-head">
        <button type="button" class="tree-toggle" data-tree-toggle="${esc(m)}" aria-label="Expandir ou recolher">${isOpen ? '▾' : '▸'}</button>
        <label>
          <input type="checkbox" data-mat-check="${esc(m)}" ${tri === 'all' ? 'checked' : ''} data-indet="${tri === 'some' ? '1' : '0'}" />
          <span>${esc(m)}</span>
          <span class="tree-qty">(${qs.length}q${stM.total ? ` · ${fmtPctAlways(Math.round(stM.accuracy))}` : ''})</span>
        </label>
      </div>
      ${isOpen ? `<div class="tree-assuntos">${assHtml || '<span class="text-muted" style="font-size:.8rem">Sem questões no banco para esta matéria.</span>'}</div>` : ''}
    </div>`;

    if (grupo in htmlPorGrupo) htmlPorGrupo[grupo] += itemHtml;
    else htmlPorGrupo.especificos += itemHtml;
  }

  let out = '';
  if (htmlPorGrupo.gerais) out += `<div class="group-title">${esc(gruposInfo.gerais)}</div>${htmlPorGrupo.gerais}`;
  if (htmlPorGrupo.especificos) out += `<div class="group-title">${esc(gruposInfo.especificos)}</div>${htmlPorGrupo.especificos}`;
  return out || '<div class="empty-state">Banco vazio.</div>';
}

function getStateCatalogoGrupos() {
  const grupos = getState().catalogo.grupos || [];
  return {
    gerais: grupos.find((g) => g.id === 'gerais')?.nome || 'Conhecimentos Gerais',
    especificos: grupos.find((g) => g.id === 'especificos')?.nome || 'Conhecimentos Específicos — TI',
  };
}
function getCatalogoMateriaGrupo(nome) {
  return getState().catalogo.materias.find((m) => m.nome === nome)?.grupo || '';
}

function resumoGruposMap() {
  const ans = getVisibleAnswers();
  const byM = new Map();
  const byA = new Map();
  for (const ev of ans) {
    if (!byM.has(ev.materia)) byM.set(ev.materia, []);
    byM.get(ev.materia).push(ev);
    const k = `${ev.materia}\u0001${ev.assunto}`;
    if (!byA.has(k)) byA.set(k, []);
    byA.get(k).push(ev);
  }
  const mMap = new Map([...byM].map(([k, v]) => [k, summarize(v)]));
  const aMap = new Map([...byA].map(([k, v]) => [k, summarize(v)]));
  return { mMap, aMap };
}

function renderSetup(root, ctx) {
  const allBank = getQuestions();
  const bank = getBankFilteredByHide();
  const bancas = [...new Set(allBank.map((q) => q.banca).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const anos = [...new Set(allBank.map((q) => q.ano).filter(Boolean))].sort((a, b) => Number(b) - Number(a));

  const filtered = computeFiltered();
  const limite = Number(f.quantidade);
  const prevQtd = limite > 0 ? Math.min(limite, filtered.length) : filtered.length;
  const mcCount = filtered.filter((q) => q.tipo === 'MC').length;
  const ceCount = filtered.length - mcCount;

  const { mMap, aMap } = resumoGruposMap();
  const hide = getHideExamples();

  root.innerHTML = `
    <div class="split-treino">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Escolha os temas</h2>
            <p class="card-sub">Marque matérias inteiras ou apenas os assuntos desejados.</p>
          </div>
        </div>
        <div class="btn-row" style="margin-bottom:12px">
          <button class="btn btn-sm btn-outline" data-preset="gerais">Só Gerais</button>
          <button class="btn btn-sm btn-outline" data-preset="especificos">Só Específicas TI</button>
          <button class="btn btn-sm btn-outline" data-preset="all">Tudo</button>
          <button class="btn btn-sm btn-ghost" id="btn-tree-expand">Expandir tudo</button>
        </div>
        <div class="tree-box" id="tree-box">
          ${renderTreeHtml(bank, mMap, aMap)}
        </div>
        <div class="text-muted" style="font-size:.78rem;margin-top:10px">
          💡 Nenhum tema marcado = considera <strong>todas as matérias</strong> do banco. Os % ao lado dos temas são sua taxa geral acumulada.
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Filtros do treino</h2>
              <p class="card-sub">Combine temas com banca, ano, formato e situação de aprendizado.</p>
            </div>
            <label class="check-label">
              <input type="checkbox" id="f-hide-ex" ${hide ? 'checked' : ''} /> Ocultar questões de exemplo
            </label>
          </div>
          <div class="filters-row">
            <div class="field">
              <label class="label">Banca</label>
              <select id="f-banca">
                <option value="">Todas</option>
                ${bancas.map((b) => `<option value="${esc(b)}" ${f.banca === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="label">Ano</label>
              <select id="f-ano">
                <option value="">Todos</option>
                ${anos.map((a) => `<option value="${esc(a)}" ${String(f.ano) === String(a) ? 'selected' : ''}>${esc(a)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="label">Tipo de questão</label>
              <select id="f-tipo">
                <option value="" ${f.tipo === '' ? 'selected' : ''}>Ambos (MC + C/E)</option>
                <option value="MC" ${f.tipo === 'MC' ? 'selected' : ''}>Múltipla escolha</option>
                <option value="CE" ${f.tipo === 'CE' ? 'selected' : ''}>Certo ou Errado</option>
              </select>
            </div>
            <div class="field">
              <label class="label">Situação</label>
              <select id="f-situacao">
                <option value="all" ${f.situacao === 'all' ? 'selected' : ''}>Todas</option>
                <option value="unanswered" ${f.situacao === 'unanswered' ? 'selected' : ''}>Não respondidas</option>
                <option value="wrong" ${f.situacao === 'wrong' ? 'selected' : ''}>Erradas (última tentativa)</option>
                <option value="correct" ${f.situacao === 'correct' ? 'selected' : ''}>Acertadas (última tentativa)</option>
              </select>
            </div>
            <div class="field">
              <label class="label">Ordem</label>
              <select id="f-ordem">
                <option value="aleatoria" ${f.ordem === 'aleatoria' ? 'selected' : ''}>Aleatória (embaralhar)</option>
                <option value="banco" ${f.ordem === 'banco' ? 'selected' : ''}>Ordem do banco</option>
              </select>
            </div>
            <div class="field">
              <label class="label">Quantidade</label>
              <select id="f-quantidade">
                <option value="10" ${f.quantidade === '10' ? 'selected' : ''}>10 questões</option>
                <option value="20" ${f.quantidade === '20' ? 'selected' : ''}>20 questões</option>
                <option value="30" ${f.quantidade === '30' ? 'selected' : ''}>30 questões</option>
                <option value="50" ${f.quantidade === '50' ? 'selected' : ''}>50 questões</option>
                <option value="0" ${f.quantidade === '0' ? 'selected' : ''}>Todas as encontradas</option>
              </select>
            </div>
            <div class="field" style="grid-column: 1 / -1">
              <label class="label">Busca no enunciado, comentário ou assunto</label>
              <input type="search" id="f-busca" placeholder="Ex.: crase, OAuth2, Art. 8º, Kafka…" value="${esc(f.busca)}" />
            </div>
          </div>
        </div>

        <div class="card" style="background:linear-gradient(135deg,#eff6ff,#ffffff)">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
            <div id="treino-preview-box">
              ${renderPreviewHtml(filtered.length, prevQtd, mcCount, ceCount)}
            </div>
          </div>
          <div class="btn-row" style="margin-top:16px">
            <button class="btn btn-primary btn-lg" id="btn-iniciar-treino" ${prevQtd === 0 ? 'disabled' : ''}>▶ Iniciar treino (${prevQtd})</button>
            <button class="btn btn-outline" id="btn-refazer-erradas" title="Seleciona automaticamente as questões que você errou na última tentativa">Refazer minhas erradas</button>
            <button class="btn btn-ghost" id="btn-reset-filtros">Limpar filtros</button>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:6px">Dica rápida</h3>
          <p class="text-muted" style="margin:0;font-size:.88rem">
            Cada clique em "Responder" salva seu resultado imediatamente no histórico (e envia à nuvem quando logado). Na tela da questão você pode usar as teclas <strong>1 a 5</strong> ou <strong>A a E</strong> para marcar e <strong>Enter</strong> para avançar.
          </p>
        </div>
      </div>
    </div>
  `;

  // --- Atualização parcial do resumo ao digitar na busca ---
  const atualizarPreview = () => {
    const list = computeFiltered();
    const lim = Number(f.quantidade);
    const pq = lim > 0 ? Math.min(lim, list.length) : list.length;
    const mc = list.filter((q) => q.tipo === 'MC').length;
    const ce = list.length - mc;
    const box = document.getElementById('treino-preview-box');
    if (box) box.innerHTML = renderPreviewHtml(list.length, pq, mc, ce);
    const startBtn = document.getElementById('btn-iniciar-treino');
    if (startBtn) {
      startBtn.disabled = pq === 0;
      startBtn.textContent = `▶ Iniciar treino (${pq})`;
    }
  };

  const bindTree = () => {
    const treeBox = document.getElementById('tree-box');
    treeBox.querySelectorAll('[data-indet="1"]').forEach((el) => {
      el.indeterminate = true;
    });
  };
  bindTree();

  document.getElementById('tree-box')?.addEventListener('click', (e) => {
    const tog = e.target.closest('[data-tree-toggle]');
    if (tog) {
      const m = tog.dataset.treeToggle;
      const open = getOpenSet(bank);
      if (open.has(m)) open.delete(m);
      else open.add(m);
      document.getElementById('tree-box').innerHTML = renderTreeHtml(bank, mMap, aMap);
      bindTree();
    }
  });

  document.getElementById('tree-box')?.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.matCheck !== undefined) {
      const m = el.dataset.matCheck;
      if (el.checked) escopoObj[m] = null;
      else delete escopoObj[m];
    } else if (el.dataset.assunto !== undefined) {
      const m = el.dataset.materia;
      const a = el.dataset.assunto;
      const todosAssuntos = [...new Set(bank.filter((q) => q.materia === m).map((q) => q.assunto))];
      const cur =
        !(m in escopoObj) ? new Set() : escopoObj[m] === null ? new Set(todosAssuntos) : new Set(escopoObj[m]);
      if (el.checked) cur.add(a);
      else cur.delete(a);

      if (cur.size === 0) delete escopoObj[m];
      else if (todosAssuntos.length > 0 && cur.size >= todosAssuntos.length) escopoObj[m] = null;
      else escopoObj[m] = [...cur];
    } else {
      return;
    }
    document.getElementById('tree-box').innerHTML = renderTreeHtml(bank, mMap, aMap);
    bindTree();
    atualizarPreview();
  });

  root.querySelectorAll('[data-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      const p = b.dataset.preset;
      if (p === 'all') escopoObj = {};
      else {
        escopoObj = {};
        const st = getState();
        for (const m of st.catalogo.materias) {
          if (m.grupo === p) escopoObj[m.nome] = null;
        }
      }
      render(root, ctx);
    });
  });

  document.getElementById('btn-tree-expand')?.addEventListener('click', (e) => {
    const open = getOpenSet(bank);
    const allOpen = [...new Set(bank.map((q) => q.materia))].every((m) => open.has(m));
    openSet = allOpen ? new Set() : new Set(bank.map((q) => q.materia));
    e.target.textContent = allOpen ? 'Expandir tudo' : 'Recolher tudo';
    document.getElementById('tree-box').innerHTML = renderTreeHtml(bank, mMap, aMap);
    bindTree();
  });

  const simpleSelects = [
    ['f-banca', 'banca'],
    ['f-ano', 'ano'],
    ['f-tipo', 'tipo'],
    ['f-situacao', 'situacao'],
    ['f-ordem', 'ordem'],
    ['f-quantidade', 'quantidade'],
  ];
  for (const [id, key] of simpleSelects) {
    document.getElementById(id)?.addEventListener('change', (ev) => {
      f[key] = ev.target.value;
      atualizarPreview();
    });
  }

  document.getElementById('f-busca')?.addEventListener('input', (ev) => {
    f.busca = ev.target.value;
    atualizarPreview();
  });

  document.getElementById('f-hide-ex')?.addEventListener('change', (ev) => {
    setHideExamples(ev.target.checked);
    render(root, ctx);
  });

  document.getElementById('btn-iniciar-treino')?.addEventListener('click', () => {
    if (startSessionFromList(computeFiltered())) {
      ctx.refresh();
    }
  });

  document.getElementById('btn-refazer-erradas')?.addEventListener('click', () => {
    f.situacao = 'wrong';
    const list = computeFiltered();
    if (!list.length) {
      toast('Você ainda não tem questões erradas na última tentativa para este filtro. 🎉', 'success');
      return;
    }
    f.quantidade = '0';
    if (startSessionFromList(list, 'Revisão das minhas erradas')) ctx.refresh();
  });

  document.getElementById('btn-reset-filtros')?.addEventListener('click', () => {
    escopoObj = {};
    f = { banca: '', ano: '', tipo: '', situacao: 'all', ordem: 'aleatoria', quantidade: '20', busca: '' };
    render(root, ctx);
  });
}

function renderPreviewHtml(encontradas, prevQtd, mc, ce) {
  return `<div>
    <div style="font-size:1.35rem;font-weight:800;color:var(--primary)">${encontradas} questão(ões) encontrada(s)</div>
    <div class="text-muted" style="font-size:.88rem;margin-top:3px">
      ${mc} múltipla escolha · ${ce} certo ou errado — o treino usará <strong>${prevQtd}</strong>.
    </div>
  </div>`;
}

// =====================================================================
// MODO SESSÃO (RESOLUÇÃO DA QUESTÃO)
// =====================================================================

function renderQuestao(root, ctx) {
  const q = session.list[session.index];
  const total = session.list.length;
  const ans = session.answers[q.id] || null;
  const respondidasAteAgora = Object.keys(session.answers).length;
  const acertosSessao = Object.values(session.answers).filter((a) => a.correct).length;
  const errosSessao = respondidasAteAgora - acertosSessao;
  const alts = altObjetos(q);
  const isReviewFromSummary = Boolean(session.finishedAt);

  const altsHtml = alts
    .map(({ letra, texto }) => {
      let cls = '';
      if (ans) {
        if (letra === q.gabarito) cls = 'correct';
        else if (letra === ans.selected) cls = 'wrong';
        else cls = 'dimmed';
      }
      return `<button type="button" class="alt-btn ${cls}" data-letra="${letra}" ${ans ? 'disabled' : ''}>
        <span class="alt-letter">${letra === 'C' && q.tipo === 'CE' ? 'C' : letra === 'E' && q.tipo === 'CE' ? 'E' : letra}</span>
        <span class="alt-text">${esc(texto)}</span>
      </button>`;
    })
    .join('');

  const commentHtml = ans
    ? `<div class="comment-box ${ans.correct ? '' : 'wrong'}" id="comment-box">
        <div class="comment-title ${ans.correct ? 'text-green' : 'text-red'}">
          ${ans.correct ? '✔ Você acertou!' : `✘ Você errou — sua marcação: ${esc(ans.selected)}`}
        </div>
        <div style="font-weight:600;font-size:.95rem">Gabarito: ${esc(gabaritoTexto(q))}</div>
        <div class="comment-body">${esc(q.comentario || 'Esta questão não possui comentário cadastrado. Você pode adicioná-lo em Meu Banco.')}</div>
      </div>`
    : '';

  root.innerHTML = `
    <div class="quiz-shell" data-quiz-active="1">
      <div class="quiz-top-card">
        <div>
          <div style="font-weight:700">Questão ${session.index + 1} de ${total}</div>
          <div class="text-muted" style="font-size:.8rem">
            Tempo: <span id="quiz-live-timer">${fmtDuration((session.finishedAt || Date.now()) - session.startedAt)}</span> ·
            Sessão: <span class="text-green">${acertosSessao} acertos</span> / <span class="text-red">${errosSessao} erros</span>
          </div>
        </div>
        <div class="btn-row">
          ${isReviewFromSummary ? `<button class="btn btn-sm btn-primary" id="btn-back-summary">← Voltar ao resumo</button>` : `<button class="btn btn-sm btn-outline" id="btn-finish-early">Encerrar e ver resumo</button>`}
          <button class="btn btn-sm btn-ghost" id="btn-exit-quiz">Sair da sessão</button>
        </div>
      </div>

      <div class="progress" style="margin-bottom:16px;height:6px">
        <div class="progress-bar" style="width:${((session.index + 1) / total) * 100}%"></div>
      </div>

      <div class="card">
        <div class="quiz-meta-row">
          <span class="badge badge-blue">${esc(q.materia)}</span>
          <span class="badge badge-purple">${esc(q.assunto)}</span>
          <span class="badge">${q.tipo === 'CE' ? 'Certo ou Errado' : `Múltipla escolha (${q.alternativas.length})`}</span>
          ${q.banca ? `<span class="badge">Banca: ${esc(q.banca)}</span>` : ''}
          ${q.ano ? `<span class="badge">Ano: ${esc(q.ano)}</span>` : ''}
          ${q.source === 'custom' ? '<span class="badge badge-green">Minha questão</span>' : ''}
          ${q.exemplo ? '<span class="badge badge-amber">Exemplo</span>' : ''}
        </div>

        <div class="enunciado">${esc(q.enunciado)}</div>

        <div class="alt-list" id="alt-list">
          ${altsHtml}
        </div>

        ${commentHtml}

        <div class="quiz-footer">
          <div class="btn-row">
            <button class="btn btn-outline" id="btn-prev-q" ${session.index === 0 ? 'disabled' : ''}>← Anterior</button>
            <span class="kbd-hint">${alts.map((a) => a.letra).join('/')}${ans ? ' · Enter avança' : ' para responder'}</span>
          </div>
          <div class="btn-row">
            ${!ans && session.index < total - 1 ? `<button class="btn btn-ghost" id="btn-skip-q">Pular</button>` : ''}
            ${
              session.index < total - 1
                ? `<button class="btn btn-primary btn-lg" id="btn-next-q">${ans ? 'Próxima questão →' : 'Pular →'}</button>`
                : `<button class="btn btn-success btn-lg" id="btn-next-q">${respondidasAteAgora || ans ? 'Ver resumo da sessão ✓' : 'Ver resumo da sessão ✓'}</button>`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('#alt-list .alt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (session.answers[q.id]) return;
      const letra = btn.dataset.letra;
      recordAnswer(q, letra);
      session.answers[q.id] = { selected: letra, correct: letra === q.gabarito };
      renderQuestao(root, ctx);
      document.getElementById('comment-box')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  document.getElementById('btn-prev-q')?.addEventListener('click', () => {
    if (session.index > 0) {
      session.index--;
      renderQuestao(root, ctx);
    }
  });

  document.getElementById('btn-next-q')?.addEventListener('click', () => {
    if (session.index < total - 1) {
      session.index++;
      renderQuestao(root, ctx);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      finishSession();
      renderResumo(root, ctx);
    }
  });

  document.getElementById('btn-skip-q')?.addEventListener('click', () => {
    if (session.index < total - 1) {
      session.index++;
      renderQuestao(root, ctx);
    }
  });

  document.getElementById('btn-finish-early')?.addEventListener('click', () => {
    finishSession();
    renderResumo(root, ctx);
  });

  document.getElementById('btn-exit-quiz')?.addEventListener('click', () => {
    session = null;
    render(root, ctx);
  });

  document.getElementById('btn-back-summary')?.addEventListener('click', () => {
    session.index = -1;
    renderResumo(root, ctx);
  });

  // Cronômetro leve: atualiza só o texto, se limpa quando o elemento sai do DOM
  const startedAt = session.startedAt;
  const sessRef = session;
  const iv = setInterval(() => {
    const el = document.getElementById('quiz-live-timer');
    if (!el || session !== sessRef || session.finishedAt) {
      clearInterval(iv);
      return;
    }
    el.textContent = fmtDuration(Date.now() - startedAt);
  }, 1000);
}

function finishSession() {
  if (session && !session.finishedAt) session.finishedAt = Date.now();
}

function renderResumo(root, ctx) {
  if (!session) {
    renderSetup(root, ctx);
    return;
  }
  session.index = -1;
  finishSession();

  const respondidas = session.list.filter((q) => session.answers[q.id]);
  const totalResp = respondidas.length;
  const acertos = respondidas.filter((q) => session.answers[q.id].correct).length;
  const erros = totalResp - acertos;
  const acc = totalResp ? Math.round((acertos / totalResp) * 1000) / 10 : 0;
  const dur = (session.finishedAt || Date.now()) - session.startedAt;
  const erradasList = respondidas.filter((q) => !session.answers[q.id].correct);

  root.innerHTML = `
    <div class="quiz-shell">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Resumo da sessão</h2>
            <p class="card-sub">Todas as respostas já foram salvas no seu histórico e contam para o Dashboard.</p>
          </div>
          <span class="badge badge-purple">⏱ ${fmtDuration(dur)}</span>
        </div>
        <div class="grid-cards" style="margin-bottom:6px">
          <div class="stat-card"><div class="stat-label">Respondidas</div><div class="stat-value">${totalResp}</div><div class="stat-sub">de ${session.list.length} na sessão</div></div>
          <div class="stat-card green"><div class="stat-label">Acertos</div><div class="stat-value text-green">${acertos}</div></div>
          <div class="stat-card red"><div class="stat-label">Erros</div><div class="stat-value text-red">${erros}</div></div>
          <div class="stat-card purple"><div class="stat-label">Taxa de acerto</div><div class="stat-value" style="color:${accColor(acc, totalResp)}">${fmtPct(acc, totalResp)}</div></div>
        </div>
        <div class="btn-row" style="margin-top:18px">
          ${erradasList.length ? `<button class="btn btn-primary btn-lg" id="btn-refazer-sessao-erradas">Refazer ${erradasList.length} errada(s) desta sessão</button>` : `<span class="badge badge-green" style="font-size:.9rem;padding:8px 14px">🎉 Nenhum erro na sessão!</span>`}
          <button class="btn btn-outline btn-lg" id="btn-nova-selecao">Nova seleção de temas</button>
          <button class="btn btn-ghost btn-lg" id="btn-ir-dash">Ver Dashboard</button>
        </div>
      </div>

      ${
        erradasList.length
          ? `<div class="card">
              <h3 class="card-title" style="margin-bottom:12px">Questões que você errou (clique para revisar)</h3>
              ${erradasList
                .map((q) => {
                  const idxReal = session.list.indexOf(q);
                  const a = session.answers[q.id];
                  return `<div style="padding:12px 0;border-bottom:1px solid #f1f5f9">
                    <div style="font-size:.8rem;color:#64748b;margin-bottom:4px">${esc(q.materia)} · ${esc(q.assunto)}</div>
                    <div style="font-size:.92rem">${esc(q.enunciado.length > 200 ? q.enunciado.slice(0, 200) + '…' : q.enunciado)}</div>
                    <div style="font-size:.84rem;margin-top:6px">
                      <span class="text-red">Sua resposta: ${esc(a.selected)}</span> · <span class="text-green">Correta: ${esc(gabaritoTexto(q))}</span>
                    </div>
                    <button class="btn btn-sm btn-outline mt-1" style="margin-top:8px" data-review-index="${idxReal}">Revisar questão completa</button>
                  </div>`;
                })
                .join('')}
            </div>`
          : ''
      }
    </div>
  `;

  document.getElementById('btn-nova-selecao')?.addEventListener('click', () => {
    session = null;
    renderSetup(root, ctx);
  });
  document.getElementById('btn-ir-dash')?.addEventListener('click', () => {
    session = null;
    ctx.navigate('dashboard');
  });
  document.getElementById('btn-refazer-sessao-erradas')?.addEventListener('click', () => {
    const list = erradasList;
    session = { list, index: 0, answers: {}, startedAt: Date.now(), finishedAt: null };
    render(root, ctx);
  });
  root.querySelectorAll('[data-review-index]').forEach((b) => {
    b.addEventListener('click', () => {
      session.index = Number(b.dataset.reviewIndex);
      renderQuestao(root, ctx);
    });
  });
}

// Atalhos de teclado durante a sessão (teclas 1-5, A-E, C/E e Enter)
document.addEventListener('keydown', (e) => {
  if (!session || session.index < 0 || session.finishedAt) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const appRoot = document.getElementById('app');
  if (!appRoot || !appRoot.querySelector('[data-quiz-active="1"]')) return;

  const q = session.list[session.index];
  const ans = session.answers[q.id];
  if (!ans) {
    const k = e.key.toUpperCase();
    let letra = null;
    if (/^[1-8]$/.test(k)) letra = letterAt(Number(k) - 1);
    else if (/^[A-H]$/.test(k)) letra = k;
    if (letra) {
      const btn = appRoot.querySelector(`#alt-list .alt-btn[data-letra="${letra}"]`);
      if (btn) {
        e.preventDefault();
        btn.click();
      }
    }
  } else if (e.key === 'Enter') {
    const next = document.getElementById('btn-next-q');
    if (next) {
      e.preventDefault();
      next.click();
    }
  }
});
