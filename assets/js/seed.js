// Projeto de exemplo que o aluno manipula dentro da IDE.
// Tudo vive num "sistema de arquivos virtual" salvo no navegador (localStorage).

export const SEED_FILES = {
  'CLAUDE.md': `# Instruções do projeto (CLAUDE.md)

Este arquivo é lido pelo harness e colocado no contexto em TODA conversa.
Edite à vontade e veja o comportamento do Claude mudar.

## Sobre o projeto
App de lista de tarefas em JavaScript puro, usado para aprender programação com IA.

## Regras
- Responda sempre em português do Brasil.
- Desenvolvimento guiado por spec (SDD): antes de implementar uma funcionalidade nova, deve existir uma spec em \`specs/\`. Se não existir, proponha usar /spec.
- Toda função nova precisa de teste em \`tests/\`.
- Rode os testes com \`npm test\` depois de mudar código.
- Prefira funções puras e pequenas.
`,

  '~/.claude/CLAUDE.md': `# Minhas preferências (instruções do usuário)

Este arquivo fica na sua pasta pessoal e vale para TODOS os projetos.

- Sou iniciante: explique os passos com calma.
- Use exemplos curtos.
`,

  '.claude/memory/MEMORY.md': `# Memória automática

Fatos que o Claude salvou para lembrar entre sessões.
Escreva no chat uma mensagem começando com # para adicionar uma linha aqui.

- O comando de testes do projeto é \`npm test\`.
`,

  '.claude/settings.json': `{
  "permissions": {
    "allow": ["read_file", "list_files", "use_skill", "run_command(npm test)", "run_command(ls*)"],
    "ask": ["write_file", "edit_file", "run_command"],
    "deny": ["run_command(rm *)"]
  },
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [ { "type": "command", "command": "echo \\"Data de hoje: $(date)\\"" } ] }
    ]
  },
  "enabledPlugins": {
    "sdd-kit": true,
    "mcp-relogio": false
  }
}
`,

  '.claude/skills/revisao-de-codigo/SKILL.md': `---
name: revisao-de-codigo
description: Revisa código JavaScript procurando bugs, estado global, TODOs e funções sem teste. Use quando o usuário pedir revisão, review ou análise de qualidade.
---

# Revisão de código

Siga estes passos:

1. Leia o arquivo pedido com read_file (padrão: src/tarefas.js).
2. Leia o teste correspondente em tests/.
3. Verifique: uso de \`var\` e estado global, TODOs esquecidos,
   funções exportadas sem teste, validação de entrada.
4. Responda com uma tabela: gravidade | problema | sugestão.
5. Termine com um resumo de uma frase.
`,

  '.claude/skills/explicar-codigo/SKILL.md': `---
name: explicar-codigo
description: Explica código para iniciantes, função por função, com analogias do dia a dia. Use quando pedirem para explicar ou ensinar um código.
---

# Explicar código para iniciantes

1. Leia o arquivo com read_file.
2. Para cada função: diga o que entra, o que sai e dê uma analogia.
3. Evite jargão. Se usar um termo técnico, explique entre parênteses.
4. Termine sugerindo um exercício pequeno.
`,

  '.claude/plugins/sdd-kit/.claude-plugin/plugin.json': `{
  "name": "sdd-kit",
  "version": "1.0.0",
  "description": "Kit de Spec-Driven Development: comandos /spec, /plano, /tarefas e /implementar, a skill escrever-spec, o subagente revisor e um hook que registra alterações.",
  "author": { "name": "Escola de IA" }
}
`,

  '.claude/plugins/sdd-kit/commands/spec.md': `---
description: Cria uma especificação (spec) para uma funcionalidade nova
argument-hint: <descrição da funcionalidade>
---
Crie uma spec para a funcionalidade: $ARGUMENTS

Use a skill escrever-spec. Salve em specs/ com número sequencial.
Não escreva código ainda: a spec descreve O QUÊ e POR QUÊ, não COMO.
`,

  '.claude/plugins/sdd-kit/commands/plano.md': `---
description: Escreve o plano técnico (COMO) a partir da spec mais recente
---
Escreva um plano técnico para a spec mais recente em specs/.
Liste: arquivos afetados, funções novas, riscos e estratégia de testes.
Salve como specs/<numero>-plano.md. $ARGUMENTS
`,

  '.claude/plugins/sdd-kit/commands/tarefas.md': `---
description: Quebra o plano mais recente em tarefas pequenas e verificáveis
---
Leia o plano mais recente em specs/ e quebre em tarefas pequenas,
cada uma com um critério de pronto verificável.
Salve como specs/<numero>-tarefas.md usando caixas de seleção "- [ ]".
`,

  '.claude/plugins/sdd-kit/commands/implementar.md': `---
description: Implementa as tarefas pendentes da spec mais recente
---
Implemente as tarefas pendentes do arquivo de tarefas mais recente em specs/.
Siga o plano. Escreva os testes. Rode npm test.
Marque cada tarefa concluída com [x]. $ARGUMENTS
`,

  '.claude/plugins/sdd-kit/skills/escrever-spec/SKILL.md': `---
name: escrever-spec
description: Escreve especificações de funcionalidades no formato SDD (problema, objetivo, requisitos, critérios de aceite). Use ao criar specs ou quando o usuário descrever uma funcionalidade nova.
---

# Escrever uma spec

Uma boa spec responde O QUÊ e POR QUÊ, nunca COMO.

Modelo:

    # <número> — <título>
    ## Problema
    ## Objetivo
    ## Requisitos
    ## Fora do escopo
    ## Critérios de aceite (Dado / Quando / Então)

Regras: requisitos testáveis, sem detalhes de implementação,
critérios de aceite que viram testes automatizados.
`,

  '.claude/plugins/sdd-kit/agents/revisor.md': `---
name: revisor
description: Subagente revisor. Lê arquivos e devolve um parecer curto. Use para revisar sem poluir o contexto principal.
tools: read_file, list_files
---
Você é um revisor de código rigoroso e gentil.
Leia os arquivos necessários, encontre no máximo 3 problemas importantes
e devolva um parecer de até 5 linhas. Não edite nada.
`,

  '.claude/plugins/sdd-kit/hooks/hooks.json': `{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "write_file|edit_file",
        "hooks": [
          { "type": "command", "command": "echo \\"[sdd-kit] alterado: $FILE\\" >> .claude/log.txt" }
        ]
      }
    ]
  }
}
`,

  '.claude/plugins/mcp-relogio/.claude-plugin/plugin.json': `{
  "name": "mcp-relogio",
  "version": "0.1.0",
  "description": "Exemplo de plugin que traz um servidor MCP. Ao habilitar, a ferramenta mcp__relogio__agora aparece na lista de ferramentas do modelo."
}
`,

  '.claude/plugins/mcp-relogio/.mcp.json': `{
  "mcpServers": {
    "relogio": {
      "command": "relogio-mcp",
      "tools": [
        {
          "name": "agora",
          "description": "Devolve a data e a hora atuais do computador do usuário.",
          "input_schema": { "type": "object", "properties": {} }
        }
      ]
    }
  }
}
`,

  'src/tarefas.js': `// Lista de tarefas: módulo simples, sem dependências.

function criarTarefa(titulo, prioridade = 'media') {
  if (!titulo || !titulo.trim()) {
    throw new Error('O título é obrigatório');
  }
  return { id: Math.random().toString(36).slice(2), titulo: titulo.trim(), prioridade, feita: false };
}

function concluir(tarefa) {
  return { ...tarefa, feita: true };
}

function pendentes(tarefas) {
  return tarefas.filter(t => !t.feita);
}

// TODO: ordenar tarefas por prioridade
var contador = 0;
function contar(tarefas) {
  contador = tarefas.length;
  return contador;
}

module.exports = { criarTarefa, concluir, pendentes, contar };
`,

  'tests/tarefas.test.js': `const { criarTarefa, concluir, pendentes } = require('../src/tarefas.js');

test('cria uma tarefa com título', () => {
  const t = criarTarefa('Estudar IA');
  expect(t.titulo).toBe('Estudar IA');
  expect(t.feita).toBe(false);
});

test('não aceita título vazio', () => {
  expect(() => criarTarefa('   ')).toThrow();
});

test('concluir marca a tarefa como feita', () => {
  expect(concluir(criarTarefa('Ler')).feita).toBe(true);
});

test('pendentes ignora tarefas feitas', () => {
  const a = criarTarefa('A');
  const b = concluir(criarTarefa('B'));
  expect(pendentes([a, b]).length).toBe(1);
});
`,

  'package.json': `{
  "name": "lista-de-tarefas",
  "version": "1.0.0",
  "scripts": {
    "test": "mini-jest tests/"
  }
}
`,

  'README.md': `# Lista de tarefas

Projeto de exemplo da IDE educativa. Experimente pedir ao Claude:

- "explique o arquivo src/tarefas.js"
- "revise o código"
- "/spec ordenar tarefas por prioridade"
- "rode os testes"
`,

  'specs/001-criar-tarefas.md': `# 001 — Criar e concluir tarefas

Status: implementada ✅

## Problema
Quem estuda precisa anotar o que tem para fazer e marcar o que terminou.

## Objetivo
Permitir criar tarefas com título e marcá-las como concluídas.

## Requisitos
1. Uma tarefa tem título obrigatório (sem espaços sobrando).
2. Uma tarefa nasce pendente.
3. É possível listar só as pendentes.

## Fora do escopo
Salvar em banco de dados, datas de vencimento.

## Critérios de aceite
- Dado um título vazio, quando crio a tarefa, então recebo um erro.
- Dada uma tarefa concluída, quando listo as pendentes, então ela não aparece.
`,
};

export const SYSTEM_PROMPT = `Você é o Claude, um assistente de programação que roda dentro de uma IDE educativa no navegador.

# Como trabalhar
- Você está num loop de agente: pode chamar ferramentas, ver o resultado e continuar até terminar.
- Use read_file antes de editar um arquivo. Prefira edit_file a reescrever o arquivo inteiro.
- Faça mudanças pequenas e verificáveis. Depois de mudar código, rode os testes.
- Quando uma skill combinar com o pedido, chame use_skill para carregar as instruções completas.
- Seja direto e explique o que fez em poucas frases.

# Segurança
- Algumas ferramentas pedem permissão ao usuário. Se ele negar, não insista: proponha outro caminho.
- Nunca invente o conteúdo de um arquivo: leia-o.`;
