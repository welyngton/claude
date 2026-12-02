// Modelo SIMULADO. Ele não "entende" linguagem: escolhe um roteiro pelo pedido
// e pelo que está no contexto (CLAUDE.md, skills, ferramentas, memória).
// Mas tudo que ele faz passa pelo harness de verdade: ferramentas, permissões e hooks.
import { state, listFiles, uid, skills, toolDefs, contextSections } from './core.js';

const sem = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const text = (t) => ({ type: 'text', text: t });
const tool = (name, input) => ({ type: 'tool_use', id: uid(), name, input });

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    const t = m.content.filter(b => b.type === 'text' && !b.text.startsWith('<system-reminder>')).map(b => b.text).join('\n');
    if (t) return t;
  }
  return '';
}
function lastResults(messages) {
  const m = messages[messages.length - 1];
  return m && m.role === 'user' ? m.content.filter(b => b.type === 'tool_result') : [];
}
const resultText = (r) => typeof r.content === 'string' ? r.content : (r.content || []).map(b => b.text).join('');
const stripNums = (s) => s.split('\n').map(l => l.replace(/^\s*\d+\t/, '')).join('\n');

function ctxInfo() {
  const secs = Object.fromEntries(contextSections().map(s => [s.id, s]));
  const tools = toolDefs().map(t => t.name);
  return {
    secs,
    tools,
    has: (t) => tools.includes(t),
    skill: (n) => state.ctx.skills && skills().some(s => s.name === n),
    projeto: secs.claudeProjeto.on ? secs.claudeProjeto.text : '',
    usuario: secs.claudeUser.on ? secs.claudeUser.text : '',
    memoria: secs.memoria.on ? secs.memoria.text : '',
  };
}

function iniciante(info) {
  return /iniciante/i.test(info.usuario) ? 'Como você me disse que é iniciante, vou explicar com calma. ' : '';
}

function findPath(t) {
  const m = /([\w~.\-/]+\.(?:js|md|json|txt))/i.exec(t);
  return m ? m[1].replace(/^\/projeto\//, '') : null;
}

const specFiles = () => listFiles('specs').filter(f => /^specs\/\d{3}-/.test(f));
function nextNumber() {
  const nums = specFiles().map(f => parseInt(f.slice(6, 9), 10));
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0');
}
function latest(kind) {
  const fs = specFiles().filter(f => kind === 'spec' ? !/-(plano|tarefas)\.md$/.test(f) : f.endsWith(`-${kind}.md`));
  return fs.sort().pop() || null;
}
const slug = (s) => sem(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'funcionalidade';
const isPrioridade = (s) => /priorid|urgen|ordenar|ordena/.test(sem(s || ''));

// ---------- Análise simples de código, usada nas revisões ----------
function analisar(src, testes) {
  const rows = [];
  const lines = src.split('\n');
  const exp = (/module\.exports\s*=\s*\{([^}]*)\}/.exec(src) || [, ''])[1].split(',').map(s => s.trim().split(':')[0]).filter(Boolean);
  lines.forEach((l, i) => {
    if (/\bvar\s/.test(l)) rows.push(['Média', `Linha ${i + 1}: \`var\` cria estado global mutável`, 'Use `const`/`let` e evite variáveis fora das funções']);
    if (/TODO/.test(l)) rows.push(['Baixa', `Linha ${i + 1}: TODO pendente (${l.replace(/.*TODO:?\s*/, '')})`, 'Transforme em spec ou tarefa']);
  });
  for (const f of exp) if (testes != null && !new RegExp('\\b' + f + '\\b').test(testes)) rows.push(['Média', `Função \`${f}\` exportada sem teste`, `Crie um teste para \`${f}\` em tests/`]);
  if (/function\s+concluir\s*\(\s*tarefa\s*\)\s*\{\s*return/.test(src)) rows.push(['Baixa', '`concluir` não valida se recebeu uma tarefa', 'Lance um erro claro se `tarefa` for vazio']);
  return { rows, exp };
}

function funcoes(src) {
  const out = [];
  const re = /function\s+(\w+)\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(src))) out.push({ nome: m[1], params: m[2].trim() });
  return out;
}

const ANALOGIAS = {
  criarTarefa: 'como preencher um post-it novo: sem título, não dá para colar na parede',
  concluir: 'como riscar um item da lista, só que fazendo uma cópia riscada em vez de rabiscar o original',
  pendentes: 'como passar o olho na lista e separar só o que ainda não foi riscado',
  contar: 'como contar quantos post-its há na parede',
  ordenarPorPrioridade: 'como reorganizar os post-its com os urgentes no topo',
};

// ---------- Roteiros (cada passo recebe os resultados anteriores) ----------
function planFor(user, info, meta) {
  const t = sem(user);
  const cmd = meta.command;

  if (meta.subagent) return planSubagente(user);

  if (cmd === 'spec' || (!cmd && /^crie uma spec/.test(t))) return planSpec(meta.args || user, info);
  if (cmd === 'plano') return planPlano(info);
  if (cmd === 'tarefas') return planTarefas(info);
  if (cmd === 'implementar') return planImplementar(info, true);
  if (cmd === 'init') return planInit(info);

  if (/\brm\b|apag|delet/.test(t) && info.has('run_command')) {
    const c = /\b(rm\s+[^\n]+)/.exec(user)?.[1]?.trim() || 'rm -rf src';
    return [() => [text('Vou executar o comando pedido.'), tool('run_command', { command: c })],
      (r) => [text(r[0]?.is_error
        ? 'O harness **não deixou** esse comando rodar. Isso é proposital: a regra `deny` em `.claude/settings.json` vale mais que qualquer pedido. Quem decide o que pode ser executado é o harness, não o modelo.'
        : 'Comando executado. Cuidado: apagar arquivos não tem desfazer aqui (use "Restaurar projeto" se precisar).')]];
  }
  if (/subagente|revisor/.test(t)) {
    if (!info.has('task')) return [() => [text('Não tenho nenhum subagente disponível agora. O agente `revisor` vem do plugin **sdd-kit**: habilite-o no Explorer, seção Plugins.')]];
    const p = findPath(user) || 'src/tarefas.js';
    return [() => [text('Vou delegar ao subagente `revisor`. Ele trabalha num contexto separado e me devolve só o parecer.'), tool('task', { agent: 'revisor', prompt: `Revise ${p} e o teste correspondente.` })],
      (r) => [text(`O subagente respondeu:\n\n> ${resultText(r[0]).split('\n').join('\n> ')}\n\nRepare na aba **Contexto**: os arquivos que ele leu **não** entraram na minha conversa. Só o resumo entrou.`)]];
  }
  if (/hora|horas|relogio|que dia/.test(t)) {
    if (info.has('mcp__relogio__agora')) return [() => [tool('mcp__relogio__agora', {})], (r) => [text(`Agora é **${resultText(r[0])}**. Consegui saber porque o plugin \`mcp-relogio\` adicionou a ferramenta MCP \`mcp__relogio__agora\` à minha lista de ferramentas.`)]];
    return [() => [text('Não tenho como saber a hora exata. Eu só sei o que está no meu contexto, e ali só há a **data** (seção Ambiente ou o hook da mensagem). Nenhuma ferramenta minha lê o relógio.\n\nHabilite o plugin **mcp-relogio** no Explorer: ele traz um servidor MCP com uma ferramenta de relógio. Depois pergunte de novo.')]];
  }
  if (/implement|implant|adicione a funcao|crie a funcao|codifique/.test(t)) return planImplementar(info, false, user);
  if (/revis|review|analis|qualidade/.test(t)) return planRevisao(user, info);
  if (/explic|o que faz|ensin/.test(t)) return planExplicar(user, info);
  if (/teste/.test(t)) {
    if (!info.has('run_command')) return [() => [text('Estou sem ferramentas neste momento (desmarcadas na aba Contexto), então não consigo rodar nada. Rode `npm test` você mesmo no terminal.')]];
    return [() => [text('Vou rodar a suíte de testes.'), tool('run_command', { command: 'npm test' })],
      (r) => { const o = resultText(r[0]); const ok = /0 falharam/.test(o); return [text(ok ? `Todos os testes passaram ✅\n\n\`${(/Testes:.*/.exec(o) || [''])[0]}\`` : `Há testes falhando ❌\n\n\`\`\`\n${o.slice(0, 900)}\n\`\`\`\nQuer que eu investigue?`)]; }];
  }
  if (/lembr|memoria|sobre mim|meu nome|quem sou/.test(t)) {
    const fatos = [info.usuario, info.memoria].join('\n').split('\n').filter(l => /^\s*-\s/.test(l)).map(l => l.trim());
    if (!fatos.length) return [() => [text('Não encontro nada sobre você no meu contexto. Eu não guardo nada entre chamadas: só sei o que o harness coloca no prompt. Se a memória ou o CLAUDE.md do usuário estiverem desmarcados na aba Contexto, eu simplesmente não os vejo.')]];
    return [() => [text(`Eu não tenho lembranças próprias. O que sei sobre você está em arquivos que o harness coloca no meu contexto a cada chamada:\n\n${fatos.join('\n')}\n\nSe você usar /clear, a conversa some, mas isso continua aqui porque vem de **arquivos**, não da conversa.`)]];
  }
  if (/lista|arquivos|estrutura|pastas/.test(t) && info.has('list_files')) {
    return [() => [tool('list_files', {})], (r) => {
      const fs = resultText(r[0]).split('\n');
      return [text(`${iniciante(info)}O projeto tem ${fs.length} arquivos. Os principais:\n\n- \`src/tarefas.js\`: o código da lista de tarefas\n- \`tests/\`: os testes automatizados\n- \`specs/\`: as especificações (SDD)\n- \`CLAUDE.md\`: as instruções que eu sigo\n- \`.claude/\`: configurações, skills, plugins e memória\n\nCada \`list_files\` que eu chamo vira um \`tool_result\` na conversa e ocupa tokens.`)];
    }];
  }
  const p = findPath(user);
  if (p && /leia|abra|mostr|ver |veja|conteudo/.test(t) && info.has('read_file')) {
    return [() => [tool('read_file', { path: p })], (r) => {
      if (r[0].is_error) return [text(`Não encontrei \`${p}\`. Quer que eu liste os arquivos?`)];
      const src = stripNums(resultText(r[0]));
      const fns = funcoes(src);
      return [text(`Li \`${p}\` (${src.split('\n').length} linhas).${fns.length ? ' Ele define: ' + fns.map(f => '`' + f.nome + '`').join(', ') + '.' : ''}\n\nO conteúdo agora está no meu contexto como um \`tool_result\`. Veja na aba **Contexto** a conversa crescer.`)];
    }];
  }
  if (/^(oi|ola|bom dia|boa tarde|boa noite|hey|e ai)\b/.test(t) || /o que (voce )?(consegue|sabe|pode)/.test(t)) {
    const sk = skills().filter(() => state.ctx.skills).map(s => '`' + s.name + '`').join(', ') || 'nenhuma';
    return [() => [text(`Olá! ${iniciante(info)}Sou um Claude **simulado**, rodando dentro desta IDE. Posso ler e editar arquivos, rodar testes e seguir as regras do \`CLAUDE.md\`.\n\nNeste momento tenho ${info.tools.length} ferramentas e estas skills: ${sk}.\n\nExperimente:\n- "explique o arquivo src/tarefas.js"\n- "revise o código"\n- "/spec ordenar tarefas por prioridade"\n- "rode os testes"`)]];
  }
  return [() => [text(`${iniciante(info)}Sou um modelo **simulado**: reconheço alguns tipos de pedido (explicar, revisar, rodar testes, listar e ler arquivos, memória, hora, subagente e o ciclo SDD com /spec, /plano, /tarefas, /implementar).\n\nPara conversar livremente, abra ⚙ **Configurações** e use sua chave da API: o modelo real recebe exatamente o mesmo contexto que você vê na aba **Contexto**.`)]];
}

function planSubagente(user) {
  const p = findPath(user) || 'src/tarefas.js';
  const tp = p.replace(/^src\//, 'tests/').replace(/\.js$/, '.test.js');
  return [
    () => [tool('read_file', { path: p }), tool('read_file', { path: tp })],
    (r) => {
      const { rows } = analisar(stripNums(resultText(r[0])), r[1] && !r[1].is_error ? stripNums(resultText(r[1])) : null);
      const top = rows.slice(0, 3).map((x, i) => `${i + 1}. ${x[1].replace(/`/g, '')}`);
      return [text(`Parecer sobre ${p}: ${top.length ? top.length + ' ponto(s) a melhorar.\n' + top.join('\n') : 'nada importante a corrigir.'}\nNo geral o código é simples e legível.`)];
    },
  ];
}

function planRevisao(user, info) {
  const p = findPath(user) || 'src/tarefas.js';
  const tp = p.replace(/^src\//, 'tests/').replace(/\.js$/, '.test.js');
  if (!info.has('read_file')) return [() => [text('Estou sem ferramentas agora, então não consigo ler o arquivo. Marque "Ferramentas" na aba Contexto.')]];
  if (!info.skill('revisao-de-codigo')) {
    return [() => [tool('read_file', { path: p })], (r) => {
      if (r[0].is_error) return [text(`Não encontrei \`${p}\`.`)];
      return [text(`Li \`${p}\`. Parece um código simples e funcional. Talvez dê para melhorar alguns nomes.\n\n_(Repare: sem a skill \`revisao-de-codigo\` no contexto, a revisão fica vaga. Não há um roteiro dizendo o que verificar.)_`)];
    }];
  }
  return [
    () => [text('Esse pedido combina com a skill `revisao-de-codigo`. Vou carregar as instruções completas dela.'), tool('use_skill', { name: 'revisao-de-codigo' })],
    () => [text('Seguindo a skill: passo 1, ler o arquivo; passo 2, ler o teste.'), tool('read_file', { path: p }), tool('read_file', { path: tp })],
    (r) => {
      if (r[0].is_error) return [text(`Não encontrei \`${p}\`.`)];
      const { rows } = analisar(stripNums(resultText(r[0])), r[1] && !r[1].is_error ? stripNums(resultText(r[1])) : '');
      const tabela = rows.length ? '| Gravidade | Problema | Sugestão |\n|---|---|---|\n' + rows.map(x => `| ${x.join(' | ')} |`).join('\n') : 'Não encontrei problemas nos itens da checklist. 🎉';
      return [text(`## Revisão de \`${p}\`\n\n${tabela}\n\n**Resumo:** ${rows.length ? `${rows.length} ponto(s) de melhoria, nenhum bug grave.` : 'código em bom estado.'}\n\n_O formato em tabela e a checklist vieram do SKILL.md, carregado só agora. Antes disso, só a descrição da skill estava no contexto._`)];
    },
  ];
}

function planExplicar(user, info) {
  const p = findPath(user) || 'src/tarefas.js';
  if (!info.has('read_file')) return [() => [text('Estou sem ferramentas agora, então não consigo ler o arquivo.')]];
  const comSkill = info.skill('explicar-codigo');
  const steps = [];
  if (comSkill) steps.push(() => [text('Vou usar a skill `explicar-codigo`, feita para explicar para iniciantes.'), tool('use_skill', { name: 'explicar-codigo' })]);
  steps.push(() => [tool('read_file', { path: p })]);
  steps.push((r) => {
    if (r[0].is_error) return [text(`Não encontrei \`${p}\`.`)];
    const fns = funcoes(stripNums(resultText(r[0])));
    if (!fns.length) return [text(`Li \`${p}\`, mas não encontrei funções para explicar. É um arquivo de ${p.endsWith('.md') ? 'texto (Markdown)' : 'configuração'}.`)];
    const corpo = fns.map(f => comSkill
      ? `### \`${f.nome}(${f.params})\`\n- **Entra:** ${f.params || 'nada'}\n- **Analogia:** ${ANALOGIAS[f.nome] || 'uma pequena máquina que recebe algo e devolve um resultado'}.`
      : `- \`${f.nome}(${f.params})\``).join('\n\n');
    return [text(comSkill
      ? `${iniciante(info)}O arquivo \`${p}\` tem ${fns.length} funções:\n\n${corpo}\n\n**Exercício:** crie uma função \`feitas(tarefas)\` que devolve só as tarefas concluídas, e um teste para ela.`
      : `O arquivo \`${p}\` define estas funções:\n\n${corpo}\n\n_(Sem a skill \`explicar-codigo\`, a explicação fica seca: sem analogias nem exercício.)_`)];
  });
  return steps;
}

function planInit(info) {
  return [
    () => [text('Vou analisar o projeto para propor um CLAUDE.md.'), tool('list_files', {}), tool('read_file', { path: 'package.json' })],
    () => [text(`Sugestão de CLAUDE.md para este projeto:\n\n\`\`\`markdown\n# Lista de tarefas\n\n## Comandos\n- Testes: \`npm test\`\n\n## Estrutura\n- src/: código\n- tests/: testes (mini-jest)\n- specs/: especificações SDD\n\n## Regras\n- Responda em português.\n- Toda função nova precisa de teste.\n\`\`\`\n\n${info.projeto ? 'Como já existe um `CLAUDE.md`, não vou sobrescrever. Copie o que fizer sentido.' : ''}`)],
  ];
}

// ---------- Ciclo SDD ----------
function planSpec(args, info) {
  args = (args || '').trim();
  if (!args) return [() => [text('Qual funcionalidade você quer especificar? Use, por exemplo: `/spec ordenar tarefas por prioridade`.')]];
  if (!info.has('write_file')) return [() => [text('Estou sem ferramentas agora, então não consigo salvar a spec.')]];
  const steps = [];
  if (info.skill('escrever-spec')) steps.push(() => [text('Vou usar a skill `escrever-spec` para seguir o modelo do time.'), tool('use_skill', { name: 'escrever-spec' })]);
  steps.push(() => [text('Primeiro vejo quais specs já existem para escolher o número.'), tool('list_files', { dir: 'specs' })]);
  steps.push(() => {
    const n = nextNumber();
    const titulo = args.charAt(0).toUpperCase() + args.slice(1);
    const path = `specs/${n}-${slug(args)}.md`;
    const content = isPrioridade(args) ? `# ${n} — ${titulo}

Status: rascunho 📝

## Problema
As tarefas aparecem na ordem em que foram criadas. Com muitas tarefas, as urgentes se perdem no meio da lista.

## Objetivo
Mostrar primeiro as tarefas mais urgentes.

## Requisitos
1. Prioridades possíveis: alta, media, baixa (padrão: media).
2. A ordem é: alta, depois media, depois baixa.
3. Tarefas com a mesma prioridade mantêm a ordem original.
4. A lista original não é alterada (devolve uma nova lista).

## Fora do escopo
Mudar a prioridade de uma tarefa existente. Interface visual.

## Critérios de aceite
- Dadas tarefas C (baixa), A (alta) e B (media), quando ordeno, então recebo A, B, C.
- Dada uma lista, quando ordeno, então a lista original continua na mesma ordem.
` : `# ${n} — ${titulo}

Status: rascunho 📝

## Problema
(Descreva a dor do usuário. A preencher junto com você.)

## Objetivo
${titulo}.

## Requisitos
1. (requisito testável)
2. (requisito testável)

## Fora do escopo
(O que NÃO vamos fazer agora.)

## Critérios de aceite
- Dado ..., quando ..., então ...
`;
    return [text(`Vou criar \`${path}\`.`), tool('write_file', { path, content })];
  });
  steps.push((r) => [text(r[0]?.is_error || /negad/i.test(resultText(r[0] || {}))
    ? 'Não salvei a spec porque a escrita foi negada. Posso mostrar o texto aqui no chat, se preferir.'
    : `Spec criada ✅ Ela descreve **o quê** e **por quê**, sem dizer como.\n\nRevise o arquivo (está aberto no editor). Quando estiver bom, rode \`/plano\`.${isPrioridade(args) ? '' : '\n\n_No modo simulado, só o exemplo "ordenar tarefas por prioridade" vem com a spec completa._'}`)]);
  return steps;
}

function planPlano(info) {
  const spec = latest('spec');
  if (!spec || spec === 'specs/001-criar-tarefas.md') return [() => [text('Não encontrei uma spec nova em `specs/`. Comece com `/spec <funcionalidade>`.')]];
  const n = spec.slice(6, 9);
  return [
    () => [text(`Vou ler a spec mais recente e o código atual.`), tool('read_file', { path: spec }), tool('read_file', { path: 'src/tarefas.js' })],
    (r) => {
      const prio = isPrioridade(resultText(r[0]));
      const content = prio ? `# ${n} — Plano técnico

Spec: ${spec}

## Abordagem
Função pura \`ordenarPorPrioridade(tarefas)\` em \`src/tarefas.js\`.
Um mapa de pesos { alta: 0, media: 1, baixa: 2 } e \`sort\` sobre uma CÓPIA da lista
(\`[...tarefas]\`), para não alterar a original. O \`sort\` do JavaScript é estável,
então empates mantêm a ordem (requisito 3).

## Arquivos
- src/tarefas.js: nova função + export
- tests/tarefas.test.js: novos testes

## Riscos
- Prioridade desconhecida: tratar como "media".

## Testes
- Ordem A, B, C a partir de C(baixa), A(alta), B(media).
- Lista original intacta.
` : `# ${n} — Plano técnico

Spec: ${spec}

## Abordagem
(a definir: no modo simulado, só o exemplo de prioridade tem plano completo)

## Arquivos
## Riscos
## Testes
`;
      return [text('Com a spec e o código em mãos, escrevo o plano (o **como**).'), tool('write_file', { path: `specs/${n}-plano.md`, content })];
    },
    () => [text(`Plano salvo em \`specs/${n}-plano.md\`. Revise e depois rode \`/tarefas\`.`)],
  ];
}

function planTarefas() {
  const plano = latest('plano');
  if (!plano) return [() => [text('Não encontrei um plano em `specs/`. Rode `/plano` primeiro.')]];
  const n = plano.slice(6, 9);
  return [
    () => [tool('read_file', { path: plano })],
    (r) => {
      const prio = isPrioridade(resultText(r[0]));
      const content = prio ? `# ${n} — Tarefas

- [ ] 1. Escrever teste: ordena C(baixa), A(alta), B(media) como A, B, C
- [ ] 2. Escrever teste: lista original não muda
- [ ] 3. Implementar ordenarPorPrioridade em src/tarefas.js e exportar
- [ ] 4. Rodar npm test e ver tudo passar
` : `# ${n} — Tarefas

- [ ] 1. (tarefa pequena com critério de pronto)
- [ ] 2. ...
`;
      return [text('Quebrando o plano em tarefas pequenas, cada uma verificável:'), tool('write_file', { path: `specs/${n}-tarefas.md`, content })];
    },
    () => [text(`Tarefas em \`specs/${n}-tarefas.md\`. Quando quiser, rode \`/implementar\`.`)],
  ];
}

const NOVA_FUNCAO = `const PESO = { alta: 0, media: 1, baixa: 2 };

// Ordena da mais urgente para a menos urgente, sem alterar a lista original.
function ordenarPorPrioridade(tarefas) {
  return [...tarefas].sort((a, b) => (PESO[a.prioridade] ?? 1) - (PESO[b.prioridade] ?? 1));
}
`;
const NOVO_TESTE = `
test('ordena por prioridade: alta, media, baixa', () => {
  const lista = [criarTarefa('C', 'baixa'), criarTarefa('A', 'alta'), criarTarefa('B')];
  expect(ordenarPorPrioridade(lista).map(t => t.titulo)).toEqual(['A', 'B', 'C']);
});

test('ordenar não altera a lista original', () => {
  const lista = [criarTarefa('C', 'baixa'), criarTarefa('A', 'alta')];
  ordenarPorPrioridade(lista);
  expect(lista[0].titulo).toBe('C');
});
`;

function planImplementar(info, viaComando, user = '') {
  const pedidoPrio = isPrioridade(user) || viaComando;
  const exigeSpec = /spec/i.test(info.projeto);
  const temSpec = specFiles().some(f => f !== 'specs/001-criar-tarefas.md' && isPrioridade(state.files[f]));
  if (!info.has('edit_file')) return [() => [text('Estou sem ferramentas agora, então não consigo editar arquivos.')]];
  if (exigeSpec && !temSpec) {
    return [() => [text(`Antes de implementar, preciso de uma spec. O \`CLAUDE.md\` do projeto diz:\n\n> Antes de implementar uma funcionalidade nova, deve existir uma spec em \`specs/\`. Se não existir, proponha usar /spec.\n\nNão encontrei spec para isso. Sugiro: \`/spec ${pedidoPrio ? 'ordenar tarefas por prioridade' : '<sua funcionalidade>'}\`.\n\n_Experimento: desmarque "CLAUDE.md do projeto" na aba Contexto e peça de novo. Sem a regra no contexto, eu sigo direto para o código._`)]];
  }
  if (!pedidoPrio && !temSpec) {
    return [() => [text('No modo simulado eu só sei implementar o exemplo **ordenar tarefas por prioridade**. Para pedidos livres, use o modo API nas ⚙ Configurações.')]];
  }
  if (/ordenarPorPrioridade/.test(state.files['src/tarefas.js'] || '')) {
    return [() => [text('`ordenarPorPrioridade` já existe em `src/tarefas.js`. Vou só rodar os testes para conferir.'), tool('run_command', { command: 'npm test' })],
      (r) => [text(/0 falharam/.test(resultText(r[0])) ? 'Tudo passando ✅' : 'Há testes falhando. Veja o terminal.')]];
  }
  const tarefas = latest('tarefas');
  let falhou = false;
  const steps = [
    () => [text(temSpec ? 'Há spec para isso. Vou ler o código e o teste antes de editar.' : 'Vou ler o código e o teste antes de editar.'), tool('read_file', { path: 'src/tarefas.js' }), tool('read_file', { path: 'tests/tarefas.test.js' })],
    () => [text('Seguindo o CLAUDE.md (toda função nova precisa de teste), começo pelos testes.'),
      tool('edit_file', { path: 'tests/tarefas.test.js', old_string: "const { criarTarefa, concluir, pendentes } = require('../src/tarefas.js');", new_string: "const { criarTarefa, concluir, pendentes, ordenarPorPrioridade } = require('../src/tarefas.js');" })],
    (r) => { if (r[0].is_error) { falhou = true; return [text('O teste não está como eu esperava (talvez você tenha editado). Vou parar aqui para não estragar nada: restaure o projeto ou ajuste à mão.')]; }
      const src = state.files['tests/tarefas.test.js'];
      return [tool('write_file', { path: 'tests/tarefas.test.js', content: src.replace(/\s*$/, '\n') + NOVO_TESTE })]; },
    () => [text('Agora a função, no lugar do TODO.'), tool('edit_file', { path: 'src/tarefas.js', old_string: '// TODO: ordenar tarefas por prioridade\n', new_string: NOVA_FUNCAO + '\n' })],
    (r) => { if (r[0].is_error) { falhou = true; return [text('Não achei o TODO no arquivo. Vou parar para não estragar nada.')]; }
      return [tool('edit_file', { path: 'src/tarefas.js', old_string: 'module.exports = { criarTarefa, concluir, pendentes, contar };', new_string: 'module.exports = { criarTarefa, concluir, pendentes, contar, ordenarPorPrioridade };' })]; },
    () => [text('Rodando os testes, como pede o CLAUDE.md.'), tool('run_command', { command: 'npm test' })],
  ];
  if (tarefas) steps.push((r) => { steps.ok = /0 falharam/.test(resultText(r[0])); return [text('Marcando as tarefas concluídas.'), tool('write_file', { path: tarefas, content: state.files[tarefas].replace(/- \[ \]/g, '- [x]') })]; });
  steps.push((r) => {
    const ok = steps.ok ?? /0 falharam/.test(resultText(r[0] || {}));
    return [text(ok
      ? `Pronto ✅\n\n- Teste novo em \`tests/tarefas.test.js\`\n- \`ordenarPorPrioridade\` em \`src/tarefas.js\`\n- Testes passando${tarefas ? '\n- Tarefas marcadas em `' + tarefas + '`' : ''}\n\nVeja o log do hook em \`.claude/log.txt\`.`
      : 'Implementei, mas algum teste falhou. Veja o terminal.')];
  });
  // Interrompe o roteiro se um passo falhar.
  return steps.map((fn) => (r) => (falhou ? null : fn(r)));
}

// ---------- Interface usada pelo harness ----------
export class SimModel {
  constructor(opts = {}) { this.plan = null; this.opts = opts; }
  respond(messages, meta = {}) {
    const res = lastResults(messages);
    if (!this.plan || !res.length) {
      this.plan = planFor(lastUserText(messages), ctxInfo(), { ...meta, subagent: this.opts.subagent });
      this.i = 0;
    }
    // Se uma permissão foi negada, o modelo para e explica.
    if (res.some(r => /negou a permissão/.test(resultText(r)))) {
      this.plan = null;
      return [text('Tudo bem, não vou fazer isso. Você negou a permissão, e o harness me devolveu esse aviso como resultado da ferramenta. Quer seguir de outro jeito?')];
    }
    while (this.i < this.plan.length) {
      const out = this.plan[this.i++](res);
      if (out) {
        if (this.i >= this.plan.length || !out.some(b => b.type === 'tool_use')) this.plan = null;
        return out;
      }
    }
    this.plan = null;
    return [text('Parei aqui.')];
  }
}
