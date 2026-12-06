# namadash

Converse com os dados: a IA consulta uma fonte via **MCP** e monta dashboards ao lado do chat. As dashboards podem ser atualizadas, congeladas e versionadas.

A fonte é plugável: qualquer servidor MCP de dados somente leitura pode ser conectado por configuração. Sem MCP, o app roda com **dados simulados**.

## Rodar no computador

```bash
npm install
npm run dev
```

A tela abre em `http://localhost:5173`. A API usa a porta `8787` e o Vite encaminha `/api` para ela. O banco local é o PGlite, em `./.data`; não é preciso instalar nada.

- Documentação da API: `http://localhost:8787/api/docs`
- OpenAPI: `http://localhost:8787/api/openapi.json`

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | API e tela juntos |
| `npm run build` | Build de produção do front |
| `npm start` | Sobe o servidor (requer `dist/`) |
| `npm run typecheck` | Verificação de tipos |
| `npm test` | Testes com Vitest |
| `npm run db:generate` | Gera migração a partir do schema |

Antes de publicar, rode `npm run typecheck`, `npm test` e `npm run build`.

## Configuração

Copie `.env.example` para `.env` e preencha o que precisar. Sem `OPENAI_API_KEY`, o app roda em modo demonstração. O `.env` é ignorado pelo git.

Para usar uma fonte MCP:

```dotenv
DATA_SOURCE=mcp
MCP_PROFILE=auto
MCP_URL=https://exemplo.com/api/mcp
MCP_AUTH=oauth
PUBLIC_URL=http://localhost:5173
MCP_TOKEN_KEY=...
```

- `MCP_AUTH=none` para servidores locais sem autenticação.
- `MCP_AUTH=bearer` com `MCP_TOKEN` para servidores com token fixo.
- `MCP_AUTH=oauth` para servidores com OAuth (o Metabase é o primeiro alvo).

`MCP_TOKEN_KEY` precisa ter 32 bytes em base64 (`openssl rand -base64 32`) e é usada para criptografar os tokens guardados.

## Publicar

O `Dockerfile` gera a imagem de produção na porta `8080`, com healthcheck em `/api/health` e encerramento gracioso. Defina `DATABASE_URL` para usar PostgreSQL; sem ela, o app usa um banco local temporário.

## O que já funciona

- Conversas com histórico e streaming de resposta.
- Dashboards A2UI com indicadores, gráficos e tabelas.
- Filtros, atualização manual e automática, congelar e versionamento.
- Fonte simulada com schema `demo` (pedidos, leads e metas) e modo demonstração sem chave de IA.
- Interface responsiva com tema claro/escuro.

A conexão com servidores MCP reais e o perfil Metabase entram nos marcos M2 e M3. Veja o `TODO.md` e as regras no `AGENTS.md`.
