// Núcleo da IDE: arquivos virtuais, montagem do contexto, ferramentas,
// permissões, hooks, terminal e executor de testes. Este é o "harness".
import { SEED_FILES, SYSTEM_PROMPT } from './seed.js';

export const SYSTEM_FILE = '⚙ harness/system-prompt.md';
const KEY = 'ide-ia-estado-v1';

// ---------- Estado ----------
function fresh() {
  return {
    files: { ...SEED_FILES, [SYSTEM_FILE]: SYSTEM_PROMPT },
    messages: [],
    transcript: [],
    ctx: { system: true, ambiente: true, claudeUser: true, claudeProjeto: true, skills: true, memoria: true, ferramentas: true },
    settings: { mode: 'sim', model: 'claude-opus-5-5', windowSize: 16000 },
    done: {},
    openTabs: ['README.md'],
    active: 'README.md',
    lesson: 'boas-vindas',
    tokensUsados: { entrada: 0, saida: 0 },
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    const base = fresh();
    return { ...base, ...s, ctx: { ...base.ctx, ...s.ctx }, settings: { ...base.settings, ...s.settings } };
  } catch { return null; }
}

export const state = load() || fresh();

let saveTimer;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* sem armazenamento */ }
  }, 150);
}

export function resetAll() {
  const keep = { settings: state.settings, done: state.done };
  Object.keys(state).forEach(k => delete state[k]);
  Object.assign(state, fresh(), keep);
  save();
}

// Chave da API: fica só neste navegador. sessionStorage por padrão; localStorage se o aluno pedir.
export const apiKey = {
  get() {
    try { return sessionStorage.getItem('ide-ia-key') || localStorage.getItem('ide-ia-key') || ''; } catch { return ''; }
  },
  set(v, lembrar) {
    try {
      sessionStorage.removeItem('ide-ia-key'); localStorage.removeItem('ide-ia-key');
      if (v) (lembrar ? localStorage : sessionStorage).setItem('ide-ia-key', v);
    } catch { /* ignora */ }
  },
  lembrada() { try { return !!localStorage.getItem('ide-ia-key'); } catch { return false; } },
};

// ---------- Utilitários ----------
export const tokens = (txt) => Math.ceil(String(txt || '').length / 3.6);
export const fmt = (n) => n.toLocaleString('pt-BR');
export function uid(prefix = 'toolu_') {
  return prefix + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);
}

export function normPath(p) {
  if (!p) return '';
  p = String(p).trim().replace(/^\/projeto\//, '').replace(/^\.\//, '').replace(/^\/+/, '');
  const parts = [];
  for (const seg of p.split('/')) {
    if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export function parseFrontmatter(src) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src || '');
  const meta = {};
  if (!m) return { meta, body: src || '' };
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: src.slice(m[0].length) };
}

export function listFiles(dir = '') {
  dir = normPath(dir);
  return Object.keys(state.files)
    .filter(f => f !== SYSTEM_FILE && !f.startsWith('~'))
    .filter(f => !dir || f === dir || f.startsWith(dir + '/'))
    .sort();
}

// ---------- Configuração: settings.json + plugins ----------
export function settingsJson() {
  try { return JSON.parse(state.files['.claude/settings.json'] || '{}'); } catch { return { _erro: true }; }
}

export function plugins() {
  const enabled = settingsJson().enabledPlugins || {};
  const out = [];
  for (const f of Object.keys(state.files)) {
    const m = /^\.claude\/plugins\/([^/]+)\/\.claude-plugin\/plugin\.json$/.exec(f);
    if (!m) continue;
    let manifest = {};
    try { manifest = JSON.parse(state.files[f]); } catch { manifest = { description: '(plugin.json inválido)' }; }
    out.push({ name: m[1], manifest, enabled: !!enabled[m[1]], root: `.claude/plugins/${m[1]}` });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function setPluginEnabled(name, on) {
  const s = settingsJson();
  if (s._erro) return false;
  s.enabledPlugins = { ...(s.enabledPlugins || {}), [name]: on };
  state.files['.claude/settings.json'] = JSON.stringify(s, null, 2) + '\n';
  save();
  return true;
}

function enabledRoots() {
  return ['.claude', ...plugins().filter(p => p.enabled).map(p => p.root)];
}

export function skills() {
  const out = [];
  for (const root of enabledRoots()) {
    for (const f of Object.keys(state.files)) {
      const m = new RegExp('^' + root.replace(/\./g, '\\.') + '/skills/([^/]+)/SKILL\\.md$').exec(f);
      if (!m) continue;
      const { meta, body } = parseFrontmatter(state.files[f]);
      out.push({ name: meta.name || m[1], description: meta.description || '(sem descrição)', path: f, body, origem: root === '.claude' ? 'projeto' : 'plugin ' + root.split('/').pop() });
    }
  }
  return out;
}

export function commands() {
  const out = [];
  for (const root of enabledRoots()) {
    for (const f of Object.keys(state.files)) {
      const m = new RegExp('^' + root.replace(/\./g, '\\.') + '/commands/([^/]+)\\.md$').exec(f);
      if (!m) continue;
      const { meta, body } = parseFrontmatter(state.files[f]);
      out.push({ name: m[1], description: meta.description || '', hint: meta['argument-hint'] || '', body, path: f, origem: root === '.claude' ? 'projeto' : 'plugin ' + root.split('/').pop() });
    }
  }
  return out;
}

export function agents() {
  const out = [];
  for (const root of enabledRoots()) {
    for (const f of Object.keys(state.files)) {
      const m = new RegExp('^' + root.replace(/\./g, '\\.') + '/agents/([^/]+)\\.md$').exec(f);
      if (!m) continue;
      const { meta, body } = parseFrontmatter(state.files[f]);
      out.push({ name: meta.name || m[1], description: meta.description || '', tools: (meta.tools || 'read_file, list_files').split(',').map(s => s.trim()), body, path: f });
    }
  }
  return out;
}

export function mcpTools() {
  const out = [];
  for (const p of plugins().filter(p => p.enabled)) {
    const src = state.files[p.root + '/.mcp.json'];
    if (!src) continue;
    try {
      const cfg = JSON.parse(src);
      for (const [server, def] of Object.entries(cfg.mcpServers || {})) {
        for (const t of def.tools || []) {
          out.push({ name: `mcp__${server}__${t.name}`, description: t.description || '', input_schema: t.input_schema || { type: 'object', properties: {} } });
        }
      }
    } catch { /* ignora json inválido */ }
  }
  return out;
}

export function hookConfig() {
  const merged = {};
  const add = (h, origem) => {
    for (const [ev, list] of Object.entries(h || {})) {
      merged[ev] = merged[ev] || [];
      for (const item of list) merged[ev].push({ ...item, origem });
    }
  };
  add(settingsJson().hooks, 'settings.json');
  for (const p of plugins().filter(p => p.enabled)) {
    try { add(JSON.parse(state.files[p.root + '/hooks/hooks.json'] || '{}').hooks, 'plugin ' + p.name); } catch { /* ignora */ }
  }
  return merged;
}

// ---------- Ferramentas ----------
export function toolDefs() {
  if (!state.ctx.ferramentas) return [];
  const obj = (props, req) => ({ type: 'object', properties: props, required: req });
  const s = (d) => ({ type: 'string', description: d });
  const defs = [
    { name: 'read_file', description: 'Lê um arquivo do projeto e devolve o conteúdo com números de linha. Use antes de editar.', input_schema: obj({ path: s('Caminho relativo à raiz do projeto, ex.: src/tarefas.js') }, ['path']) },
    { name: 'write_file', description: 'Cria ou sobrescreve um arquivo inteiro. Para mudanças pequenas prefira edit_file.', input_schema: obj({ path: s('Caminho do arquivo'), content: s('Conteúdo completo') }, ['path', 'content']) },
    { name: 'edit_file', description: 'Troca um trecho exato de um arquivo por outro. old_string precisa aparecer exatamente uma vez.', input_schema: obj({ path: s('Caminho do arquivo'), old_string: s('Trecho atual, copiado exatamente'), new_string: s('Novo trecho') }, ['path', 'old_string', 'new_string']) },
    { name: 'list_files', description: 'Lista os arquivos do projeto, opcionalmente dentro de uma pasta.', input_schema: obj({ dir: s('Pasta (opcional)') }, []) },
    { name: 'run_command', description: 'Roda um comando no terminal do navegador. Comandos disponíveis: npm test, ls, cat, echo, pwd, date, rm.', input_schema: obj({ command: s('O comando') }, ['command']) },
  ];
  if (state.ctx.skills && skills().length) {
    defs.push({ name: 'use_skill', description: 'Carrega as instruções completas de uma skill. As skills disponíveis (nome e descrição) estão listadas no system prompt. Use quando uma delas combinar com o pedido.', input_schema: obj({ name: s('Nome da skill') }, ['name']) });
  }
  const ag = agents();
  if (ag.length) {
    defs.push({ name: 'task', description: 'Delega uma tarefa a um subagente, que trabalha com contexto próprio e devolve só um resumo. Subagentes disponíveis:\n' + ag.map(a => `- ${a.name}: ${a.description}`).join('\n'), input_schema: obj({ agent: s('Nome do subagente'), prompt: s('O que o subagente deve fazer') }, ['agent', 'prompt']) });
  }
  return defs.concat(mcpTools());
}

// ---------- Contexto ----------
export function contextSections() {
  const c = state.ctx;
  const sk = skills();
  const userMd = state.files['~/.claude/CLAUDE.md'] || '';
  const projMd = Object.keys(state.files).filter(f => /(^|\/)CLAUDE\.md$/.test(f) && !f.startsWith('~')).sort()
    .map(f => (f === 'CLAUDE.md' ? '' : `(de ${f})\n`) + state.files[f]).join('\n\n');
  const hoje = new Date().toLocaleDateString('pt-BR');
  const sections = [
    { id: 'system', label: 'System prompt base', grupo: 'system', cor: 'c1', origem: SYSTEM_FILE, text: state.files[SYSTEM_FILE] || '', explica: 'Escrito por quem fez o harness. Define identidade, estilo e regras gerais.' },
    { id: 'ambiente', label: 'Ambiente', grupo: 'system', cor: 'c2', origem: 'gerado pelo harness', text: `<ambiente>\nPasta de trabalho: /projeto\nPlataforma: navegador\nData: ${hoje}\nModelo: ${state.settings.mode === 'api' ? state.settings.model : 'simulado'}\n</ambiente>`, explica: 'Fatos sobre onde o agente está rodando.' },
    { id: 'claudeUser', label: 'CLAUDE.md do usuário', grupo: 'system', cor: 'c3', origem: '~/.claude/CLAUDE.md', text: userMd ? '# Instruções do usuário (~/.claude/CLAUDE.md)\n' + userMd : '', explica: 'Suas preferências pessoais, valem em todo projeto.' },
    { id: 'claudeProjeto', label: 'CLAUDE.md do projeto', grupo: 'system', cor: 'c3', origem: 'CLAUDE.md', text: projMd ? '# Instruções do projeto (CLAUDE.md)\n' + projMd : '', explica: 'Regras do projeto, versionadas no git.' },
    { id: 'skills', label: `Skills (${sk.length}) — só nome e descrição`, grupo: 'system', cor: 'c4', origem: '.claude/skills e plugins', text: sk.length ? '# Skills disponíveis\nChame use_skill(name) para carregar as instruções completas.\n' + sk.map(s => `- ${s.name}: ${s.description}`).join('\n') : '', explica: 'Divulgação progressiva: o corpo do SKILL.md só entra quando o modelo chama use_skill.' },
    { id: 'memoria', label: 'Memória (MEMORY.md)', grupo: 'system', cor: 'c5', origem: '.claude/memory/MEMORY.md', text: state.files['.claude/memory/MEMORY.md'] ? '# Memória\n' + state.files['.claude/memory/MEMORY.md'] : '', explica: 'Fatos salvos entre sessões. Mensagens começando com # vêm para cá.' },
    { id: 'ferramentas', label: `Ferramentas (${toolDefs().length || 0})`, grupo: 'tools', cor: 'c6', origem: 'harness + plugins MCP', text: JSON.stringify(state.ctx.ferramentas ? toolDefs() : [], null, 1), explica: 'Definições JSON que vão no campo tools. Plugins MCP acrescentam itens aqui.' },
  ];
  for (const s of sections) { s.on = !!c[s.id]; s.tokens = s.on ? tokens(s.text) : 0; }
  const conv = JSON.stringify(state.messages);
  sections.push({ id: 'conversa', label: `Conversa (${state.messages.length} mensagens)`, grupo: 'messages', cor: 'c7', origem: 'histórico', text: conv, on: true, tokens: state.messages.length ? tokens(conv) : 0, explica: 'Tudo que foi dito, incluindo pedidos de ferramenta e seus resultados. É o que mais cresce.' });
  return sections;
}

export function buildRequest() {
  const secs = contextSections();
  const system = secs.filter(s => s.grupo === 'system' && s.on && s.text).map(s => s.text).join('\n\n');
  return {
    model: state.settings.mode === 'api' ? state.settings.model : 'simulado',
    max_tokens: 16000,
    system,
    tools: toolDefs(),
    messages: state.messages,
  };
}

export function contextUsage() {
  const secs = contextSections();
  const total = secs.reduce((a, s) => a + s.tokens, 0);
  return { secs, total, janela: state.settings.windowSize, pct: total / state.settings.windowSize };
}

// ---------- Permissões ----------
function primaryArg(name, input) {
  return name === 'run_command' ? (input.command || '') : (input.path || input.name || input.agent || '');
}
function globMatch(pat, val) {
  const re = new RegExp('^' + pat.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return re.test(val);
}
function ruleMatches(rule, name, input) {
  const m = /^([\w-]+)(?:\((.*)\))?$/.exec(rule.trim());
  if (!m || m[1] !== name) return false;
  return m[2] === undefined || globMatch(m[2], primaryArg(name, input).trim());
}
export function permissionFor(name, input) {
  const p = settingsJson().permissions || {};
  for (const r of p.deny || []) if (ruleMatches(r, name, input)) return { decisao: 'deny', regra: r };
  for (const r of p.allow || []) if (ruleMatches(r, name, input)) return { decisao: 'allow', regra: r };
  for (const r of p.ask || []) if (ruleMatches(r, name, input)) return { decisao: 'ask', regra: r };
  if (name === 'use_skill' || name === 'task' || name.startsWith('mcp__')) return { decisao: 'allow', regra: '(padrão: leitura)' };
  return { decisao: 'ask', regra: '(padrão)' };
}
export function addAllowRule(name, input) {
  const s = settingsJson();
  if (s._erro) return null;
  const rule = name === 'run_command' ? `run_command(${(input.command || '').trim()})` : name;
  s.permissions = s.permissions || {};
  s.permissions.allow = [...new Set([...(s.permissions.allow || []), rule])];
  state.files['.claude/settings.json'] = JSON.stringify(s, null, 2) + '\n';
  save();
  return rule;
}

// ---------- Shell simulado ----------
function expandVars(str, env) {
  return str
    .replace(/\$\(date\)/g, new Date().toLocaleDateString('pt-BR'))
    .replace(/\$(\w+)/g, (_, v) => env[v] ?? '');
}

export async function shell(cmdline, env = {}) {
  const out = [];
  let code = 0;
  for (const part of cmdline.split(/&&|;/).map(s => s.trim()).filter(Boolean)) {
    const r = await shellOne(part, env);
    if (r.out) out.push(r.out);
    code = r.code;
    if (code !== 0) break;
  }
  return { out: out.join('\n'), code };
}

async function shellOne(cmd, env) {
  let redirect = null;
  const rm = /^(.*?)\s*(>>|>)\s*([^\s"']+)\s*$/.exec(cmd);
  if (rm && !/^npm/.test(cmd)) { cmd = rm[1]; redirect = { mode: rm[2], path: normPath(rm[3]) }; }
  const [prog, ...args] = cmd.match(/"[^"]*"|'[^']*'|\S+/g) || [''];
  const arg = args.join(' ');
  let out = '', code = 0;
  switch (prog) {
    case 'echo': out = expandVars(args.map(a => a.replace(/^["']|["']$/g, '')).join(' '), env); break;
    case 'pwd': out = '/projeto'; break;
    case 'date': out = new Date().toLocaleString('pt-BR'); break;
    case 'ls': {
      const dir = normPath(args.filter(a => !a.startsWith('-'))[0] || '');
      const fs = listFiles(dir);
      const names = [...new Set(fs.map(f => { const rest = dir ? f.slice(dir.length + 1) : f; return rest.includes('/') ? rest.split('/')[0] + '/' : rest; }))];
      out = names.length ? names.join('  ') : `ls: ${dir}: não encontrado`; code = names.length ? 0 : 1; break;
    }
    case 'cat': {
      const p = normPath(arg);
      if (state.files[p] == null) { out = `cat: ${p}: arquivo não encontrado`; code = 1; } else out = state.files[p];
      break;
    }
    case 'rm': {
      const ps = args.filter(a => !a.startsWith('-')).map(normPath);
      const alvo = Object.keys(state.files).filter(f => ps.some(p => f === p || f.startsWith(p + '/')));
      alvo.forEach(f => delete state.files[f]);
      out = alvo.length ? `removido(s): ${alvo.join(', ')}` : 'rm: nada para remover';
      save(); break;
    }
    case 'exit': code = parseInt(args[0] || '0', 10); break;
    case 'npm': case 'npx': case 'jest': case 'node': {
      if (/test/.test(arg) || prog === 'jest') { const r = await runTests(); out = r.out; code = r.ok ? 0 : 1; }
      else { out = `${prog}: no navegador só "npm test" está disponível`; code = 127; }
      break;
    }
    case '': break;
    default: out = `${prog}: comando não encontrado (disponíveis: npm test, ls, cat, echo, pwd, date, rm)`; code = 127;
  }
  if (redirect) {
    const prev = redirect.mode === '>>' ? (state.files[redirect.path] || '') : '';
    state.files[redirect.path] = prev + out + '\n';
    save();
    out = '';
  }
  return { out, code };
}

// ---------- Executor de testes (Web Worker, com tempo limite) ----------
const WORKER_SRC = `
self.onmessage = async (e) => {
  const files = e.data.files;
  const logs = [];
  const fmt = (v) => { try { return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) ?? String(v); } catch { return String(v); } };
  const con = { log: (...a) => logs.push(a.map(x => typeof x === 'string' ? x : fmt(x)).join(' ')) };
  con.error = con.warn = con.info = con.log;
  const norm = (p) => { const out = []; for (const s of p.split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); };
  const dir = (p) => p.split('/').slice(0, -1).join('/');
  const cache = {};
  const makeRequire = (from) => (p) => {
    let full = p.startsWith('.') ? norm(dir(from) + '/' + p) : norm(p);
    if (files[full] == null && files[full + '.js'] != null) full += '.js';
    if (cache[full]) return cache[full].exports;
    if (files[full] == null) throw new Error('Módulo não encontrado: ' + p);
    const module = { exports: {} };
    cache[full] = module;
    new Function('module', 'exports', 'require', 'console', files[full])(module, module.exports, makeRequire(full), con);
    return module.exports;
  };
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const expect = (rec) => {
    const m = (neg) => {
      const check = (ok, msg) => { if (ok === neg) throw new Error((neg ? 'Não esperado: ' : '') + msg); };
      return {
        toBe: (exp) => check(Object.is(rec, exp), 'esperado ' + fmt(exp) + ', recebido ' + fmt(rec)),
        toEqual: (exp) => check(eq(rec, exp), 'esperado ' + fmt(exp) + ', recebido ' + fmt(rec)),
        toBeTruthy: () => check(!!rec, 'esperado valor verdadeiro, recebido ' + fmt(rec)),
        toBeFalsy: () => check(!rec, 'esperado valor falso, recebido ' + fmt(rec)),
        toContain: (x) => check(rec != null && rec.includes(x), fmt(rec) + ' deveria conter ' + fmt(x)),
        toHaveLength: (n) => check(rec != null && rec.length === n, 'esperado tamanho ' + n + ', recebido ' + (rec && rec.length)),
        toBeGreaterThan: (n) => check(rec > n, fmt(rec) + ' deveria ser maior que ' + n),
        toBeLessThan: (n) => check(rec < n, fmt(rec) + ' deveria ser menor que ' + n),
        toThrow: () => { let t = false; try { rec(); } catch { t = true; } check(t, 'esperado que lançasse um erro'); },
      };
    };
    const r = m(false); r.not = m(true); return r;
  };
  const report = [];
  let pass = 0, fail = 0;
  for (const f of Object.keys(files).filter(f => /^tests\\/.*\\.test\\.js$/.test(f)).sort()) {
    const tests = [];
    const prefix = [];
    const g = { test: (n, fn) => tests.push({ n: [...prefix, n].join(' › '), fn }), describe: (n, fn) => { prefix.push(n); fn(); prefix.pop(); } };
    g.it = g.test;
    let loadErr = null;
    try {
      new Function('test', 'it', 'describe', 'expect', 'require', 'console', 'module', files[f])(g.test, g.it, g.describe, expect, makeRequire(f), con, { exports: {} });
    } catch (err) { loadErr = err; }
    const lines = [];
    let fileOk = !loadErr;
    if (loadErr) { lines.push('  ● Erro ao carregar o arquivo: ' + loadErr.message); fail++; }
    for (const t of tests) {
      try { await t.fn(); lines.push('  ✓ ' + t.n); pass++; }
      catch (err) { lines.push('  ✕ ' + t.n + '\\n      ' + err.message); fail++; fileOk = false; }
    }
    report.push((fileOk ? 'PASS ' : 'FAIL ') + f + '\\n' + lines.join('\\n'));
  }
  if (!report.length) report.push('Nenhum arquivo de teste encontrado em tests/');
  self.postMessage({ out: report.join('\\n\\n') + (logs.length ? '\\n\\nconsole.log:\\n' + logs.join('\\n') : '') + '\\n\\nTestes: ' + pass + ' passaram, ' + fail + ' falharam, ' + (pass + fail) + ' no total', ok: fail === 0 && pass > 0, pass, fail });
};`;

export function runTests() {
  return new Promise((resolve) => {
    let w;
    try { w = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }))); }
    catch (e) { resolve({ out: 'Não foi possível iniciar o executor de testes: ' + e.message, ok: false }); return; }
    const files = {};
    for (const [k, v] of Object.entries(state.files)) if (/\.js$/.test(k)) files[k] = v;
    const timer = setTimeout(() => { w.terminate(); resolve({ out: 'Tempo esgotado (4 s): algum teste entrou em loop infinito?', ok: false }); }, 4000);
    w.onmessage = (e) => { clearTimeout(timer); w.terminate(); resolve(e.data); };
    w.onerror = (e) => { clearTimeout(timer); w.terminate(); resolve({ out: 'Erro: ' + e.message, ok: false }); };
    w.postMessage({ files });
  });
}

// ---------- Execução das ferramentas ----------
export async function executeTool(name, input, hooks) {
  input = input || {};
  const fail = (msg) => ({ content: msg, is_error: true });
  switch (name) {
    case 'read_file': {
      const p = normPath(input.path);
      if (state.files[p] == null) return fail(`Arquivo não encontrado: ${p}`);
      return { content: state.files[p].split('\n').map((l, i) => String(i + 1).padStart(4) + '\t' + l).join('\n') };
    }
    case 'write_file': {
      const p = normPath(input.path);
      if (!p) return fail('Caminho vazio');
      const antes = state.files[p];
      state.files[p] = String(input.content ?? '');
      save(); hooks.fileChanged(p);
      return { content: antes == null ? `Arquivo criado: ${p}` : `Arquivo sobrescrito: ${p}`, diff: { path: p, antes: antes ?? '', depois: state.files[p] } };
    }
    case 'edit_file': {
      const p = normPath(input.path);
      const src = state.files[p];
      if (src == null) return fail(`Arquivo não encontrado: ${p}`);
      const old = String(input.old_string ?? '');
      const n = old ? src.split(old).length - 1 : 0;
      if (n === 0) return fail('old_string não encontrado no arquivo. Leia o arquivo de novo e copie o trecho exato.');
      if (n > 1) return fail(`old_string aparece ${n} vezes; inclua mais contexto para ficar único.`);
      state.files[p] = src.replace(old, () => String(input.new_string ?? ''));
      save(); hooks.fileChanged(p);
      return { content: `Arquivo editado: ${p}`, diff: { path: p, antes: old, depois: String(input.new_string ?? '') } };
    }
    case 'list_files': {
      const fs = listFiles(input.dir || '');
      return { content: fs.length ? fs.join('\n') : 'Nenhum arquivo.' };
    }
    case 'run_command': {
      const r = await shell(String(input.command || ''));
      hooks.term('$ ' + input.command, 'cmd');
      if (r.out) hooks.term(r.out, r.code ? 'err' : '');
      return { content: (r.out || '(sem saída)') + `\n[código de saída ${r.code}]`, is_error: r.code !== 0 };
    }
    case 'use_skill': {
      const sk = skills().find(s => s.name === input.name);
      if (!sk || !state.ctx.skills) return fail(`Skill não encontrada: ${input.name}`);
      return { content: `Instruções da skill ${sk.name} (${sk.path}):\n\n${sk.body.trim()}` };
    }
    case 'task': return hooks.subagent(input);
    default:
      if (name === 'mcp__relogio__agora' && mcpTools().some(t => t.name === name)) {
        return { content: new Date().toLocaleString('pt-BR', { dateStyle: 'full', timeStyle: 'short' }) };
      }
      return fail(`Ferramenta desconhecida: ${name}`);
  }
}

export async function runHooks(event, env, term) {
  const cfg = hookConfig()[event] || [];
  const outs = [];
  let bloqueado = false;
  for (const item of cfg) {
    if (item.matcher && env.TOOL && !new RegExp('^(' + item.matcher + ')$').test(env.TOOL)) continue;
    for (const h of item.hooks || []) {
      if (h.type !== 'command') continue;
      const r = await shell(h.command, env);
      term(`hook ${event} (${item.origem}): ${h.command}${r.out ? '\n→ ' + r.out : ''}`, 'hook');
      outs.push({ origem: item.origem, command: h.command, out: r.out, code: r.code });
      if (r.code === 2) bloqueado = true;
    }
  }
  return { outs, bloqueado };
}
