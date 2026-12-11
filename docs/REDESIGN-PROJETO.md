# Confeitaria — Redesign completo e registro de continuidade

Última atualização: 11/12/2026

## Objetivo
Redesenhar a experiência da loja Confeitaria para desktop e mobile, com aparência premium, acolhedora e confiável, sem perder nenhuma funcionalidade comercial existente.

Site publicado: https://renansntoos321-collab.github.io/confeitaria-/
Repositório: https://github.com/renansntoos321-collab/confeitaria-
Arquivo principal identificado: index.html (HTML, CSS e JavaScript no mesmo arquivo; aproximadamente 57 KB na inspeção de 11/12/2026).
Figma de trabalho: https://www.figma.com/design/s4Ydn9J59WvJGNPCJx8xes (arquivo “Desenvolvimento de Design”; precisa receber as telas do redesign).

## Pedido e critérios do usuário
- Redesign completo, não apenas retoques no CSS atual.
- Criar versões desktop e mobile coerentes, responsivas e testadas.
- Estética rosa suave, creme, artesanal, elegante e profissional.
- Transmitir confiança: preços claros, informações verdadeiras, navegação previsível, pedidos sem surpresas.
- Fotografias nítidas e apetitosas dos produtos, idealmente imagens reais do catálogo/Supabase; não usar imagem genérica que represente incorretamente um produto.
- Animações elegantes e sutis, com propósito e sem prejudicar desempenho/acessibilidade.
- Categorias devem mostrar claramente a seleção e atualizar o conteúdo com feedback perceptível (por exemplo, Cupcakes → categoria ativa muda, produtos trocam com transição).
- Botões com estados hover/pressed/focus/loading/disabled e feedback de ação.
- Carrinho deve animar adição/remoção e atualização de quantidade; resumo e total precisam atualizar claramente.
- Busca, formulário, cupons, checkout, rastreamento/consulta de pedidos e navegação inferior precisam funcionar.
- Preservar integrações existentes: Supabase, catálogo, cupons, pedidos, carrinho, entrega, WhatsApp e quaisquer fluxos atuais.
- Não publicar mudanças no site principal sem testes; trabalhar primeiro em branch separada e revisar diff.

## Referências fornecidas pelo usuário
1. Uiverse — https://uiverse.io
   Uso: inspiração e componentes HTML/CSS para botões, chips, cards, inputs e microinterações. Avaliar cada componente, adaptar ao design system e conferir licença/atribuição.
2. React Bits — https://reactbits.dev
   Uso: inspiração/implementação de animações e componentes. Não assumir migração integral para React; adaptar apenas efeitos compatíveis com HTML/CSS/JS ou avaliar dependências pontuais.
3. Framer Community — https://www.framer.com/community
   Uso: referências de layout, templates, composição visual, navegação, hero, galerias e padrões de e-commerce. Tratar templates como referência; confirmar licença antes de reutilizar assets.
4. GSAP — https://gsap.com/docs/v3/GSAP
   Uso: motor de animação para sequências, entrada de conteúdo, transições de categoria, microinterações e scroll; avaliar necessidade, tamanho, licença e movimento reduzido. Preferir animações CSS nativas quando bastarem.
5. img2threejs — https://github.com/img2threejs/img2threejs
   Uso: experimento opcional para elementos 3D decorativos. Não é requisito nem substitui fotografias reais; só usar se houver benefício visual claro e desempenho aceitável em mobile. Verificar estado/manutenção/licença e dependências antes de integrar.

## Estado observado no repositório em 11/12/2026
- Repositório acessível pela conexão GitHub: renansntoos321-collab/confeitaria-.
- Branch principal: main.
- Arquivo raiz: index.html (blob SHA 40f026eb4d3cc3b313df06b8a84d1fe3742cdbb8).
- HTML, CSS e JavaScript estão concentrados em index.html; há um bloco de script inline e CSS no próprio documento.
- Já existem media queries responsivas e regra prefers-reduced-motion.
- Imagens de produtos são renderizadas dinamicamente a partir da propriedade p.imagem; há carregamento lazy/decoding em pelo menos uma das renderizações.
- Foram encontrados termos e fluxos relacionados a Supabase, WhatsApp, cupons, pedidos, carrinho, localStorage e fetch. Isso exige preservar e testar esses fluxos; não alterar esquema, políticas ou Edge Functions como parte de um redesign visual.
- O arquivo contém estilos de redesign anteriores sobrepostos ao CSS inicial. Revisar cascata e duplicações antes de reestruturar.
- Não foi feita alteração no código do site nesta etapa.

## Segurança de alterações e backup
- Snapshot do estado anterior ao redesign criado na branch: backup/pre-redesign-2026-12-11
- Branch de trabalho criada: redesign/experiencia-premium
- Ambas partiram do commit: a25862d4d0c2c09841c7fe54bbac5acb2189f77d
- O branch backup preserva o estado do repositório naquele commit; ele não é um backup de todo o histórico de conversas.
- Nenhuma mudança foi publicada na branch main durante a criação deste registro.

## Skills, bibliotecas e ferramentas
As cinco URLs são referências de bibliotecas/projetos, não “skills do ChatGPT” que possam ser instaladas automaticamente como uma só extensão. O que é possível é consultar documentação, baixar/inspecionar código permitido, selecionar componentes e integrá-los ao projeto.
- Figma skills disponíveis: figma-use, figma-generate-design, figma-code-workflows, figma-design-to-code e figma-implement-motion. Devem ser carregadas conforme o fluxo antes das chamadas Figma correspondentes.
- GSAP/React Bits/Uiverse devem ser avaliados pela compatibilidade com a estrutura HTML/JS atual e por licenças/dependências.
- img2threejs é um repositório de código, não uma skill pronta para o ChatGPT.

## Plano de execução
1. Diagnóstico e cópia do estado atual (feito: branches de backup e trabalho criadas; inventário inicial do index.html).
2. Ler o index.html integralmente e mapear handlers, elementos, integrações e dados de produto.
3. Diagnosticar o estado do site publicado e verificar a estrutura real do catálogo e origem das imagens.
4. Definir tokens visuais e componentes no Figma: desktop 1440 px e mobile 390 px; incluir estados de interação.
5. Projetar as telas: home/hero, categorias, vitrine, card do produto, busca, carrinho, checkout, consulta de pedidos e estados vazios/erro/sucesso.
6. Implementar em branch redesign/experiencia-premium; manter a arquitetura existente inicialmente, separar arquivos só se isso reduzir risco e facilitar manutenção.
7. Adicionar animações progressivas e acessíveis; respeitar prefers-reduced-motion; avaliar GSAP apenas onde agregar valor.
8. Usar fotos reais do catálogo sempre que disponíveis; não inventar fotos específicas para produtos que não foram fotografados.
9. Testar responsividade em larguras pequenas, tablet e desktop; testar categoria, busca, adicionar/remover item, quantidades, cupom válido/inválido, validação de formulário, envio de pedido, consulta/rastreamento e WhatsApp sem expor credenciais.
10. Fazer revisão de segurança frontend e confirmar que nenhuma chave privilegiada/service_role aparece no cliente.
11. Revisar diff e apresentar preview; só depois de aprovação e testes suficientes integrar/publicar em main.

## Checklist de conclusão
- [ ] Figma com telas desktop/mobile e estados interativos.
- [ ] Design system (cores, tipografia, espaçamentos, sombras, raios).
- [ ] Fotografias de produto verificadas e fiéis ao catálogo.
- [ ] Categorias com estado selecionado e transição evidente.
- [ ] Botões com hover/pressed/focus/loading e feedback.
- [ ] Carrinho e total com feedback de atualização.
- [ ] Busca e filtros funcionais.
- [ ] Checkout claro e confiável.
- [ ] Layout testado em mobile e desktop.
- [ ] prefers-reduced-motion respeitado.
- [ ] Supabase, cupons, pedidos, entrega e WhatsApp preservados e testados.
- [ ] Nenhum segredo exposto no frontend.
- [ ] Diff revisado; publicação aprovada pelo usuário.

## Nota sobre continuidade
Este documento é o registro duradouro de decisões, estado do repositório e pendências. Para retomar em outra conversa, abrir este arquivo no GitHub e continuar a partir da branch redesign/experiencia-premium. Não declarar testes ou publicações sem evidência.
