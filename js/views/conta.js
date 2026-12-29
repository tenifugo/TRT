import {
  getState,
  getGuestAnswerCount,
  login,
  registerAccount,
  logout,
  syncNow,
  reconnectSupabase,
  moveGuestAnswersToAccount,
  clearMyHistory,
  exportBackup,
  importBackup,
} from '../store.js';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  clearSupabaseConfigOverride,
  isSupabaseConfigured,
} from '../supabase.js';
import { CONFIG } from '../config.js';
import { esc, toast, downloadJson, copyText } from '../ui.js';

let schemaSqlCache = '';

function formatDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR');
  } catch {
    return iso;
  }
}

export function render(root, ctx) {
  const st = getState();
  const cfg = getSupabaseConfig();
  const sbOk = isSupabaseConfigured();
  const hasLocalOverride = (() => {
    try { return localStorage.getItem('trt_sb_config_v1') !== null; } catch { return false; }
  })();
  const guestCount = getGuestAnswerCount();

  root.innerHTML = `
    ${!sbOk ? `<div class="alert alert-warn">
      <div><strong>☁️ Nuvem ainda não conectada — você está no Modo Local.</strong><br/>
      Suas respostas já são salvas neste navegador normalmente. Para treinar de qualquer dispositivo com sua conta, siga os 4 passos abaixo (leva ~3 minutos e é gratuito).</div>
    </div>` : st.user ? `<div class="alert alert-success">
      <div><strong>✔ Conectado como ${esc(st.user.email)}</strong> — suas respostas são salvas localmente e sincronizadas com o Supabase.</div>
    </div>` : `<div class="alert alert-info">
      <div><strong>Supabase configurado, mas você não está logado.</strong> Entre na sua conta abaixo ou crie uma conta nova para ativar a sincronização entre dispositivos.</div>
    </div>`}

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">1. Conexão com o Supabase (nuvem)</h2>
            <p class="card-sub">Projeto gratuito do Supabase — banco PostgreSQL com login e segurança por usuário (RLS).</p>
          </div>
          <span class="badge ${sbOk ? 'badge-green' : 'badge-amber'}">${sbOk ? 'Credenciais preenchidas' : 'Sem credenciais'}</span>
        </div>

        <details class="help-details" ${sbOk ? '' : 'open'}>
          <summary>📖 Passo a passo para ativar o Supabase (clique para abrir)</summary>
          <ol style="margin:10px 0 10px 20px;padding:0;font-size:.88rem;line-height:1.7">
            <li>Entre em <a href="https://supabase.com" target="_blank" rel="noopener">supabase.com</a> → <strong>Start your project</strong> → crie um projeto gratuito (guarde a senha do banco). Espere ~2 minutos até ficar <em>Active</em>.</li>
            <li>No menu lateral, vá em <strong>SQL Editor</strong> → <strong>New query</strong> → clique abaixo em <em>"Carregar / ver supabase/schema.sql"</em>, copie o SQL, cole lá e clique em <strong>Run</strong>.<br/>
              <button class="btn btn-sm btn-outline-primary" id="btn-load-sql" style="margin-top:6px">Carregar / ver supabase/schema.sql</button>
            </li>
            <li><strong>Login sem burocracia de e-mail (recomendado para uso pessoal):</strong> em <strong>Authentication → Sign In / Providers → Email</strong> (no painel atual: <em>Authentication → Providers → Email</em>), desative <strong>Confirm email</strong> e salve. Assim você cria sua conta com e-mail e senha e entra na hora, sem precisar confirmar e-mail SMTP.</li>
            <li>Copie as chaves do projeto em <strong>Project Settings → API</strong> (ou <strong>Connect</strong> → aba App Frameworks):
              <ul style="margin:4px 0 4px 18px;padding:0">
                <li><strong>Project URL</strong> (ex.: <code>https://abcdefgh.supabase.co</code>)</li>
                <li><strong>anon public</strong> key (chave pública — <strong>NUNCA</strong> use a <code>service_role</code> ou <code>secret</code> key aqui!)</li>
              </ul>
            </li>
            <li>Cole nos campos abaixo e clique em <strong>Salvar e conectar</strong>. <strong>Para já deixar configurado no GitHub Pages para qualquer dispositivo:</strong> preencha também <code>supabaseUrl</code> e <code>supabaseAnonKey</code> no arquivo <code>js/config.js</code> do projeto e suba para o GitHub (a chave <code>anon</code> foi feita para ser pública, pois a segurança é garantida pelas policies RLS do SQL).</li>
            <li><strong>Ao publicar no GitHub Pages:</strong> no Supabase, vá em <strong>Authentication → URL Configuration</strong> e coloque em <strong>Site URL</strong> e em <strong>Redirect URLs</strong> o endereço do seu site (ex.: <code>https://SEU-USUARIO.github.io/trt/</code>).</li>
          </ol>
          <div id="sql-view-box"></div>
        </details>

        <div class="field" style="margin-bottom:12px">
          <label class="label">Project URL</label>
          <input type="text" id="sb-url" placeholder="https://SEU-PROJETO.supabase.co" value="${esc(cfg.url)}" />
        </div>
        <div class="field" style="margin-bottom:12px">
          <label class="label">anon public key</label>
          <input type="text" id="sb-anon" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9…" value="${esc(cfg.anonKey)}" />
        </div>
        <div class="text-muted" style="font-size:.78rem;margin-bottom:12px">
          Origem atual: ${hasLocalOverride ? 'configuração salva neste navegador (sobrescreve js/config.js)' : CONFIG.supabaseUrl ? 'arquivo js/config.js do projeto' : 'nenhuma (js/config.js vazio e sem salva local)'}.
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" id="btn-save-sb">Salvar e conectar</button>
          ${hasLocalOverride ? `<button class="btn btn-ghost btn-sm" id="btn-clear-sb">Usar js/config.js (limpar ajuste local)</button>` : ''}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">2. Sua conta e sincronização</h2>
            <p class="card-sub">O mesmo login funciona no celular, no PC e no site publicado no GitHub Pages.</p>
          </div>
          <span class="badge ${st.user ? 'badge-green' : 'badge-blue'}">${st.user ? 'Logado' : 'Visitante (local)'}</span>
        </div>

        <div id="auth-msg"></div>

        ${st.user
          ? renderLoggedBox(st, guestCount)
          : renderLoginBox(sbOk, st)}

        <hr class="hr-sep" />

        <h3 class="card-title" style="font-size:.95rem;margin-bottom:8px">Backup manual (arquivo JSON)</h3>
        <p class="text-muted" style="font-size:.84rem;margin:0 0 10px">Útil mesmo no modo local: guarde suas respostas e suas questões personalizadas num arquivo e restaure onde quiser.</p>
        <div class="btn-row">
          <button class="btn btn-outline btn-sm" id="btn-backup-export">⬇ Baixar backup</button>
          <label class="btn btn-outline btn-sm" style="cursor:pointer">
            ⬆ Restaurar backup <input type="file" id="inp-backup-import" accept=".json,application/json" class="hidden" />
          </label>
          <button class="btn btn-outline btn-sm" id="btn-clear-history" style="color:var(--red);margin-left:auto">Zerar meu histórico</button>
        </div>
      </div>
    </div>
  `;

  // --- Supabase config ---
  document.getElementById('btn-load-sql')?.addEventListener('click', async () => {
    const box = document.getElementById('sql-view-box');
    try {
      if (!schemaSqlCache) {
        const r = await fetch('supabase/schema.sql');
        if (!r.ok) throw new Error(`HTTP ${r.status} (rode via servidor local ou abra o arquivo supabase/schema.sql)`);
        schemaSqlCache = await r.text();
      }
      box.innerHTML = `
        <pre class="code-block" style="max-height:280px;margin-top:10px">${esc(schemaSqlCache)}</pre>
        <div class="btn-row" style="margin-top:8px">
          <button class="btn btn-sm btn-primary" id="btn-copy-sql">📋 Copiar SQL completo</button>
        </div>`;
      document.getElementById('btn-copy-sql').addEventListener('click', async () => {
        const ok = await copyText(schemaSqlCache);
        toast(ok ? 'SQL copiado! Agora cole no SQL Editor do Supabase e clique em Run.' : 'Não foi possível copiar automaticamente.', ok ? 'success' : 'error', 6000);
      });
    } catch (err) {
      toast(err.message, 'error', 6000);
    }
  });

  document.getElementById('btn-save-sb')?.addEventListener('click', async () => {
    const url = document.getElementById('sb-url').value.trim();
    const anonKey = document.getElementById('sb-anon').value.trim();
    if (!url || !anonKey) {
      toast('Preencha tanto a Project URL quanto a anon public key.', 'error');
      return;
    }
    if (!/^https?:\/\/.+/i.test(url)) {
      toast('A URL deve começar com https://', 'error');
      return;
    }
    saveSupabaseConfig({ url, anonKey });
    toast('Credenciais salvas. Verificando conexão…', 'info');
    await reconnectSupabase();
    render(root, ctx);
  });

  document.getElementById('btn-clear-sb')?.addEventListener('click', async () => {
    clearSupabaseConfigOverride();
    await reconnectSupabase();
    toast('Ajuste local removido. Usando configuração do arquivo js/config.js.', 'info');
    render(root, ctx);
  });

  // --- Auth & sync ---
  const showMsg = (html, cls = 'alert-info') => {
    const box = document.getElementById('auth-msg');
    if (box) box.innerHTML = `<div class="alert ${cls}" style="font-size:.85rem"><div>${html}</div></div>`;
  };

  document.getElementById('btn-login')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-pass').value;
    if (!email || !password) {
      toast('Informe e-mail e senha.', 'error');
      return;
    }
    try {
      showMsg('Entrando…');
      await login(email, password);
      toast('Login realizado! Sincronizando seus dados…', 'success');
      render(root, ctx);
    } catch (err) {
      showMsg(esc(err.message), 'alert-error');
    }
  });

  document.getElementById('btn-signup')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-pass').value;
    if (!email || password.length < 6) {
      toast('Informe um e-mail válido e uma senha com pelo menos 6 caracteres.', 'error');
      return;
    }
    try {
      showMsg('Criando conta…');
      const res = await registerAccount(email, password);
      if (res.needsEmailConfirm) {
        showMsg('Conta criada! Como a confirmação de e-mail está ativa no seu Supabase, <strong>verifique sua caixa de entrada</strong> para confirmar o e-mail antes de entrar (ou desative "Confirm email" no painel do Supabase).', 'alert-warn');
      } else {
        await login(email, password);
        toast('Conta criada e login efetuado!', 'success');
        render(root, ctx);
      }
    } catch (err) {
      showMsg(esc(err.message), 'alert-error');
    }
  });

  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    await logout();
    toast('Você saiu da conta. Suas respostas da conta continuam guardadas neste navegador; respostas feitas sem login aparecem no modo visitante.', 'info', 6000);
    render(root, ctx);
  });

  document.getElementById('btn-sync-now')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-sync-now');
    btn.disabled = true;
    btn.textContent = 'Sincronizando…';
    try {
      await syncNow();
      toast('Sincronização concluída com sucesso!', 'success');
      render(root, ctx);
    } catch (err) {
      showMsg(esc(err.message), 'alert-error');
      btn.disabled = false;
      btn.textContent = '↻ Sincronizar agora';
    }
  });

  document.getElementById('btn-import-guest')?.addEventListener('click', async () => {
    if (!confirm(`Vincular as ${guestCount} resposta(s) feitas sem login (visitante) a esta conta (${st.user?.email})? Elas passarão a contar nos seus gráficos logados e serão enviadas à nuvem.`)) return;
    try {
      const n = await moveGuestAnswersToAccount();
      toast(`${n} resposta(s) importada(s) para sua conta e sincronizadas!`, 'success', 5500);
      render(root, ctx);
    } catch (err) {
      showMsg(esc(err.message), 'alert-error');
    }
  });

  // --- Backup / limpeza ---
  document.getElementById('btn-backup-export')?.addEventListener('click', () => {
    const data = exportBackup();
    downloadJson(`backup-trt-${new Date().toISOString().slice(0, 10)}.json`, data);
    toast('Backup baixado com sucesso.', 'success');
  });

  document.getElementById('inp-backup-import')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const text = await f.text();
      const json = JSON.parse(text);
      const res = importBackup(json);
      toast(`Backup restaurado: ${res.respostas} resposta(s) e ${res.questoes.imported} questão(ões).`, 'success', 6000);
      ctx.refreshSidebar?.();
    } catch (err) {
      toast('Erro ao restaurar backup: ' + err.message, 'error', 6000);
    }
  });

  document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
    const alvo = st.user ? `da conta ${st.user.email} (incluindo apagar na nuvem)` : 'do modo visitante deste navegador';
    if (!confirm(`ATENÇÃO: Isso apagará TODAS as respostas ${alvo}. Recomendamos baixar um Backup antes. Tem certeza?`)) return;
    try {
      await clearMyHistory();
      toast('Histórico apagado.', 'success');
      render(root, ctx);
    } catch (err) {
      showMsg(esc(err.message), 'alert-error');
    }
  });
}

function renderLoggedBox(st, guestCount) {
  return `
    <div style="font-size:.9rem;margin-bottom:12px">
      <div><strong>E-mail:</strong> ${esc(st.user.email)}</div>
      <div style="margin-top:4px"><strong>Última sincronização:</strong> ${st.syncing ? '<span class="badge badge-blue">Sincronizando agora…</span>' : esc(formatDateTime(st.meta.lastSyncAt))}</div>
      ${st.lastSyncError ? `<div class="alert alert-error" style="margin-top:10px;margin-bottom:0"><div><strong>Último erro:</strong> ${esc(st.lastSyncError)}</div></div>` : ''}
    </div>
    <div class="btn-row">
      <button class="btn btn-primary" id="btn-sync-now" ${st.syncing ? 'disabled' : ''}>${st.syncing ? 'Sincronizando…' : '↻ Sincronizar agora'}</button>
      <button class="btn btn-outline" id="btn-logout">Sair da conta</button>
    </div>
    ${guestCount > 0
      ? `<div class="alert alert-warn" style="margin-top:14px;margin-bottom:0">
          <div>Você tem <strong>${guestCount}</strong> resposta(s) feitas neste navegador sem login que não aparecem nos gráficos enquanto você está logado.</div>
          <button class="btn btn-sm btn-primary" id="btn-import-guest">Importar para minha conta</button>
        </div>`
      : ''}
  `;
}

function renderLoginBox(sbOk, st) {
  return `
    <div class="field" style="margin-bottom:12px">
      <label class="label">E-mail</label>
      <input type="email" id="auth-email" placeholder="seu@email.com" autocomplete="email" />
    </div>
    <div class="field" style="margin-bottom:14px">
      <label class="label">Senha (mínimo 6 caracteres)</label>
      <input type="password" id="auth-pass" placeholder="••••••••" autocomplete="current-password" />
    </div>
    <div class="btn-row">
      <button class="btn btn-primary btn-lg" id="btn-login" ${sbOk ? '' : 'disabled'}>Entrar</button>
      <button class="btn btn-outline btn-lg" id="btn-signup" ${sbOk ? '' : 'disabled'}>Criar conta</button>
    </div>
    ${!sbOk ? `<div class="text-muted" style="font-size:.8rem;margin-top:8px">Preencha e salve as credenciais do Supabase (passo 1 ao lado) para liberar login e cadastro.</div>` : ''}
    ${st.meta.lastSyncAt ? `<div class="text-muted" style="font-size:.8rem;margin-top:10px">Última sincronização deste navegador: ${esc(formatDateTime(st.meta.lastSyncAt))}</div>` : ''}
  `;
}
