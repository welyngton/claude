// Aulas. Cada aula tem texto (HTML) e ações "Experimente" que mexem na IDE.
// Tipos de ação: send (manda no chat), fill (só preenche o chat), open (abre arquivo),
// tab (troca a aba do painel do Claude), term (roda comando no terminal), reset.

export const LESSONS = [
  {
    id: 'boas-vindas',
    titulo: 'Bem-vindo à IDE',
    grupo: 'Começo',
    html: `
<p>Esta é uma IDE inspirada no <b>Claude Code</b>, feita para você <b>ver por dentro</b> como um assistente de programação com IA funciona.</p>
<ul>
  <li><b>Esquerda:</b> aulas e arquivos do projeto de exemplo (uma lista de tarefas em JavaScript).</li>
  <li><b>Centro:</b> o editor e, embaixo, o terminal, onde aparecem ferramentas, hooks e testes.</li>
  <li><b>Direita:</b> o Claude. Além do <b>Chat</b>, há as abas <b>Contexto</b> (tudo que o modelo recebe), <b>Harness</b> (o loop do agente passo a passo) e <b>Requisição</b> (o JSON real enviado à API).</li>
</ul>
<p>Tudo roda no seu navegador. Não há servidor. Por padrão o Claude é <b>simulado</b>: ele segue roteiros, mas passa pelo mesmo harness de verdade (ferramentas, permissões, hooks, skills). Nas configurações (⚙) você pode colar sua chave da API da Anthropic para usar o modelo real.</p>
<div class="dica">Dica: os arquivos são salvos no navegador. Se bagunçar, use “Restaurar projeto”.</div>`,
    acoes: [
      { label: 'Diga oi ao Claude', t: 'send', text: 'Oi! O que você consegue fazer?' },
      { label: 'Ver o que o modelo recebe', t: 'tab', tab: 'contexto' },
    ],
  },
  {
    id: 'prompt',
    titulo: 'O que é um prompt',
    grupo: 'Fundamentos',
    html: `
<p>Um modelo de linguagem (LLM) só faz uma coisa: recebe <b>texto</b> e prevê a continuação, pedaço por pedaço. Esses pedaços se chamam <b>tokens</b> (em português, um token tem em média uns 3 a 4 caracteres).</p>
<p>O <b>prompt</b> é todo o texto que entra no modelo numa chamada. E aqui está o segredo mais importante:</p>
<div class="destaque">O modelo <b>não tem memória</b> entre chamadas. A cada mensagem, o programa em volta dele envia <b>de novo</b> a conversa inteira, mais as instruções, mais as ferramentas.</div>
<p>Então “o prompt” no Claude Code não é só o que você digita. É um pacote montado a cada passo. Veja na aba <b>Requisição</b>: ela mostra o corpo exato da chamada à API, com <code>system</code>, <code>tools</code> e <code>messages</code>.</p>`,
    acoes: [
      { label: 'Mandar uma mensagem', t: 'send', text: 'Liste os arquivos do projeto' },
      { label: 'Ver a requisição', t: 'tab', tab: 'requisicao' },
    ],
  },
  {
    id: 'system-prompt',
    titulo: 'System prompt',
    grupo: 'Fundamentos',
    html: `
<p>O <b>system prompt</b> é a primeira parte do prompt. Ele é escrito por quem constrói o produto (o “operador”), não pelo usuário, e define <b>quem o modelo é</b> e <b>como ele deve trabalhar</b>.</p>
<p>No Claude Code, o system prompt reúne várias peças. Na aba <b>Contexto</b> você vê cada uma, em ordem:</p>
<ol>
  <li>Instruções base do harness (identidade, estilo, segurança).</li>
  <li>Informações do ambiente (pasta, data, sistema).</li>
  <li>Instruções do usuário e do projeto (<code>CLAUDE.md</code>).</li>
  <li>A lista de skills disponíveis.</li>
  <li>A memória.</li>
</ol>
<p>As <b>ferramentas</b> vão num campo separado (<code>tools</code>), e a conversa vai em <code>messages</code>.</p>
<div class="dica">Abra o arquivo <code>⚙ harness/system-prompt.md</code> no Explorer. Ele é editável: mude o tom e veja a requisição mudar.</div>`,
    acoes: [
      { label: 'Abrir o system prompt', t: 'open', path: '⚙ harness/system-prompt.md' },
      { label: 'Ver as peças do contexto', t: 'tab', tab: 'contexto' },
    ],
  },
  {
    id: 'harness',
    titulo: 'Harness: o programa em volta do modelo',
    grupo: 'Fundamentos',
    html: `
<p><b>Harness</b> (arreio, em inglês) é o software que envolve o modelo e o transforma num <b>agente</b>. O Claude Code é um harness. O modelo só produz texto; quem lê arquivos, roda comandos e pede permissão é o harness.</p>
<p>O ciclo, chamado <b>loop do agente</b>:</p>
<ol>
  <li>Você manda uma mensagem.</li>
  <li>O harness roda os hooks e <b>monta o contexto</b>.</li>
  <li>Chama o modelo.</li>
  <li>O modelo responde com texto e, às vezes, com um pedido de ferramenta (<code>tool_use</code>).</li>
  <li>O harness confere as <b>permissões</b>, executa a ferramenta e devolve o resultado (<code>tool_result</code>).</li>
  <li>Volta ao passo 3, até o modelo responder sem pedir ferramentas.</li>
</ol>
<div class="destaque">O modelo <b>propõe</b>, o harness <b>executa</b>. Por isso segurança, permissões e limites ficam no harness.</div>
<p>Abra a aba <b>Harness</b> e mande um pedido: cada etapa acende enquanto acontece.</p>`,
    acoes: [
      { label: 'Abrir a aba Harness', t: 'tab', tab: 'harness' },
      { label: 'Pedir algo com ferramentas', t: 'send', text: 'Rode os testes' },
    ],
  },
  {
    id: 'ferramentas',
    titulo: 'Ferramentas (tool use)',
    grupo: 'Fundamentos',
    html: `
<p>Ferramentas são funções que o harness oferece ao modelo. Cada uma é descrita em JSON: <b>nome</b>, <b>descrição</b> e <b>esquema de entrada</b>. O modelo lê essas descrições e decide quando usar.</p>
<p>Nesta IDE existem: <code>read_file</code>, <code>write_file</code>, <code>edit_file</code>, <code>list_files</code>, <code>run_command</code>, <code>use_skill</code> e <code>task</code> (subagente). Plugins com MCP adicionam outras.</p>
<pre>{ "type": "tool_use", "name": "read_file",
  "input": { "path": "src/tarefas.js" } }</pre>
<p>O harness executa e responde com um bloco <code>tool_result</code>, que entra na conversa. Repare: o resultado de cada ferramenta <b>ocupa espaço no contexto</b>. Ler um arquivo grande custa tokens.</p>`,
    acoes: [
      { label: 'Pedir para ler um arquivo', t: 'send', text: 'Leia o arquivo src/tarefas.js' },
      { label: 'Ver as ferramentas no contexto', t: 'tab', tab: 'contexto' },
    ],
  },
  {
    id: 'permissoes',
    titulo: 'Permissões',
    grupo: 'Fundamentos',
    html: `
<p>Antes de executar uma ferramenta, o harness consulta as regras em <code>.claude/settings.json</code>:</p>
<ul>
  <li><code>allow</code>: executa sem perguntar.</li>
  <li><code>ask</code>: pergunta a você.</li>
  <li><code>deny</code>: bloqueia sempre (vence as outras).</li>
</ul>
<p>Regras podem ter padrão: <code>run_command(npm test)</code> libera só esse comando. Quando você clica “Sempre permitir”, a IDE escreve a regra no settings.json para você ver.</p>
<div class="dica">Experimente apagar <code>"read_file"</code> da lista <code>allow</code> e pedir para ler um arquivo.</div>`,
    acoes: [
      { label: 'Abrir settings.json', t: 'open', path: '.claude/settings.json' },
      { label: 'Tentar um comando proibido', t: 'send', text: 'Rode o comando rm -rf src' },
    ],
  },
  {
    id: 'contexto',
    titulo: 'Contexto e janela de contexto',
    grupo: 'Contexto e memória',
    html: `
<p><b>Contexto</b> é tudo que o modelo “vê” numa chamada. A <b>janela de contexto</b> é o tamanho máximo disso, em tokens. Os modelos atuais aceitam até 1 milhão de tokens, mas aqui você pode escolher uma janela pequena para ver o efeito rápido.</p>
<p>O que ocupa espaço: system prompt, ferramentas, CLAUDE.md, skills, memória e, principalmente, a <b>conversa</b> com todos os resultados de ferramentas.</p>
<p>Quando a janela enche:</p>
<ul>
  <li><b>/compact</b> resume a conversa e troca o histórico pelo resumo (o harness faz isso sozinho perto do limite).</li>
  <li><b>/clear</b> começa do zero.</li>
  <li><b>/context</b> mostra o uso atual.</li>
</ul>
<div class="destaque">Contexto é um recurso escasso. Mais texto nem sempre ajuda: informação irrelevante distrai o modelo. Bons agentes colocam no contexto só o que importa.</div>`,
    acoes: [
      { label: 'Ver uso do contexto', t: 'send', text: '/context' },
      { label: 'Compactar a conversa', t: 'send', text: '/compact' },
      { label: 'Abrir a aba Contexto', t: 'tab', tab: 'contexto' },
    ],
  },
  {
    id: 'instrucoes',
    titulo: 'Instruções: CLAUDE.md',
    grupo: 'Contexto e memória',
    html: `
<p><code>CLAUDE.md</code> é um arquivo de texto com instruções que o harness coloca no contexto <b>em toda conversa</b>. Há níveis:</p>
<ul>
  <li><code>~/.claude/CLAUDE.md</code>: suas preferências pessoais, valem em todos os projetos.</li>
  <li><code>CLAUDE.md</code> na raiz do projeto: regras do time, vão para o git.</li>
  <li><code>CLAUDE.md</code> em subpastas: regras locais daquela parte do código.</li>
</ul>
<p>Boas instruções são curtas, específicas e verificáveis: “rode <code>npm test</code> depois de mudar código” funciona melhor que “escreva código de qualidade”.</p>
<div class="dica">Teste: o CLAUDE.md deste projeto exige spec antes de implementar. Peça uma implementação e veja o Claude recusar. Depois desmarque “CLAUDE.md do projeto” na aba Contexto e peça de novo.</div>
<p>O comando <b>/init</b> analisa o projeto e propõe um CLAUDE.md inicial.</p>`,
    acoes: [
      { label: 'Abrir CLAUDE.md', t: 'open', path: 'CLAUDE.md' },
      { label: 'Pedir implementação', t: 'send', text: 'Implemente ordenar tarefas por prioridade' },
    ],
  },
  {
    id: 'memoria',
    titulo: 'Memória',
    grupo: 'Contexto e memória',
    html: `
<p>Como o modelo não guarda nada entre chamadas, “memória” num agente é sempre <b>texto salvo em algum lugar e recolocado no contexto</b>.</p>
<ul>
  <li><b>Curto prazo:</b> o histórico da conversa atual (some com /clear).</li>
  <li><b>Longo prazo:</b> arquivos como <code>CLAUDE.md</code> e <code>.claude/memory/MEMORY.md</code>, relidos a cada sessão.</li>
</ul>
<p>Comece uma mensagem com <b>#</b> para salvar um fato na memória. Depois use /clear e pergunte se o Claude lembra: a conversa sumiu, mas o arquivo de memória continua entrando no contexto.</p>`,
    acoes: [
      { label: 'Salvar uma memória', t: 'send', text: '# Meu nome é Ana e prefiro funções com nomes em português' },
      { label: 'Limpar a conversa', t: 'send', text: '/clear' },
      { label: 'Perguntar o que ele lembra', t: 'send', text: 'O que você lembra sobre mim?' },
    ],
  },
  {
    id: 'skills',
    titulo: 'Skills',
    grupo: 'Extensões',
    html: `
<p>Uma <b>skill</b> é uma pasta com um arquivo <code>SKILL.md</code>: instruções (e às vezes scripts) para um tipo de tarefa. O início do arquivo tem um cabeçalho com <code>name</code> e <code>description</code>.</p>
<div class="destaque"><b>Divulgação progressiva:</b> só o nome e a descrição de cada skill entram no contexto. O corpo completo é carregado <b>apenas quando o modelo decide usar</b> (ferramenta <code>use_skill</code>). Assim dá para ter dezenas de skills sem lotar a janela.</div>
<p>Por isso a <b>descrição</b> é o que mais importa: ela diz ao modelo <i>quando</i> usar a skill.</p>
<p>Peça uma revisão de código e veja a skill <code>revisao-de-codigo</code> ser carregada. Depois desmarque “Skills” no Contexto e peça de novo: a resposta fica bem menos estruturada.</p>`,
    acoes: [
      { label: 'Abrir a skill de revisão', t: 'open', path: '.claude/skills/revisao-de-codigo/SKILL.md' },
      { label: 'Pedir uma revisão', t: 'send', text: 'Revise o código de src/tarefas.js' },
      { label: 'Pedir uma explicação', t: 'send', text: 'Explique o arquivo src/tarefas.js' },
    ],
  },
  {
    id: 'comandos',
    titulo: 'Comandos de barra (/)',
    grupo: 'Extensões',
    html: `
<p>Comandos como <code>/spec</code> são <b>modelos de prompt</b> guardados em arquivos <code>.md</code>. Quando você digita <code>/spec ordenar por prioridade</code>, o harness lê o arquivo, troca <code>$ARGUMENTS</code> pelo seu texto e manda o resultado ao modelo como se você tivesse digitado tudo aquilo.</p>
<p>Alguns comandos são <b>internos</b> do harness e nem chegam ao modelo: <code>/help</code>, <code>/clear</code>, <code>/compact</code>, <code>/context</code>, <code>/memory</code>, <code>/init</code>, <code>/skills</code>, <code>/plugins</code>.</p>`,
    acoes: [
      { label: 'Ver comandos', t: 'send', text: '/help' },
      { label: 'Abrir o arquivo de /spec', t: 'open', path: '.claude/plugins/sdd-kit/commands/spec.md' },
    ],
  },
  {
    id: 'plugins',
    titulo: 'Plugins',
    grupo: 'Extensões',
    html: `
<p>Um <b>plugin</b> é um pacote que agrupa extensões para instalar de uma vez:</p>
<pre>meu-plugin/
├── .claude-plugin/plugin.json   ← nome, versão, descrição
├── commands/    ← comandos de barra
├── skills/      ← skills
├── agents/      ← subagentes
├── hooks/       ← hooks.json
└── .mcp.json    ← servidores MCP (ferramentas externas)</pre>
<p>Este projeto tem dois: <code>sdd-kit</code> (ligado) e <code>mcp-relogio</code> (desligado). Ligue e desligue na seção <b>Plugins</b> do Explorer e observe, na aba Contexto, as skills, comandos e ferramentas aparecendo e sumindo.</p>`,
    acoes: [
      { label: 'Listar plugins', t: 'send', text: '/plugins' },
      { label: 'Abrir plugin.json', t: 'open', path: '.claude/plugins/sdd-kit/.claude-plugin/plugin.json' },
    ],
  },
  {
    id: 'hooks',
    titulo: 'Hooks',
    grupo: 'Extensões',
    html: `
<p><b>Hooks</b> são comandos que o harness roda automaticamente em certos momentos. Diferente de instruções (que o modelo pode esquecer), hooks são <b>determinísticos</b>: sempre rodam.</p>
<ul>
  <li><code>UserPromptSubmit</code>: quando você envia uma mensagem. A saída vira contexto extra (aqui, a data de hoje).</li>
  <li><code>PreToolUse</code>: antes de uma ferramenta; pode bloquear.</li>
  <li><code>PostToolUse</code>: depois de uma ferramenta (ex.: formatar o arquivo, registrar log).</li>
  <li><code>Stop</code>: quando o agente termina.</li>
</ul>
<p>O plugin sdd-kit registra cada arquivo alterado em <code>.claude/log.txt</code>. Veja no terminal as linhas <span class="tag hook">hook</span>.</p>`,
    acoes: [
      { label: 'Abrir hooks.json', t: 'open', path: '.claude/plugins/sdd-kit/hooks/hooks.json' },
      { label: 'Criar uma spec (dispara hook)', t: 'send', text: '/spec ordenar tarefas por prioridade' },
    ],
  },
  {
    id: 'mcp',
    titulo: 'MCP: ferramentas externas',
    grupo: 'Extensões',
    html: `
<p><b>MCP</b> (Model Context Protocol) é um padrão aberto para conectar o agente a sistemas externos: GitHub, bancos de dados, Slack, navegador. Um <b>servidor MCP</b> anuncia ferramentas, e o harness as acrescenta à lista <code>tools</code> do modelo, com nomes como <code>mcp__servidor__ferramenta</code>.</p>
<p>Pergunte a hora com o plugin <code>mcp-relogio</code> desligado: o Claude não tem como saber. Ligue o plugin e pergunte de novo.</p>`,
    acoes: [
      { label: 'Perguntar a hora', t: 'send', text: 'Que horas são agora?' },
      { label: 'Abrir .mcp.json', t: 'open', path: '.claude/plugins/mcp-relogio/.mcp.json' },
    ],
  },
  {
    id: 'subagentes',
    titulo: 'Subagentes',
    grupo: 'Extensões',
    html: `
<p>Um <b>subagente</b> é outra instância do modelo, com <b>contexto próprio e limpo</b>, seu próprio system prompt e um conjunto restrito de ferramentas. O agente principal delega uma tarefa (ferramenta <code>task</code>) e recebe de volta só um <b>resumo</b>.</p>
<div class="destaque">Vantagem: o subagente pode ler dez arquivos, e o contexto principal recebe só cinco linhas. É a principal técnica para economizar contexto em tarefas grandes.</div>`,
    acoes: [
      { label: 'Abrir o agente revisor', t: 'open', path: '.claude/plugins/sdd-kit/agents/revisor.md' },
      { label: 'Delegar ao subagente', t: 'send', text: 'Peça ao subagente revisor para revisar src/tarefas.js' },
    ],
  },
  {
    id: 'sdd',
    titulo: 'SDD: desenvolvimento guiado por spec',
    grupo: 'Prática',
    html: `
<p><b>Spec-Driven Development</b> é um jeito de trabalhar com IA em que a <b>especificação</b> vem antes do código. Em vez de pedir “faz aí”, você conduz em etapas, revisando cada uma:</p>
<ol>
  <li><b>Spec</b> (<code>/spec</code>): O QUÊ e POR QUÊ. Problema, requisitos, critérios de aceite.</li>
  <li><b>Plano</b> (<code>/plano</code>): COMO. Arquivos, funções, riscos, testes.</li>
  <li><b>Tarefas</b> (<code>/tarefas</code>): passos pequenos e verificáveis.</li>
  <li><b>Implementação</b> (<code>/implementar</code>): código e testes, tarefa por tarefa.</li>
  <li><b>Verificação</b>: testes passando e critérios de aceite atendidos.</li>
</ol>
<p>Por que funciona: a spec vira um <b>contexto estável</b> salvo em arquivo. O modelo não precisa adivinhar sua intenção, e você revisa decisões antes de virarem código.</p>
<p>Faça o ciclo completo com os botões abaixo, um de cada vez, olhando os arquivos criados em <code>specs/</code>.</p>`,
    acoes: [
      { label: '1. /spec', t: 'send', text: '/spec ordenar tarefas por prioridade' },
      { label: '2. /plano', t: 'send', text: '/plano' },
      { label: '3. /tarefas', t: 'send', text: '/tarefas' },
      { label: '4. /implementar', t: 'send', text: '/implementar' },
    ],
  },
  {
    id: 'desafio',
    titulo: 'Desafio final',
    grupo: 'Prática',
    html: `
<p>Agora é com você. Algumas ideias:</p>
<ul>
  <li>Crie sua própria skill: um arquivo <code>.claude/skills/&lt;nome&gt;/SKILL.md</code> com <code>name</code> e <code>description</code>. Veja ela aparecer no Contexto.</li>
  <li>Crie um comando: <code>.claude/commands/piada.md</code> com o texto “Conte uma piada sobre $ARGUMENTS”. Depois digite <code>/piada javascript</code> e veja o prompt expandido.</li>
  <li>Adicione uma regra no CLAUDE.md e observe a requisição mudar.</li>
  <li>Escolha uma janela de contexto de 8 mil tokens e converse até o harness compactar sozinho.</li>
  <li>Com uma chave de API, repita as aulas com o modelo real e compare.</li>
</ul>
<div class="dica">No terminal você pode digitar <code>npm test</code>, <code>ls</code> e <code>cat arquivo</code>.</div>`,
    acoes: [
      { label: 'Rodar testes no terminal', t: 'term', cmd: 'npm test' },
      { label: 'Restaurar projeto', t: 'reset' },
    ],
  },
];
