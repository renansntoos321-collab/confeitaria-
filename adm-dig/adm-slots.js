/* Código de 6 dígitos em casinhas animadas (verificação em duas etapas).
   O campo de verdade continua lá, invisível por cima, para o iPhone sugerir
   o código automaticamente e para leitores de tela. */
(()=>{
  "use strict";
  const N=6;
  const reduz=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
  const caixas=new Map();
  /* Celular: o iPhone só abre o teclado quando a pessoa toca no campo. Um foco
     feito pelo código deixa o campo "ativo" mas sem teclado, e o toque seguinte
     às vezes não abre nada. Por isso, no celular, quem dá o foco é o dedo. */
  const toque=matchMedia("(pointer:coarse)").matches;
  const focar=input=>{if(!toque)input.focus()};

  function montar(input){
    const caixa=document.createElement("div");
    caixa.className="slots";
    caixa.innerHTML=`<div class="slots-linha" aria-hidden="true">${Array.from({length:N},()=>'<span class="slot"><b></b></span>').join("")}<i class="slots-cursor"></i></div><span class="slots-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7"/></svg></span><span class="slots-dica" aria-hidden="true">Toque aqui para digitar o código</span>`;
    input.parentNode.insertBefore(caixa,input);
    caixa.appendChild(input);
    input.classList.add("slots-campo");
    const slots=[...caixa.querySelectorAll(".slot")],cursor=caixa.querySelector(".slots-cursor");
    let antes="";
    function desenhar(){
      const v=input.value.replace(/\D/g,"").slice(0,N);
      if(v!==input.value)input.value=v;
      slots.forEach((s,i)=>{
        const d=v[i]||"",b=s.firstChild;
        if(b.textContent!==d){
          b.textContent=d;
          s.classList.toggle("cheio",!!d);
          if(d&&!reduz()){s.classList.remove("entra");void s.offsetWidth;s.classList.add("entra")}
        }
        s.classList.toggle("ativo",document.activeElement===input&&i===Math.min(v.length,N-1));
      });
      const pos=Math.min(v.length,N-1);
      cursor.style.transform=`translateX(calc(${pos} * (var(--slot) + var(--vao))))`;
      caixa.classList.toggle("completo",v.length===N);
      caixa.classList.toggle("foco",document.activeElement===input);
      /* 6 dígitos: confirma sozinho (uma vez por código) */
      if(v.length===N&&antes.length<N&&!caixa.classList.contains("ok")){
        const f=input.form;if(f)setTimeout(()=>{if(!input.disabled&&input.value.length===N)f.requestSubmit()},reduz()?0:220);
      }
      antes=v;
    }
    input.addEventListener("input",()=>{caixa.classList.remove("erro");desenhar()});
    /* colar: aceita "123 456", "123-456" etc. — fica só com os números */
    const colar=t=>{const d=String(t||"").replace(/\D/g,"").slice(0,N);if(!d)return false;input.value=d;caixa.classList.remove("erro");desenhar();focar(input);return true};
    input.addEventListener("paste",e=>{const t=e.clipboardData&&e.clipboardData.getData("text");if(t){e.preventDefault();colar(t)}});
    /* No iPhone/iPad o sistema sempre pede uma segunda confirmação ("Colar") ao ler a
       área de transferência, então lá o botão não aparece: basta tocar nas casinhas e
       escolher "Colar", ou tocar no código sugerido em cima do teclado. */
    const ios=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
    if(!ios&&navigator.clipboard&&navigator.clipboard.readText){
      const b=document.createElement("button");b.type="button";b.className="slots-colar";b.textContent="📋 Colar código";
      b.addEventListener("click",async e=>{e.stopPropagation();try{if(!colar(await navigator.clipboard.readText()))b.textContent="Nada copiado ainda";}catch(_){b.textContent="Toque no campo e cole"}setTimeout(()=>{b.textContent="📋 Colar código"},2200)});
      caixa.after(b);
    }
    input.addEventListener("focus",desenhar);input.addEventListener("blur",desenhar);
    input.addEventListener("keyup",desenhar);
    caixa.addEventListener("click",()=>input.focus());
    caixas.set(input,{caixa,desenhar});
    desenhar();
  }

  /* estado: "erro" (balança e limpa) ou "ok" (preenche e mostra o ✓). Devolve uma promessa. */
  function estado(input,qual){
    const c=caixas.get(input);if(!c)return Promise.resolve();
    const {caixa,desenhar}=c;
    caixa.classList.remove("erro","ok");void caixa.offsetWidth;
    if(qual==="erro"){
      caixa.classList.add("erro");
      return new Promise(r=>setTimeout(()=>{input.value="";caixa.classList.remove("erro");desenhar();focar(input);r()},reduz()?0:650));
    }
    if(qual==="ok"){caixa.classList.add("ok");return new Promise(r=>setTimeout(r,reduz()?0:900))}
    desenhar();return Promise.resolve();
  }
  function limpar(input){const c=caixas.get(input);if(!c)return;c.caixa.classList.remove("erro","ok");input.value="";c.desenhar()}

  document.querySelectorAll('input[autocomplete="one-time-code"]').forEach(montar);
  window.DIGSlots={estado,limpar,focar};
})();
