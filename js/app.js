import { initStore, subscribe, getState, getQuestions, syncNow } from './store.js';
import { isSupabaseConfigured } from './supabase.js';
import { CONFIG } from './config.js';
import { esc, toast } from './ui.js';

import * as dashboardView from './views/dashboard.js';
import * as treinarView from './views/treinar.js';
import * as bancoView from './views/banco.js';
import * as contaView from './views/conta.js';

const ROUTES = {
  dashboard: { title: 'Dashboard — Meu Desempenho', view: dashboardView },
  treinar: { title: 'Treinar Questões', view: treinarView },
  banco: { title: 'Meu Banco de Questões', view: bancoView },
  conta: { title: 'Conta e Sincronização em Nuvem', view: contaView },
};

let currentRoute = 'dashboard';

function closeMobileMenu() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('backdrop').classList.remove('show');
}

function getRouteFromHash() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').split('?')[0].trim();
  return ROUTES[raw] ? raw : 'dashboard';
}

export function navigate(route) {
  const target = ROUTES[route] ? route : 'dashboard';
  closeMobileMenu();
  if (window.location.hash === `#${target}`) {
    renderCurrent();
  } else {
    window.location.hash = target;
  }
}

function renderTopbarActions() {
  const box = document.getElementById('topbar-actions');
  if (currentRoute === 'dashboard') {
    box.innerHTML = `<button class="btn btn-primary btn-sm" id="tb-go-treinar">▶ Treinar agora</button>`;
    document.getElementById('tb-go-treinar').addEventListener('click', () => navigate('treinar'));
  } else if (currentRoute === 'treinar') {
    box.innerHTML = `<button class="btn btn-outline btn-sm btn-optional" id="tb-go-banco">+ Cadastrar questão</button>`;
    document.getElementById('tb-go-banco').addEventListener('click', () => {
      bancoView.abrirCadastroParaMateria('');
      navigate('banco');
    });
  } else if (currentRoute === 'banco') {
    box.innerHTML = `<button class="btn btn-primary btn-sm" id="tb-new-q">+ Nova questão</button>`;
    document.getElementById('tb-new-q').addEventListener('click', () => {
      bancoView.abrirCadastroParaMateria('');
      renderCurrent();
    });
  } else {
    box.innerHTML = `<button class="btn btn-outline btn-sm" id="tb-go-dash">← Voltar ao painel</button>`;
    document.getElementById('tb-go-dash').addEventListener('click', () => navigate('dashboard'));
  }
}

function updateSidebar() {
  const st = getState();
  const navCount = document.getElementById('nav-bank-count');
  if (navCount) navCount.textContent = String(getQuestions().length);

  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.route === currentRoute);
  });

  const dot = document.getElementById('side-sync-dot');
  const label = document.getElementById('side-sync-label');
  dot.className = 'dot';

  if (st.user && isSupabaseConfigured()) {
    if (st.syncing) {
      dot.classList.add('dot-yellow');
      label.textContent = 'Sincronizando…';
    } else if (st.lastSyncError) {
      dot.classList.add('dot-red');
      label.textContent = 'Falha na nuvem (ver)';
    } else {
      dot.classList.add('dot-green');
      label.textContent = 'Nuvem ativa (clique)';
    }
  } else if (isSupabaseConfigured()) {
    dot.classList.add('dot-yellow');
    label.textContent = 'Entrar na nuvem';
  } else {
    dot.classList.add('dot-gray');
    label.textContent = 'Modo local (navegador)';
  }

  const info = document.getElementById('side-footer-info');
  info.innerHTML = st.user
    ? `Logado como <strong style="color:#e2e8f0">${esc(st.user.email.split('@')[0])}</strong><br/>${esc(CONFIG.concursoNome || 'TRT-MG')}`
    : `Dados salvos neste navegador<br/>${esc(CONFIG.concursoNome || 'TRT-MG')}`;

  renderLoadErrorsBanner();
}

function renderLoadErrorsBanner() {
  const box = document.getElementById('load-errors-banner');
  const st = getState();
  if (!st.loadErrors.length || currentRoute === 'banco') {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `<div style="padding:14px 26px 0;max-width:1440px;margin:0 auto">
    <div class="alert alert-warn" style="margin-bottom:0;padding:8px 12px;font-size:.82rem">
      <div>⚠️ ${st.loadErrors.length} aviso(s) ao carregar arquivos de <code>data/questoes/</code> (o restante do banco funciona normalmente).</div>
      <button class="btn btn-sm btn-outline" id="btn-ver-load-errors">Ver detalhes no Meu Banco</button>
    </div>
  </div>`;
  document.getElementById('btn-ver-load-errors')?.addEventListener('click', () => {
    bancoView.abrirExplorar();
    navigate('banco');
  });
}

const ctx = {
  navigate,
  refresh: () => renderCurrent(),
  refreshSidebar: () => updateSidebar(),
  getBankQuestions: () => getQuestions(),
  treinarMateria: (materia, assunto = '') => {
    treinarView.pedirTreino({ materia, assunto });
    closeMobileMenu();
    if (window.location.hash === '#treinar') renderCurrent();
    else window.location.hash = 'treinar';
  },
  irParaBanco: (materia) => {
    bancoView.abrirCadastroParaMateria(materia);
    closeMobileMenu();
    if (window.location.hash === '#banco') renderCurrent();
    else window.location.hash = 'banco';
  },
};

function renderCurrent() {
  const st = getState();
  if (!st.ready) return;
  currentRoute = getRouteFromHash();
  const routeInfo = ROUTES[currentRoute];

  document.getElementById('topbar-title').textContent = routeInfo.title;
  updateSidebar();
  renderTopbarActions();
  renderLoadErrorsBanner();
  closeMobileMenu();

  const root = document.getElementById('app');
  root.scrollTop = 0;
  window.scrollTo(0, 0);
  routeInfo.view.render(root, ctx);
}

async function start() {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.route));
  });

  document.getElementById('side-sync-btn')?.addEventListener('click', () => navigate('conta'));
  document.getElementById('hamburger-btn')?.addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('backdrop').classList.toggle('show');
  });
  document.getElementById('backdrop')?.addEventListener('click', closeMobileMenu);

  window.addEventListener('hashchange', () => renderCurrent());

  subscribe((type) => {
    updateSidebar();
    if (type === 'answers' && currentRoute === 'dashboard') {
      const activeTag = document.activeElement?.id || '';
      if (!['tema-busca', 'tema-grupo', 'tema-ordem'].includes(activeTag)) renderCurrent();
    }
  });

  try {
    await initStore();
    renderCurrent();
  } catch (err) {
    console.error(err);
    document.getElementById('app').innerHTML = `<div class="alert alert-error"><div><strong>Erro ao iniciar a aplicação:</strong> ${esc(err.message)}<br/><span style="font-size:.84rem">Abra via servidor HTTP (ex.: <code>iniciar-local.bat</code> ou <code>python -m http.server 8000</code>) e não diretamente pelo arquivo file://.</span></div></div>`;
  }
}

start();
