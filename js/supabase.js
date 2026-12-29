import { CONFIG } from './config.js';

const LS_KEY = 'trt_sb_config_v1';
const CDN_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

let cachedClient = null;
let cachedSignature = '';
let subscribedClient = null;

export function getSupabaseConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (saved && saved.url !== undefined) {
      return { url: String(saved.url || '').trim(), anonKey: String(saved.anonKey || '').trim() };
    }
  } catch {
    // ignora override corrompido
  }
  return { url: String(CONFIG.supabaseUrl || '').trim(), anonKey: String(CONFIG.supabaseAnonKey || '').trim() };
}

export function saveSupabaseConfig({ url, anonKey }) {
  localStorage.setItem(LS_KEY, JSON.stringify({ url: String(url || '').trim(), anonKey: String(anonKey || '').trim() }));
  resetClient();
}

export function clearSupabaseConfigOverride() {
  localStorage.removeItem(LS_KEY);
  resetClient();
}

function resetClient() {
  cachedClient = null;
  cachedSignature = '';
  subscribedClient = null;
}

export function isSupabaseConfigured() {
  const { url, anonKey } = getSupabaseConfig();
  return Boolean(url && /^https?:\/\/.+/i.test(url) && anonKey && anonKey.length > 10);
}

export async function getSupabaseClient() {
  if (!isSupabaseConfigured()) return null;
  const { url, anonKey } = getSupabaseConfig();
  const sig = `${url}|${anonKey}`;
  if (cachedClient && cachedSignature === sig) return cachedClient;

  let mod;
  try {
    mod = await import(CDN_URL);
  } catch (err) {
    throw new Error(`Não consegui carregar a biblioteca do Supabase (verifique sua internet). Detalhe: ${err.message}`);
  }
  const createClient = mod.createClient || mod.default?.createClient;
  cachedClient = createClient(url, anonKey);
  cachedSignature = sig;
  return cachedClient;
}

export async function getSessionUser() {
  const sb = await getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb.auth.getSession();
  if (error) return null;
  return data?.session?.user || null;
}

export async function watchAuth(onUserChange) {
  const sb = await getSupabaseClient();
  if (!sb || subscribedClient === sb) return;
  subscribedClient = sb;
  sb.auth.onAuthStateChange((_event, session) => {
    onUserChange(session?.user || null);
  });
}

export async function signInWithPassword(email, password) {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('Configure o Supabase antes de entrar.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(traduzErroAuth(error.message));
  return data.user;
}

export async function signUpWithPassword(email, password) {
  const sb = await getSupabaseClient();
  if (!sb) throw new Error('Configure o Supabase antes de criar a conta.');
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: window.location.origin + window.location.pathname,
    },
  });
  if (error) throw new Error(traduzErroAuth(error.message));
  return { user: data.user, needsEmailConfirm: Boolean(data.user && !data.session) };
}

export async function signOut() {
  const sb = await getSupabaseClient();
  if (!sb) return;
  await sb.auth.signOut();
}

function traduzErroAuth(msg = '') {
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/User already registered/i.test(msg)) return 'Este e-mail já possui cadastro. Use a opção "Entrar".';
  if (/Password should be at least/i.test(msg)) return 'A senha deve ter pelo menos 6 caracteres.';
  if (/Email not confirmed/i.test(msg)) return 'E-mail ainda não confirmado. Verifique sua caixa de entrada (ou desative "Confirm email" no Supabase para uso pessoal).';
  return msg;
}
