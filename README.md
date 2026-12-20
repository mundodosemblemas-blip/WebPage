# Mundo dos Emblemas

Loja online de materiais para Desbravadores, Aventureiros e Embaixadores em
Cabo Verde. Os clientes escolhem produtos, enviam o pedido e podem alterá-lo
até nós o confirmarmos.

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Supabase.

## Como funciona

**Catálogo:** os **clubes** (Desbravadores, Aventureiros, Embaixadores) são o
topo do menu; dentro de cada um, uma **árvore de categorias** partilhada
(Especialidades › Estudo da natureza…). Um produto tem uma categoria e um ou
mais clubes. O menu só mostra clubes e categorias com produtos ativos.

| URL | Página |
| --- | --- |
| `/<clube>` | loja de um clube, ex. `/desbravadores` |
| `/<clube>/<categoria>/<sub>` | uma categoria nesse clube |
| `/produtos` | tudo; `?q=` pesquisa, `?categoria=<id>` filtra |
| `/produtos/<slug>` | um produto |

Listagens ordenam (`?ordem=`) e paginam (`?pagina=`, 24 por página) no servidor.

**Cliente:** loja → produto → `/carrinho` → `/finalizar` (contacto e envio) →
e-mail de confirmação com link para `/pedido/<código>`.

**Estados do pedido:**

| Estado | O cliente pode editar? |
| --- | --- |
| `pending` (Pendente) | Sim — é o estado em que o pedido nasce |
| `confirmed` (Confirmado) | Não — só o admin |
| `cancelled` (Cancelado) | Não |

Confirmar um pedido em `/admin` é o que fecha a janela de edição do cliente.
A regra é imposta na base de dados, não apenas na interface.

**Stock e pré-venda:** `products.stock_qty` é o que está disponível para venda
(vazio = stock não controlado). Fazer um pedido reserva o stock de imediato;
cancelar, apagar ou expirar o pedido devolve-o. Cada linha é servida de uma só
fonte, decidida dentro da base de dados (`mde_allocate_items`, migração 007),
por esta ordem: stock → pré-venda aberta com lugar → stock não controlado. Se
nenhuma chega, o pedido é recusado e o cliente vê quantas unidades restam.

Uma **pré-venda** (`/admin` → Pré-vendas) aceita pedidos entre a abertura e o
fecho, com limite opcional por produto; o painel mostra quantas unidades pedir
ao fornecedor. Na loja aparece em `/pre-venda`, com contagem decrescente.

**Prazo de pagamento:** 5 dias desde o pedido (`PAYMENT_DAYS`). Sem “Marcar
como pago” até lá, o pedido é cancelado automaticamente, o stock libertado e o
cliente recebe um e-mail. Corre todos os dias via Vercel Cron
(`/api/cron/expire-orders`, precisa de `CRON_SECRET`), e também sempre que
entra um pedido novo ou se abre a lista de pedidos no admin.

**Admin:** `/admin`, protegido por senha. Gere pedidos (confirmar, marcar como
pago, prolongar prazo, reabrir, cancelar, apagar), produtos e stock,
pré-vendas, categorias e clubes. As alterações aparecem na loja de imediato.

## Configuração

1. `npm install`
2. Copiar `.env.example` para `.env` e preencher — ver os comentários lá.
   O `SUPABASE_SERVICE_ROLE_KEY` é obrigatório: sem ele nada lê nem escreve.
3. Base de dados:
   - Projeto novo: correr `supabase/schema.sql` no SQL Editor do Supabase.
   - Base de dados já existente, sem parar o site:
     1. correr `migrations/001_marketplace.sql` (só acrescenta colunas);
     2. publicar o novo código;
     3. correr `migrations/002_lock_down_rls.sql` (fecha o acesso antigo).
     A ordem importa: o 002 corta o acesso de que o código antigo depende.
     4. correr `003` a `007` por ordem (clubes e campos de produto, tipos
        normalizados, fotos no Storage, árvore de categorias, stock e
        pré-vendas). São aditivas e
        podem correr com o site no ar — mas sempre **antes** de publicar o
        código que precisa delas.
   - Fotos antigas em `/public`: `node scripts/migrate-public-images.mjs`
     mostra o plano; `--apply` move-as para o Storage.
4. `npm run dev`

## Segurança

O browser não fala diretamente com a base de dados. A chave anónima só consegue
ler a lista de clubes ativos; tudo o resto (produtos e pedidos incluídos) passa
pelo servidor, que usa a chave de serviço. A sessão de admin é um cookie
httpOnly assinado com o `ADMIN_PASSWORD`, verificado em cada rota de admin.

Os e-mails de pedido são enviados pelas próprias rotas que alteram o pedido,
depois de responderem — não existe nenhuma rota pública para enviar e-mails.

## Estrutura

```
app/
  [club]/              loja de um clube e as suas categorias
  produtos/            catálogo completo, pesquisa e páginas de produto
  pre-venda/           pré-vendas abertas
  carrinho/            carrinho (persistido em localStorage)
  finalizar/           dados de contacto e envio do pedido
  pedido/              consultar e alterar um pedido
  admin/               painel de pedidos e produtos
  api/                 rotas de servidor (única via de escrita)
lib/
  types.ts             tipos e helpers partilhados (cliente e servidor)
  catalog.ts           árvore de categorias, URLs, ordenação (cliente e servidor)
  cart.tsx             contexto do carrinho
  db/                  acesso à base de dados (apenas servidor)
  admin-auth.ts        sessão de admin
  email.ts             e-mails de pedido
supabase/
  schema.sql           esquema completo (projeto novo)
  migrations/          upgrades para bases de dados existentes
```
