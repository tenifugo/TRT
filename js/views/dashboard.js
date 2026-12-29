import {
  getVisibleAnswers,
  hasDemoData,
  removeDemoData,
  generateDemoData,
  getState,
  setHideExamples,
  getHideExamples,
} from '../store.js';
import { isSupabaseConfigured } from '../supabase.js';
import { summarize, filterPeriod, dailySeries, weeklySeries } from '../stats.js';
import { buildStatusMap } from '../questions.js';
import { esc, fmtPct, fmtPctAlways, accColor, toast } from '../ui.js';

let period = 30; // 7, 30, 90 ou 0 (todo período)
let temaBusca = '';
let temaGrupo = ''; // '' | 'gerais' | 'especificos'
let temaOrdem = 'materia'; // 'materia' | 'menorTaxa' | 'maisEstudado'
let expanded = new Set();

function niceMax(v) {
  if (v <= 5) return 5;
  if (v <= 10) return 10;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const nice = n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * pow;
}

function barChartSvg(items) {
  const W = 760;
  const H = 252;
  const pad = { t: 28, r: 16, b: 36, l: 40 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const maxVal = niceMax(Math.max(0, ...items.map((d) => d.total)));
  const slotW = plotW / items.length;
  const barW = Math.min(28, Math.max(3, slotW * 0.64));
  const labelEvery = Math.max(1, Math.ceil(items.length / 12));

  let grid = '';
  for (let k = 0; k <= 4; k++) {
    const val = Math.round((maxVal * k) / 4);
    const y = pad.t + plotH - (plotH * k) / 4;
    grid += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" stroke="${k === 0 ? '#cbd5e1' : '#eef2f7'}" stroke-width="1"/>`;
    grid += `<text x="${pad.l - 7}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="#94a3b8">${val}</text>`;
  }

  let bars = '';
  items.forEach((d, i) => {
    const cx = pad.l + slotW * (i + 0.5);
    const x = cx - barW / 2;
    const cH = d.total ? (d.correct / maxVal) * plotH : 0;
    const wH = d.total ? (d.wrong / maxVal) * plotH : 0;
    const yGreen = pad.t + plotH - cH;
    const yRed = yGreen - wH;
    const tip = `${esc(d.label)} — ${d.total} questões: ${d.correct} acertos, ${d.wrong} erros (${fmtPctAlways(d.accuracy)} de acerto)`;

    bars += `<g style="cursor: default"><title>${tip}</title>`;
    bars += `<rect x="${pad.l + slotW * i}" y="${pad.t}" width="${slotW}" height="${plotH}" fill="transparent"/>`;
    if (cH > 0) bars += `<rect x="${x.toFixed(1)}" y="${yGreen.toFixed(1)}" width="${barW.toFixed(1)}" height="${cH.toFixed(1)}" fill="#16a34a" rx="1.5"/>`;
    if (wH > 0) bars += `<rect x="${x.toFixed(1)}" y="${yRed.toFixed(1)}" width="${barW.toFixed(1)}" height="${wH.toFixed(1)}" fill="#ef4444" rx="1.5"/>`;
    if (d.total > 0 && slotW >= 17) {
      bars += `<text x="${cx.toFixed(1)}" y="${(yRed - 5).toFixed(1)}" text-anchor="middle" font-size="9" font-weight="600" fill="${accColor(d.accuracy, d.total)}">${Math.round(d.accuracy)}%</text>`;
    }
    if (i % labelEvery === 0 || i === items.length - 1) {
      const lbl = esc(d.shortLabel || d.label);
      bars += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="#64748b">${lbl}</text>`;
    }
    bars += `</g>`;
  });

  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="Gráfico de evolução de desempenho">${grid}${bars}</svg>`;
}

function donutSvg(s) {
  const r = 58;
  const cx = 80;
  const cy = 80;
  const C = 2 * Math.PI * r;
  let circles = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="20"/>`;

  if (s.total > 0) {
    const f = s.correct / s.total;
    if (s.correct > 0) {
      circles += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#16a34a" stroke-width="20" stroke-dasharray="${(f * C).toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
    }
    if (s.wrong > 0) {
      circles += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#ef4444" stroke-width="20" stroke-dasharray="${((s.wrong / s.total) * C).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-f * C).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"/>`;
    }
  }

  const center = s.total
    ? `<text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="22" font-weight="800" fill="#0f172a">${fmtPctAlways(s.accuracy)}</text><text x="${cx}" y="${cy + 17}" text-anchor="middle" font-size="11" fill="#64748b">de acerto</text>`
    : `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="13" fill="#94a3b8">sem dados</text>`;

  return `<svg viewBox="0 0 160 160" width="152" height="152" role="img" aria-label="Gráfico de pizza de acertos e erros">${circles}${center}</svg>`;
}

function getTemaRows(answersPeriod, banco) {
  const st = getState();
  const catMaterias = st.catalogo.materias || [];
  const grupoByMateria = new Map(catMaterias.map((m) => [m.nome, m.grupo]));

  // Estatísticas por (materia -> assunto) a partir das respostas
  const statPorMateria = new Map();
  const statPorAssunto = new Map();
  for (const ev of answersPeriod) {
    if (!statPorMateria.has(ev.materia)) statPorMateria.set(ev.materia, []);
    statPorMateria.get(ev.materia).push(ev);

    const key = `${ev.materia}\u0001${ev.assunto}`;
    if (!statPorAssunto.has(key)) statPorAssunto.set(key, []);
    statPorAssunto.get(key).push(ev);
  }

  const bancoPorMateria = new Map();
  for (const q of banco) {
    if (getHideExamples() && q.exemplo) continue;
    if (!bancoPorMateria.has(q.materia)) bancoPorMateria.set(q.materia, []);
    bancoPorMateria.get(q.materia).push(q);
  }

  // Matérias exibidas: todas do catálogo + extras encontradas no banco ou nas respostas
  const nomesMaterias = new Set(catMaterias.map((m) => m.nome));
  for (const k of bancoPorMateria.keys()) nomesMaterias.add(k);
  for (const k of statPorMateria.keys()) nomesMaterias.add(k);

  const buscaNorm = temaBusca.trim().toLowerCase();

  let rows = [...nomesMaterias].map((nome) => {
    const evs = statPorMateria.get(nome) || [];
    const s = summarize(evs);
    const qs = bancoPorMateria.get(nome) || [];
    const assuntosBanco = new Map();
    for (const q of qs) assuntosBanco.set(q.assunto, (assuntosBanco.get(q.assunto) || 0) + 1);

    const assuntoNomes = new Set(assuntosBanco.keys());
    for (const ev of evs) assuntoNomes.add(ev.assunto);

    const assuntos = [...assuntoNomes].map((aNome) => {
      const aEvs = statPorAssunto.get(`${nome}\u0001${aNome}`) || [];
      return {
        nome: aNome,
        stats: summarize(aEvs),
        qtdBanco: assuntosBanco.get(aNome) || 0,
      };
    });

    return {
      nome,
      grupo: grupoByMateria.get(nome) || 'especificos',
      stats: s,
      qtdBanco: qs.length,
      assuntos,
    };
  });

  if (temaGrupo) rows = rows.filter((r) => r.grupo === temaGrupo);
  if (buscaNorm) {
    rows = rows
      .map((r) => {
        if (r.nome.toLowerCase().includes(buscaNorm)) return r;
        const assFiltrados = r.assuntos.filter((a) => a.nome.toLowerCase().includes(buscaNorm));
        return assFiltrados.length ? { ...r, assuntos: assFiltrados, _forceOpen: true } : null;
      })
      .filter(Boolean);
  }

  rows.sort((a, b) => {
    if (temaOrdem === 'menorTaxa') {
      const aAtiva = a.stats.total > 0 ? 0 : 1;
      const bAtiva = b.stats.total > 0 ? 0 : 1;
      if (aAtiva !== bAtiva) return aAtiva - bAtiva;
      if (a.stats.accuracy !== b.stats.accuracy) return a.stats.accuracy - b.stats.accuracy;
      return b.stats.total - a.stats.total;
    }
    if (temaOrdem === 'maisEstudado') {
      if (b.stats.total !== a.stats.total) return b.stats.total - a.stats.total;
      return b.qtdBanco - a.qtdBanco;
    }
    // ordem padrão: gerais antes de específicas, depois ordem do catálogo
    const idxA = catMaterias.findIndex((m) => m.nome === a.nome);
    const idxB = catMaterias.findIndex((m) => m.nome === b.nome);
    const ia = idxA === -1 ? 999 : idxA;
    const ib = idxB === -1 ? 999 : idxB;
    return ia - ib || a.nome.localeCompare(b.nome, 'pt-BR');
  });

  return rows;
}

function renderTemaRows(rows) {
  if (!rows.length) {
    return `<div class="empty-state"><h3>Nenhum tema encontrado para esse filtro</h3></div>`;
  }

  return rows
    .map((r) => {
      const isOpen = expanded.has(r.nome) || Boolean(r._forceOpen);
      const s = r.stats;
      const barColor = accColor(s.accuracy, s.total);
      const assuntosHtml = isOpen
        ? `<div class="assunto-list">
            ${r.assuntos
              .map((a) => {
                const as = a.stats;
                return `<div class="assunto-row">
                  <div>
                    <div>${esc(a.nome)}</div>
                    <div class="materia-stats-text">${a.qtdBanco} questão(ões) na banca</div>
                  </div>
                  <div class="assunto-bar-col">
                    <div class="bar-stack"><div class="bar-correct" style="width:${as.total ? (as.correct / as.total) * 100 : 0}%"></div><div class="bar-wrong" style="width:${as.total ? (as.wrong / as.total) * 100 : 0}%"></div></div>
                  </div>
                  <div class="hide-sm" style="font-size:.82rem">
                    <span class="text-green">${as.correct}✓</span> · <span class="text-red">${as.wrong}✗</span>
                    <div class="materia-stats-text">${as.total} respondidas</div>
                  </div>
                  <div style="font-weight:700;color:${accColor(as.accuracy, as.total)}">${fmtPct(as.accuracy, as.total)}</div>
                  <div><button class="btn btn-sm btn-outline-primary" data-treinar-materia="${esc(r.nome)}" data-treinar-assunto="${esc(a.nome)}" ${a.qtdBanco === 0 ? 'disabled title="Sem questões deste assunto no banco"' : ''}>Treinar</button></div>
                </div>`;
              })
              .join('')}
            <div style="padding-top:8px;font-size:.8rem;color:#64748b">
              Não achou o assunto? <a href="#banco" data-cadastrar-materia="${esc(r.nome)}">Cadastre questões desta matéria no Meu Banco →</a>
            </div>
          </div>`
        : '';

      return `<div class="materia-item">
        <div class="materia-head" data-toggle-materia="${esc(r.nome)}" role="button" tabindex="0" aria-expanded="${isOpen}">
          <div class="materia-name">
            <span class="chevron">${isOpen ? '▾' : '▸'}</span>
            <span>${esc(r.nome)}</span>
            ${r.qtdBanco === 0 ? '<span class="badge badge-amber">sem questões no banco</span>' : ''}
          </div>
          <div class="materia-bar-col">
            <div class="bar-stack"><div class="bar-correct" style="width:${s.total ? (s.correct / s.total) * 100 : 0}%"></div><div class="bar-wrong" style="width:${s.total ? (s.wrong / s.total) * 100 : 0}%"></div></div>
            <div class="materia-stats-text">${r.qtdBanco} questões disponíveis</div>
          </div>
          <div class="hide-md" style="font-size:.84rem">
            <span class="text-green" style="font-weight:600">${s.correct} acertos</span><br/>
            <span class="text-red" style="font-weight:600">${s.wrong} erros</span>
          </div>
          <div style="font-weight:800;font-size:1.05rem;color:${barColor}" title="${s.total} respostas no período selecionado">
            ${fmtPct(s.accuracy, s.total)}
            <div class="materia-stats-text" style="font-weight:400">${s.total} resp.</div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-sm btn-primary" data-treinar-materia="${esc(r.nome)}" ${r.qtdBanco === 0 ? 'disabled' : ''}>Treinar</button>
          </div>
        </div>
        ${assuntosHtml}
      </div>`;
    })
    .join('');
}

export function render(root, ctx) {
  const st = getState();
  const allAnswers = getVisibleAnswers();
  const daysPeriod = period || null;
  const answersPeriod = filterPeriod(allAnswers, daysPeriod);
  const s = summarize(answersPeriod);
  const distinctIds = new Set(answersPeriod.map((e) => e.question_id)).size;
  const wrongPct = s.total ? Math.round((s.wrong / s.total) * 1000) / 10 : 0;

  const usarDiario = period === 7 || period === 30;
  const chartItems = usarDiario
    ? dailySeries(allAnswers, period).map((d) => ({ ...d, shortLabel: d.label }))
    : weeklySeries(allAnswers, period === 90 ? 13 : 26).map((w) => ({
        ...w,
        shortLabel: w.label.slice(0, 5),
        label: `Semana ${w.label}`,
      }));

  const semanas = weeklySeries(allAnswers, 8).reverse();
  const diasRecentes = dailySeries(allAnswers, 14).reverse();

  const bancoAtual = ctx.getBankQuestions ? ctx.getBankQuestions() : [];
  const temaRows = getTemaRows(answersPeriod, bancoAtual);

  const loggedIn = Boolean(st.user);
  const sbConfigured = isSupabaseConfigured();

  let cloudBanner = '';
  if (!loggedIn) {
    cloudBanner = `<div class="alert alert-info">
      <div>
        <strong>☁️ Modo Local ativo.</strong> Suas respostas ficam salvas neste navegador. Você escolheu sincronização em nuvem — basta criar um projeto gratuito no Supabase e entrar com sua conta.
      </div>
      <button class="btn btn-sm btn-primary" id="btn-ir-conta">Configurar nuvem / Entrar</button>
    </div>`;
  } else if (st.lastSyncError) {
    cloudBanner = `<div class="alert alert-error">
      <div><strong>Falha na última sincronização:</strong> ${esc(st.lastSyncError)}</div>
      <button class="btn btn-sm btn-outline" id="btn-ir-conta">Ver Conta e Nuvem</button>
    </div>`;
  }

  const demoBanner = hasDemoData()
    ? `<div class="alert alert-warn">
        <div><strong>Dados de demonstração ativos.</strong> O gráfico inclui respostas fictícias geradas para você avaliar o painel (elas nunca são enviadas ao Supabase).</div>
        <button class="btn btn-sm btn-outline" id="btn-remover-demo">Remover demonstração</button>
      </div>`
    : '';

  root.innerHTML = `
    ${cloudBanner}
    ${demoBanner}

    <div class="card" style="padding:14px 20px">
      <div class="card-header" style="margin-bottom:0">
        <div>
          <strong style="font-size:1.02rem">Visão geral do desempenho</strong>
          <p class="card-sub">Filtro por período aplicado aos indicadores, gráficos e desempenho por matéria.</p>
        </div>
        <div class="btn-row">
          <div class="seg-group" id="period-seg">
            <button class="seg-btn ${period === 7 ? 'active' : ''}" data-period="7">7 dias</button>
            <button class="seg-btn ${period === 30 ? 'active' : ''}" data-period="30">30 dias</button>
            <button class="seg-btn ${period === 90 ? 'active' : ''}" data-period="90">90 dias</button>
            <button class="seg-btn ${period === 0 ? 'active' : ''}" data-period="0">Tudo</button>
          </div>
          ${
            !hasDemoData()
              ? `<button class="btn btn-sm btn-outline" id="btn-gerar-demo" title="Preenche últimos 28 dias com respostas fictícias só para visualizar os gráficos">Gerar demonstração</button>`
              : ''
          }
        </div>
      </div>
    </div>

    <div class="grid-cards">
      <div class="stat-card">
        <div class="stat-label">Respostas no período</div>
        <div class="stat-value">${s.total}</div>
        <div class="stat-sub">${distinctIds} questão(ões) diferente(s)</div>
      </div>
      <div class="stat-card green">
        <div class="stat-label">Questões acertadas</div>
        <div class="stat-value text-green">${s.correct}</div>
        <div class="stat-sub">${fmtPct(s.accuracy, s.total)} dos acertos sobre respostas</div>
      </div>
      <div class="stat-card red">
        <div class="stat-label">Questões erradas</div>
        <div class="stat-value text-red">${s.wrong}</div>
        <div class="stat-sub">${fmtPct(wrongPct, s.total)} das respostas no período</div>
      </div>
      <div class="stat-card purple">
        <div class="stat-label">Taxa de acertos</div>
        <div class="stat-value" style="color:${accColor(s.accuracy, s.total)}">${fmtPct(s.accuracy, s.total)}</div>
        <div class="progress" style="margin-top:8px"><div class="progress-bar" style="width:${s.accuracy}%;background:${accColor(s.accuracy, s.total)}"></div></div>
      </div>
    </div>

    ${
      allAnswers.length === 0
        ? `<div class="card">
            <div class="empty-state">
              <div class="empty-icon">📊</div>
              <h3>Seu histórico ainda está zerado</h3>
              <p>Comece a resolver questões para ver acertos, erros e evolução diária e semanal — ou gere dados de demonstração para conhecer o painel.</p>
              <div class="btn-row" style="justify-content:center;margin-top:12px">
                <button class="btn btn-primary btn-lg" id="empty-start-treino">Começar a treinar agora</button>
                <button class="btn btn-outline" id="empty-gen-demo">Preencher com demonstração (28 dias)</button>
              </div>
            </div>
          </div>`
        : ''
    }

    <div class="grid-2-1">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">${usarDiario ? `Evolução diária (últimos ${period} dias)` : period === 90 ? 'Evolução semanal (últimos 90 dias)' : 'Evolução semanal (últimas 26 semanas)'}</h2>
            <p class="card-sub">Barras empilhadas por dia/semana — passe o mouse para ver os números.</p>
          </div>
        </div>
        <div class="btn-row" style="gap:16px;margin-bottom:8px;font-size:.82rem">
          <span><span class="dot dot-green" style="background:#16a34a"></span> Acertos</span>
          <span><span class="dot" style="background:#ef4444"></span> Erros</span>
          <span class="text-muted">% acima da barra = taxa de acerto</span>
        </div>
        ${barChartSvg(chartItems)}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Acertos vs. Erros</h2>
            <p class="card-sub">${period ? `Últimos ${period} dias` : 'Todo o histórico'}</p>
          </div>
        </div>
        <div class="donut-box">
          ${donutSvg(s)}
          <div>
            <div class="legend-item"><span class="dot" style="background:#16a34a"></span><div><strong>${s.correct}</strong> acertos <span class="text-muted">(${fmtPct(s.accuracy, s.total)})</span></div></div>
            <div class="legend-item"><span class="dot" style="background:#ef4444"></span><div><strong>${s.wrong}</strong> erros <span class="text-muted">(${fmtPct(wrongPct, s.total)})</span></div></div>
            <div class="legend-item"><span class="dot dot-gray"></span><div><strong>${s.total}</strong> respostas totais</div></div>
          </div>
        </div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Histórico semanal</h2>
            <p class="card-sub">Últimas 8 semanas (segunda a domingo)</p>
          </div>
        </div>
        <div class="week-row week-head">
          <span>Semana</span><span class="wk-bar">Proporção acertos/erros</span><span>Resp.</span><span>A / E</span><span>Taxa</span>
        </div>
        ${semanas
          .map(
            (w) => `<div class="week-row" style="${w.isCurrent ? 'background:#f8fbff;font-weight:600' : ''}">
              <span>${w.isCurrent ? '<span class="badge badge-blue" style="margin-right:4px">atual</span>' : ''}${esc(w.label)}</span>
              <div class="wk-bar">
                <div class="bar-stack" title="${w.correct} acertos e ${w.wrong} erros">
                  <div class="bar-correct" style="width:${w.total ? (w.correct / w.total) * 100 : 0}%"></div>
                  <div class="bar-wrong" style="width:${w.total ? (w.wrong / w.total) * 100 : 0}%"></div>
                </div>
              </div>
              <span>${w.total}</span>
              <span><span class="text-green">${w.correct}</span> / <span class="text-red">${w.wrong}</span></span>
              <span style="color:${accColor(w.accuracy, w.total)}">${fmtPct(w.accuracy, w.total)}</span>
            </div>`
          )
          .join('')}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Histórico dos dias anteriores</h2>
            <p class="card-sub">Últimos 14 dias (mais recentes primeiro)</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table" style="font-size:.84rem">
            <thead><tr><th>Dia</th><th>Resp.</th><th>Acertos</th><th>Erros</th><th>Taxa</th></tr></thead>
            <tbody>
              ${diasRecentes
                .map((d, i) => {
                  const [y, m, dd] = d.key.split('-');
                  return `<tr style="${i === 0 ? 'background:#f8fbff;font-weight:600' : ''}">
                    <td>${dd}/${m}${i === 0 ? ' <span class="badge badge-blue" style="font-size:.65rem">hoje</span>' : ''}</td>
                    <td>${d.total}</td>
                    <td class="text-green">${d.correct}</td>
                    <td class="text-red">${d.wrong}</td>
                    <td style="color:${accColor(d.accuracy, d.total)};font-weight:600">${fmtPct(d.accuracy, d.total)}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Menu de estudo por tema e desempenho por matéria/assunto</h2>
          <p class="card-sub">Clique na matéria para abrir os assuntos. Use "Treinar" para iniciar uma sessão direto daquele tema (${period ? `taxas dos últimos ${period} dias` : 'taxas de todo o período'}).</p>
        </div>
        <label class="check-label" title="Ocultar as questões marcadas como exemplo do banco inicial">
          <input type="checkbox" id="chk-hide-examples" ${getHideExamples() ? 'checked' : ''} /> Ocultar exemplos iniciais
        </label>
      </div>
      <div class="tema-toolbar">
        <input type="search" id="tema-busca" placeholder="Buscar matéria ou assunto…" value="${esc(temaBusca)}" />
        <select id="tema-grupo" style="width:auto">
          <option value="" ${temaGrupo === '' ? 'selected' : ''}>Todos os grupos</option>
          <option value="gerais" ${temaGrupo === 'gerais' ? 'selected' : ''}>Conhecimentos Gerais</option>
          <option value="especificos" ${temaGrupo === 'especificos' ? 'selected' : ''}>Conhecimentos Específicos — TI</option>
        </select>
        <select id="tema-ordem" style="width:auto">
          <option value="materia" ${temaOrdem === 'materia' ? 'selected' : ''}>Ordem do edital</option>
          <option value="menorTaxa" ${temaOrdem === 'menorTaxa' ? 'selected' : ''}>Menor taxa de acerto primeiro</option>
          <option value="maisEstudado" ${temaOrdem === 'maisEstudado' ? 'selected' : ''}>Mais estudadas primeiro</option>
        </select>
        <div class="btn-row" style="margin-left:auto">
          <button class="btn btn-sm btn-ghost" id="btn-expand-all">Expandir todas</button>
          <button class="btn btn-sm btn-ghost" id="btn-collapse-all">Recolher</button>
        </div>
      </div>
      <div id="tema-rows-container">
        ${renderTemaRows(temaRows)}
      </div>
    </div>
  `;

  // Eventos
  root.querySelectorAll('[data-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      period = Number(btn.dataset.period);
      render(root, ctx);
    });
  });

  const rerenderTemaOnly = () => {
    const rows = getTemaRows(answersPeriod, bancoAtual);
    const box = document.getElementById('tema-rows-container');
    if (box) box.innerHTML = renderTemaRows(rows);
  };

  const buscaEl = document.getElementById('tema-busca');
  buscaEl?.addEventListener('input', () => {
    temaBusca = buscaEl.value;
    rerenderTemaOnly();
  });

  document.getElementById('tema-grupo')?.addEventListener('change', (e) => {
    temaGrupo = e.target.value;
    rerenderTemaOnly();
  });
  document.getElementById('tema-ordem')?.addEventListener('change', (e) => {
    temaOrdem = e.target.value;
    rerenderTemaOnly();
  });
  document.getElementById('btn-expand-all')?.addEventListener('click', () => {
    temaRows.forEach((r) => expanded.add(r.nome));
    rerenderTemaOnly();
  });
  document.getElementById('btn-collapse-all')?.addEventListener('click', () => {
    expanded.clear();
    rerenderTemaOnly();
  });
  document.getElementById('chk-hide-examples')?.addEventListener('change', (e) => {
    setHideExamples(e.target.checked);
    render(root, ctx);
  });

  root.addEventListener('click', (e) => {
    const treinoBtn = e.target.closest('[data-treinar-materia]');
    if (treinoBtn && !treinoBtn.disabled) {
      e.stopPropagation();
      const materia = treinoBtn.dataset.treinarMateria;
      const assunto = treinoBtn.dataset.treinarAssunto || '';
      ctx.treinarMateria(materia, assunto);
      return;
    }

    const toggleHead = e.target.closest('[data-toggle-materia]');
    if (toggleHead && !e.target.closest('button')) {
      const m = toggleHead.dataset.toggleMateria;
      if (expanded.has(m)) expanded.delete(m);
      else expanded.add(m);
      rerenderTemaOnly();
      return;
    }

    const cadLink = e.target.closest('[data-cadastrar-materia]');
    if (cadLink) {
      e.preventDefault();
      ctx.irParaBanco(cadLink.dataset.cadastrarMateria);
    }
  });

  document.getElementById('btn-ir-conta')?.addEventListener('click', () => ctx.navigate('conta'));
  document.getElementById('btn-remover-demo')?.addEventListener('click', () => {
    removeDemoData();
    toast('Dados de demonstração removidos.', 'success');
    render(root, ctx);
  });

  const gerarDemo = () => {
    try {
      const n = generateDemoData(28);
      toast(`Demonstração gerada: ${n} respostas distribuídas nos últimos 28 dias.`, 'success');
      render(root, ctx);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  document.getElementById('btn-gerar-demo')?.addEventListener('click', gerarDemo);
  document.getElementById('empty-gen-demo')?.addEventListener('click', gerarDemo);
  document.getElementById('empty-start-treino')?.addEventListener('click', () => ctx.navigate('treinar'));
}
