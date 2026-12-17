# Curadoria de Ofertas Shopee

Dashboard para curadoria manual de ofertas da Shopee: um cron busca ofertas pela API de Afiliados, gera o texto com o Gemini, e você copia o texto, baixa a imagem, publica onde quiser e marca como publicado. **Não há integração com WhatsApp.**

Stack: Next.js 14 (App Router) · TypeScript · Tailwind + shadcn/ui · PostgreSQL + Prisma · NextAuth (credentials) · Gemini (`@google/generative-ai`) · Zod · TanStack Query.

## Como rodar localmente

```bash
# 1. Banco: crie um projeto no Neon (neon.tech) e copie as duas URLs (pooled e direta)
#    ou, local: docker run -d --name shopee-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=shopee_curadoria -p 5432:5432 postgres:16

# 2. Variáveis
cp .env.example .env   # preencha os valores

# 3. Banco + usuário inicial
npm install
npx prisma migrate dev --name init
npm run db:seed        # cria SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD e 3 categorias

# 4. Rodar
npm run dev            # http://localhost:3000
```

Gerar segredos:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # NEXTAUTH_SECRET, ENCRYPTION_KEY, CRON_SECRET
```

Testar o cron manualmente:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/fetch
```

Também dá para disparar pelo dashboard: botão **Buscar agora** em Ofertas, ou ▶ em cada regra.

## Deploy na Vercel

1. Suba o código para o GitHub (o `.env` fica de fora pelo `.gitignore`) e importe o repositório em vercel.com/new.
   Alternativa sem GitHub: `vercel` na pasta do projeto (o `.vercelignore` impede o envio do `.env`).
2. Em **Settings → Environment Variables**, cadastre as mesmas variáveis do `.env`, com estas diferenças:
   - `NEXTAUTH_URL` = endereço final, ex.: `https://seu-projeto.vercel.app`
   - `ENCRYPTION_KEY` **igual à local**, senão as credenciais salvas no banco não abrem
   - `SEED_ADMIN_*` não são necessárias
3. O build usa o script `vercel-build` (`prisma migrate deploy` + `next build`), que aplica migrações pendentes no Neon.
4. Depois do primeiro deploy, confira o `NEXTAUTH_URL` e faça **Redeploy** se precisou mudá-lo.
5. Recrie o favorito "Enviar para curadoria" a partir de **Configurações** no endereço novo.

Cron: o plano Hobby só permite 1 execução por dia (`vercel.json` está em `0 12 * * *`, 09:00 de Brasília).
Para rodar a cada 2h no Hobby, use um agendador externo (ex.: cron-job.org) chamando
`GET /api/cron/fetch` com o header `Authorization: Bearer <CRON_SECRET>`.

Trocar a senha do dashboard: `npm run user:password -- email@exemplo.com "NovaSenhaForte"`.

## Garimpo automático

Fluxo de cada execução (`src/services/fetchOffersJob.ts`):
fila de regras ativas (as mais antigas primeiro) → 2 workers → busca na API (cache de 10 min,
página 2 só se faltar produto) → aprovação separada (`src/services/garimpo/evaluate.ts`) →
duplicados em lote pelo ID da Shopee → importação em lote + histórico de preços → registro
em `SearchRun` (tela **Monitoramento**). Os textos entram com o modelo padrão e são reescritos
pelo Gemini no tempo que sobra.

- **Busca pelo prompt:** em Regras, ligue "Buscar pelo prompt" e descreva o que procurar. O Gemini
  gera as pesquisas (regras marcadas "do prompt", refeitas só quando o prompt muda), escolhe os
  melhores produtos e põe cada um numa categoria; sem categoria específica, vai para "Geral"
  (criada automaticamente). Enquanto ligada, as regras manuais ficam pausadas
  (`src/services/garimpo/promptSearch.ts`).
- **Filtros:** padrão em Configurações → Garimpo (15% desconto, 3% comissão, 15 produtos);
  cada categoria e cada palavra-chave pode ter os seus (campo em branco = herda).
- **A cada 5 minutos:** a Vercel Hobby só permite cron diário, então o workflow
  `.github/workflows/garimpo.yml` chama `/api/cron/fetch`. No GitHub, em *Settings → Secrets and
  variables → Actions*, crie `GARIMPO_URL` (`https://SEU-PROJETO.vercel.app/api/cron/fetch`) e
  `CRON_SECRET` (o mesmo da Vercel).
- **Scripts:** `npm run db:backup` (JSON em `backups/`, fora do git) e
  `npm run db:reorganize` (simula; `-- --apply` grava).
- **Desfazer a migração `garimpo_otimizado`:** `prisma/rollback/*.down.sql`.

## Variáveis de ambiente

| Variável | Uso |
|---|---|
| `DATABASE_URL` | PostgreSQL. No Neon: URL **pooled** (host com `-pooler`) |
| `DIRECT_URL` | No Neon: URL **direta** (sem `-pooler`), usada pelo `prisma migrate`. Local: igual à `DATABASE_URL` |
| `NEXTAUTH_SECRET`, `NEXTAUTH_URL` | NextAuth |
| `SHOPEE_APP_ID`, `SHOPEE_SECRET_KEY` | Fallback das credenciais (as salvas em Configurações têm prioridade) |
| `SHOPEE_API_URL` | Opcional. Padrão: `https://open-api.affiliate.shopee.com.br/graphql` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Gemini. Padrão do modelo: `gemini-flash-lite-latest` |
| `CRON_SECRET` | Protege `/api/cron/fetch` (a Vercel envia `Authorization: Bearer …`) |
| `ENCRYPTION_KEY` | 32 bytes em base64, chave AES-256-GCM das credenciais no banco |

## Estrutura

```
prisma/schema.prisma          Category, Offer (OfferStatus), SearchRule, User, IntegrationCredential
src/middleware.ts             Protege /dashboard/* e /api/* (exceto /api/auth e /api/cron)
src/services/shopeeClient.ts  Assinatura SHA256, searchOffers (productOfferV2), generateShortLink
src/services/geminiService.ts generateOfferText (≤ 500 caracteres, link garantido, fallback)
src/services/fetchOffersJob.ts Lógica compartilhada pelo cron e pelo "Buscar agora"
src/app/api/...               categories, rules, offers, cron/fetch, stats, settings/shopee
src/app/(dashboard)/dashboard Visão geral, ofertas, publicados, categorias, regras, configurações
```

## Rotas de API

- `GET/POST /api/categories`, `PUT/DELETE /api/categories/:id`
- `GET/POST /api/rules`, `PUT/DELETE /api/rules/:id`, `POST /api/rules/run` (`{ ruleId? }`)
- `GET /api/offers?categoryId=&status=&minDiscount=&dateFrom=&dateTo=&search=&page=&pageSize=`
- `PATCH /api/offers/:id/status` (`{ status, publishedWhere? }`), `PATCH /api/offers/:id` (`{ aiText }`)
- `POST /api/offers/:id/regenerate`, `GET /api/offers/:id/image` (proxy de download)
- `GET /api/stats`, `GET/PUT/DELETE /api/settings/shopee`
- `GET /api/cron/fetch` (CRON_SECRET), agendado a cada 2h em `vercel.json`

## Observações

- **Assinatura da Shopee**: a API de Afiliados usa `SHA256(appId + timestamp + payload + secret)` no header `Authorization: SHA256 Credential=…, Timestamp=…, Signature=…`, e não um HMAC propriamente dito. O cliente segue a documentação oficial.
- **Download de imagem**: o CDN da Shopee não libera CORS, então `<a download>` e `fetch` direto do navegador não funcionam. O botão usa o proxy `/api/offers/:id/image`, que só baixa a URL salva na oferta, de hosts da Shopee.
- **Link no texto da IA**: o Gemini escreve um marcador `{{LINK}}` e o servidor coloca o link real, para a IA não alterar a URL. O texto é cortado em 500 caracteres. Se o Gemini falhar no cron, a oferta é salva com um texto padrão.
- **Tempo do cron**: `maxDuration = 60` (limite do plano Hobby da Vercel). Com muitas regras, aumente no plano Pro ou reduza `maxResults`.
