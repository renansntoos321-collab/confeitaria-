/* Interações e animações do site.
   Efeitos inspirados no React Bits (SplitText, BlurText, Magnet, ClickSpark, ScrollVelocity,
   SpotlightCard) reescritos em JavaScript puro + GSAP. Tudo é aprimoramento progressivo:
   sem GSAP ou com "reduzir movimento" ativo, o site continua completo e estático. */
(function(){
  const $=id=>document.getElementById(id);
  const reduz=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const temHover=matchMedia("(hover:hover)").matches;

  /* ---------- Sempre ativos (não são animação) ---------- */

  // Header fica mais compacto ao rolar
  const header=document.querySelector("header");
  const aoRolar=()=>header.classList.toggle("rolado",scrollY>12);
  addEventListener("scroll",aoRolar,{passive:true});aoRolar();

  // Menu fecha ao tocar fora
  document.addEventListener("click",e=>{if(!e.target.closest("#menu,header button"))fechaMenu();});

  // Barra do carrinho some quando a seção do pedido já está na tela
  const barra=$("barraCarrinho"),secPedido=$("pedido");
  if(barra&&secPedido&&"IntersectionObserver" in window){
    new IntersectionObserver(([en])=>barra.classList.toggle("oculta",en.isIntersecting),{rootMargin:"0px 0px -25% 0px"}).observe(secPedido);
  }

  // Pílula deslizante que acompanha a categoria escolhida
  const chips=$("chips");
  if(chips){
    let ind=null;
    const posicionar=()=>{
      if(!ind||!ind.isConnected){
        ind=document.createElement("span");ind.className="chip-indicador";ind.setAttribute("aria-hidden","true");
        chips.prepend(ind);chips.classList.add("deslizante");
      }
      const on=chips.querySelector(".chip.on");
      if(!on){ind.style.opacity="0";return}
      ind.style.opacity="1";
      ind.style.width=on.offsetWidth+"px";
      ind.style.transform=`translateX(${on.offsetLeft}px)`;
    };
    new MutationObserver(posicionar).observe(chips,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
    addEventListener("resize",posicionar);
  }

  // Faixa: duplica o conteúdo para o loop ficar contínuo
  const mq=$("marquee");
  if(mq)mq.innerHTML+=mq.innerHTML;

  if(reduz||!window.gsap)return;
  gsap.registerPlugin(ScrollTrigger);

  /* ---------- 1) Hero: SplitText + BlurText em uma timeline ---------- */
  const h=$("heroTitulo");
  const dividir=no=>{
    [...no.childNodes].forEach(n=>{
      if(n.nodeType===3){
        const frag=document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach(parte=>{
          if(!parte)return;
          if(/^\s+$/.test(parte)){frag.append(document.createTextNode(" "));return}
          const w=document.createElement("span"),i=document.createElement("i");
          w.className="w";i.textContent=parte;w.append(i);frag.append(w);
        });
        n.replaceWith(frag);
      }else if(n.nodeType===1)dividir(n);
    });
  };
  if(h)dividir(h);
  gsap.timeline({defaults:{ease:"power3.out"}})
    .from("#heroTitulo .w i",{yPercent:115,duration:.95,stagger:.07,ease:"power4.out"},.1)
    .from(".hero .eyebrow,.hero-sub,.hero-ctas,.hero-info",{y:22,opacity:0,duration:.75,stagger:.1},.45)
    .from(".hero-foto",{scale:.9,opacity:0,duration:1.2,ease:"expo.out"},.15)
    .from(".flutuante,.selo",{opacity:0,filter:"blur(10px)",duration:.8,stagger:.15,clearProps:"filter,opacity"},.85);
  // Foto do hero desce mais devagar que a página (parallax)
  gsap.to(".hero-foto",{yPercent:7,ease:"none",scrollTrigger:{trigger:".hero",start:"top top",end:"bottom top",scrub:true}});

  /* ---------- 2) Magnet: botões principais seguem o cursor ---------- */
  if(temHover){
    document.querySelectorAll(".magnetico").forEach(b=>{
      const xTo=gsap.quickTo(b,"x",{duration:.45,ease:"power3"}),yTo=gsap.quickTo(b,"y",{duration:.45,ease:"power3"});
      b.addEventListener("pointermove",e=>{const r=b.getBoundingClientRect();xTo((e.clientX-r.left-r.width/2)*.22);yTo((e.clientY-r.top-r.height/2)*.3)});
      b.addEventListener("pointerleave",()=>{xTo(0);yTo(0)});
    });
  }

  /* ---------- 3) ScrollVelocity: a faixa acelera conforme a rolagem ---------- */
  const animFaixa=mq&&mq.getAnimations?mq.getAnimations()[0]:null;
  if(animFaixa){
    let alvo=1;
    ScrollTrigger.create({onUpdate:s=>{alvo=1+Math.min(Math.abs(s.getVelocity())/350,5)}});
    gsap.ticker.add(()=>{animFaixa.playbackRate+=(alvo-animFaixa.playbackRate)*.1;alvo+=(1-alvo)*.06});
  }

  /* ---------- 4) Entradas ao rolar ---------- */
  const revela="[data-revela],.categoria,.cabeca,.titulo,.destaques,#fechado,#pedido .caixa,#meus .caixa,.rodape>*";
  gsap.set(revela,{opacity:0,y:40});
  ScrollTrigger.batch(revela,{start:"top 90%",once:true,
    onEnter:lote=>gsap.to(lote,{opacity:1,y:0,duration:.8,stagger:.08,ease:"power3.out",clearProps:"transform,opacity"})});

  /* ---------- 5) Cards entram em sequência quando a lista muda ---------- */
  const base=window.mostrar;
  window.mostrar=function(l){
    base(l);
    gsap.from("#grade .card",{y:40,opacity:0,scale:.96,duration:.6,stagger:.06,ease:"power3.out",clearProps:"transform,opacity"});
    ScrollTrigger.refresh();
  };

  /* ---------- 6) SpotlightCard: brilho que segue o mouse + leve inclinação ---------- */
  const g=$("grade");
  g.addEventListener("pointermove",e=>{
    const c=e.target.closest(".card");if(!c)return;
    const r=c.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
    c.style.setProperty("--mx",x+"px");c.style.setProperty("--my",y+"px");
    if(temHover)gsap.to(c,{rotateY:(x/r.width-.5)*6,rotateX:(.5-y/r.height)*6,transformPerspective:900,duration:.3});
  });
  g.addEventListener("pointerout",e=>{const c=e.target.closest(".card");if(c&&temHover&&!c.contains(e.relatedTarget))gsap.to(c,{rotateX:0,rotateY:0,duration:.5});});

  /* ---------- 7) ClickSpark: faíscas ao adicionar um doce ---------- */
  document.addEventListener("click",e=>{
    const b=e.target.closest('[data-mudar][data-delta="1"]');
    if(!b)return;
    let x=e.clientX,y=e.clientY;
    if(!x&&!y){const r=b.getBoundingClientRect();x=r.left+r.width/2;y=r.top+r.height/2}
    for(let k=0;k<8;k++){
      const a=k/8*Math.PI*2,s=document.createElement("span");
      s.className="faisca";s.style.left=x+"px";s.style.top=y+"px";document.body.append(s);
      gsap.fromTo(s,{x:-1.5,y:-6,rotation:a*180/Math.PI+90,opacity:1,scaleY:1},
        {x:Math.cos(a)*34-1.5,y:Math.sin(a)*34-6,opacity:0,scaleY:.3,duration:.55,ease:"power2.out",onComplete:()=>s.remove()});
    }
  },true);

  /* ---------- 8) Selo do carrinho dá um "pulinho" ao adicionar ---------- */
  const mu=window.mudar;
  window.mudar=function(id,d){mu(id,d);if(d>0)gsap.fromTo("#badge",{scale:1.6},{scale:1,duration:.5,ease:"back.out(3)",clearProps:"transform"});};
})();
