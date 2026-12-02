// Interface da IDE e o loop do agente.
import {
  state, save, resetAll, apiKey, tokens, fmt, SYSTEM_FILE, normPath,
  plugins, setPluginEnabled, skills, commands, agents, hookConfig, settingsJson,
  toolDefs, contextUsage, buildRequest, permissionFor, addAllowRule,
  executeTool, runHooks, shell,
} from './core.js';
import { SimModel } from './sim.js';
import { LESSONS } from './lessons.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// ---------- Markdown mínimo ----------
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_([^_]+)_(?=[\s.,;:)!?]|$)/g, '$1<i>$2</i>');
}
export function md(src) {
  const lines = esc(src).split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      while (++i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i]);
      out.push(`<pre>${buf.join('\n')}</pre>`); continue;
    }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      i--;
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      const body = rows.filter(r => !/^\|[\s|:-]+\|$/.test(r));
      out.push('<table><thead><tr>' + cells(body[0]).map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
        body.slice(1).map(r => '<tr>' + cells(r).map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
      continue;
    }
    let m;
    if ((m = /^(#{1,3})\s+(.*)/.exec(l))) { out.push(`<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`); continue; }
    if (/^&gt;\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) buf.push(inline(lines[i++].replace(/^&gt;\s?/, '')));
      i--; out.push(`<blockquote>${buf.join('<br>')}</blockquote>`); continue;
    }
    if (/^\s*[-*]\s+/.test(l) || /^\s*\d+\.\s+/.test(l)) {
      const ord = /^\s*\d+\./.test(l);
      const buf = [];
      while (i < lines.length && (/^\s*[-*]\s+/.test(lines[i]) || /^\s*\d+\.\s+/.test(lines[i]))) buf.push(`<li>${inline(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`);
      i--; out.push(ord ? `<ol>${buf.join('')}</ol>` : `<ul>${buf.join('')}</ul>`); continue;
    }
    if (!l.trim()) continue;
    out.push(`<p>${inline(l)}</p>`);
  }
  return out.join('');
}

// ---------- Terminal ----------
const termOut = () => $('#termOut');
function term(text, cls = '') {
  const el = termOut();
  if (!el) return;
  const line = h(`<div class="tl ${cls}"></div>`);
  line.textContent = text;
  el.appendChild(line);
  while (el.children.length > 400) el.firstChild.remove();
  el.scrollTop = el.scrollHeight;
}

// ---------- Transcrição do chat ----------
function addT(item, opts = {}) {
  if (opts.sub) { opts.sub.steps.push(item); renderChat(); return item; }
  state.transcript.push(item);
  save(); renderChat();
  return item;
}

let thinking = false;
const pendingPerms = new Map();

function toolSummary(it) {
  const i = it.input || {};
  if (it.name === 'use_skill') return `carregar skill <b>${esc(i.name)}</b>`;
  if (it.name === 'run_command') return `<code>${esc(i.command)}</code>`;
  if (it.name === 'task') return `subagente <b>${esc(i.agent)}</b>`;
  if (i.path) return `<code>${esc(i.path)}</code>`;
  if (i.dir) return `<code>${esc(i.dir)}</code>`;
  return '';
}

function renderDiff(d) {
  const a = d.antes ? d.antes.split('\n').slice(0, 14) : [];
  const b = d.depois.split('\n').slice(0, 24);
  return `<pre class="diff">${a.map(l => `<span class="del">- ${esc(l)}</span>`).join('\n')}${a.length ? '\n' : ''}${b.map(l => `<span class="add">+ ${esc(l)}</span>`).join('\n')}</pre>`;
}

function renderItem(it, idx) {
  switch (it.k) {
    case 'user': return `<div class="msg user"><div class="bubble">${esc(it.text)}</div></div>`;
    case 'text': return `<div class="msg bot">${md(it.text)}</div>`;
    case 'cmd': return `<details class="card cmd"><summary><span class="tag">comando</span> /${esc(it.name)} <span class="muted">expandido de ${esc(it.origem)}</span></summary><p class="muted small">O harness trocou o comando por este texto, que é o que o modelo recebe:</p><pre>${esc(it.expanded)}</pre></details>`;
    case 'hook': return `<div class="card hook"><span class="tag hook">hook</span> ${esc(it.event)} <span class="muted">(${esc(it.origem)})</span>${it.out ? `<div class="small mono">→ ${esc(it.out)}</div>` : ''}${it.nota ? `<div class="small muted">${esc(it.nota)}</div>` : ''}</div>`;
    case 'notice': return `<div class="card notice">${md(it.text)}</div>`;
    case 'error': return `<div class="card error">${md(it.text)}</div>`;
    case 'tool': {
      const st = { ok: '✓', erro: '✕', negado: '⛔', executando: '…', aguardando: '?' }[it.status] || '';
      const perm = it.status === 'aguardando' && pendingPerms.has(it.id)
        ? `<div class="perm"><div>O Claude quer usar <b>${esc(it.name)}</b>. Permitir?</div><div class="small muted">Regra: ${esc(it.regra)}</div><div class="row"><button class="btn primary" data-perm="sim" data-id="${it.id}">Permitir</button><button class="btn" data-perm="sempre" data-id="${it.id}">Sempre permitir</button><button class="btn danger" data-perm="nao" data-id="${it.id}">Negar</button></div></div>`
        : '';
      const label = it.name === 'use_skill' ? 'skill' : it.name.startsWith('mcp__') ? 'mcp' : 'ferramenta';
      return `<details class="card tool st-${it.status}" ${perm ? 'open' : ''}><summary><span class="tag ${label}">${label}</span> <b>${esc(it.name)}</b> ${toolSummary(it)} <span class="st">${st}</span></summary>${perm}
        <div class="small muted">Pedido do modelo (tool_use):</div><pre>${esc(JSON.stringify(it.input, null, 1))}</pre>
        ${it.diff ? `<div class="small muted">Alteração:</div>${renderDiff(it.diff)}` : ''}
        ${it.result != null ? `<div class="small muted">Resultado devolvido ao modelo (tool_result${it.status === 'erro' || it.status === 'negado' ? ', com erro' : ''}):</div><pre>${esc(String(it.result).slice(0, 1500))}${String(it.result).length > 1500 ? '\n…' : ''}</pre>` : ''}</details>`;
    }
    case 'sub': return `<div class="card sub"><div><span class="tag sub">subagente</span> <b>${esc(it.agent)}</b> <span class="muted small">contexto separado${it.tokens ? ` · usou ~${fmt(it.tokens)} tokens que NÃO entram na conversa principal` : ''}</span></div>
        <div class="substeps">${it.steps.map(renderItem).join('')}${it.result ? '' : '<div class="thinking small">trabalhando…</div>'}</div></div>`;
    default: return '';
  }
}

function renderChat() {
  const el = $('#transcript');
  if (!el) return;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  el.innerHTML = state.transcript.length
    ? state.transcript.map(renderItem).join('') + (thinking ? '<div class="thinking">Claude está pensando…</div>' : '')
    : `<div class="empty"><h3>Converse com o Claude</h3><p>Tudo que você mandar passa pelo harness. Abra a aba <b>Harness</b> ou <b>Contexto</b> ao lado para ver o que acontece.</p>
      <div class="chips">${['Oi! O que você consegue fazer?', 'Explique o arquivo src/tarefas.js', 'Revise o código', '/spec ordenar tarefas por prioridade', 'Rode os testes'].map(s => `<button class="chip" data-send="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`;
  if (atBottom || thinking) el.scrollTop = el.scrollHeight;
  renderContextMini();
}

function askPermission(item) {
  return new Promise((resolve) => { pendingPerms.set(item.id, resolve); renderChat(); showPane('claude'); setPanel('chat'); });
}

// ---------- Fluxo do harness ----------
const FLOW = [
  ['prompt', 'Mensagem do usuário', 'Você digita. Comandos com / são expandidos aqui; mensagens com # vão para a memória.'],
  ['hooks', 'Hooks UserPromptSubmit', 'Scripts configurados rodam antes de tudo e podem acrescentar contexto.'],
  ['contexto', 'Montar o contexto', 'System prompt + ambiente + CLAUDE.md + skills + memória + ferramentas + conversa.'],
  ['modelo', 'Chamar o modelo', 'Uma requisição à API com todo o contexto. O modelo devolve texto e/ou tool_use.'],
  ['permissao', 'Checar permissões', 'deny bloqueia, allow libera, o resto pergunta a você. Depois roda os hooks PreToolUse.'],
  ['executar', 'Executar a ferramenta', 'O harness (não o modelo) lê, escreve, roda comandos. Depois roda os hooks PostToolUse.'],
  ['resultado', 'Devolver tool_result', 'O resultado entra na conversa e o loop volta para "Chamar o modelo".'],
  ['fim', 'Resposta final', 'Quando o modelo responde sem pedir ferramentas, o turno acaba.'],
];
let flowStep = null, loopIter = 0;
function flow(step) { flowStep = step; if (step === 'modelo') loopIter++; renderFlow(); }
function renderFlow() {
  const el = $('#flow');
  if (!el) return;
  el.innerHTML = FLOW.map(([id, t, d], i) => `<li class="${flowStep === id ? 'on' : ''}"><span class="n">${i + 1}</span><div><b>${t}</b><div class="small muted">${d}</div></div></li>`).join('');
  $('#loopIter').textContent = loopIter ? `Chamadas ao modelo nesta sessão: ${loopIter}` : '';
}

// ---------- Loop do agente ----------
let busy = false;
const sim = new SimModel();

function setBusy(b) {
  busy = b;
  const btn = $('#send');
  if (btn) btn.disabled = b;
  document.body.classList.toggle('busy', b);
}

async function callApi(messages, opts) {
  const key = apiKey.get();
  if (!key) throw new Error('Modo API sem chave. Abra ⚙ Configurações e cole sua chave, ou volte ao modo simulado.');
  const { default: Anthropic } = await import('../../vendor/anthropic-sdk.mjs');
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
  const req = buildRequest();
  const params = { model: state.settings.model, max_tokens: 16000, system: opts.system ?? req.system, messages };
  const tools = opts.tools ?? req.tools;
  if (tools.length) params.tools = tools;
  let resp;
  try {
    // Fallback no servidor: se o modelo recusar por política, a API tenta outro modelo na mesma chamada.
    resp = await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  } catch (e) {
    if (e?.status === 400 && /fallback/i.test(e.message || '')) resp = await client.messages.create(params);
    else throw e;
  }
  state.tokensUsados.entrada += resp.usage?.input_tokens || 0;
  state.tokensUsados.saida += resp.usage?.output_tokens || 0;
  if (resp.stop_reason === 'refusal') addT({ k: 'notice', text: 'O modelo recusou este pedido (stop_reason: refusal).' }, opts);
  if (resp.stop_reason === 'max_tokens') addT({ k: 'notice', text: 'A resposta foi cortada no limite de max_tokens.' }, opts);
  return resp.content;
}

async function agentLoop(messages, meta, opts) {
  for (let i = 0; i < 16; i++) {
    if (!opts.sub) await maybeAutoCompact();
    flow('contexto'); renderContext();
    await sleep(opts.sub ? 120 : 300);
    flow('modelo');
    thinking = !opts.sub; renderChat();
    let content;
    try {
      if (state.settings.mode === 'api') content = await callApi(messages, opts);
      else { await sleep(450 + Math.random() * 500); content = opts.sim.respond(messages, meta); }
    } catch (e) {
      thinking = false;
      addT({ k: 'error', text: `Erro ao chamar o modelo: ${e.message || e}${state.settings.mode === 'api' ? '\n\nConfira a chave e a conexão em ⚙ Configurações, ou volte ao modo simulado.' : ''}` }, opts);
      break;
    } finally { thinking = false; }
    messages.push({ role: 'assistant', content });
    save();
    for (const b of content) if (b.type === 'text' && b.text.trim()) addT({ k: 'text', text: b.text }, opts);
    const uses = content.filter(b => b.type === 'tool_use');
    if (!uses.length) { flow('fim'); break; }
    const results = [];
    for (const u of uses) {
      flow('permissao');
      const perm = permissionFor(u.name, u.input || {});
      const item = addT({ k: 'tool', id: u.id, name: u.name, input: u.input, status: 'executando', regra: perm.regra }, opts);
      let r;
      if (perm.decisao === 'deny') {
        r = { content: `Bloqueado pelo harness: a regra deny "${perm.regra}" em .claude/settings.json impede esta ferramenta.`, is_error: true, negado: true };
        term(`permissão: ${u.name} bloqueado pela regra deny ${perm.regra}`, 'err');
      } else {
        let ok = true;
        if (perm.decisao === 'ask') {
          item.status = 'aguardando'; renderChat();
          const d = await askPermission(item);
          pendingPerms.delete(item.id);
          if (d === 'nao') { ok = false; r = { content: 'O usuário negou a permissão para esta ferramenta.', is_error: true, negado: true }; }
          if (d === 'sempre') { const rule = addAllowRule(u.name, u.input || {}); term(`permissão: regra "${rule}" adicionada em allow (.claude/settings.json)`, 'ok'); refreshAll(); }
          item.status = 'executando';
        }
        if (ok) {
          const env = { TOOL: u.name, FILE: normPath(u.input?.path || ''), COMMAND: u.input?.command || '' };
          const pre = await runHooks('PreToolUse', env, term);
          pre.outs.forEach(o => addT({ k: 'hook', event: 'PreToolUse', origem: o.origem, out: o.out }, opts));
          if (pre.bloqueado) r = { content: 'Um hook PreToolUse bloqueou esta ferramenta (código de saída 2).', is_error: true };
          else {
            flow('executar');
            r = await executeTool(u.name, u.input, {
              fileChanged: (p) => onFileChanged(p),
              term,
              subagent: (inp) => runSubagent(inp, opts),
            });
            const post = await runHooks('PostToolUse', env, term);
            post.outs.forEach(o => addT({ k: 'hook', event: 'PostToolUse', origem: o.origem, out: o.out, nota: o.out ? '' : 'Saída redirecionada para arquivo.' }, opts));
          }
        }
      }
      item.status = r.negado ? 'negado' : r.is_error ? 'erro' : 'ok';
      item.result = r.content;
      if (r.diff) item.diff = r.diff;
      save(); renderChat();
      results.push({ type: 'tool_result', tool_use_id: u.id, content: String(r.content), ...(r.is_error ? { is_error: true } : {}) });
    }
    flow('resultado');
    messages.push({ role: 'user', content: results });
    save();
    await sleep(200);
  }
  renderContext();
}

async function runSubagent({ agent, prompt }, parentOpts) {
  const a = agents().find(x => x.name === agent);
  if (!a) return { content: `Subagente não encontrado: ${agent}`, is_error: true };
  const sub = addT({ k: 'sub', agent, prompt, steps: [], result: '' }, parentOpts);
  const msgs = [{ role: 'user', content: [{ type: 'text', text: prompt }] }];
  await agentLoop(msgs, {}, {
    sim: new SimModel({ subagent: true }),
    sub,
    system: `${a.body.trim()}\n\nVocê é um subagente. Responda só com o resultado final, de forma curta.`,
    tools: toolDefs().filter(t => a.tools.includes(t.name)),
  });
  const last = [...msgs].reverse().find(m => m.role === 'assistant');
  sub.result = (last?.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n') || '(sem resposta)';
  sub.tokens = tokens(JSON.stringify(msgs));
  save(); renderChat();
  return { content: sub.result };
}

const BUILTINS = {
  help: 'Lista os comandos',
  clear: 'Apaga a conversa (a memória em arquivos continua)',
  compact: 'Resume a conversa para liberar contexto',
  context: 'Mostra o uso da janela de contexto',
  memory: 'Abre os arquivos de memória',
  init: 'Analisa o projeto e sugere um CLAUDE.md',
  skills: 'Lista as skills disponíveis',
  plugins: 'Lista os plugins',
  agents: 'Lista os subagentes',
};

async function submit(raw) {
  const text = (raw || '').trim();
  if (!text || busy) return;
  addT({ k: 'user', text });
  flow('prompt');

  if (text.startsWith('#')) {
    const fato = text.replace(/^#+\s*/, '');
    const p = '.claude/memory/MEMORY.md';
    state.files[p] = (state.files[p] || '# Memória\n').replace(/\s*$/, '\n') + `- ${fato}\n`;
    save(); onFileChanged(p);
    addT({ k: 'notice', text: `🧠 Salvo em \`${p}\`: "${fato}"\n\nIsso **não** foi enviado ao modelo agora. O harness escreveu no arquivo, e o arquivo entra no contexto de toda conversa futura (seção Memória).` });
    flow('fim'); return;
  }

  let prompt = text, meta = {};
  if (text.startsWith('/')) {
    const [c, ...rest] = text.slice(1).split(/\s+/);
    const args = rest.join(' ');
    const custom = commands().find(x => x.name === c);
    if (BUILTINS[c] && c !== 'init') { await builtin(c, args); flow('fim'); return; }
    if (c === 'init') { prompt = 'Analise o projeto e proponha um CLAUDE.md com comandos, estrutura e regras.'; meta = { command: 'init' }; addT({ k: 'cmd', name: 'init', origem: 'comando interno', expanded: prompt }); }
    else if (custom) {
      prompt = custom.body.replace(/\$ARGUMENTS/g, args).trim();
      meta = { command: c, args };
      addT({ k: 'cmd', name: c, origem: custom.path, expanded: prompt });
    } else { addT({ k: 'notice', text: `Comando desconhecido: \`/${c}\`. Digite \`/help\`.` }); flow('fim'); return; }
  }

  setBusy(true);
  try {
    flow('hooks');
    const hk = await runHooks('UserPromptSubmit', { PROMPT: text }, term);
    const content = [{ type: 'text', text: prompt }];
    hk.outs.forEach(o => addT({ k: 'hook', event: 'UserPromptSubmit', origem: o.origem, out: o.out, nota: 'A saída foi anexada à sua mensagem como contexto extra.' }));
    const extra = hk.outs.map(o => o.out).filter(Boolean).join('\n');
    if (extra) content.push({ type: 'text', text: `<system-reminder>\nContexto do hook UserPromptSubmit:\n${extra}\n</system-reminder>` });
    if (hk.bloqueado) { addT({ k: 'notice', text: 'Um hook bloqueou esta mensagem.' }); return; }
    state.messages.push({ role: 'user', content });
    save();
    await agentLoop(state.messages, meta, { sim });
  } finally {
    setBusy(false);
    renderAll();
  }
}

function resumoSimulado() {
  const pedidos = [], arquivos = new Set(), skillsUsadas = new Set();
  for (const m of state.messages) for (const b of m.content || []) {
    if (m.role === 'user' && b.type === 'text' && !b.text.startsWith('<system-reminder>') && !b.text.startsWith('Resumo da conversa')) pedidos.push(b.text.split('\n')[0].slice(0, 90));
    if (b.type === 'tool_use' && (b.name === 'write_file' || b.name === 'edit_file')) arquivos.add(b.input.path);
    if (b.type === 'tool_use' && b.name === 'use_skill') skillsUsadas.add(b.input.name);
  }
  return `- Pedidos do usuário: ${pedidos.map(p => `"${p}"`).join('; ') || 'nenhum'}\n- Arquivos alterados: ${[...arquivos].join(', ') || 'nenhum'}\n- Skills usadas: ${[...skillsUsadas].join(', ') || 'nenhuma'}`;
}

async function compact(auto = false) {
  if (!state.messages.length) { addT({ k: 'notice', text: 'Nada para compactar: a conversa está vazia.' }); return; }
  const antes = tokens(JSON.stringify(state.messages));
  let resumo;
  if (state.settings.mode === 'api') {
    try {
      const msgs = [...state.messages, { role: 'user', content: [{ type: 'text', text: 'Resuma esta conversa em tópicos curtos (pedidos, decisões, arquivos alterados, pendências) para continuarmos depois. Responda só com o resumo.' }] }];
      resumo = (await callApi(msgs, { tools: [] })).filter(b => b.type === 'text').map(b => b.text).join('\n');
    } catch (e) { addT({ k: 'error', text: 'Falha ao compactar com a API: ' + e.message }); return; }
  } else resumo = resumoSimulado();
  state.messages = [
    { role: 'user', content: [{ type: 'text', text: 'Resumo da conversa anterior (gerado por /compact):\n' + resumo }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Entendido. Vou continuar a partir deste resumo.' }] },
  ];
  const depois = tokens(JSON.stringify(state.messages));
  save();
  addT({ k: 'notice', text: `🗜️ ${auto ? '**Compactação automática**: a janela passou de 90%. ' : ''}Conversa compactada: ~${fmt(antes)} → ~${fmt(depois)} tokens.\n\nO histórico foi trocado por este resumo:\n\n${resumo}` });
  renderContext();
}

async function maybeAutoCompact() {
  const u = contextUsage();
  if (u.pct > 0.9 && state.messages.length > 3) await compact(true);
}

async function builtin(c, args) {
  switch (c) {
    case 'help':
      addT({ k: 'notice', text: `**Comandos internos** (o harness responde, o modelo nem é chamado):\n\n${Object.entries(BUILTINS).map(([k, v]) => `- \`/${k}\`: ${v}`).join('\n')}\n\n**Comandos de arquivos .md** (viram prompt para o modelo):\n\n${commands().map(x => `- \`/${x.name}\` ${x.hint ? x.hint + ' ' : ''}: ${x.description} _(${x.origem})_`).join('\n') || '- nenhum'}\n\nComece com \`#\` para salvar uma memória.` });
      break;
    case 'clear':
      state.messages = []; state.transcript = []; sim.plan = null;
      save(); addT({ k: 'notice', text: '🧹 Conversa apagada. O modelo começa do zero, mas CLAUDE.md e memória continuam entrando no contexto.' });
      break;
    case 'compact': await compact(false); break;
    case 'context': {
      const u = contextUsage();
      addT({ k: 'notice', text: `**Uso do contexto:** ~${fmt(u.total)} de ${fmt(u.janela)} tokens (${Math.round(u.pct * 100)}%)\n\n| Parte | Tokens |\n|---|---|\n${u.secs.map(s => `| ${s.label}${s.on ? '' : ' (desligada)'} | ${fmt(s.tokens)} |`).join('\n')}\n\nEstimativa: ~3,6 caracteres por token.` });
      setPanel('contexto'); break;
    }
    case 'memory':
      openFile('.claude/memory/MEMORY.md'); openFile('~/.claude/CLAUDE.md');
      addT({ k: 'notice', text: 'Abri os arquivos de memória no editor: `~/.claude/CLAUDE.md` (suas preferências) e `.claude/memory/MEMORY.md` (memória automática).' });
      break;
    case 'skills':
      addT({ k: 'notice', text: `**Skills** (só nome e descrição ficam no contexto):\n\n${skills().map(s => `- **${s.name}** _(${s.origem})_: ${s.description}`).join('\n') || 'nenhuma'}${state.ctx.skills ? '' : '\n\n⚠️ Skills estão desligadas na aba Contexto.'}` });
      break;
    case 'plugins':
      addT({ k: 'notice', text: `**Plugins:**\n\n${plugins().map(p => `- ${p.enabled ? '🟢' : '⚪'} **${p.name}** ${p.manifest.version || ''}: ${p.manifest.description || ''}`).join('\n')}\n\nLigue e desligue no Explorer (seção Plugins). Isso edita \`enabledPlugins\` em \`.claude/settings.json\`.` });
      break;
    case 'agents':
      addT({ k: 'notice', text: `**Subagentes:**\n\n${agents().map(a => `- **${a.name}**: ${a.description} (ferramentas: ${a.tools.join(', ')})`).join('\n') || 'nenhum'}` });
      break;
  }
}

// ---------- Editor ----------
function onFileChanged(p) {
  if (!state.openTabs.includes(p)) state.openTabs.push(p);
  state.active = p;
  save();
  renderTabs(); renderEditor(true); renderExplorer();
}

function openFile(p) {
  if (state.files[p] == null) return;
  if (!state.openTabs.includes(p)) state.openTabs.push(p);
  state.active = p; save();
  renderTabs(); renderEditor(); renderExplorer();
  showPane('editor');
}

function closeTab(p) {
  state.openTabs = state.openTabs.filter(x => x !== p);
  if (state.active === p) state.active = state.openTabs[state.openTabs.length - 1] || null;
  save(); renderTabs(); renderEditor();
}

function renderTabs() {
  state.openTabs = state.openTabs.filter(p => state.files[p] != null);
  $('#tabs').innerHTML = state.openTabs.map(p => `<div class="tab ${p === state.active ? 'on' : ''}" data-tab="${esc(p)}" title="${esc(p)}"><span>${esc(p.split('/').pop())}</span><button class="x" data-close="${esc(p)}" aria-label="Fechar">×</button></div>`).join('');
}

function renderEditor(flash = false) {
  const ta = $('#editor'), info = $('#editorInfo');
  const p = state.active;
  if (!p || state.files[p] == null) {
    ta.value = ''; ta.disabled = true; $('#gutter').textContent = '';
    info.innerHTML = '<span class="muted">Abra um arquivo no Explorer.</span>'; return;
  }
  ta.disabled = false;
  if (ta.value !== state.files[p]) ta.value = state.files[p];
  updateGutter();
  info.innerHTML = `<span class="mono">${esc(p)}</span> ${fileBadge(p)}`;
  if (flash) { ta.classList.remove('flash'); void ta.offsetWidth; ta.classList.add('flash'); }
  validateEditor();
}

function fileBadge(p) {
  if (p === SYSTEM_FILE) return '<span class="badge b1">system prompt</span>';
  if (/CLAUDE\.md$/.test(p)) return '<span class="badge b3">instruções no contexto</span>';
  if (/SKILL\.md$/.test(p)) return '<span class="badge b4">skill</span>';
  if (/MEMORY\.md$/.test(p)) return '<span class="badge b5">memória</span>';
  if (/\/commands\//.test(p)) return '<span class="badge">comando /' + esc(p.split('/').pop().replace('.md', '')) + '</span>';
  if (/settings\.json$/.test(p)) return '<span class="badge">permissões e hooks</span>';
  if (/^specs\//.test(p)) return '<span class="badge b2">spec (SDD)</span>';
  return '';
}

function validateEditor() {
  const p = state.active, warn = $('#editorWarn');
  let msg = '';
  if (p && /\.json$/.test(p)) { try { JSON.parse(state.files[p]); } catch (e) { msg = 'JSON inválido: ' + e.message + '. O harness vai ignorar este arquivo até você corrigir.'; } }
  warn.textContent = msg; warn.hidden = !msg;
}

function updateGutter() {
  const n = $('#editor').value.split('\n').length;
  $('#gutter').textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
  $('#gutter').scrollTop = $('#editor').scrollTop;
}

// ---------- Explorer ----------
const collapsed = new Set(['.claude/plugins/mcp-relogio', '.claude/plugins/sdd-kit']);
function tree(paths) {
  const root = {};
  for (const p of paths) {
    let node = root;
    const parts = p.split('/');
    parts.forEach((part, i) => {
      if (i === parts.length - 1) node[part] = p;
      else node = node[part + '/'] = node[part + '/'] || {};
    });
  }
  return root;
}
function renderTree(node, prefix = '', depth = 0) {
  const keys = Object.keys(node).sort((a, b) => (b.endsWith('/') - a.endsWith('/')) || a.localeCompare(b));
  return keys.map(k => {
    if (k.endsWith('/')) {
      const full = prefix + k.slice(0, -1);
      const closed = collapsed.has(full);
      return `<div class="node dir" data-dir="${esc(full)}" style="--d:${depth}">${closed ? '▸' : '▾'} ${esc(k)}</div>${closed ? '' : renderTree(node[k], full + '/', depth + 1)}`;
    }
    const p = node[k];
    return `<div class="node file ${p === state.active ? 'on' : ''}" data-open="${esc(p)}" style="--d:${depth}"><span>${icon(p)} ${esc(k)}</span><button class="del" data-del="${esc(p)}" title="Apagar" aria-label="Apagar ${esc(k)}">🗑</button></div>`;
  }).join('');
}
const icon = (p) => /CLAUDE\.md$/.test(p) ? '📘' : /SKILL\.md$/.test(p) ? '🧩' : /MEMORY\.md$/.test(p) ? '🧠' : /\.json$/.test(p) ? '⚙️' : /\.js$/.test(p) ? '📜' : '📄';

function renderExplorer() {
  const el = $('#explorer');
  if (!el) return;
  const files = Object.keys(state.files);
  const proj = files.filter(f => f !== SYSTEM_FILE && !f.startsWith('~'));
  el.innerHTML = `
    <div class="sec-title">Harness</div>
    <div class="node file ${state.active === SYSTEM_FILE ? 'on' : ''}" data-open="${esc(SYSTEM_FILE)}" style="--d:0"><span>⚙ system-prompt.md</span></div>
    <div class="sec-title">Usuário (~)</div>
    <div class="node file ${state.active === '~/.claude/CLAUDE.md' ? 'on' : ''}" data-open="~/.claude/CLAUDE.md" style="--d:0"><span>📘 ~/.claude/CLAUDE.md</span></div>
    <div class="sec-title">Projeto <button class="mini" id="newFileBtn" title="Novo arquivo">+ arquivo</button></div>
    <form id="newFileForm" hidden><input id="newFileName" placeholder="ex.: .claude/skills/minha/SKILL.md" aria-label="Caminho do novo arquivo"></form>
    ${renderTree(tree(proj))}
    <div class="sec-title">Plugins</div>
    ${plugins().map(p => `<label class="plug"><input type="checkbox" data-plugin="${esc(p.name)}" ${p.enabled ? 'checked' : ''}><div><b>${esc(p.name)}</b> <span class="muted small">${esc(p.manifest.version || '')}</span><div class="small muted">${esc(p.manifest.description || '')}</div></div></label>`).join('') || '<div class="muted small pad">Nenhum plugin.</div>'}
    <div class="sec-title">Skills ativas</div>
    ${skills().map(s => `<div class="node file" data-open="${esc(s.path)}" style="--d:0"><span>🧩 ${esc(s.name)} <span class="muted small">${esc(s.origem)}</span></span></div>`).join('') || '<div class="muted small pad">Nenhuma.</div>'}
    <div class="sec-title">Comandos</div>
    ${commands().map(c => `<div class="node file" data-fill="/${esc(c.name)} " style="--d:0"><span>/${esc(c.name)} <span class="muted small">${esc(c.description)}</span></span></div>`).join('') || '<div class="muted small pad">Nenhum.</div>'}
  `;
}

// ---------- Aulas ----------
let lessonView = 'lista';
function renderLessons() {
  const el = $('#lessons');
  if (!el) return;
  const done = Object.keys(state.done).filter(k => state.done[k]).length;
  $('#progress').textContent = `${done}/${LESSONS.length} aulas`;
  if (lessonView === 'lista') {
    let grupo = '';
    el.innerHTML = `<div class="pad"><div class="pbar"><i style="width:${(done / LESSONS.length) * 100}%"></i></div></div>` + LESSONS.map((l, i) => {
      const g = l.grupo !== grupo ? `<div class="sec-title">${esc(l.grupo)}</div>` : '';
      grupo = l.grupo;
      return `${g}<button class="lesson-item ${state.done[l.id] ? 'done' : ''}" data-lesson="${l.id}"><span class="n">${state.done[l.id] ? '✓' : i + 1}</span>${esc(l.titulo)}</button>`;
    }).join('');
    return;
  }
  const i = LESSONS.findIndex(l => l.id === state.lesson);
  const l = LESSONS[i] || LESSONS[0];
  el.innerHTML = `<div class="lesson">
    <button class="link" data-lessons="lista">← Todas as aulas</button>
    <div class="muted small">${esc(l.grupo)} · aula ${i + 1} de ${LESSONS.length}</div>
    <h2>${esc(l.titulo)}</h2>
    <div class="lesson-body">${l.html}</div>
    <div class="try"><div class="sec-title">Experimente</div>${l.acoes.map((a, j) => `<button class="btn try-btn" data-act="${j}">▶ ${esc(a.label)}</button>`).join('')}</div>
    <div class="row between">
      ${i > 0 ? `<button class="btn" data-goto="${LESSONS[i - 1].id}">← Anterior</button>` : '<span></span>'}
      ${i < LESSONS.length - 1 ? `<button class="btn primary" data-next="${LESSONS[i + 1].id}">Concluir e avançar →</button>` : `<button class="btn primary" data-next="">Concluir curso 🎓</button>`}
    </div></div>`;
}

function runAction(a) {
  switch (a.t) {
    case 'send': setPanel('chat'); showPane('claude'); submit(a.text); break;
    case 'fill': $('#prompt').value = a.text; $('#prompt').focus(); break;
    case 'open': openFile(a.path); break;
    case 'tab': setPanel(a.tab); showPane('claude'); break;
    case 'term': showPane('editor'); runTerm(a.cmd); break;
    case 'reset': doReset(); break;
  }
}

// ---------- Painel de contexto / requisição ----------
function renderContextMini() {
  const u = contextUsage();
  const el = $('#ctxMini');
  if (!el) return;
  el.innerHTML = `<div class="bar small-bar">${u.secs.filter(s => s.tokens).map(s => `<i class="${s.cor}" style="width:${Math.min(100, (s.tokens / u.janela) * 100)}%"></i>`).join('')}</div><span>${fmt(u.total)} / ${fmt(u.janela)} tokens · ${Math.round(u.pct * 100)}%</span>`;
  el.classList.toggle('warn', u.pct > 0.75);
}

function renderContext() {
  renderContextMini();
  const el = $('#pane-contexto');
  if (!el || el.hidden) return;
  const u = contextUsage();
  const openIds = new Set([...el.querySelectorAll('details[open]')].map(d => d.dataset.id));
  el.innerHTML = `
    <div class="pad">
      <div class="row between"><b>Janela de contexto</b>
        <label class="small">Tamanho: <select id="winSel">${[8000, 16000, 32000, 200000, 1000000].map(n => `<option value="${n}" ${n === state.settings.windowSize ? 'selected' : ''}>${fmt(n)}</option>`).join('')}</select></label></div>
      <div class="bar">${u.secs.filter(s => s.tokens).map(s => `<i class="${s.cor}" style="width:${Math.min(100, (s.tokens / u.janela) * 100)}%" title="${esc(s.label)}: ${fmt(s.tokens)}"></i>`).join('')}</div>
      <div class="small muted">~${fmt(u.total)} de ${fmt(u.janela)} tokens (${(u.pct * 100).toFixed(1)}%). Estimativa de ~3,6 caracteres por token. Acima de 90%, o harness compacta sozinho.</div>
      <p class="small">Isto é <b>tudo</b> que o modelo recebe a cada chamada, na ordem. Desmarque uma parte para tirá-la do contexto e ver o comportamento mudar.</p>
    </div>
    ${u.secs.map(s => `<details class="sec" data-id="${s.id}" ${openIds.has(s.id) ? 'open' : ''}>
      <summary><span class="dot ${s.cor}"></span>${s.id === 'conversa' ? '<span class="cb"></span>' : `<input type="checkbox" data-ctx="${s.id}" ${s.on ? 'checked' : ''} aria-label="Incluir ${esc(s.label)}">`}
        <span class="lbl">${esc(s.label)}</span><span class="tok">${s.on ? fmt(s.tokens) : 'desligada'}</span></summary>
      <div class="sec-body"><div class="small muted">${esc(s.explica)} <span class="mono">Origem: ${esc(s.origem)}</span></div>
      ${s.id === 'conversa' ? renderConversa() : `<pre>${esc(s.text || '(vazio)')}</pre>`}</div></details>`).join('')}`;
}

function renderConversa() {
  if (!state.messages.length) return '<p class="small muted">Vazia. Mande uma mensagem.</p>';
  return state.messages.map(m => `<div class="cmsg ${m.role}"><b>${m.role}</b> ${(m.content || []).map(b => {
    if (b.type === 'text') return `<div class="blk"><span class="tag">text</span> ${esc(b.text.slice(0, 220))}${b.text.length > 220 ? '…' : ''}</div>`;
    if (b.type === 'tool_use') return `<div class="blk"><span class="tag ferramenta">tool_use</span> ${esc(b.name)} ${esc(JSON.stringify(b.input).slice(0, 120))}</div>`;
    if (b.type === 'tool_result') return `<div class="blk"><span class="tag ${b.is_error ? 'err' : 'ok'}">tool_result</span> ${esc(String(b.content).slice(0, 160))}${String(b.content).length > 160 ? '…' : ''} <span class="muted">(~${fmt(tokens(b.content))} tokens)</span></div>`;
    return `<div class="blk"><span class="tag">${esc(b.type)}</span></div>`;
  }).join('')}</div>`).join('');
}

function renderRequest() {
  const el = $('#reqJson');
  if (!el || $('#pane-requisicao').hidden) return;
  const r = buildRequest();
  el.textContent = JSON.stringify(r, null, 2);
  $('#reqInfo').innerHTML = state.settings.mode === 'api'
    ? `Modo API: este corpo vai para <code>POST https://api.anthropic.com/v1/messages</code> com o modelo <code>${esc(state.settings.model)}</code>.`
    : 'Modo simulado: este é o corpo que <b>seria</b> enviado à API. O modelo simulado recebe exatamente estas mensagens.';
}

function renderHarnessPane() {
  renderFlow();
  const hk = hookConfig();
  const perms = settingsJson().permissions || {};
  $('#hooksList').innerHTML = Object.keys(hk).length ? Object.entries(hk).map(([ev, list]) => list.map(x => `<li><b>${esc(ev)}</b>${x.matcher ? ` <span class="muted">(${esc(x.matcher)})</span>` : ''} · <span class="muted">${esc(x.origem)}</span><div class="mono small">${esc((x.hooks || []).map(y => y.command).join(' ; '))}</div></li>`).join('')).join('') : '<li class="muted">Nenhum hook.</li>';
  $('#permsList').innerHTML = ['allow', 'ask', 'deny'].map(k => `<li><span class="tag ${k === 'deny' ? 'err' : k === 'allow' ? 'ok' : ''}">${k}</span> ${(perms[k] || []).map(r => `<code>${esc(r)}</code>`).join(' ') || '<span class="muted">vazio</span>'}</li>`).join('');
}

let panel = 'chat';
function setPanel(p) {
  panel = p;
  document.querySelectorAll('.ptab').forEach(b => b.classList.toggle('on', b.dataset.panel === p));
  ['chat', 'contexto', 'harness', 'requisicao'].forEach(id => { $('#pane-' + id).hidden = id !== p; });
  if (p === 'contexto') renderContext();
  if (p === 'requisicao') renderRequest();
  if (p === 'harness') renderHarnessPane();
  if (p === 'chat') renderChat();
}

function showPane(p) { document.body.dataset.view = p; document.querySelectorAll('.mnav button').forEach(b => b.classList.toggle('on', b.dataset.pane === p)); }

function renderMode() {
  const api = state.settings.mode === 'api';
  $('#modePill').textContent = api ? `API · ${state.settings.model}` : 'Simulado';
  $('#modePill').className = 'pill ' + (api ? 'api' : 'sim');
}

function renderAll() {
  renderMode(); renderTabs(); renderEditor(); renderExplorer(); renderLessons(); renderChat();
  if (panel === 'contexto') renderContext();
  if (panel === 'requisicao') renderRequest();
  if (panel === 'harness') renderHarnessPane();
}
function refreshAll() { renderExplorer(); renderContext(); renderRequest(); if (panel === 'harness') renderHarnessPane(); renderContextMini(); }

function doReset() {
  resetAll(); sim.plan = null;
  $('#termOut').innerHTML = '';
  term('Projeto restaurado ao estado inicial.', 'ok');
  renderAll();
}

// ---------- Terminal interativo ----------
async function runTerm(cmd) {
  cmd = cmd.trim();
  if (!cmd) return;
  term('$ ' + cmd, 'cmd');
  if (cmd === 'clear') { $('#termOut').innerHTML = ''; return; }
  const r = await shell(cmd);
  if (r.out) term(r.out, r.code ? 'err' : '');
  renderExplorer(); renderEditor();
}

// ---------- Configurações ----------
function openSettings() {
  const d = $('#settingsDlg');
  $('#setMode').value = state.settings.mode;
  $('#setKey').value = apiKey.get();
  $('#setRemember').checked = apiKey.lembrada();
  const known = [...$('#setModel').options].map(o => o.value);
  $('#setModel').value = known.includes(state.settings.model) ? state.settings.model : 'outro';
  $('#setModelCustom').value = known.includes(state.settings.model) ? '' : state.settings.model;
  $('#setModelCustom').hidden = $('#setModel').value !== 'outro';
  $('#usage').textContent = state.tokensUsados.entrada ? `Tokens usados na API neste navegador: ${fmt(state.tokensUsados.entrada)} de entrada, ${fmt(state.tokensUsados.saida)} de saída.` : '';
  d.showModal();
}
function saveSettings() {
  state.settings.mode = $('#setMode').value;
  state.settings.model = $('#setModel').value === 'outro' ? ($('#setModelCustom').value.trim() || 'claude-opus-5-5') : $('#setModel').value;
  apiKey.set($('#setKey').value.trim(), $('#setRemember').checked);
  save(); renderMode(); refreshAll();
  if (state.settings.mode === 'api' && !apiKey.get()) addT({ k: 'notice', text: 'Modo API ligado, mas sem chave. Cole a chave nas Configurações.' });
}

// ---------- Eventos ----------
function bind() {
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-perm],[data-send],[data-open],[data-close],[data-tab],[data-dir],[data-del],[data-fill],[data-lesson],[data-lessons],[data-act],[data-next],[data-goto],[data-panel],[data-pane],#newFileBtn');
    if (!t) return;
    const d = t.dataset;
    if (d.perm) { const r = pendingPerms.get(d.id); if (r) r(d.perm); return; }
    if (d.send) { submit(d.send); return; }
    if (d.del) {
      e.stopPropagation();
      if (t.dataset.armed) { delete state.files[d.del]; save(); renderAll(); term(`arquivo apagado: ${d.del}`); }
      else { t.dataset.armed = '1'; t.textContent = 'apagar?'; setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = '🗑'; } }, 2500); }
      return;
    }
    if (d.close) { e.stopPropagation(); closeTab(d.close); return; }
    if (d.open) { openFile(d.open); return; }
    if (d.tab) { state.active = d.tab; save(); renderTabs(); renderEditor(); renderExplorer(); return; }
    if (d.dir) { collapsed.has(d.dir) ? collapsed.delete(d.dir) : collapsed.add(d.dir); renderExplorer(); return; }
    if (d.fill) { $('#prompt').value = d.fill; $('#prompt').dispatchEvent(new Event('input')); setPanel('chat'); showPane('claude'); $('#prompt').focus(); return; }
    if (d.lesson) { state.lesson = d.lesson; lessonView = 'aula'; save(); renderLessons(); return; }
    if (d.lessons) { lessonView = 'lista'; renderLessons(); return; }
    if (d.goto) { state.lesson = d.goto; save(); renderLessons(); $('#lessons').scrollTop = 0; return; }
    if (d.next !== undefined) {
      state.done[state.lesson] = true;
      if (d.next) state.lesson = d.next; else lessonView = 'lista';
      save(); renderLessons(); $('#lessons').scrollTop = 0; return;
    }
    if (d.act !== undefined) { const l = LESSONS.find(x => x.id === state.lesson); runAction(l.acoes[+d.act]); return; }
    if (d.panel) { setPanel(d.panel); return; }
    if (d.pane) { showPane(d.pane); return; }
    if (t.id === 'newFileBtn') { const f = $('#newFileForm'); f.hidden = !f.hidden; if (!f.hidden) $('#newFileName').focus(); }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.plugin) {
      if (!setPluginEnabled(t.dataset.plugin, t.checked)) { t.checked = !t.checked; term('settings.json está com JSON inválido; corrija antes de mudar plugins.', 'err'); return; }
      term(`plugin ${t.dataset.plugin} ${t.checked ? 'habilitado' : 'desabilitado'} (enabledPlugins em .claude/settings.json)`, 'ok');
      renderAll(); return;
    }
    if (t.dataset.ctx) { state.ctx[t.dataset.ctx] = t.checked; save(); refreshAll(); return; }
    if (t.id === 'winSel') { state.settings.windowSize = +t.value; save(); renderContext(); return; }
    if (t.id === 'setModel') $('#setModelCustom').hidden = t.value !== 'outro';
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'newFileForm') {
      e.preventDefault();
      const p = normPath($('#newFileName').value);
      if (!p) return;
      if (state.files[p] == null) state.files[p] = p.endsWith('SKILL.md') ? '---\nname: minha-skill\ndescription: Diga aqui QUANDO usar esta skill.\n---\n\n# Instruções\n' : '';
      save(); openFile(p); renderAll();
    }
  });

  const ta = $('#editor');
  let t;
  ta.addEventListener('input', () => {
    if (!state.active) return;
    state.files[state.active] = ta.value;
    save(); updateGutter();
    clearTimeout(t); t = setTimeout(() => { validateEditor(); refreshAll(); }, 400);
  });
  ta.addEventListener('scroll', () => { $('#gutter').scrollTop = ta.scrollTop; });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
  });

  const pr = $('#prompt');
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); const v = pr.value; pr.value = ''; autoGrow(); submit(v); });
  pr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  const autoGrow = () => { pr.style.height = 'auto'; pr.style.height = Math.min(160, pr.scrollHeight) + 'px'; renderHint(); };
  pr.addEventListener('input', autoGrow);
  function renderHint() {
    const v = pr.value;
    const hint = $('#hint');
    if (v.startsWith('/')) {
      const q = v.slice(1).split(' ')[0];
      const all = [...Object.entries(BUILTINS).map(([k, d]) => ({ name: k, description: d, tipo: 'interno' })), ...commands().map(c => ({ ...c, tipo: 'prompt' }))].filter(c => c.name.startsWith(q));
      hint.innerHTML = all.map(c => `<button type="button" class="hint-item" data-fill="/${esc(c.name)} "><b>/${esc(c.name)}</b> <span class="muted">${esc(c.description)}</span> <span class="tag">${c.tipo}</span></button>`).join('');
      hint.hidden = !all.length;
    } else if (v.startsWith('#')) { hint.innerHTML = '<div class="hint-item muted">🧠 Mensagens com # são salvas na memória (MEMORY.md), sem chamar o modelo.</div>'; hint.hidden = false; }
    else hint.hidden = true;
  }

  $('#termIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = e.target.value; e.target.value = ''; runTerm(v); } });
  $('#runTests').addEventListener('click', () => runTerm('npm test'));
  $('#clearTerm').addEventListener('click', () => { $('#termOut').innerHTML = ''; });
  $('#resetBtn').addEventListener('click', (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = 'Restaurar projeto'; doReset(); }
    else { b.dataset.armed = '1'; b.textContent = 'Confirmar restauração?'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Restaurar projeto'; }, 3000); }
  });
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#modePill').addEventListener('click', openSettings);
  $('#settingsForm').addEventListener('submit', (e) => { if (e.submitter?.value === 'ok') saveSettings(); });
  document.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-side]').forEach(x => x.classList.toggle('on', x.dataset.side === b.dataset.side));
    $('#lessons').hidden = b.dataset.side !== 'aulas';
    $('#explorer').hidden = b.dataset.side !== 'arquivos';
    showPane('side');
  }));
  $('#copyReq').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#reqJson').textContent); $('#copyReq').textContent = 'Copiado!'; setTimeout(() => { $('#copyReq').textContent = 'Copiar'; }, 1500); } catch { /* sem clipboard */ } });
}

// ---------- Início ----------
bind();
if (state.lesson && state.done && Object.keys(state.done).length) lessonView = 'lista'; else lessonView = 'aula';
showPane('side');
setPanel('chat');
renderAll();
term('Terminal do navegador. Comandos: npm test, ls, cat <arquivo>, echo, pwd, date, clear.', 'muted');
