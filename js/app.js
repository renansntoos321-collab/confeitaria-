const SB_URL="https://zppiskgkkjsrmsyopynq.supabase.co";
const SB_KEY="sb_publishable_ZtCiDXq48AkdYUQwgnKZ1A_HJGyACaU";
const WHATS="5511985777215";
/* Cloudflare Turnstile (anti-robô). Chave pública do widget; vazia = captcha desligado. */
const TURNSTILE_SITE_KEY="0x4AAAAAAGrJgeJNUDcb2GyC";
const H={apikey:SB_KEY,Authorization:"Bearer "+SB_KEY,"Content-Type":"application/json"};
const ETAPAS=["Aguardando aprovação","Aprovado","Em preparo","Saiu para entrega","Entregue"];
const ETAPAS_RETIRADA=["Aguardando aprovação","Aprovado","Em preparo","Pronto para retirar","Entregue"];
const ETAPA_CURTA={"Aguardando aprovação":"Recebido","Aprovado":"Aprovado","Em preparo":"Em preparo","Saiu para entrega":"A caminho","Pronto para retirar":"Pronto","Entregue":"Entregue"};
const CANCELAVEIS=["Recebido","Aguardando aprovação","Aguardando pagamento"];
let produtos=[],cats=[],catAtual=-1,carrinho={},cache={},cupomAt=null,tReval,enviando=false;
/* Taxa de entrega: regras vêm da loja; a distância é calculada no servidor. */
let freteCfg={ativo:false},frete={estado:"vazio"},tFrete,freteSeq=0;
const $=id=>document.getElementById(id);
const R=v=>"R$ "+Number(v).toFixed(2).replace(".",",");
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const fechaMenu=()=>$("menu").classList.remove("aberto");
const rpc=(f,body,extra)=>{
  const serialized=JSON.stringify({action:f,payload:body,...(extra||{})});
  if(serialized.length>32*1024) return Promise.reject(new Error("Requisição muito grande."));
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),f==="calcular_frete"||f==="criar_pedido_seguro"?20000:12000);
  return fetch(SB_URL+"/functions/v1/store-api",{
    method:"POST",headers:H,body:serialized,signal:ctrl.signal,
    cache:"no-store",credentials:"omit",redirect:"error"
  }).finally(()=>clearTimeout(timer));
};
const medir=()=>document.documentElement.style.setProperty("--hh",document.querySelector("header").offsetHeight+"px");
addEventListener("resize",medir);

async function carregarConfig(){
  try{
    const r=await fetch(SB_URL+"/rest/v1/config_loja?select=modo,prazo_texto,aceita_data_especifica,frete_ativo,frete_km_faixa,frete_valor_faixa,frete_raio_km,frete_gratis_a_partir&id=eq.1",{headers:H});
    if(!r.ok)return;
    const c=(await r.json())[0];if(!c)return;
    if(c.prazo_texto)$("prazoTexto").textContent=c.prazo_texto;
    if(c.modo==="pagar_na_entrega")$("modoTexto").textContent="A loja confirma seu pedido e você paga na entrega (Pix, cartão ou dinheiro).";
    if(!c.aceita_data_especifica){$("querData").checked=false;$("opcaoData").hidden=true;$("blocoData").hidden=true}
    freteCfg={ativo:!!c.frete_ativo,kmFaixa:Number(c.frete_km_faixa),valorFaixa:Number(c.frete_valor_faixa),
      raio:Number(c.frete_raio_km),gratis:c.frete_gratis_a_partir===null?null:Number(c.frete_gratis_a_partir)};
    if(freteCfg.ativo){agendarFrete(0);resumir()}
  }catch(_){}
}
$("querData").addEventListener("change",e=>{$("blocoData").hidden=!e.target.checked;if(e.target.checked)atualizarAgenda()});
/* Carrega o cardápio. No celular o Safari pode cortar a conexão ao trocar de app
   (ex.: ir ao WhatsApp e voltar); por isso tenta de novo sozinho e oferece um botão. */
let carregando=false,tCarregar;
async function carregar(tentativa=0){
  if(carregando)return;carregando=true;clearTimeout(tCarregar);
  const grade=$("grade");
  if(tentativa===0&&!produtos.length&&!grade.querySelector(".esq"))grade.innerHTML='<p class="aviso">Carregando o cardápio…</p>';
  let lista;
  try{
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),10000);
    const r=await fetch(SB_URL+"/rest/v1/produtos?ativo=eq.true&select=id,nome,descricao,preco,emoji,categoria,imagem,desconto_qtd_min,desconto_qtd_percentual&order=id",{headers:H,cache:"no-store",signal:ctrl.signal}).finally(()=>clearTimeout(timer));
    if(!r.ok)throw new Error("HTTP "+r.status);
    lista=await r.json();
    if(!Array.isArray(lista))throw new Error("resposta inválida");
  }catch(e){
    carregando=false;
    if(tentativa<3){tCarregar=setTimeout(()=>carregar(tentativa+1),1200*(tentativa+1));return;}
    grade.innerHTML='<p class="aviso">Não foi possível carregar o cardápio. Verifique sua internet.</p><button class="btn claro" type="button" data-acao="recarregarCardapio">Tentar de novo</button>';
    return;
  }
  carregando=false;
  produtos=lista;
  try{
    cats=[...new Set(produtos.map(p=>p.categoria))];
    $("chips").hidden=poucos();
    $("chips").innerHTML='<button class="chip" id="chT" type="button" aria-pressed="false" data-sel="-1">Todos</button>'+cats.map((c,i)=>{
      const e=produtos.find(p=>p.categoria==c).emoji;
      return `<button class="chip" id="ch${i}" type="button" aria-pressed="false" data-sel="${i}">${esc(c)}</button>`}).join("");
    if(!$("categoriaStatus")) $("chips").insertAdjacentHTML("afterend",'<div id="categoriaStatus" role="status" aria-live="polite"></div>');
    selecionar(-1);
    montarVitrine();
    montarCarrossel(produtos.filter(p=>p.imagem&&p.imagem.startsWith("https://")).slice(0,8));
  }catch(e){console.error(e);grade.innerHTML='<p class="aviso">Erro ao exibir o cardápio. Recarregue a página.</p>';}
}
/* ---------- Favoritos: carrossel em profundidade ---------- */
const prof={itens:[],foco:0,timer:null,ocupado:false};
const semMov=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function montarCarrossel(itens){
  const palco=$("profPalco");if(!palco||!itens.length)return;
  prof.itens=itens;prof.foco=0;
  palco.innerHTML=itens.map((p,i)=>`<article class="prof-cartao" data-i="${i}" aria-hidden="${i?"true":"false"}">
    <img src="${esc(p.imagem)}" alt="${esc(p.nome)}" loading="lazy" draggable="false">
    <div class="prof-info"><b>${esc(p.nome)}</b><small>${R(p.preco)}</small>
    <button class="btn prof-add" type="button" data-mudar="${p.id}" data-delta="1" tabindex="${i?-1:0}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Adicionar</button></div>
  </article>`).join("");
  $("profPontos").innerHTML=itens.length>1?itens.map((p,i)=>`<button type="button" data-acao="profIr" data-i="${i}" aria-label="Ver ${esc(p.nome)}"></button>`).join(""):"";
  $("destaques").classList.toggle("so-um",itens.length<2);
  posicionar();
  autoCarrossel();
}
/* k = distância do cartão até o da frente (0 = frente, 1, 2… = atrás, à direita). */
function pose(k){
  if(k===0)return {t:"translate3d(0,0,0) rotateY(0deg) scale(1)",o:1,f:"none",z:30};
  const v=Math.min(k,3);
  return {t:`translate3d(${v*20}%,${-v*3}%,${-v*110}px) rotateY(${-v*8}deg) scale(${1-v*.07})`,o:k>3?0:1-v*.22,f:"none",z:30-k};
}
function posicionar(){
  const n=prof.itens.length;
  document.querySelectorAll(".prof-cartao").forEach(c=>{
    const k=((Number(c.dataset.i)-prof.foco)%n+n)%n,p=pose(k);
    c.style.transform=p.t;c.style.opacity=p.o;c.style.filter=p.f;c.style.zIndex=p.z;
    c.classList.toggle("frente",k===0);c.setAttribute("aria-hidden",String(k!==0));
    const b=c.querySelector(".prof-add");if(b)b.tabIndex=k===0?0:-1;
  });
  document.querySelectorAll("#profPontos button").forEach((b,i)=>{b.classList.toggle("on",i===prof.foco);b.setAttribute("aria-current",i===prof.foco?"true":"false")});
}
function profIr(alvo,dir){
  const n=prof.itens.length;if(n<2||prof.ocupado)return;
  alvo=((alvo%n)+n)%n;if(alvo===prof.foco)return;
  if(!dir)dir=((alvo-prof.foco+n)%n)<=n/2?1:-1;
  const cards=[...document.querySelectorAll(".prof-cartao")],saiu=cards[prof.foco],entra=cards[alvo];
  const fora="translate3d(-115%,4%,0) rotateY(18deg) scale(.92)";
  if(semMov()){prof.foco=alvo;posicionar();return}
  prof.ocupado=true;
  if(dir>0){
    /* o da frente sai pela esquerda e volta para o fim da pilha */
    saiu.style.zIndex=40;saiu.style.transform=fora;saiu.style.opacity=0;
    const resto=cards.filter(c=>c!==saiu);prof.foco=alvo;
    const n2=n;resto.forEach(c=>{const k=((Number(c.dataset.i)-prof.foco)%n2+n2)%n2,p=pose(k);c.style.transform=p.t;c.style.opacity=p.o;c.style.filter=p.f;c.style.zIndex=p.z;c.classList.toggle("frente",k===0)});
    setTimeout(()=>{saiu.style.transition="none";posicionar();saiu.style.opacity=0;void saiu.offsetWidth;saiu.style.transition="";posicionar();prof.ocupado=false},420);
  }else{
    /* o anterior entra pela esquerda */
    entra.style.transition="none";entra.style.transform=fora;entra.style.opacity=0;entra.style.zIndex=40;entra.style.filter="none";void entra.offsetWidth;entra.style.transition="";
    prof.foco=alvo;posicionar();entra.style.zIndex=40;
    setTimeout(()=>{posicionar();prof.ocupado=false},420);
  }
}
function autoCarrossel(){
  clearInterval(prof.timer);
  if(semMov()||prof.itens.length<2)return;
  prof.timer=setInterval(()=>{if(document.visibilityState==="visible"&&!prof.pausa&&!prof.fora)profIr(prof.foco+1,1)},4200);
}
(()=>{
  const palco=$("profPalco");if(!palco)return;
  // Carrossel só gira sozinho quando está na tela
  if("IntersectionObserver" in window)new IntersectionObserver(es=>{prof.fora=!es[0].isIntersecting}).observe(palco);
  let x0=null,y0=0,t0=0;
  palco.addEventListener("pointerdown",e=>{x0=e.clientX;y0=e.clientY;t0=Date.now();prof.pausa=true});
  addEventListener("pointerup",e=>{
    if(x0===null)return;const dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    setTimeout(()=>{prof.pausa=false},3000);
    if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){prof.arrastou=Date.now();profIr(prof.foco+(dx<0?1:-1),dx<0?1:-1);autoCarrossel()}
  });
  addEventListener("pointercancel",()=>{x0=null;prof.pausa=false});
  /* tocar num cartão de trás traz ele para a frente */
  palco.addEventListener("click",e=>{
    if(prof.arrastou&&Date.now()-prof.arrastou<400){e.stopPropagation();e.preventDefault();return}
    const c=e.target.closest(".prof-cartao");if(c&&!c.classList.contains("frente")){profIr(Number(c.dataset.i),1);autoCarrossel()}
  },true);
  $("destaques").addEventListener("keydown",e=>{if(e.key==="ArrowRight"){profIr(prof.foco+1,1);autoCarrossel()}if(e.key==="ArrowLeft"){profIr(prof.foco-1,-1);autoCarrossel()}});
})();

const tentarCardapio=()=>{if(!produtos.length&&!carregando&&document.visibilityState!=="hidden")carregar();};
addEventListener("pageshow",tentarCardapio);
addEventListener("online",tentarCardapio);
document.addEventListener("visibilitychange",tentarCardapio);
/* Os doces ficam sempre à mostra. Até 6 produtos, aparecem todos juntos e os filtros
   somem; passando disso, os filtros por categoria voltam sozinhos. */
const poucos=()=>produtos.length<=6;
function abrirCardapio(buscar){if(buscar)setTimeout(()=>$("q").focus(),500)}
/* Leva até o doce escolhido e dá um brilho rápido nele. */
function mostrarDoce(p){
  if(catAtual!==-1||$("q").value)selecionar(-1);
  const c=()=>p&&$("a"+p.id)?.closest(".card"),card=c(),sec=$("cardapio");
  const longe=card&&card.getBoundingClientRect().bottom-sec.getBoundingClientRect().top>innerHeight-200;
  rolarAte(longe?card:sec);
  setTimeout(()=>{const k=c();if(!k)return;document.querySelectorAll(".card.achado").forEach(x=>x.classList.remove("achado"));void k.offsetWidth;k.classList.add("achado")},550);
}
/* Produto 3D do topo: alterna as peças (.peca) flutuando no arco rosa. */
let tVitrine;
function montarVitrine(){
  const pecas=[...document.querySelectorAll(".palco3d .peca")];
  if(pecas.length<2)return;
  clearInterval(tVitrine);
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  let at=0;
  tVitrine=setInterval(()=>{
    const atual=pecas[at];atual.classList.remove("ativa");atual.classList.add("saindo");
    at=(at+1)%pecas.length;
    pecas[at].classList.remove("saindo");pecas[at].classList.add("ativa");
    setTimeout(()=>atual.classList.remove("saindo"),1050);
  },4200);
}
function foto(p){
  return p.imagem&&p.imagem.startsWith("https://")?`<img src="${esc(p.imagem)}" alt="${esc(p.nome)}" loading="lazy" decoding="async">`:`<span class="foto-sem-imagem" role="img" aria-label="${esc(p.nome)}"></span>`;
}
function promo(p){
  const min=Number(p.desconto_qtd_min),pct=Number(p.desconto_qtd_percentual);
  return min>0&&pct>0?`<span class="promo">${min}+ un. · −${pct}%</span>`:"";
}
function mostrar(lista){
  $("grade").dataset.n=lista.length;$("grade").removeAttribute("aria-busy");
  $("grade").innerHTML=lista.length?lista.map(p=>
    `<div class="card"><div class="foto">${promo(p)}${foto(p)}</div>
      <h4>${esc(p.nome)}</h4><div class="desc">${esc(p.descricao)}</div><div class="preco">${R(p.preco)}</div>
      <div class="acao" id="a${p.id}"></div></div>`).join(""):'<p class="aviso">Nenhum doce encontrado.</p>';
  lista.forEach(p=>acao(p.id));
}
function selecionarPorNome(termo){
  const aliases={brigadeiro:["brigadeiro","brig"],cupcake:["cupcake","cup cake"],bolo:["bolo","torta"],kit:["kit","presente"]};
  const termos=aliases[termo]||[termo];
  if(poucos())return mostrarDoce(produtos.find(p=>termos.some(t=>(p.nome+" "+p.categoria).toLowerCase().includes(t))));
  let i=cats.findIndex(c=>termos.some(t=>String(c).toLowerCase().includes(t)));
  if(i<0)i=cats.findIndex(c=>produtos.some(p=>p.categoria===c&&termos.some(t=>(p.nome+" "+p.categoria).toLowerCase().includes(t))));
  if(i>=0){selecionar(i);rolarAte($("cardapio"));}
  else mostrar(produtos.filter(p=>termos.some(t=>(p.nome+" "+p.categoria).toLowerCase().includes(t))));
}
function selecionar(i){
  const todos=i===-1;
  if(!todos&&!cats[i])return;
  catAtual=i;$("q").value="";
  [-1,...cats.keys()].forEach(k=>{const b=$(k<0?"chT":"ch"+k);if(!b)return;const ativo=k===i;b.classList.toggle("on",ativo);b.setAttribute("aria-pressed",String(ativo));});
  document.querySelectorAll(".categorias .categoria").forEach(b=>{
    const termos={brownie:["brownie"],pudim:["sobremesa"],gelinho:["sobremesa"]}[b.dataset.cat]||[b.dataset.cat];
    const ativo=!todos&&termos.some(t=>String(cats[i]).toLowerCase().includes(t));
    b.classList.toggle("ativa",ativo);b.setAttribute("aria-pressed",String(ativo));
  });
  const ch=$(todos?"chT":"ch"+i);if(ch)$("chips").scrollTo({left:ch.offsetLeft-60,behavior:"smooth"});
  const lista=todos?produtos:produtos.filter(p=>p.categoria===cats[i]);
  const status=$("categoriaStatus");if(status)status.innerHTML=todos?"":`Exibindo <strong>${esc(cats[i])}</strong> · ${lista.length} ${lista.length===1?"produto disponível":"produtos disponíveis"}`;
  const h=document.querySelector("#cardapio .titulo h3");if(h)h.textContent=todos?"Nossos doces":"Nossos doces · "+cats[i];
  const grade=$("grade");grade.classList.add("trocando");
  setTimeout(()=>{mostrar(lista);grade.classList.remove("trocando");},130);
}
$("q").addEventListener("input",e=>{
  const t=e.target.value.trim().toLowerCase();
  if(!t)return selecionar(catAtual);
  document.querySelectorAll("#chips .chip").forEach(b=>{b.classList.remove("on");b.setAttribute("aria-pressed","false");});
  document.querySelectorAll(".categorias .categoria").forEach(b=>{b.classList.remove("ativa");b.setAttribute("aria-pressed","false");});
  const lista=produtos.filter(p=>(p.nome+" "+p.descricao).toLowerCase().includes(t));
  const status=$("categoriaStatus");if(status)status.textContent="Busca: "+t+" · "+lista.length+(lista.length===1?" resultado":" resultados");
  const h=document.querySelector("#cardapio .titulo h3");if(h)h.textContent="Resultados da busca";
  const grade=$("grade");grade.classList.add("trocando");setTimeout(()=>{mostrar(lista);grade.classList.remove("trocando");},130);
});
function acao(id){
  const el=$("a"+id);if(!el)return;
  const q=carrinho[id]||0;
  el.innerHTML=q?`<div class="step"><button type="button" data-mudar="${id}" data-delta="-1" aria-label="Diminuir quantidade">−</button><b>${q}</b><button type="button" data-mudar="${id}" data-delta="1" aria-label="Aumentar quantidade">+</button></div>`
    :`<button class="btn btn-add" type="button" data-mudar="${id}" data-delta="1"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Adicionar</button>`;
}
function mudar(id,d){
  carrinho[id]=Math.max(0,Math.min(99,(carrinho[id]||0)+d));
  acao(id);resumir();
  pedidoFeito=false;
  const b=$("badge");b.classList.remove("pulo");void b.offsetWidth;b.classList.add("pulo");
  clearTimeout(tReval);tReval=setTimeout(revalidar,400);
}
function itensCarrinho(){
  return produtos.filter(p=>Number(carrinho[p.id])>0)
    .map(p=>({id:String(p.id),quantidade:Number(carrinho[p.id])}));
}
function calc(){
  let t=0;
  const linhas=produtos.filter(p=>Number(carrinho[p.id])>0).map(p=>{
    const q=Number(carrinho[p.id]);
    let sub=Number(p.preco)*q;
    const minimo=Number(p.desconto_qtd_min||0);
    const percentual=Number(p.desconto_qtd_percentual||0);
    if(minimo>0&&q>=minimo&&percentual>0)sub*=1-percentual/100;
    sub=Math.round(sub*100)/100;
    t+=sub;return `${q}x ${p.nome} — ${R(sub)}`});
  return{linhas,t:Math.round(t*100)/100};
}
function resumir(){
  const {linhas,t}=calc();
  const d=cupomAt?Math.min(cupomAt.desconto,t):0,liquido=Math.max(t-d,0);
  const fr=calcFrete(liquido),total=liquido+(fr.valor||0);
  mostrarFrete(fr,liquido,linhas.length>0);
  $("notinha").classList.toggle("vazia",!linhas.length);
  $("resumo").innerHTML=linhas.map(linhaRecibo).join("");
  $("notaTotais").innerHTML=
    `<div class="rc-lin"><span>Subtotal</span><span class="v">${R(t)}</span></div>`
    +(cupomAt?`<div class="rc-lin rc-cupom"><span>Cupom ${esc(cupomAt.codigo)}</span><span class="v">− ${R(d)}</span></div>`:"")
    +(freteCfg.ativo?'<div class="rc-lin"><span>Entrega</span><span class="v">calculada na próxima etapa</span></div>':"")
    +`<div class="rc-lin grande"><span>TOTAL</span><span class="v">${R(liquido)}</span></div>`;
  $("tSub").textContent=R(t);
  $("linDesc").style.display=cupomAt?"flex":"none";
  if(cupomAt){$("tCupomNome").textContent="Cupom "+cupomAt.codigo;$("tDesc").textContent="− "+R(d)}
  const T=$("tTotal");
  if(T.textContent!=R(total)){T.textContent=R(total);T.classList.remove("pop");void T.offsetWidth;T.classList.add("pop")}
  const n=Object.values(carrinho).reduce((a,b)=>a+b,0);
  $("badge").textContent=n;$("badge").dataset.vazio=String(n===0);$("badge").closest("button").setAttribute("aria-label","Ver meu pedido, "+n+(n===1?" item":" itens"));
  $("miniQtd").textContent=n+(n===1?" item":" itens");$("miniTotal").textContent=R(total);
  const barra=$("barraCarrinho");
  if(barra){$("barraQtd").textContent=n+(n===1?" item":" itens");$("barraTotal").textContent=R(total);barra.classList.toggle("tem",n>0)}
}

/* ---------- Rolagem ---------- */
/* Leva até uma parte da página deixando o título abaixo da barra de cima. Confere no fim, porque a
   página pode mudar de altura no caminho (fotos carregando) e esconder o título atrás da barra. */
function rolarAte(el,naHora=false){
  if(!el)return;
  const folga=parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||96;
  const ir=modo=>scrollTo({top:Math.max(0,el.getBoundingClientRect().top+scrollY-folga),behavior:modo});
  ir(naHora||semMov()?"instant":"smooth");
  let mexeu=false;const parar=()=>{mexeu=true};
  ["touchstart","wheel","keydown"].forEach(t=>addEventListener(t,parar,{once:true,passive:true}));
  [900,1700].forEach(ms=>setTimeout(()=>{
    const falta=el.getBoundingClientRect().top-folga,fim=scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    if(!mexeu&&!telaN&&Math.abs(falta)>6&&!(fim&&falta>0))ir("instant");
  },ms));
}

/* ---------- Tela do pedido: 1 confere a notinha, 2 informa os dados ---------- */
/* Abre por cima do site, como uma página própria. O endereço (#pedido) muda junto, então o "voltar"
   do celular fecha a tela e o cliente continua de onde estava no cardápio. */
const NUM_PEDIDO=/^P[A-HJ-NP-Z2-9]{10}$/;
let telaN=0,pedidoFeito=false,tTela;
const TELAS={"#pedido":1,"#pedido-dados":2,"#acompanhando":3};
const urlBase=()=>location.pathname+location.search;
const foraDaTela=()=>document.querySelectorAll("body>header,body>main,body>footer,body>.barra-carrinho,body>nav");
function irTela(n){
  if(n===2&&!itensCarrinho().length)n=1;
  const h=n===2?"#pedido-dados":"#pedido";
  if(location.hash!==h)history.pushState({tela:n},"",h);
  desenharTela(n);
}
function voltarTela(){
  if(history.state&&history.state.tela)return history.back();
  /* Entrou direto pelo endereço: não há página anterior do site para voltar. */
  const n=telaN===2?1:0;
  history.replaceState(null,"",n?"#pedido":urlBase());desenharTela(n);
}
/* Acompanhar um pedido só: abre na mesma tela, sem misturar com os outros pedidos do aparelho. */
let acompNum=null;
function verPedido(numero,semAnimar){
  acompNum=numero;
  const estado={tela:3,numero};
  if(location.hash==="#acompanhando")history.replaceState(estado,"","#acompanhando");
  else history.pushState(estado,"","#acompanhando");
  desenharTela(3,semAnimar);desenharAcomp();
}
function seguirEndereco(){
  let n=TELAS[location.hash]||0;
  if(n===3){
    const salvo=history.state&&history.state.numero;
    if(NUM_PEDIDO.test(salvo||"")){acompNum=salvo;desenharTela(3);desenharAcomp();return}
    n=0;history.replaceState(null,"",urlBase()+"#meus");
  }
  if(n&&!itensCarrinho().length){
    if(pedidoFeito){n=0;history.replaceState(null,"",urlBase())}
    else if(n===2){n=1;history.replaceState(history.state,"","#pedido")}
  }
  desenharTela(n);
}
addEventListener("popstate",seguirEndereco);
/* Fecha sem animação, deixando o site pronto por baixo. */
function sairDaTela(){
  if(!telaN)return;
  history.replaceState(null,"",urlBase());desenharTela(0,true);
}
function desenharTela(n,semAnimar=false){
  const t=$("telaPedido"),raiz=document.documentElement,era=telaN;
  if(!n&&!era)return;
  telaN=n;clearTimeout(tTela);
  if(!n){
    raiz.classList.remove("tela-aberta","tela-pronta");foraDaTela().forEach(e=>{e.inert=false});
    if(semAnimar||semMov()){t.hidden=true;return}
    t.classList.add("saindo");tTela=setTimeout(()=>{t.hidden=true;t.classList.remove("saindo")},260);
    return;
  }
  if(!era){
    t.classList.remove("saindo");t.hidden=false;
    raiz.classList.add("tela-aberta");foraDaTela().forEach(e=>{e.inert=true});
    t.classList.toggle("direto",!!semAnimar);
    if(semAnimar)raiz.classList.add("tela-pronta");
    else tTela=setTimeout(()=>raiz.classList.add("tela-pronta"),semMov()?0:420);
  }else raiz.classList.add("tela-pronta");
  $("etapaConferir").hidden=n!==1;$("etapaDados").hidden=n!==2;$("etapaAcomp").hidden=n!==3;
  $("pedPassos").dataset.etapa=n;$("pedPassos").hidden=n===3;
  $("tPedido").textContent=n===3?"Acompanhar pedido":"Meu pedido";
  $("etapaTxt").innerHTML=n===3?"<b>"+esc(acompNum)+"</b>":n===1?"<b>Etapa 1 de 2</b> · Confira seu pedido":"<b>Etapa 2 de 2</b> · Seus dados e pagamento";
  /* O anti-robô só começa com a etapa 2 na tela: escondido, ele pode não conseguir se desenhar. */
  if(n===2)prepararCaptcha();
  t.scrollTop=0;$("tPedido").focus({preventScroll:true});
}

/* ---------- Taxa de entrega ---------- */
const retirada=()=>document.querySelector('input[name="tipoEntrega"]:checked')?.value==="retirada";
function calcFrete(liquido){
  if(!freteCfg.ativo||retirada())return {ativo:false};
  if(frete.estado!=="ok")return {ativo:true,estado:frete.estado,msg:frete.msg};
  if(frete.fora)return {ativo:true,estado:"fora",km:frete.km};
  const base=Math.max(1,Math.ceil(Math.round(frete.km*10)/10/freteCfg.kmFaixa))*freteCfg.valorFaixa;
  const gratis=freteCfg.gratis!==null&&liquido>=freteCfg.gratis;
  return {ativo:true,estado:"ok",km:frete.km,base,gratis,valor:gratis?0:base};
}
const kmTxt=k=>(Math.round(k*10)/10).toLocaleString("pt-BR",{maximumFractionDigits:1})+" km";
function mostrarFrete(fr,liquido,temItens){
  const lin=$("linFrete"),dica=$("freteDica");
  lin.hidden=!fr.ativo;
  if(!fr.ativo){dica.hidden=true;return}
  const txt={vazio:"informe CEP e nº",calculando:"calculando…",erro:"—",fora:"fora da área"}[fr.estado];
  $("tFreteRot").textContent=fr.estado==="ok"?"Entrega ("+kmTxt(fr.km)+")":"Entrega";
  $("tFrete").textContent=fr.estado==="ok"?(fr.gratis?"Grátis":R(fr.valor)):txt;
  $("tFrete").classList.toggle("gratis",fr.estado==="ok"&&fr.gratis);
  let msg="";
  if(fr.estado==="erro")msg=fr.msg||"Não consegui calcular a entrega. Confira o CEP e o número.";
  else if(fr.estado==="fora")msg=`Esse endereço fica a ${kmTxt(fr.km)}. Entregamos até ${kmTxt(freteCfg.raio)}.`;
  else if(fr.estado==="ok"&&freteCfg.gratis!==null&&temItens){
    msg=fr.gratis?"🎉 Você ganhou frete grátis!":`Faltam ${R(freteCfg.gratis-liquido)} para o frete grátis.`;
  }else if(freteCfg.gratis!==null&&temItens&&fr.estado==="vazio")msg=`Frete grátis em pedidos a partir de ${R(freteCfg.gratis)}.`;
  dica.textContent=msg;dica.hidden=!msg;
  dica.classList.toggle("ruim",fr.estado==="erro"||fr.estado==="fora");
  dica.classList.toggle("bom",fr.estado==="ok"&&!!fr.gratis);
}
function agendarFrete(ms=700){
  if(!freteCfg.ativo||retirada())return;
  clearTimeout(tFrete);
  const cep=$("cep").value.replace(/\D/g,""),num=$("num").value.trim();
  if(cep.length!==8||!num){frete={estado:"vazio"};resumir();return}
  tFrete=setTimeout(calcularFrete,ms);
}
async function calcularFrete(){
  const cep=$("cep").value.replace(/\D/g,""),num=$("num").value.trim(),rua=$("rua").value.trim(),bairro=$("bairro").value.trim();
  if(cep.length!==8||!num)return;
  const chave=cep+"|"+num.toLowerCase()+"|"+rua.toLowerCase();
  if(frete.chave===chave&&(frete.estado==="ok"||frete.estado==="calculando"))return;
  const seq=++freteSeq;
  frete={estado:"calculando",chave};resumir();
  try{
    const r=await rpc("calcular_frete",{p_cep:cep,p_numero:num.slice(0,8),...(rua?{p_rua:rua.slice(0,60)}:{}),...(bairro?{p_bairro:bairro.slice(0,80)}:{})});
    const j=await r.json().catch(()=>({}));
    if(seq!==freteSeq)return;
    if(r.status===429)frete={estado:"erro",chave:"",msg:"Muitas consultas de frete. Aguarde alguns minutos."};
    else if(!r.ok)frete={estado:"erro",chave:"",msg:j.error};
    else if(!j.ativo){freteCfg.ativo=false;frete={estado:"vazio"}}
    else frete={estado:"ok",chave,km:Number(j.km),fora:!!j.fora};
  }catch(_){if(seq===freteSeq)frete={estado:"erro",chave:"",msg:"Sem conexão para calcular a entrega. Tente de novo."}}
  resumir();
}
["cep","num","rua"].forEach(id=>$(id).addEventListener("input",()=>agendarFrete()));
/* Entrega ou retirada: na retirada some o endereço e o frete. */
function trocarTipo(){
  const ret=retirada();
  $("blocoEndereco").hidden=ret;$("avisoRetirada").hidden=!ret;
  $("tituloPrazo").textContent=ret?"Quando fica pronto":"Entrega";
  $("prazoTexto").textContent=ret?"Pedidos pagos até 12h ficam prontos no mesmo dia. Depois disso, em até 3 dias úteis.":"Pedidos pagos até 12h são entregues no mesmo dia. Depois disso, em até 3 dias úteis.";
  if(!ret)agendarFrete(0);
  resumir();
}
document.querySelectorAll('input[name="tipoEntrega"]').forEach(r=>r.addEventListener("change",trocarTipo));
if(retirada())trocarTipo();
$("num").addEventListener("blur",()=>agendarFrete(0));

function msgCupom(txt,ok){const m=$("msgCupom");m.textContent=txt;m.style.color=ok?"#2e7d32":"#b3261e"}
async function aplicarCupom(){
  if(cupomAt){cupomAt=null;$("cupom").value="";$("cupom").disabled=false;$("bCupom").textContent="Aplicar";msgCupom("");resumir();return}
  const codigo=$("cupom").value.trim().toUpperCase(),t=calc().t;
  if(!codigo)return;
  if(!t)return msgCupom("Escolha um doce antes de usar o cupom.");
  try{
    const resposta=await rpc("validar_cupom_seguro",{p_itens:itensCarrinho(),p_codigo:codigo});
    if(!resposta.ok)throw 0;
    const r=(await resposta.json())[0];
    if(r&&r.r_ok){cupomAt={codigo,desconto:Number(r.r_desconto)};$("cupom").disabled=true;$("bCupom").textContent="Remover";msgCupom("🎉 "+r.r_mensagem+" Você economizou "+R(r.r_desconto),true)}
    else msgCupom(r?r.r_mensagem:"Cupom inválido.");
  }catch(_){msgCupom("Não foi possível validar o cupom agora.")}
  resumir();
}
async function revalidar(){
  if(!cupomAt)return;
  const t=calc().t,codigo=cupomAt.codigo;
  try{
    const resposta=t?await rpc("validar_cupom_seguro",{p_itens:itensCarrinho(),p_codigo:codigo}):null;
    if(resposta&&!resposta.ok)throw 0;
    const r=resposta?(await resposta.json())[0]:null;
    if(r&&r.r_ok)cupomAt.desconto=Number(r.r_desconto);
    else{cupomAt=null;$("cupom").disabled=false;$("bCupom").textContent="Aplicar";msgCupom(r?r.r_mensagem:"")}
  }catch(_){}
  resumir();
}

const secs=["topo","cardapio","meus"];
// Marca a aba do menu de baixo: no máximo 1 cálculo por quadro e só mexe na tela se a aba mudou
let abaAtual="",abaPendente=false;
addEventListener("scroll",()=>{
  if(abaPendente)return;abaPendente=true;
  requestAnimationFrame(()=>{
    abaPendente=false;
    let at="topo";secs.forEach(s=>{if($(s).getBoundingClientRect().top<=140)at=s});
    if(at===abaAtual)return;abaAtual=at;
    document.querySelectorAll("nav.abas a").forEach(a=>a.classList.toggle("on",a.dataset.s==at));
  });
},{passive:true});

$("tel").addEventListener("input",e=>{
  let v=e.target.value.replace(/\D/g,"").slice(0,11);
  e.target.value=v.length>6?`(${v.slice(0,2)}) ${v.slice(2,7)}-${v.slice(7)}`:v.length>2?`(${v.slice(0,2)}) ${v.slice(2)}`:v;
});
$("cep").addEventListener("input",async e=>{
  let v=e.target.value.replace(/\D/g,"").slice(0,8);
  e.target.value=v.length>5?v.slice(0,5)+"-"+v.slice(5):v;
  /* Busca o endereço pelo CEP; se não achar ou o serviço falhar, avisa e o cliente digita. */
  const aviso=$("cepMsg");
  if(v.length<8){aviso.textContent="";return}
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),6000);
  try{
    const d=await (await fetch("https://viacep.com.br/ws/"+v+"/json/",{signal:ctrl.signal})).json();
    if($("cep").value.replace(/\D/g,"")!==v)return;
    if(d.erro){aviso.textContent="Não achei esse CEP. Confira os números ou preencha a rua e o bairro.";return}
    $("rua").value=d.logradouro||"";$("bairro").value=((d.bairro||"")+" - "+(d.localidade||"")).slice(0,80);
    aviso.textContent=d.logradouro?"":"Esse CEP vale para a cidade toda: preencha o nome da rua.";
  }catch(_){
    if($("cep").value.replace(/\D/g,"")===v)aviso.textContent="Não consegui buscar o CEP agora. Preencha a rua e o bairro.";
  }finally{clearTimeout(timer)}
});
function dataSaoPaulo(){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const v=Object.fromEntries(p.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
  return v.year+"-"+v.month+"-"+v.day;
}
function minutosSaoPaulo(){
  const p=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const v=Object.fromEntries(p.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
  return Number(v.hour)*60+Number(v.minute);
}
function somarDia(data){
  const d=new Date(data+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
}
function atualizarAgenda(){
  const hoje=dataSaoPaulo(),agora=minutosSaoPaulo();
  const primeiroDia=(agora<12*60)?hoje:somarDia(hoje);
  $("data").min=primeiroDia;
  if(!$("data").value||$("data").value<primeiroDia)$("data").value=primeiroDia;
  const escolhido=$("data").value;
  const anterior=$("hora").value;
  $("hora").innerHTML="";
  for(let h=9;h<=19;h++)for(const m of ["00","30"]){
    if(h===19&&m==="30")continue;
    const valor=String(h).padStart(2,"0")+":"+m;
    const minutos=h*60+Number(m);
    if(escolhido===hoje&&minutos<=agora)continue;
    $("hora").add(new Option(valor,valor));
  }
  if([...$("hora").options].some(o=>o.value===anterior))$("hora").value=anterior;
}
$("data").addEventListener("change",atualizarAgenda);
atualizarAgenda();

function novoNumero(){
  const a="ABCDEFGHJKLMNPQRSTUVWXYZ23456789",b=crypto.getRandomValues(new Uint8Array(10));
  return "P"+[...b].map(x=>a[x%a.length]).join("");
}
function guardados(){
  try{
    const dados=JSON.parse(localStorage.getItem("pedidosDoces")||"[]");
    return Array.isArray(dados)?dados.map(x=>typeof x==="string"?{numero:x,token:null}:x).filter(x=>x&&x.numero):[];
  }catch(_){return[]}
}
function guardar(numero,token){
  const lista=[{numero,token},...guardados().filter(x=>x.numero!==numero)].slice(0,5);
  try{localStorage.setItem("pedidosDoces",JSON.stringify(lista))}catch(_){}
}
function novoToken(){
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function enviar(){
  const erro=$("erro");erro.textContent="";
  if(enviando)return;
  const {linhas}=calc();
  if(!linhas.length)return erro.textContent="Escolha pelo menos um doce.";
  if(!/^55\d{10,11}$/.test(WHATS))return erro.textContent="O WhatsApp da loja ainda não foi configurado. A loja precisa informar o número com DDI 55 + DDD antes de receber pedidos.";
  if(!$("nome").value.trim()||$("tel").value.replace(/\D/g,"").length<10)return erro.textContent="Informe seu nome e um WhatsApp válido.";
  const ret=retirada();
  if(!ret&&(!$("rua").value.trim()||!$("num").value.trim()||!$("bairro").value.trim()))return erro.textContent="Informe o endereço de entrega.";
  const comData=$("querData").checked;
  if(comData){
  if(!$("data").value)return erro.textContent="Escolha a data específica da entrega.";
  atualizarAgenda();
  if(!$("data").value||!$("hora").value)return erro.textContent="Não há horário disponível para a data escolhida.";
  if($("data").value===dataSaoPaulo()&&minutosSaoPaulo()>=12*60)return erro.textContent="Pedidos para o mesmo dia só podem ser feitos até 12h. Escolha outra data.";
  }
  if(freteCfg.ativo&&!ret){
    if(frete.estado==="calculando")return erro.textContent="Aguarde o cálculo da entrega terminar.";
    if(frete.estado!=="ok"){agendarFrete(0);return erro.textContent=frete.msg||"Informe o CEP e o número para calcular a entrega.";}
    if(frete.fora)return erro.textContent=`Esse endereço fica fora da nossa área de entrega (até ${kmTxt(freteCfg.raio)}).`;
  }
  const captcha=tokenCaptcha();
  if(TURNSTILE_SITE_KEY&&!captcha)return erro.textContent="Aguarde a verificação anti-robô terminar (logo acima do botão) e tente de novo.";
  enviando=true;
  const botao=$("btnEnviar");
  botao.disabled=true;botao.textContent="Enviando...";
  const liberarEnvio=()=>{enviando=false;botao.disabled=false;botao.textContent="Pedir no WhatsApp"};
  const quando=comData?$("data").value.split("-").reverse().join("/")+" às "+$("hora").value:null;
  const cliente=ret
    ?{nome:$("nome").value.trim(),whatsapp:$("tel").value.replace(/\D/g,""),tipo:"retirada",pagamento:$("pag").value,aceita_whatsapp:$("aceitaWhats").checked}
    :{nome:$("nome").value.trim(),whatsapp:$("tel").value.replace(/\D/g,""),cep:$("cep").value.trim(),
    rua:$("rua").value.trim(),numero:$("num").value.trim(),complemento:$("comp").value.trim(),
    bairro:$("bairro").value.trim(),pagamento:$("pag").value,aceita_whatsapp:$("aceitaWhats").checked};
  const itens=itensCarrinho();
  const codigoCupom=cupomAt?cupomAt.codigo:null;
  const fingerprint=JSON.stringify({
    itens,codigoCupom,quando,nome:$("nome").value.trim(),
    telefone:$("tel").value.replace(/\\D/g,""),rua:$("rua").value.trim(),
    numeroEndereco:$("num").value.trim(),complemento:$("comp").value.trim(),
    bairro:$("bairro").value.trim(),cep:$("cep").value.trim(),pagamento:$("pag").value,
    aceitaWhats:$("aceitaWhats").checked,retirada:ret
  });
  let tentativa=null;
  try{tentativa=JSON.parse(sessionStorage.getItem("pedidoTentativaV1")||"null")}catch(_){}
  if(!tentativa||tentativa.fingerprint!==fingerprint){
    tentativa={fingerprint,numero:novoNumero(),token:novoToken()};
    try{sessionStorage.setItem("pedidoTentativaV1",JSON.stringify(tentativa))}catch(_){}
  }
  const {numero,token}=tentativa;
  const w=window.open("","_blank");
  let res;
  try{
    const r=await rpc("criar_pedido_seguro",{
      p_numero:numero,p_itens:itens,p_cupom:codigoCupom,
      p_para_quando:quando,p_token:token,p_cliente:cliente
    },{captcha});
    reiniciarCaptcha();
    if(r.status===403){
      const msg=await r.clone().json().then(j=>String(j&&j.error||"")).catch(()=>"");
      erro.textContent=/rob/i.test(msg)?"A verificação anti-robô não foi aceita. Aguarde ela terminar e tente de novo.":"Não foi possível registrar o pedido agora. Tente novamente em instantes ou fale com a loja.";
      if(w)w.close();liberarEnvio();return}
    if(!r.ok){
      /* Erros de regra (endereço, entrega, data…) vêm com uma mensagem pronta para o cliente. */
      const j=await r.json().catch(()=>null);
      const m=j&&(j.error||(j.code==="P0001"&&j.message));
      if(m&&(r.status===400||r.status===422)){
        try{sessionStorage.removeItem("pedidoTentativaV1")}catch(_){}
        erro.textContent=String(m);if(w)w.close();liberarEnvio();return;
      }
      throw new Error("HTTP "+r.status);
    }
    res=(await r.json())[0];
  }catch(_){erro.textContent="Não consegui confirmar o pedido. Sua tentativa foi preservada: tente novamente sem alterar os dados para evitar duplicidade.";if(w)w.close();liberarEnvio();return}
  if(!res||res.r_mensagem!=="ok"){
    try{sessionStorage.removeItem("pedidoTentativaV1")}catch(_){}
    erro.textContent=(res&&res.r_mensagem)||"Não consegui registrar o pedido.";
    cupomAt=null;$("cupom").disabled=false;$("bCupom").textContent="Aplicar";resumir();if(w)w.close();liberarEnvio();return;
  }
  try{sessionStorage.removeItem("pedidoTentativaV1")}catch(_){}
  guardar(numero,token);
  const desc=Number(res.r_desconto),total=Number(res.r_total),subtotal=Number(res.r_subtotal);
  const taxa=Number(res.r_frete||0),km=res.r_km===null||res.r_km===undefined?null:Number(res.r_km);
  const linhaFrete=km===null?"":`\n*Entrega (${kmTxt(km)}):* ${taxa?R(taxa):"grátis"}`;
  const itensConfirmados=String(res.r_itens||"").split("; ").filter(Boolean);
  /* Link de acompanhamento: a chave vai depois do "#", parte que o navegador nunca envia a servidor nenhum. */
  const linkAcomp=location.origin+location.pathname+"#acompanhar="+numero+"-"+token;
  const msg=`*Pedido ${numero} — Confeitaria*\n\n*Itens*\n${itensConfirmados.join("\n")}\n\n*Subtotal:* ${R(subtotal)}${desc?`\n*Cupom ${cupomAt.codigo}:* − ${R(desc)}`:""}${linhaFrete}\n*TOTAL:* ${R(total)}\n*Pagamento:* ${$("pag").value}\n*Status:* Aguardando aprovação\n\n${quando?`*Data específica:* ${quando}`:ret?"*Retirada:* no prazo padrão da loja":"*Entrega:* no prazo padrão da loja"}\n*Acompanhe seu pedido:* ${linkAcomp}\n\n${ret?"*🏠 Vou retirar no local*":`*Entrega*\n${$("rua").value}, ${$("num").value}${$("comp").value?" - "+$("comp").value:""}\n${$("bairro").value}\nCEP ${$("cep").value}`}\n\n*Cliente*\n${$("nome").value}\n${$("tel").value}`;
  const url="https://wa.me/"+WHATS+"?text="+encodeURIComponent(msg);
  /* Comprovante do pedido (só situação e itens, sem dado pessoal): mostrado na confirmação
     e guardado para reaparecer se o cliente voltar do WhatsApp. */
  const recibo={numero,data:Date.now(),itens:itensConfirmados,subtotal,desconto:desc,
    cupom:desc>0?((cupomAt&&cupomAt.codigo)||null):null,frete:km===null?null:taxa,km,total,
    pagamento:$("pag").value,tipo:ret?"retirada":"entrega",status:"Aguardando aprovação"};
  /* Se a página for trocada pelo WhatsApp, a festa aparece quando o cliente voltar. */
  try{sessionStorage.setItem("festaPendente",numero);sessionStorage.setItem("festaReciboV1",JSON.stringify(recibo))}catch(_){}
  pedidoFeito=true;sairDaTela();
  if(w)w.location.href=url;else location.href=url;
  carrinho={};cupomAt=null;$("cupom").value="";$("cupom").disabled=false;$("bCupom").textContent="Aplicar";msgCupom("");
  produtos.forEach(p=>acao(p.id));resumir();
  liberarEnvio();
  festa(recibo);
  await desenharMeus();
}

/* Fim do pedido (regra de pico e fim): confirmação animada com confete e "Copiar". */
let festaFoco=null,tFesta;
/* Uma linha do comprovante: "2x Nome — R$ 9,00" vira quantidade · nome · preço. */
function linhaRecibo(s){
  const m=String(s).match(/^(\d+)x\s+([\s\S]+?)\s+—\s+(R\$\s?[\d.,]+)$/);
  if(m)return `<div class="rc-item"><span class="q">${esc(m[1])}×</span><span class="n">${esc(m[2])}</span><span class="p">${esc(m[3])}</span></div>`;
  return `<div class="rc-item"><span class="n">${esc(s)}</span></div>`;
}
function festa(dados){
  const recibo=typeof dados==="string"?{numero:dados}:(dados||{});
  const numero=recibo.numero||"";
  /* O WhatsApp abre por cima do site: espera o cliente voltar para a animação não passar despercebida. */
  if(document.visibilityState==="hidden"){
    const volta=()=>{if(document.visibilityState!=="visible")return;document.removeEventListener("visibilitychange",volta);setTimeout(()=>festa(dados),120)};
    document.addEventListener("visibilitychange",volta);return;
  }
  try{sessionStorage.removeItem("festaPendente");sessionStorage.removeItem("festaReciboV1")}catch(_){}
  $("festaNum").textContent=numero;
  const dt=recibo.data?new Date(recibo.data):new Date();
  $("reciboData").textContent=dt.toLocaleDateString("pt-BR")+" · "+dt.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
  const itens=Array.isArray(recibo.itens)?recibo.itens:[];
  $("reciboItens").innerHTML=itens.length?itens.map(linhaRecibo).join(""):'<div class="rc-item"><span class="n">Pedido registrado</span></div>';
  let tot="";
  if(recibo.total!==undefined&&recibo.total!==null){
    const temDesc=Number(recibo.desconto)>0,temFrete=recibo.frete!==null&&recibo.frete!==undefined;
    if(recibo.subtotal!==undefined&&(temDesc||temFrete))
      tot+=`<div class="rc-lin"><span>Subtotal</span><span class="v">${R(recibo.subtotal)}</span></div>`;
    if(temDesc)
      tot+=`<div class="rc-lin rc-cupom"><span>Cupom ${esc(recibo.cupom||"")}</span><span class="v">− ${R(recibo.desconto)}</span></div>`;
    if(temFrete)
      tot+=`<div class="rc-lin"><span>Entrega${recibo.km!==null&&recibo.km!==undefined?" ("+kmTxt(recibo.km)+")":""}</span><span class="v">${Number(recibo.frete)?R(recibo.frete):"grátis"}</span></div>`;
    tot+=`<div class="rc-lin grande"><span>TOTAL</span><span class="v">${R(recibo.total)}</span></div>`;
  }
  $("reciboTotais").innerHTML=tot;
  let meta="";
  if(recibo.pagamento)meta+=`<div><span class="r">Pagamento</span><span class="d">${esc(recibo.pagamento)}</span></div>`;
  if(recibo.tipo)meta+=`<div><span class="r">${recibo.tipo==="retirada"?"Retirada":"Entrega"}</span><span class="d">${recibo.tipo==="retirada"?"No local da loja":"No endereço informado"}</span></div>`;
  meta+=`<div><span class="r">Situação</span><span class="d">${esc(situacao(recibo.status||"Aguardando aprovação"))}</span></div>`;
  $("reciboMeta").innerHTML=meta;
  const cf=$("festaConfete");cf.textContent="";
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
    const cores=["#e2ac57","#c4375f","#d9952f","#a22a4c","#f0c27a","#f6e3c2"];
    for(let i=0;i<42;i++){
      const b=document.createElement("b"),pc=document.createElement("i");
      const larg=6+Math.random()*5,alt=9+Math.random()*8,redondo=Math.random()<.25;
      b.style.setProperty("--x",(Math.random()*2-1)*180+"px");
      b.style.setProperty("--peak",-(24+Math.random()*60)+"px");
      b.style.setProperty("--y",(300+Math.random()*170)+"px");
      b.style.setProperty("--d",(Math.random()*.28)+"s");
      pc.style.setProperty("--w",larg+"px");
      pc.style.setProperty("--h",(redondo?larg:alt)+"px");
      pc.style.setProperty("--c",cores[i%cores.length]);
      pc.style.setProperty("--br",redondo?"50%":"2px");
      pc.style.setProperty("--rx",Math.random()<.5?1:0);
      pc.style.setProperty("--ry",Math.random()<.5?1:0);
      pc.style.setProperty("--spin",((360+Math.random()*540)*(Math.random()<.5?1:-1))+"deg");
      pc.style.setProperty("--fd",(.35+Math.random()*.5)+"s");
      b.appendChild(pc);cf.appendChild(b);
    }
  }
  festaFoco=document.activeElement;
  $("festa").hidden=false;document.body.classList.add("sem-rolar");
  requestAnimationFrame(()=>$("festa").classList.add("on"));
  /* Com o comprovante já na tela, o site por baixo some (o Safari do iPhone mostra o que sobra nas bordas). */
  clearTimeout(tFesta);tFesta=setTimeout(()=>document.documentElement.classList.add("recibo-pronto"),semMov()?0:400);
  $("festa").querySelector(".festa-btn").focus({preventScroll:true});
}
function fecharFesta(){
  const f=$("festa");if(f.hidden)return;
  /* "Acompanhar meu pedido" abre só o pedido que acabou de ser feito; ao voltar, a página está em "Meus pedidos". */
  const n=$("festaNum").textContent;
  clearTimeout(tFesta);document.documentElement.classList.remove("recibo-pronto");
  document.body.classList.remove("sem-rolar");rolarAte($("meus"),true);
  if(NUM_PEDIDO.test(n)){history.replaceState(null,"",urlBase()+"#meus");verPedido(n,true)}
  f.classList.remove("on");setTimeout(()=>{f.hidden=true},250);
}
document.addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(!$("festa").hidden)fecharFesta();else if(telaN)voltarTela()});
/* Volta do WhatsApp quando a página tinha sido trocada (pop-up bloqueado). */
addEventListener("pageshow",()=>{
  if(!$("festa").hidden)return;
  let rec=null,n=null;
  try{rec=JSON.parse(sessionStorage.getItem("festaReciboV1")||"null")}catch(_){}
  try{n=sessionStorage.getItem("festaPendente")}catch(_){}
  if(rec&&rec.numero&&/^P[A-HJ-NP-Z2-9]{10}$/.test(rec.numero))setTimeout(()=>festa(rec),400);
  else if(n&&/^P[A-Z0-9]{6,12}$/.test(n))setTimeout(()=>festa(n),400);
});
async function copiar(b){
  const t=$(b.dataset.alvo).textContent;
  try{await navigator.clipboard.writeText(t)}catch(_){
    const r=document.createRange();r.selectNodeContents($(b.dataset.alvo));const s=getSelection();s.removeAllRanges();s.addRange(r);try{document.execCommand("copy")}catch(__){}s.removeAllRanges()}
  if(!b.dataset.rotulo)b.dataset.rotulo=b.textContent;
  b.classList.add("feito");b.textContent="✓ Copiado";
  clearTimeout(b._t);b._t=setTimeout(()=>{b.classList.remove("feito");b.textContent=b.dataset.rotulo},1800);
}
function imprimirRecibo(){try{window.print()}catch(_){}}

async function consultar(numero,token){
  if(!/^P[A-HJ-NP-Z2-9]{10}$/.test(numero||""))return null;
  const comChave=/^[0-9a-f]{64}$/.test(token||"");
  try{
    /* Com a chave: consulta completa (permite cancelar). Sem a chave: só a situação do pedido
       (número, itens, total, status) — nunca nome, WhatsApp ou endereço. */
    const r=comChave
      ? await rpc("consultar_pedido_seguro",{p_numero:numero,p_token:token})
      : await rpc("consultar_status_seguro",{p_numero:numero});
    if(!r.ok)return null;
    const d=await r.json();return (Array.isArray(d)?d[0]:d)||null;
  }catch(_){return cache[numero]||null}
}
/* Como a situação aparece para o cliente: só o texto. */
const situacao=s=>s==="Aguardando aprovação"||s==="Recebido"?"Pendente":s;
async function desenharMeus(){
  const pedidos=guardados();
  if(!pedidos.length)return;
  const ps=await Promise.all(pedidos.map(x=>consultar(x.numero,x.token)));
  $("meusPedidos").innerHTML=pedidos.map((x,i)=>{
    const p=ps[i];
    if(!p)return "";
    cache[p.numero]=p;
    const temChave=/^[0-9a-f]{64}$/.test(x.token||"");
    const canc=p.status=="Cancelado"||p.status=="Recusado",ent=p.status=="Entregue";
    const cancelavel=CANCELAVEIS.includes(p.status);
    const ET=p.tipo_entrega==="retirada"?ETAPAS_RETIRADA:ETAPAS;
    const idx=ET.indexOf(p.status==="Recebido"||p.status==="Aguardando pagamento"?"Aguardando aprovação":p.status);
    return `<div class="ped" data-numero="${esc(p.numero)}"><div class="topo"><b>Pedido ${esc(p.numero)}</b><span class="ped-sit ${canc?"cancel":ent?"ok":""}"><span class="sr">Situação: </span>${esc(situacao(p.status))}</span></div>
      <p>${esc(p.itens).replace(/; /g,"<br>")}</p>
      ${Number(p.desconto)>0?`<p>Cupom <b>${esc(p.cupom)}</b>: − ${R(p.desconto)}</p>`:""}
      <p><b>Total:</b> ${R(p.total)}${p.para_quando?" · <b>Para:</b> "+esc(p.para_quando):""}${p.tipo_entrega==="retirada"?" · 🏠 Retirada no local":""}</p>
      ${canc?"":`<div class="etapas">${ET.map((e,k)=>`<div class="etapa ${k<=idx?"feito":""}"><i></i>${ETAPA_CURTA[e]}</div>`).join("")}</div>`}
      <div class="acoes"><button class="btn claro" type="button" data-acao="desenharMeus">Atualizar</button>
      ${temChave&&cancelavel?`<button class="btn claro perigo" type="button" data-cancelar-pedido="${esc(p.numero)}">Cancelar pedido</button>`:""}</div>
      ${!temChave&&cancelavel?`<p class="aviso">Para cancelar, abra o pedido pelo link que veio no seu WhatsApp (ele traz sua chave) ou fale com a loja.</p>`:""}
      ${temChave&&!canc&&!cancelavel&&!ent?`<p class="aviso">Seu pedido já foi aprovado e não pode mais ser cancelado por aqui. Fale com a loja pelo WhatsApp.</p>`:""}</div>`;
  }).join("")||'<p class="aviso">Nenhum pedido encontrado.</p>';
  if(telaN===3)desenharAcomp();
}
/* A tela com um pedido só (ver verPedido). Os dados vêm da última consulta; sem ela, consulta agora. */
async function desenharAcomp(){
  const n=acompNum,cx=$("etapaAcomp");if(!n)return;
  const token=guardados().find(x=>x.numero===n)?.token||null;
  let p=cache[n];
  if(!p){
    cx.innerHTML='<div class="notinha"><p class="aviso">Abrindo seu pedido…</p></div>';
    p=await consultar(n,token);
    if(n!==acompNum)return;
    if(p)cache[n]=p;
  }
  if(!p){
    cx.innerHTML='<div class="notinha"><p class="aviso">Não consegui abrir esse pedido agora. Confira sua internet e tente de novo.</p><div class="acoes"><button class="btn claro" type="button" data-acao="atualizarAcomp">Tentar de novo</button></div></div>';
    return;
  }
  const canc=p.status==="Cancelado"||p.status==="Recusado",ent=p.status==="Entregue",ret=p.tipo_entrega==="retirada";
  const cancelavel=CANCELAVEIS.includes(p.status),temChave=/^[0-9a-f]{64}$/.test(token||"");
  const ET=ret?ETAPAS_RETIRADA:ETAPAS;
  const idx=ET.indexOf(p.status==="Recebido"||p.status==="Aguardando pagamento"?"Aguardando aprovação":p.status);
  cx.innerHTML=`<div class="notinha ac-nota">
    <p class="ac-rot">Situação</p>
    <p class="ac-sit ${canc?"cancel":ent?"ok":""}">${esc(situacao(p.status))}</p>
    ${canc?"":`<div class="etapas">${ET.map((e,k)=>`<div class="etapa ${k<=idx?"feito":""}"><i></i>${ETAPA_CURTA[e]}</div>`).join("")}</div>`}
    <hr class="rc-div">
    <div class="rc-itens">${String(p.itens||"").split("; ").filter(Boolean).map(linhaRecibo).join("")}</div>
    <hr class="rc-div">
    <div class="rc-totais">${Number(p.desconto)>0?`<div class="rc-lin rc-cupom"><span>Cupom ${esc(p.cupom||"")}</span><span class="v">− ${R(p.desconto)}</span></div>`:""}<div class="rc-lin grande"><span>TOTAL</span><span class="v">${R(p.total)}</span></div></div>
    <div class="rc-meta"><div><span class="r">${ret?"Retirada":"Entrega"}</span><span class="d">${ret?"No local da loja":"No endereço informado"}</span></div>${p.para_quando?`<div><span class="r">Para</span><span class="d">${esc(p.para_quando)}</span></div>`:""}</div>
    <div class="acoes"><button class="btn claro" type="button" data-acao="atualizarAcomp">Atualizar</button>${temChave&&cancelavel?`<button class="btn claro perigo" type="button" data-cancelar-pedido="${esc(p.numero)}">Cancelar pedido</button>`:""}</div>
    ${!temChave&&cancelavel?`<p class="aviso">Para cancelar, abra o pedido pelo link que veio no seu WhatsApp (ele traz sua chave) ou fale com a loja.</p>`:""}
    ${temChave&&!canc&&!cancelavel&&!ent?`<p class="aviso">Seu pedido já foi aprovado e não pode mais ser cancelado por aqui. Fale com a loja pelo WhatsApp.</p>`:""}
  </div>${guardados().length>1?'<p class="ac-todos"><a class="nota-mais" href="#meus">Ver todos os meus pedidos</a></p>':""}`;
}
["meusPedidos","etapaAcomp"].forEach(id=>document.getElementById(id).addEventListener("click",e=>{const b=e.target.closest("[data-cancelar-pedido]");if(b)cancelar(b.dataset.cancelarPedido);}));
async function cancelar(n){
  if(!confirm("Quer mesmo cancelar o pedido "+n+"?"))return;
  const salvo=guardados().find(x=>x.numero===n);
  if(!salvo||!salvo.token)return alert("Este pedido antigo não possui chave de acesso salva. Use a chave recebida na confirmação.");
  try{
    const r=await rpc("cancelar_pedido_seguro",{p_numero:n,p_token:salvo.token});
    if(!r.ok)throw 0;
    const s=await r.json();
    if(s!=="Cancelado")alert("Esse pedido já está em preparo ou a chave não confere.");
  }catch(_){alert("Não foi possível cancelar agora. Tente de novo.")}
  desenharMeus();
}
async function buscarNumero(){
  const n=$("buscaNum").value.trim().toUpperCase().replace(/\s+/g,"");
  if(!/^P[A-HJ-NP-Z2-9]{10}$/.test(n))return alert("Confira o número do pedido. Ele começa com P e vem na sua mensagem do WhatsApp.");
  /* Se já temos a chave salva neste aparelho, usamos (permite cancelar). Senão, consulta só pelo número. */
  const token=guardados().find(x=>x.numero===n)?.token||null;
  const p=await consultar(n,token);
  if(!p)return alert("Não encontrei esse pedido. Confira o número e tente de novo.");
  /* Mostra só o pedido procurado, numa tela própria: os outros pedidos do aparelho não aparecem junto. */
  cache[n]=p;guardar(n,token);$("buscaNum").value="";verPedido(n);desenharMeus();
}
/* Abrir o pedido pelo link da mensagem do WhatsApp (#acompanhar=NÚMERO-CHAVE), sem digitar nada. */
async function abrirPeloLink(){
  if(window.DIG_MUDOU)return; /* endereço antigo: quem abre o pedido é o site oficial (js/endereco.js) */
  const m=location.hash.match(/^#acompanhar=(P[A-HJ-NP-Z2-9]{10})-([0-9a-f]{64})$/);
  if(!m)return;
  history.replaceState(null,"",location.pathname+location.search+"#meus"); /* tira a chave da barra de endereço */
  const [,numero,token]=m;
  const p=await consultar(numero,token);
  if(p){cache[numero]=p;guardar(numero,token);rolarAte($("meus"),true);verPedido(numero,true);desenharMeus();return}
  await desenharMeus();
  rolarAte($("meus"));
  $("meusPedidos").insertAdjacentHTML("afterbegin",'<p class="aviso">Não consegui abrir esse pedido agora. Confira sua internet e toque no link de novo, ou fale com a loja.</p>');
}
let atualizandoPedidos=false;
setInterval(async()=>{if(document.visibilityState!=="visible"||!guardados().length||atualizandoPedidos)return;atualizandoPedidos=true;try{await desenharMeus()}finally{atualizandoPedidos=false}},45000);

/* ---------- Captcha ---------- */
let captchaId=null;
function iniciarCaptcha(){
  if(!TURNSTILE_SITE_KEY||!$("captcha"))return;
  const s=document.createElement("script");
  s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  s.async=true;
  s.onload=()=>{
    try{captchaId=window.turnstile.render("#captcha",{sitekey:TURNSTILE_SITE_KEY,action:"pedido",theme:"light",language:"pt-br",appearance:"interaction-only"})}catch(_){}
  };
  document.head.append(s);
}
let captchaPedido=false;
function prepararCaptcha(){
  if(!captchaPedido){captchaPedido=true;iniciarCaptcha()}
  else if(!tokenCaptcha())reiniciarCaptcha();
}
function tokenCaptcha(){
  try{return captchaId!==null&&window.turnstile?window.turnstile.getResponse(captchaId)||"":""}catch(_){return ""}
}
function reiniciarCaptcha(){
  try{if(captchaId!==null&&window.turnstile)window.turnstile.reset(captchaId)}catch(_){}
}

medir();carregarConfig();carregar();desenharMeus();abrirPeloLink();resumir();montarVitrine();

/* Cliques tratados aqui (sem onclick no HTML, para o CSP bloquear scripts embutidos). */
const ACOES={
  abrirCardapio:()=>abrirCardapio(),
  recarregarCardapio:()=>carregar(),
  abrirBusca:()=>abrirCardapio(true),
  atalhoCategoria:b=>{abrirCardapio();selecionarPorNome(b.dataset.cat)},
  aplicarCupom:()=>aplicarCupom(),
  buscarNumero:()=>buscarNumero(),
  desenharMeus:()=>desenharMeus(),
  atualizarAcomp:async()=>{const p=await consultar(acompNum,guardados().find(x=>x.numero===acompNum)?.token||null);if(p)cache[acompNum]=p;await desenharAcomp()},
  enviar:()=>enviar(),
  finalizar:()=>irTela(2),
  voltarConferir:()=>voltarTela(),
  fechaMenu:()=>fechaMenu(),
  fechaMenuAbrir:()=>{fechaMenu();abrirCardapio()},
  alternarMenu:()=>$("menu").classList.toggle("aberto"),
  irPedido:()=>irTela(1),
  voltarTela:()=>voltarTela(),
  fecharFesta:()=>fecharFesta(),
  imprimirRecibo:()=>imprimirRecibo(),
  copiar:b=>copiar(b),
  profProx:()=>{profIr(prof.foco+1,1);autoCarrossel()},
  profAnt:()=>{profIr(prof.foco-1,-1);autoCarrossel()},
  profIr:b=>{profIr(Number(b.dataset.i));autoCarrossel()},
};
document.addEventListener("click",e=>{
  const alvo=e.target.closest("[data-acao],[data-mudar],[data-sel]");
  if(!alvo)return;
  if(alvo.dataset.mudar!==undefined)return window.mudar(Number(alvo.dataset.mudar),Number(alvo.dataset.delta));
  if(alvo.dataset.sel!==undefined)return selecionar(Number(alvo.dataset.sel));
  const f=ACOES[alvo.dataset.acao];if(f)f(alvo);
});
/* Links internos: "#pedido" abre a tela do pedido; os outros rolam até a parte certa da página. */
document.addEventListener("click",e=>{
  const a=e.target.closest('a[href^="#"]');
  if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey)return;
  const h=a.getAttribute("href");
  if(h==="#pedido"){e.preventDefault();irTela(1);return}
  const alvo=h.length>1&&document.getElementById(h.slice(1));if(!alvo)return;
  e.preventDefault();
  const daTela=telaN>0;sairDaTela();
  if(location.hash!==h)history.pushState(null,"",h==="#topo"?urlBase():h);
  if(h==="#topo")scrollTo({top:0,behavior:semMov()?"instant":"smooth"});else rolarAte(alvo,daTela);
});
if(TELAS[location.hash])seguirEndereco();

/* Aviso de cookies removido: o site não usa cookies de rastreamento, então o banner
   não é exigido pela LGPD. A transparência fica na página de Privacidade (link no rodapé). */
