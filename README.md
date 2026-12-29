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

**Cliente:** loja → produto → `/carrinho` → `/finalizar` (contacto, ilha e
entrega) → dados para a transferência no ecrã e por e-mail → `/pedido/<código>`,
onde envia o comprovativo e segue o pedido.

**Estados do pedido:**

| Estado | O cliente pode editar? |
| --- | --- |
| `pending` (Pendente) | Sim, até enviar o comprovativo ou o pagamento ser marcado |
| `confirmed` (Confirmado) | Não — só o admin |
| `shipped` (Enviado / Pronto para levantar) | Não |
| `delivered` (Entregue) | Não |
| `cancelled` (Cancelado / Expirado) | Não |

O pagamento é seguido à parte (`paid_at`): uma pré-venda pode ser paga muito
antes de seguir. As regras são impostas na base de dados, não só na interface.

**Entrega e pagamento:** em `/admin` → Loja ficam os dados bancários (NIB,
IBAN), o contacto e as opções de entrega por ilha (entrega ou levantamento,
com preço; vazio = a combinar, 0 = grátis). Uma ilha sem opções aceita pedidos
com portes a combinar; o admin define o valor no pedido. O preço dos portes
vem sempre da base de dados, nunca do pedido do cliente.

O **comprovativo** vai para um bucket privado (`payment-proofs`) por um link
de envio de uso único; o admin vê-o por um link que expira em 5 minutos. Ao
enviá-lo, o admin é avisado por e-mail, o pedido deixa de poder ser alterado
pelo cliente e não expira. Apagar um pedido apaga também os comprovativos.

**Recibo:** marcar um pedido como pago gera o recibo em `/recibo/<código>`,
pronto a imprimir ou guardar em PDF. O cliente recebe o link no e-mail de
pagamento e vê-o na página do pedido; o admin abre-o no pedido. Só abre com o
token do pedido ou com sessão de admin, e deixa de existir se o pagamento for
desmarcado ou o pedido cancelado. Usa os dados da loja (nome legal, NIF,
contactos) de `/admin` → Loja. Não substitui a fatura.

**Consultar um pedido** (`/pedido`): com e-mail **e** telefone abre logo; só
com um deles, os links são enviados para o e-mail do pedido (no máximo um
e-mail por pedido a cada 10 minutos). A resposta é igual haja ou não pedidos.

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

**Montra e páginas:** a página inicial abre com um slideshow gerido em
`/admin` → Banners (imagens 21:9, ordem, links, mostrar ou esconder). Até ser
guardado pela primeira vez, mostra as imagens `B1` a `B4` de `/public`; ao
guardar, elas são copiadas para o Storage. O resto (destaque com um botão por clube e as
secções de produtos) arranja-se sozinho até ser personalizado em `/admin` →
Montra. As páginas de ajuda vivem em `/ajuda/<página>`: *Envios* e
*Pagamentos* são geradas a partir dos dados reais da loja; *Trocas*,
*Privacidade* e *Sobre nós* só existem depois de escritas em `/admin` →
Páginas (os modelos marcam com `[ ]` o que só a loja pode dizer, e uma página
com `[ ]` não pode ser guardada). O botão de WhatsApp aparece quando há um
número em `/admin` → Loja.

**Admin:** `/admin`, protegido por senha, com uma secção por endereço
(`/admin/pedidos`, `/admin/compras`…), barra lateral no computador e menu no
telemóvel:

- **Painel** — o que tratar agora, vendas pagas, lucro bruto e margem, custo
  dos produtos, por receber, valor do stock, gráfico mensal, mais vendidos.
- **Compras** — encomendas aos fornecedores: preço na moeda do fornecedor com a
  taxa de câmbio dessa compra, mais frete, alfândega e taxas repartidos pelas
  unidades (por valor, quantidade ou peso). Mostra o custo real por unidade, a
  margem, quanto cada compra já recuperou e a projeção. Ao **receber**, as
  unidades entram no stock. As vendas são atribuídas às compras por ordem de
  chegada (FIFO), só a compras já recebidas quando o pedido foi feito.
- **Stock e alertas** — stock baixo, lista de compras (vendas dos últimos 90
  dias × dias de cobertura + alerta − stock − a caminho), entradas, saídas e
  contagens com motivo e histórico; e-mail diário quando um produto passa a
  estar em baixo.
- **Novo pedido** — pedidos por telefone, WhatsApp ou ao balcão: e-mail
  opcional, preço por linha editável, pode ficar já pago. Reserva stock como
  um pedido do site.
- Pedidos, produtos, pré-vendas, categorias, clubes, montra, banners, páginas e
  definições da loja.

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
     4. correr `003` a `009` por ordem (clubes e campos de produto, tipos
        normalizados, fotos no Storage, árvore de categorias, stock e
        pré-vendas, entrega e pagamento, compras e stock). São aditivas e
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
  ajuda/               páginas de ajuda (envios, pagamentos, trocas…)
  carrinho/            carrinho (persistido em localStorage)
  finalizar/           dados de contacto e envio do pedido
  pedido/              consultar e alterar um pedido
  recibo/              recibo de um pedido pago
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
