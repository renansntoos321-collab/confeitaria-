# Confeitaria — continuidade do projeto
Atualizado em: 2026-12-11

## Objetivo
Redesign completo da loja Confeitaria para desktop e mobile, com visual acolhedor, elegante, confiável e focado em conversão. Não é uma simples troca de CSS: a experiência deve ser planejada, implementada e testada.

## Site e repositório
- Site publicado: https://confeitaria.renansntoos321.workers.dev/ (o endereço antigo do GitHub Pages só redireciona, ver js/endereco.js)
- Repositório: https://github.com/renansntoos321-collab/confeitaria-
- Arquivo principal identificado: index.html (HTML, CSS e JavaScript no mesmo arquivo).
- Branch principal: main.
- Snapshot de segurança: backup/pre-redesign-2026-12-11
- Branch de trabalho: redesign/confeitaria-premium
- Commit de referência no início do trabalho: a25862d4d0c2c09841c7fe54bbac5acb2189f77d

## Preservar obrigatoriamente
- Supabase e Edge Function store-api.
- Consulta de produtos ativos e imagens vindas dos registros do catálogo.
- Carrinho e cálculo de quantidades/descontos.
- Validação segura de cupons.
- Criação, acompanhamento e cancelamento seguro de pedidos.
- Endereço/CEP, agenda de entrega/retirada e WhatsApp.
- Persistência local dos pedidos para acompanhamento.
- Acessibilidade, responsividade e suporte a prefers-reduced-motion.

## Direção visual aprovada
- Rosa suave, creme e tons quentes; estética artesanal premium.
- Fotos nítidas e fiéis ao produto real. Não usar imagens genéricas que possam induzir o cliente a erro.
- Layout com hierarquia clara, bastante respiro, tipografia editorial e botões com estados perceptíveis.
- Animações delicadas, rápidas e úteis; sem efeitos que prejudiquem leitura, acessibilidade ou desempenho.
- Mobile-first, com desktop também tratado como experiência própria.

## Referências escolhidas pelo usuário
1. Uiverse — https://uiverse.io — inspiração e componentes de UI (botões, cards, estados).
2. React Bits — https://reactbits.dev — animações e interações; adaptar efeitos compatíveis sem migrar o projeto inteiro para React.
3. Framer Community — https://www.framer.com/community — referência de layouts, templates e composição visual.
4. GSAP — https://gsap.com/docs/v3/GSAP/ — motor de animação; avaliar uso pontual (timelines, ScrollTrigger, Flip), com fallback e reduced-motion.
5. img2threejs — https://github.com/img2threejs/img2threejs — experimento opcional para elemento 3D; não é essencial, não substituir fotos reais e só usar se não pesar.

## Ferramentas e limites
- Figma file: https://www.figma.com/design/s4Ydn9J59WvJGNPCJx8xes
- O arquivo Figma deve conter telas editáveis, não apenas uma captura achatada.
- Uiverse, React Bits, Framer Community e GSAP são bibliotecas/referências de componentes e animação, não skills instaláveis diretamente dentro do ChatGPT.
- Não fazer migração para React sem necessidade.
- Não instalar dependências de terceiros no site sem avaliar impacto e compatibilidade.
- Não afirmar que publicação, testes ou backup foram concluídos sem confirmação técnica.

## Plano de execução
1. Diagnóstico do repositório, código, Supabase/Edge Function (sem expor segredos) e fluxo atual.
2. Backup antes de alterações; trabalhar na branch redesign, sem tocar em main até aprovação.
3. Redesign Figma com versões desktop e mobile, componentes editáveis, estados e transições documentadas.
4. Implementar no código existente, mantendo as integrações e usando bibliotecas apenas quando agregarem valor.
5. Validar navegação, categorias, busca, fotos, carrinho, cupons, criação/acompanhamento/cancelamento de pedidos, WhatsApp, responsividade e acessibilidade.
6. Revisar performance, console, erros e comportamento em telas pequenas.
7. Só então preparar merge/publicação e comunicar exatamente o que foi testado.

## Pendências
- Confirmar imagens reais de cada produto no catálogo Supabase; conferir se URLs são válidas e correspondem ao produto.
- Auditar o index.html atual e mapear todos os elementos, eventos e integrações antes de refatorar.
- Verificar o estado atual da Edge Function store-api e políticas/RLS do Supabase antes de mexer em qualquer lógica.
- Criar telas Figma editáveis para desktop e mobile.
- Implementar e testar as alterações somente na branch de trabalho.
- O backup do código é uma branch Git; isso não equivale a uma exportação integral do histórico de conversas do ChatGPT. Este documento guarda decisões e progresso técnico para continuidade.


## Atualização — 2026-12-11 (animações)
- Commit na branch `redesign/confeitaria-premium`: `c6a4634655e90385fc8f643ee08930283c2dc842`.
- Hero agora tem ilustração SVG original de cupcake com flutuação e cobertura com oscilação sutil; pequenos brilhos orbitais.
- Microinterações adicionadas a botões, categorias, cartões, controles de quantidade e destaque do carrinho.
- GSAP 3.13.0 adicionado como aprimoramento progressivo; animações CSS continuam como fallback.
- `prefers-reduced-motion` desativa animações para acessibilidade.
- Checagens estáticas após commit: cupcakeSvg:true, cupcakeFloat:true, gsap:true, reducedMotion:true, categoryState:true, cartFeedback:true, supabaseCreate:true, coupon:true, whatsapp:true.
- Essas alterações estão somente na branch de redesign, não publicadas na branch `main`/site público. Ainda falta teste real em navegador, celular e fluxo de compra; não fazer merge/publicação antes desses testes.

## Atualização — 2026-12-11 (redesign com as referências)
- Branch: `claude/supabase-github-security-review-gmzr5b` (não está na `main`).
- CSS movido para `css/site.css`; JS em `js/app.js` e `js/animacoes.js`; GSAP 3.13.0 local em `js/vendor/`.
- Uiverse: botões com brilho, botão "Adicionar" 3D pressionável, campos e cards refinados.
- React Bits (adaptado sem React): SplitText/BlurText no hero, fundo Aurora, ShinyText, Magnet nos botões principais, ClickSpark ao adicionar, ScrollVelocity na faixa, SpotlightCard, pílula deslizante nas categorias.
- Framer: header em pílula flutuante, hero dividido com foto em arco, bento de ocasiões/vantagens, pedido em duas colunas no desktop com resumo fixo, rodapé novo, barra flutuante do carrinho no mobile.
- Selo de desconto por quantidade nos cards vem dos campos reais `desconto_qtd_min`/`desconto_qtd_percentual`.
- img2threejs não foi usado (opcional, pesado: three.js adicionaria centenas de KB).
- Testado em Chromium (1440px e 390px) com produtos e fotos simulados: carrinho, categorias, busca, badge, barra do carrinho, sem erros no console. Falta testar com o Supabase real e em celular físico.

## Atualização — 2026-12-11 (captcha + próxima etapa)
- Cloudflare Turnstile ativo: site key em `js/app.js`; secret `TURNSTILE_SECRET_KEY` nas secrets das Edge Functions; `store-api` v4 exige captcha para criar pedido (falha fechada). Código da função em `supabase/functions/store-api/index.ts`.
- Pendência: rotacionar a secret do Turnstile (apareceu em captura de tela).

## Próxima etapa planejada — Painel ADM + WhatsApp Business
Objetivo: o ADM vê os pedidos, aprova/recusa e atualiza o status; o cliente recebe a confirmação automaticamente no WhatsApp dele, enviada pelo número da empresa, com número do pedido e link/chave de acompanhamento.

Mudanças necessárias:
1. Banco: passar a guardar nome, WhatsApp e endereço do cliente no pedido (hoje só vão na mensagem). Acesso só para ADM via RLS; cliente só vê o próprio pedido com a chave. Aviso de privacidade (LGPD) e consentimento para mensagens no WhatsApp.
2. Status: incluir "Aguardando aprovação" e "Aprovado" antes de "Em preparo"; cliente só cancela antes da aprovação.
3. Painel ADM: página `admin.html` no mesmo site, login pelo Supabase Auth (e-mail + senha, com 2FA), tabela `admins`, lista de pedidos em tempo real, botões Aprovar / Recusar / avançar status.
4. WhatsApp: API oficial da Meta (WhatsApp Cloud API). Ao aprovar, uma Edge Function envia um modelo de mensagem aprovado pela Meta ("pedido aprovado") para o WhatsApp do cliente. Token da Meta guardado como secret no Supabase.

Decisões pendentes do usuário: e-mail(s) do(s) ADM; usar número novo ou o número atual na API (coexistência); quando "aprovar" (antes ou depois do pagamento/Pix); se o cliente ainda deve ser levado ao WhatsApp da loja.

## Atualização — 2026-12-11 (painel ADM no ar)
- Painel em `/adm-dig/` (sem link no site, `noindex`). Login Supabase Auth (e-mail + senha) + 2FA TOTP obrigatório; troca da senha inicial no primeiro acesso. Pode ser adicionado à tela de início (manifest + ícone).
- Conta ADM única, criada direto no banco e listada em `private.admins`. O e-mail não aparece em nenhum arquivo do repositório.
- Segurança no banco: `eh_admin()` = está em `private.admins` E sessão `aal2`. RLS de `pedidos` só libera leitura ao ADM; mudanças de status via `admin_mudar_status` (fluxo validado, devolve cupom em Recusado/Cancelado); config via `admin_salvar_config`.
- Pedido agora guarda nome, WhatsApp, endereço, pagamento e consentimento de WhatsApp. Status inicial "Aguardando aprovação". Cliente só cancela antes da aprovação.
- Data de entrega opcional ("Preciso de uma data específica"); padrão = texto de prazo configurável no painel (`config_loja.prazo_texto`).
- `store-api` v5: aceita `p_cliente`, `p_para_quando` nulo; limite de criação 20/h por IP.
- Migração versionada em `supabase/migrations/20261211_painel_adm.sql`.
- Pendente: cadastro público do Supabase Auth ainda precisa ser desligado no painel do Supabase (Allow new users to sign up); Pix automático (Mercado Pago); WhatsApp Cloud API.

## Painel de gestão (dez/2026)
- Painel ADM (`adm-dig/`) ganhou menu inferior: Resumo (dashboard), Pedidos, Cardápio, Custos, Cupons; Loja na engrenagem do topo.
- `gestao.js`: dashboard via RPC `admin_dashboard(ano, mes)` (faturamento/lucro do mês, mês anterior, ano vs mesmo período do ano anterior, 12 meses, mais vendidos); cardápio com receita e custo por unidade (`admin_custos_produtos`), fotos no Storage (bucket público `produtos`, upload só ADM); ingredientes (preço da embalagem), despesas do mês e cupons via RLS (`eh_admin`).
- Custo do pedido é congelado na aprovação (gatilho `pedidos_congelar_custo`); `pedidos.itens_json` guarda `[{id,qtd}]`.
- Faturamento conta pedidos Aprovado/Em preparo/Saiu para entrega/Entregue. Lucro = faturamento − custo dos doces − despesas.
- Mostrar/ocultar senha no login. Site público: aviso de privacidade (sem cookies de rastreamento) + `privacidade.html`.
- Migração: `supabase/migrations/20261212_painel_gestao.sql`. Lição: funções recriadas precisam de `grant execute ... to service_role` de novo; testar como `service_role`, não como `postgres`.

## Taxa de entrega (frete por distância)

> ⏳ **PENDENTE — NÃO LIGAR AINDA.** O dono ainda vai ajustar as regras com a dona do negócio.
> O código está publicado, mas a taxa fica **DESLIGADA** (`config_loja.frete_ativo=false`) e
> **falta** o endereço da loja e o segredo `ORS_API_KEY`. Só ligar depois que o dono confirmar.

- Regra (configurável no painel, Loja → Entrega e frete): a cada 3 km, R$ 5; entrega até 15 km;
  frete grátis quando subtotal − desconto ≥ R$ 60. Começa DESLIGADA (`config_loja.frete_ativo=false`).
- A distância é a rota de carro calculada no servidor (store-api, ação `calcular_frete`) com
  OpenRouteService; a chave fica no segredo `ORS_API_KEY` da Edge Function. ViaCEP dá cidade/UF.
  Resultados em cache em `private.frete_cache` (30 dias). Endereço da loja em `private.loja_local`
  (só o ADM lê/grava por `admin_ler_entrega` / `admin_salvar_entrega`).
- No pedido, a store-api calcula os km e injeta `p_frete_km`; o navegador nunca envia a distância.
  `criar_pedido_seguro` calcula a taxa, recusa fora do raio e grava `taxa_entrega` / `entrega_km`.
- Ao ligar a taxa, o painel testa o cálculo na hora; se falhar, desliga de novo para não travar pedidos.
- Migração: `supabase/migrations/20261212c_taxa_entrega.sql`.

## Ponto de retomada — 11/12/2026 (fim da sessão)

Tudo abaixo já está **commitado e publicado** (branch de trabalho + main + GitHub Pages no ar).

**Feito nesta sessão:**
- Taxa de entrega (frete por distância) — código pronto, mas **DESLIGADO/pendente** (ver seção acima). Não ligar até o dono ajustar com a dona + enviar endereço da loja e `ORS_API_KEY`.
- Auditoria de segurança (ataque autorizado ao próprio site): **passou em tudo** — RLS bloqueia anônimo e logado-não-admin; auto-promoção a admin bloqueada; funções de pedido são só service_role (não dá pra pular o captcha); MFA obrigatório (senha roubada sozinha não lê nada); sem XSS (tudo escapado + CSP); nenhum segredo/e-mail no repositório público.
- Design do topo: corrigido bug das fotos do Unsplash (faltava `photo-` em `--foto-hero`/`--foto-kit`); arco virou "palco" em degradê; selos de confiança em pílulas com check verde; pulso no botão principal.
- **Brigadeiro 3D girando** no arco do topo (CSS puro, `preserve-3d`), com granulado colorido que some atrás da esfera, luz, sombra e flutuação; palavra **DIG** suave ao fundo. Respeita prefers-reduced-motion.

**A retomar quando o dono voltar (perguntas em aberto):**
1. Doce do topo: manter **brigadeiro** girando ou trocar por **cookie** (gira estilo "moeda")? Ajustar cor/tamanho se quiser.
2. Logo do topo: hoje é o texto "DIG". Se o dono mandar um **arquivo de logo**, trocar o texto pela imagem atrás da esfera.
3. Dono quer **melhorar o design/animações com base num site de referência** que ele vai reenviar (o link se perdeu na conversa). Aguardar o link/print.
4. Fotos dos doces ainda vêm do Unsplash (genéricas). Ideal: dono tirar fotos próprias e subir pelo painel; avaliar deixar ele escolher a foto do topo pelo painel.

**Pendências antigas que seguem abertas:**
- Pix QR (opção A estática: precisa chave Pix + nome + cidade; ou opção B Mercado Pago).
- Automação WhatsApp (Meta Business) — depois.
- Trocar o segredo do Turnstile (ficou exposto num print antigo) — confirmar com o dono se já trocou.
- No Supabase, ligar "proteção contra senha vazada" (um clique no painel deles).

**Como publicar:** commit na branch `claude/supabase-github-security-review-gmzr5b`, depois merge em `main` (o Pages publica o site). Cache atual dos assets: `?v=20261211f`.

## Fotos dos produtos — modelo escolhido pelo dono (11/12/2026)

O dono vai tirar e subir as PRÓPRIAS fotos pelo painel (Cardápio → produto → foto). Não usar fotos de
Google/terceiros (direito autoral). Modelo/estilo que ele quer (referências que ele mandou):
- **Brigadeiro** — close, chão branco, granulado bem visível.
- **Brownie** (sanduíche de brownie com recheio) — close, luz quente.
- **Pão caseiro** — pão dourado sobre tábua de madeira.
- **Pudim** — a acrescentar.
Dica de foto repassada: perto da janela (luz natural), fundo claro/liso, doce preenchendo a tela.
A vitrine do topo e o cardápio já puxam a foto de cada produto automaticamente — é só subir.
Faltam cadastrar no cardápio: **Brigadeiro** e **Pão caseiro** (o dono faz quando tiver as fotos/preços).
