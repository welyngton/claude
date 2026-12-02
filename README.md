# IDE Escola de IA

Uma IDE educativa, inspirada no Claude Code, para aprender programação com IA **vendo por dentro** como um assistente de código funciona.

**Acesse:** https://welyngton.github.io/claude/

Roda 100% no navegador: não há backend. O projeto de exemplo, a conversa e o progresso ficam salvos no `localStorage`.

## O que se aprende

17 aulas curtas, cada uma com botões "Experimente" que mexem na IDE:

- Prompt, tokens e por que o modelo não tem memória
- System prompt e como ele é montado
- Harness e o loop do agente (tool_use → permissão → execução → tool_result)
- Ferramentas e permissões (`allow` / `ask` / `deny`)
- Contexto, janela de contexto, `/compact` e `/clear`
- Instruções com `CLAUDE.md` (usuário e projeto)
- Memória (`#` para salvar, `MEMORY.md`)
- Skills e divulgação progressiva
- Comandos de barra, plugins, hooks, MCP e subagentes
- SDD (Spec-Driven Development): `/spec` → `/plano` → `/tarefas` → `/implementar`

## Como funciona

- **Explorer**: arquivos virtuais do projeto, incluindo `CLAUDE.md`, `.claude/settings.json`, skills e plugins. Tudo é editável e muda o comportamento na hora.
- **Aba Contexto**: cada parte do prompt com estimativa de tokens. Dá para ligar e desligar partes e ver o efeito.
- **Aba Harness**: as etapas do loop acendendo durante a execução, hooks e permissões.
- **Aba Requisição**: o JSON exato que vai (ou iria) para a API.
- **Terminal**: `npm test` roda os testes de verdade num Web Worker.

### Modos do modelo

- **Simulado** (padrão): roteiros que reagem ao contexto (CLAUDE.md, skills, plugins, memória) e passam pelo mesmo harness real.
- **API**: cole sua chave da Anthropic em ⚙ Configurações. A chamada sai direto do navegador para `api.anthropic.com` usando o SDK oficial (`vendor/anthropic-sdk.mjs`, gerado a partir de `@anthropic-ai/sdk@1.8.0`). A chave fica só no navegador.

## Rodar localmente

Qualquer servidor estático serve:

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

## Estrutura

```
index.html
assets/style.css
assets/js/app.js      interface e loop do agente
assets/js/core.js     harness: contexto, ferramentas, permissões, hooks, shell, testes
assets/js/sim.js      modelo simulado
assets/js/seed.js     projeto de exemplo e system prompt
assets/js/lessons.js  aulas
vendor/               SDK da Anthropic empacotado para o navegador
```

O deploy no GitHub Pages é feito pelo workflow `.github/workflows/pages.yml` a cada push na `main`.
