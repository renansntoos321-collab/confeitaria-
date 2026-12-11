(function(){
  if(matchMedia("(prefers-reduced-motion: reduce)").matches||!window.gsap)return;
  gsap.registerPlugin(ScrollTrigger);

  /* 1) Título do hero entra palavra por palavra */
  const h=document.getElementById("heroTitulo");
  h.innerHTML=h.textContent.split(" ").map(w=>`<span class="w"><i>${w}</i></span>`).join(" ");
  gsap.from("#heroTitulo .w i",{yPercent:110,duration:.9,stagger:.09,ease:"power4.out",delay:.15});
  gsap.from(".hero-txt small,.hero-txt p,.hero-txt .btn,.selo",{y:24,opacity:0,duration:.8,stagger:.12,delay:.6,ease:"power3.out"});
  /* foto do hero se move mais devagar que a página (parallax) */
  gsap.to(".hero-foto",{yPercent:12,ease:"none",scrollTrigger:{trigger:".hero",start:"top top",end:"bottom top",scrub:true}});

  /* 2) Faixa que corre: duplica o conteúdo para o loop ficar contínuo */
  const m=document.getElementById("marquee");m.innerHTML+=m.innerHTML;

  /* 3) Entradas ao rolar (só nas áreas principais) */
  gsap.utils.toArray(".kits,.destaque,.faixa,#pedido .caixa,.categoria").forEach(el=>{
    gsap.from(el,{y:36,opacity:0,duration:.7,ease:"power3.out",clearProps:"transform,opacity",scrollTrigger:{trigger:el,start:"top 90%",once:true}});
  });

  /* 4) Cards: entram em sequência sempre que a lista troca */
  const base=window.mostrar;
  window.mostrar=function(l){
    base(l);
    gsap.from("#grade .card",{y:44,opacity:0,scale:.96,duration:.6,stagger:.07,ease:"power3.out",clearProps:"transform,opacity"});
    ScrollTrigger.refresh();
  };

  /* 5) Cards: brilho que segue o dedo/mouse + leve inclinação (só desktop) */
  const g=document.getElementById("grade"),fino=matchMedia("(hover:hover)").matches;
  g.addEventListener("pointermove",e=>{
    const c=e.target.closest(".card");if(!c)return;
    const r=c.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
    c.style.setProperty("--mx",x+"px");c.style.setProperty("--my",y+"px");
    if(fino)gsap.to(c,{rotateY:(x/r.width-.5)*7,rotateX:(.5-y/r.height)*7,transformPerspective:800,duration:.3});
  });
  g.addEventListener("pointerout",e=>{const c=e.target.closest(".card");if(c&&fino)gsap.to(c,{rotateX:0,rotateY:0,duration:.5});});

  /* 6) Botão de pedir: "pulinho" ao adicionar */
  const mu=window.mudar;
  window.mudar=function(id,d){mu(id,d);if(d>0)gsap.fromTo("#badge",{scale:1.6},{scale:1,duration:.5,ease:"back.out(3)"});};

  /* 7) Menu fecha ao tocar fora */
  document.addEventListener("click",e=>{if(!e.target.closest("#menu,header button"))fechaMenu();});
})();
