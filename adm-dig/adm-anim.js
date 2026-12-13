/* Animações do painel (só visual; não mexe em dados). Respeita "reduzir movimento". */
(()=>{
  "use strict";
  const calmo=matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(calmo)return;
  document.documentElement.classList.add("anim");

  /* 1. Pílula que desliza até o item ativo (barra de baixo e abas) */
  function pilula(caixa,seletor){
    const p=document.createElement("span");p.className="pilula";p.setAttribute("aria-hidden","true");
    caixa.prepend(p);caixa.classList.add("com-pilula");
    let primeira=true;
    const mover=()=>{
      const on=caixa.querySelector(seletor+".on");
      if(!on||!caixa.getClientRects().length){p.style.opacity="0";return}
      if(primeira)p.style.transition="none";
      p.style.opacity="1";
      p.style.width=on.offsetWidth+"px";p.style.height=on.offsetHeight+"px";
      p.style.transform=`translate(${on.offsetLeft}px,${on.offsetTop}px)`;
      if(primeira){void p.offsetWidth;p.style.transition="";primeira=false}
    };
    new MutationObserver(mover).observe(caixa,{subtree:true,attributes:true,attributeFilter:["class"]});
    new ResizeObserver(mover).observe(caixa);
    addEventListener("resize",mover);
    return mover;
  }
  const movers=[];
  const nav=document.getElementById("navAdm");
  if(nav)movers.push(pilula(nav,"button"));
  document.querySelectorAll(".abas-adm").forEach(a=>movers.push(pilula(a,"button")));
  /* quando uma tela aparece, as pílulas dela se posicionam */
  const refazer=()=>requestAnimationFrame(()=>movers.forEach(m=>m()));

  /* 2. Troca de tela: entra deslizando do lado em que você tocou */
  const ordem=["resumo","pedidos","cardapio","custos","cupons","loja"];
  let atual="resumo";
  document.querySelectorAll(".vista").forEach(v=>{
    new MutationObserver(()=>{
      if(v.hidden)return;
      const nova=v.dataset.vista;if(nova===atual)return;
      const dir=ordem.indexOf(nova)>ordem.indexOf(atual)?1:-1;atual=nova;
      v.style.setProperty("--de",(dir*28)+"px");
      v.classList.remove("vista-entra");void v.offsetWidth;v.classList.add("vista-entra");
      refazer();
    }).observe(v,{attributes:true,attributeFilter:["hidden"]});
  });
  const painel=document.getElementById("telaPainel");
  if(painel)new MutationObserver(refazer).observe(painel,{attributes:true,attributeFilter:["hidden"]});

  /* 3. Números que mudam dão um pulinho */
  ["nNovos","nAndamento","nEntregues","nCancelados","navNovos"].forEach(id=>{
    const el=document.getElementById(id);if(!el)return;
    let antes=el.textContent;
    new MutationObserver(()=>{
      if(el.textContent===antes)return;antes=el.textContent;
      el.classList.remove("pula");void el.offsetWidth;el.classList.add("pula");
    }).observe(el,{childList:true,characterData:true,subtree:true});
  });

  /* 4. Cartões de pedido entram um depois do outro */
  const lista=document.getElementById("listaPedidos");
  if(lista)new MutationObserver(()=>{
    lista.querySelectorAll(".pc:not(.novo)").forEach((c,i)=>{c.style.setProperty("--atraso",Math.min(i,6)*55+"ms");c.classList.add("pc-entra")});
  }).observe(lista,{childList:true});
})();
