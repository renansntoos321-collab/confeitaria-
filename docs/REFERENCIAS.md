# Referências e checklists — DIG Confeitaria

Documento para guardar as fontes de referência e os aprendizados usados no
projeto, para consulta futura. (Salvo no repositório porque o ambiente de
trabalho é temporário.)

> Observação: material pessoal (fotos/vídeos privados) **não** é guardado aqui.
> Este documento reúne apenas conhecimento técnico e fontes públicas.

---

## 1. Checklist de segurança — "O que um hacker testa num app feito com IA"

**Fonte:** Reels do Instagram de **@o.yagorocha** ("É o vibecodas") —
"O que um HACKER testa no teu app feito com IA".

Lista de 14 testes que um invasor costuma fazer em apps/sites, e como o site da
DIG se comporta em cada um (auditoria feita em dez/2026).

| # | O que o hacker testa | Risco | Situação na DIG |
|---|----------------------|-------|-----------------|
| 1 | Digitar `/admin` na URL | Painel admin aberto sem senha | 🟢 Protegido — exige login **com 2FA**; dados travados no banco |
| 2 | Trocar o ID na URL (IDOR) | Ver pedido/dados de outro cliente | 🟢 Protegido — consulta exige número **+ token secreto de 256 bits** |
| 3 | Achar chave de API no navegador | Chave secreta exposta no front | 🟢 Protegido — só chaves públicas; segredos ficam no servidor |
| 4 | Mudar o preço no navegador | Comprar por R$ 0,01 | 🟢 Protegido — preço calculado 100% no servidor |
| 5 | Comprar −1 item | Total negativo | 🟢 Protegido — servidor só aceita quantidade de 1 a 99 |
| 6 | Fingir que o Pix foi pago | Liberar pedido sem pagar | ⚪ Não se aplica — ainda não há pagamento online automático |
| 7 | Usar o mesmo cupom 100× | Desconto infinito | 🟢 Protegido — uso atômico, respeita limite/validade/mínimo |
| 8 | Liberar "premium" sem pagar (localStorage) | Acesso pago grátis | ⚪ Não se aplica — não há plano premium |
| 9 | Se cadastrar como admin (`role: admin`) | Virar admin no cadastro | 🟢 Protegido — ser admin exige lista privada + 2FA |
| 10 | Adivinhar o código (força bruta) | Quebrar login/OTP | 🟢 Protegido — limite de tentativas por IP + token forte |
| 11 | Mandar a IA ignorar as regras | Prompt injection no atendimento | ⚪ Não se aplica — não há robô de IA de atendimento |
| 12 | Colocar `<script>` no cadastro (XSS) | Script roda no painel admin | 🟢 Protegido — todos os dados do cliente são escapados |
| 13 | Achar senhas no GitHub | Segredo vazado no repositório | 🟢 Protegido — nenhum segredo no código nem no histórico |
| 14 | Abrir o banco (RLS desligado) | Ler todos os dados | 🟢 Protegido — RLS nas tabelas públicas; internas inacessíveis de fora |

**Resumo:** 9 testes protegidos com folga, 3 não se aplicam, nenhuma falha.

**Ponto de atenção para o futuro:** quando ligar o **Pix automático**
(item 6), validar a assinatura do webhook de pagamento para ninguém "fingir que pagou".

---

## 2. Boas práticas de segurança já aplicadas no site

- **HTTPS** em tudo (GitHub Pages).
- **CSP** forte no `index.html` (bloqueia injeção de script, restringe origens).
- **Supabase:** RLS ligado; funções `SECURITY DEFINER` com `search_path=''`;
  `eh_admin()` exige estar na lista privada **e** 2FA (aal2).
- **Edge Function `store-api`:** valida origem, tamanho do corpo, payload estrito,
  rate-limit por IP, captcha Turnstile (falha fechada). Preço e frete sempre
  calculados no servidor — nunca aceitos do navegador.
- **Segredos** (Turnstile, ORS, etc.) só nos *secrets* da função, nunca no código.
- **Painel admin:** logout automático após 30 min sem uso.
- **Privacidade:** página de privacidade conforme a LGPD (Lei nº 13.709/2018).

---

## 3. Privacidade e LGPD

- O Brasil **não exige** banner de cookies por lei; exige transparência e base legal.
- O site **não usa rastreamento** nem cookies de marketing — por isso o banner
  de cookies foi removido.
- Base legal do uso de dados: execução do pedido + obrigações legais.

---

## 4. Fontes de design, UI e animação

Sites de referência para inspiração, componentes e animações (enviados pelo dono).

| Site | O que é / para que serve |
|------|--------------------------|
| https://uiverse.io/ | Biblioteca aberta de componentes de UI (botões, cards, loaders) em CSS/Tailwind, prontos para copiar |
| https://reactbits.dev/ | Componentes e efeitos animados prontos para React |
| https://www.framer.com/ | Ferramenta de design/site + animações (Framer Motion) |
| https://www.awwwards.com/ | Vitrine de sites premiados — inspiração de design de ponta |
| https://gsap.com/docs/ | Documentação da **GSAP**, a biblioteca de animação **já usada no site** |
| https://github.com/img… | *(link parcial no print — repositório do GitHub; mandar o link completo para registrar certo)* |

> Os links do Framer, GSAP e GitHub apareceram cortados na imagem. Os dois
> primeiros estão completos acima (páginas principais); o do GitHub precisa do
> endereço completo para ser salvo corretamente.

---

## 5. React Bits — componentes avaliados (dez/2026)

Site de referência salvo a pedido do dono: **https://reactbits.dev/**
(código aberto em https://github.com/DavidHDev/react-bits — licença MIT + Commons Clause).

O site da DIG **não usa React**. Por isso, os efeitos são **recriados do zero** em
JavaScript/CSS puro, só com a ideia do componente (fica leve, sem dependências novas
e dentro da CSP do site).

| Componente | Link | Decisão |
|------------|------|---------|
| Depth Carousel | https://reactbits.dev/components/depth-carousel | ✅ **Usado** nos Favoritos ("Mais pedidos"): cartões com foto em profundidade, arrastar com o dedo, botão Adicionar |
| Code Slots | https://reactbits.dev/micro/code-slots | ✅ **Usado** no painel do ADM, no código de verificação em duas etapas (casinhas animadas, ✓ no acerto, balança no erro) |
| Model Viewer | https://reactbits.dev/components/model-viewer | ❌ **Descartado por enquanto**: precisa de um arquivo 3D do doce. O pudim desenhado em código ficou artificial. Só vale com o doce **real escaneado** (apps Polycam, Luma ou KIRI → arquivo .glb) e num destaque pontual, pois adiciona ~700 KB |

Regras que valem para qualquer componente novo daqui:
- Fotos sempre dos doces **reais** da loja (nada de banco de imagens ou IA para mostrar produto).
- Respeitar `prefers-reduced-motion` (sem animação para quem pede).
- Testar no celular (iPhone) antes de publicar.
