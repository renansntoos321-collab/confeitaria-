/* Painel do ADM da DIG Confeitaria.
   Segurança: o acesso aos pedidos é decidido no banco (RLS + função eh_admin, que exige
   estar na lista de ADM e ter entrado com o segundo fator). Esta página só exibe o que o
   banco libera. */
(function(){
  const SB_URL="https://zppiskgkkjsrmsyopynq.supabase.co";
  const SB_KEY="sb_publishable_ZtCiDXq48AkdYUQwgnKZ1A_HJGyACaU";
  const sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,storageKey:"dig-adm"}});

  const $=id=>document.getElementById(id);
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const R=v=>"R$ "+Number(v||0).toFixed(2).replace(".",",");
  const TELAS=["telaLogin","telaMfaCadastro","telaMfaCodigo","telaSenha","telaPainel"];
  const GRUPOS={
    novos:["Recebido","Aguardando aprovação","Aguardando pagamento"],
    andamento:["Aprovado","Em preparo","Saiu para entrega","Pronto para retirar"],
    entregues:["Entregue"],
    cancelados:["Cancelado","Recusado"],
  };
  const ACOES={
    "Recebido":[["Aprovado","Aprovar",""],["Recusado","Recusar","claro perigo"]],
    "Aguardando aprovação":[["Aprovado","Aprovar",""],["Recusado","Recusar","claro perigo"]],
    "Aguardando pagamento":[["Aprovado","Aprovar",""],["Recusado","Recusar","claro perigo"]],
    "Aprovado":[["Em preparo","Começar preparo",""],["Cancelado","Cancelar","claro perigo"]],
    "Em preparo":[["Saiu para entrega","Saiu para entrega",""],["Cancelado","Cancelar","claro perigo"]],
    "Saiu para entrega":[["Entregue","Marcar como entregue",""]],
  };
  /* pedido do site com retirada no local: em vez de "Saiu para entrega", fica "Pronto para retirar" */
  const ACOES_RETIRADA={
    "Em preparo":[["Pronto para retirar","Pronto para retirar",""],["Cancelado","Cancelar","claro perigo"]],
    "Pronto para retirar":[["Entregue","Cliente retirou",""],["Cancelado","Cancelar","claro perigo"]],
  };
  /* pedido feito pelo painel: o cliente retira, então pode ir direto para "Entregue" */
  const ACOES_PAINEL={
    "Aprovado":[["Entregue","Marcar como entregue",""],["Cancelado","Cancelar","claro perigo"]],
    "Em preparo":[["Entregue","Marcar como entregue",""],["Cancelado","Cancelar","claro perigo"]],
  };
  const hojeISO=()=>new Date().toLocaleDateString("en-CA",{timeZone:"America/Sao_Paulo"});
  const dataBR=d=>d?d.split("-").reverse().join("/"):"";
  /* situação do pagamento: null (pedido do site, sem controle), pago, pendente, atrasado */
  function situacaoPag(p){
    if(!p.pag_status)return null;
    if(p.pag_status==="pago")return "pago";
    return p.pag_vencimento&&p.pag_vencimento<hojeISO()?"atrasado":"pendente";
  }
  const aReceber=()=>pedidos.filter(p=>p.pag_status==="pendente"&&!["Cancelado","Recusado"].includes(p.status));
  const COLS="numero,criado_em,status,itens,subtotal,desconto,cupom,total,para_quando,data_especifica,cliente_nome,cliente_whatsapp,entrega_cep,entrega_rua,entrega_numero,entrega_complemento,entrega_bairro,pagamento,aceita_whatsapp,taxa_entrega,entrega_km,origem,tipo_entrega,pag_status,pag_vencimento,pago_em,observacao";

  let pedidos=[],aba="novos",conhecidos=null,canal=null,tRecarga=null,factorPendente=null,trocandoMfa=false;
  const INATIV_MS=30*60*1000; /* desconecta após 30 min sem uso */
  let tInativ=null,ultAtiv=0,primeiraVez=true;

  /* ---------- utilidades de tela ---------- */
  // Abertura "estilo iPhone": o logo fica no centro e depois sobe, revelando o login
  const T0=performance.now();let abriu=false;
  function abertura(painel){
    if(abriu)return;abriu=true;
    const b=document.body,topo=document.querySelector(".adm-topo");
    if(painel||matchMedia("(prefers-reduced-motion: reduce)").matches){b.classList.remove("abrindo");return}
    topo.style.transition="none";
    b.style.setProperty("--sobe",Math.round(innerHeight/2-(topo.offsetTop+topo.offsetHeight/2))+"px");
    void topo.offsetHeight;topo.style.transition="";
    setTimeout(()=>b.classList.remove("abrindo"),Math.max(250,2300-(performance.now()-T0)));
  }
  function mostrar(id){
    TELAS.forEach(t=>{$(t).hidden=t!==id});
    $("bSair").hidden=id==="telaLogin";
    const painel=id==="telaPainel";
    $("navAdm").hidden=!painel;$("bLoja").hidden=!painel;
    document.body.classList.toggle("com-nav",painel);document.body.classList.toggle("entrada",!painel);abertura(painel);
  }
  function aviso(txt,ok){const a=$("aviso");a.textContent=txt||"";a.hidden=!txt;a.classList.toggle("ok",!!ok)}
  let tToast;
  function toast(txt){const t=$("toast");t.textContent=txt;t.classList.add("on");clearTimeout(tToast);tToast=setTimeout(()=>t.classList.remove("on"),3200)}
  function ocupado(form,sim){form.querySelectorAll("button,input,select,textarea").forEach(e=>e.disabled=sim)}
  function msgErro(e){
    const m=(e&&e.message)||"";
    if(/invalid login credentials/i.test(m))return "E-mail ou senha incorretos.";
    if(/invalid totp|invalid code|expired/i.test(m))return "Código inválido ou expirado. Confira o app e tente de novo.";
    if(/rate limit|too many/i.test(m))return "Muitas tentativas. Aguarde alguns minutos.";
    if(/password/i.test(m)&&/weak|short|least/i.test(m))return "Senha fraca. Use pelo menos 12 caracteres, misturando letras e números.";
    if(/reauthenticat/i.test(m))return "Por segurança, saia e entre de novo antes de trocar a senha.";
    return "Não foi possível concluir. "+(m?"("+m+")":"");
  }

  /* ---------- fluxo de acesso ---------- */
  async function fluxo(){
    aviso("");
    const checarInativ=primeiraVez;primeiraVez=false;
    const {data:{session}}=await sb.auth.getSession();
    if(!session)return mostrar("telaLogin");
    if(checarInativ){
      const ult=Number(localStorage.getItem("dig-adm-ativ")||0);
      if(ult&&Date.now()-ult>INATIV_MS){
        await sb.auth.signOut();
        mostrar("telaLogin");
        return aviso("Você foi desconectado por segurança após 30 minutos sem uso. Entre de novo.");
      }
    }

    const {data:aal,error}=await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if(error){aviso(msgErro(error));return mostrar("telaLogin")}
    if(aal.currentLevel!=="aal2"){
      if(aal.nextLevel==="aal2")return pedirCodigo();
      return cadastrarSegundoFator();
    }

    const {data:{user}}=await sb.auth.getUser();
    if(user&&user.user_metadata&&user.user_metadata.trocar_senha)return mostrar("telaSenha");

    $("acEmail").textContent=(user&&user.email)||"seu e-mail";
    const {data:ehAdm,error:e2}=await sb.rpc("eh_admin");
    if(e2||ehAdm!==true){
      await sb.auth.signOut();
      aviso("Esta conta não tem acesso ao painel.");
      return mostrar("telaLogin");
    }
    abrirPainel();
  }

  /* troca=true: a pessoa já está no painel e quer um código novo. O antigo só é apagado
     depois que o novo foi confirmado, então a conta nunca fica sem o segundo fator. */
  async function cadastrarSegundoFator(troca){
    trocandoMfa=troca===true;
    const {data:lista}=await sb.auth.mfa.listFactors();
    for(const f of (lista&&lista.all)||[]){
      if(f.status!=="verified")await sb.auth.mfa.unenroll({factorId:f.id});
    }
    const {data,error}=await sb.auth.mfa.enroll({factorType:"totp",issuer:"DIG Confeitaria",friendlyName:"DIG ADM "+new Date().toISOString().slice(0,19)});
    if(error){
      if(trocandoMfa){trocandoMfa=false;return toast(msgErro(error))}
      aviso(msgErro(error));return mostrar("telaLogin");
    }
    factorPendente=data.id;
    const qr=String(data.totp.qr_code||"");
    const svg=qr.startsWith("<svg")||qr.startsWith("<?xml")?qr:qr.startsWith("data:image/svg+xml;utf-8,")?qr.slice(qr.indexOf(",")+1):null;
    $("qrImg").src=svg?"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg):qr;$("qrImg").hidden=false;
    $("qrSegredo").textContent=data.totp.secret;
    // otpauth:// abre direto o app Senhas (iPhone) ou o autenticador instalado.
    const uri=String(data.totp.uri||"");
    $("qrLink").href=uri.startsWith("otpauth://")?uri:"#";
    $("qrLink").hidden=!uri.startsWith("otpauth://");
    $("mfaTitulo").textContent=trocandoMfa?"Trocar o autenticador":"Ative a verificação em duas etapas";
    $("mfaTroca").hidden=$("mfaCancelar").hidden=!trocandoMfa;
    mostrar("telaMfaCadastro");
    if(trocandoMfa)scrollTo(0,0);
    (window.DIGSlots?DIGSlots.focar($("codigoCadastro")):$("codigoCadastro").focus());
  }

  $("bTrocarMfa").addEventListener("click",async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{await cadastrarSegundoFator(true)}finally{b.disabled=false}
  });
  $("mfaCancelar").addEventListener("click",async()=>{
    const id=factorPendente;trocandoMfa=false;factorPendente=null;
    if(window.DIGSlots)DIGSlots.limpar($("codigoCadastro"));else $("codigoCadastro").value="";
    if(id)await sb.auth.mfa.unenroll({factorId:id}).catch(()=>{});
    fluxo();
  });
  /* Apaga os códigos antigos (tenta 2 vezes). Devolve false se algum ficou. */
  async function apagarFatoresAntigos(novo){
    for(let i=0;i<2;i++){
      const {data,error}=await sb.auth.mfa.listFactors();
      const velhos=((data&&data.all)||[]).filter(f=>f.id!==novo);
      if(!error&&!velhos.length)return true;
      for(const f of velhos)await sb.auth.mfa.unenroll({factorId:f.id});
    }
    const {data,error}=await sb.auth.mfa.listFactors();
    return !error&&!((data&&data.all)||[]).some(f=>f.id!==novo);
  }

  $("qrCopiar").addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText($("qrSegredo").textContent);toast("Código copiado.")}
    catch(_){toast("Não consegui copiar. Toque e segure o código.")}
  });

  async function pedirCodigo(){
    const {data,error}=await sb.auth.mfa.listFactors();
    /* se houver mais de um, vale o mais novo */
    const f=data&&data.totp&&[...data.totp].sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0];
    if(error||!f){aviso(msgErro(error));return cadastrarSegundoFator()}
    factorPendente=f.id;
    mostrar("telaMfaCodigo");
    $("codigo").value="";(window.DIGSlots?DIGSlots.focar($("codigo")):$("codigo").focus());
  }

  $("formLogin").addEventListener("submit",async e=>{
    e.preventDefault();ocupado(e.target,true);aviso("");
    const {error}=await sb.auth.signInWithPassword({email:$("email").value.trim(),password:$("senha").value});
    ocupado(e.target,false);$("senha").value="";
    if(error)return aviso(msgErro(error));
    prepararSom();
    fluxo();
  });

  async function verificar(form,input){
    ocupado(form,true);aviso("");
    const {error}=await sb.auth.mfa.challengeAndVerify({factorId:factorPendente,code:input.value.trim()});
    ocupado(form,false);
    const S=window.DIGSlots;
    if(error){aviso(msgErro(error));if(S)await S.estado(input,"erro");else input.value="";return}
    if(S)await S.estado(input,"ok");
    if(S)S.limpar(input);else input.value="";
    if(trocandoMfa){
      trocandoMfa=false;
      const limpo=await apagarFatoresAntigos(factorPendente);
      await fluxo();
      return limpo?toast("Autenticador trocado. Pode apagar o código antigo do app."):aviso("O código novo já vale, mas não consegui apagar o antigo. Toque em “Trocar o autenticador” de novo mais tarde.");
    }
    fluxo();
  }
  $("formMfaCadastro").addEventListener("submit",e=>{e.preventDefault();verificar(e.target,$("codigoCadastro"))});
  $("formMfaCodigo").addEventListener("submit",e=>{e.preventDefault();prepararSom();verificar(e.target,$("codigo"))});

  $("formSenha").addEventListener("submit",async e=>{
    e.preventDefault();aviso("");
    const a=$("novaSenha").value,b=$("novaSenha2").value;
    if(a.length<12)return aviso("Use pelo menos 12 caracteres.");
    if(a!==b)return aviso("As senhas não são iguais.");
    ocupado(e.target,true);
    const {error}=await sb.auth.updateUser({password:a,data:{trocar_senha:false}});
    ocupado(e.target,false);$("novaSenha").value="";$("novaSenha2").value="";
    if(error)return aviso(msgErro(error));
    aviso("Senha alterada com sucesso.",true);
    setTimeout(fluxo,800);
  });

  /* ---------- logout automático por inatividade (30 min) ---------- */
  function pararInativ(){clearTimeout(tInativ);tInativ=null}
  function marcarAtividade(){
    try{localStorage.setItem("dig-adm-ativ",String(Date.now()))}catch(_){}
    clearTimeout(tInativ);
    tInativ=setTimeout(()=>encerrarSessao("Você foi desconectado por segurança após 30 minutos sem uso. Entre de novo."),INATIV_MS);
  }
  function naAtividade(){
    if($("telaPainel").hidden)return;
    const a=Date.now();if(a-ultAtiv<5000)return;ultAtiv=a;marcarAtividade();
  }
  ["pointerdown","keydown","mousemove","wheel","touchstart","click","scroll"].forEach(ev=>document.addEventListener(ev,naAtividade,{passive:true}));
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState!=="visible"||$("telaPainel").hidden)return;
    const ult=Number(localStorage.getItem("dig-adm-ativ")||0);
    if(ult&&Date.now()-ult>INATIV_MS)return encerrarSessao("Você foi desconectado por segurança após 30 minutos sem uso. Entre de novo.");
    marcarAtividade();
  });
  async function encerrarSessao(msg){
    pararInativ();trocandoMfa=false;
    if(canal){sb.removeChannel(canal);canal=null}
    try{await sb.auth.signOut()}catch(_){}
    pedidos=[];conhecidos=null;
    const lp=$("listaPedidos");if(lp)lp.innerHTML="";
    const av=$("aoVivo");if(av)av.hidden=true;
    if(window.DIGADM&&window.DIGADM.aoSair)window.DIGADM.aoSair();
    mostrar("telaLogin");
    if(msg)aviso(msg);
  }
  $("bSair").addEventListener("click",()=>encerrarSessao());
  sb.auth.onAuthStateChange(ev=>{if(ev==="SIGNED_OUT"){pararInativ();mostrar("telaLogin")}});

  /* ---------- painel ---------- */
  function abrirPainel(){
    mostrar("telaPainel");
    marcarAtividade();
    if(window.DIGADM.aoAbrir)window.DIGADM.aoAbrir();
    carregarPedidos();
    carregarConfig();
    if(!canal){
      canal=sb.channel("pedidos-adm")
        .on("postgres_changes",{event:"*",schema:"public",table:"pedidos"},()=>{clearTimeout(tRecarga);tRecarga=setTimeout(carregarPedidos,400)})
        .subscribe(st=>{
          const v=$("aoVivo");v.hidden=false;
          const ok=st==="SUBSCRIBED";
          v.classList.toggle("off",!ok);
          v.lastChild.textContent=ok?"ao vivo":"reconectando…";
        });
    }
  }

  async function carregarPedidos(){
    const {data,error}=await sb.from("pedidos").select(COLS).order("criado_em",{ascending:false}).limit(300);
    if(error){aviso(msgErro(error));return}
    const novosAgora=data.filter(p=>GRUPOS.novos.includes(p.status));
    if(conhecidos){
      const chegou=novosAgora.filter(p=>!conhecidos.has(p.numero));
      if(chegou.length)alertarNovo(chegou);
    }
    conhecidos=new Set(data.map(p=>p.numero));
    pedidos=data;
    desenhar();
    if(window.DIGADM.aoMudarPedidos)window.DIGADM.aoMudarPedidos(pedidos);
  }

  function contar(){
    const n=g=>pedidos.filter(p=>GRUPOS[g].includes(p.status)).length;
    const nn=n("novos"),na=n("andamento");
    $("nNovos").textContent=nn;$("nNovos").dataset.zero=String(nn===0);
    $("nAndamento").textContent=na;$("nAndamento").dataset.zero=String(na===0);
    $("nEntregues").textContent=n("entregues");$("nCancelados").textContent=n("cancelados");
    $("navNovos").textContent=nn;$("navNovos").hidden=nn===0;
    document.title=(nn?"("+nn+") ":"")+"DIG · Painel";
  }

  function telefone(t){
    const d=String(t||"").replace(/^55/,"");
    if(d.length===11)return "("+d.slice(0,2)+") "+d.slice(2,7)+"-"+d.slice(7);
    if(d.length===10)return "("+d.slice(0,2)+") "+d.slice(2,6)+"-"+d.slice(6);
    return d;
  }
  function quando(iso){
    return new Date(iso).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  }

  /* Mensagem pronta para o WhatsApp de acordo com a etapa do pedido (um toque, a loja só confere e envia). */
  function mensagemPronta(p,zap){
    const nome=(p.cliente_nome||"").trim().split(/\s+/)[0]||"";
    const oi=`Oi${nome?", "+nome:""}!`;
    const balcao=p.origem==="painel";
    const pronto=["Avisar que está pronto",`${oi} Seu pedido ${p.numero} está pronto pra retirar 🎉 Te esperamos!`];
    const M={
      "Aguardando aprovação":["Confirmar recebimento",`${oi} Recebemos seu pedido ${p.numero} 🧁 Já já confirmamos tudo por aqui.`],
      "Aprovado":balcao?pronto
                       :["Avisar aprovação",`${oi} Seu pedido ${p.numero} foi aprovado ✅ Total: ${R(p.total)}. Vamos começar a preparar com carinho!`],
      "Em preparo":balcao?pronto:["Avisar preparo",`${oi} Seu pedido ${p.numero} já está sendo preparado 🧁`],
      "Pronto para retirar":pronto,
      "Saiu para entrega":["Avisar saída",`${oi} Seu pedido ${p.numero} saiu para entrega 🛵 Logo chega aí!`],
      "Entregue":["Agradecer",`${oi} Obrigada pela preferência 💛 Esperamos que goste muito do pedido ${p.numero}! Qualquer coisa é só chamar.`]
    }[p.status];
    if(!M)return "";
    return `<div class="msg-pronta"><a class="btn claro" href="${zap}?text=${encodeURIComponent(M[1])}" target="_blank" rel="noopener noreferrer">💬 ${esc(M[0])}</a></div>`;
  }

  function cartao(p,novo){
    const canc=p.status==="Cancelado"||p.status==="Recusado";
    const classeBadge=canc?"cancel":p.status==="Entregue"?"ok":GRUPOS.novos.includes(p.status)?"aguardando":"";
    const end=[p.entrega_rua&&(p.entrega_rua+", "+(p.entrega_numero||"s/n")),p.entrega_complemento,p.entrega_bairro,p.entrega_cep&&("CEP "+p.entrega_cep.replace(/^(\d{5})(\d{3})$/,"$1-$2"))].filter(Boolean).join(" · ");
    const mapa=end?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(end):"";
    const zap=p.cliente_whatsapp?"https://wa.me/"+encodeURIComponent(p.cliente_whatsapp):"";
    const sp=situacaoPag(p);
    const botoes=(((p.origem==="painel"&&ACOES_PAINEL[p.status])||(p.tipo_entrega==="retirada"&&ACOES_RETIRADA[p.status])||ACOES[p.status])||[]).map(([st,txt,cls])=>`<button class="btn ${cls}" type="button" data-numero="${esc(p.numero)}" data-status="${esc(st)}">${esc(txt)}</button>`).join("");
    return `<article class="pc${novo?" novo":""}">
      <div class="pc-topo"><div><b>${esc(p.numero)}</b><small>${esc(quando(p.criado_em))}</small></div><span class="badge ${classeBadge}">${esc(p.status)}</span></div>
      <p class="selos"><span class="origem ${p.origem==="painel"?"origem-adm":"origem-site"}">${p.origem==="painel"?"👩‍🍳 Cadastrado pelo ADM":"🛒 Feito pelo cliente no site"}</span>${p.origem!=="painel"?`<span class="origem ${p.tipo_entrega==="retirada"?"tipo-ret":"tipo-ent"}">${p.tipo_entrega==="retirada"?"🏠 Retirar no local":"🛵 Entrega"}</span>`:""}</p>
      ${p.data_especifica&&p.para_quando?`<p class="data-esp">📅 ${p.origem==="painel"?"Retirada/entrega":"Data específica"}: ${esc(p.para_quando)}</p>`:""}
      <div class="pc-bloco"><span class="rot">Cliente</span>${esc(p.cliente_nome||"— (pedido antigo, sem dados)")}
        ${zap?`<br><a href="${zap}" target="_blank" rel="noopener noreferrer">WhatsApp ${esc(telefone(p.cliente_whatsapp))}</a>${p.aceita_whatsapp||p.origem==="painel"?"":" <small>(não quer mensagens automáticas)</small>"}`:""}</div>
      ${end?`<div class="pc-bloco"><span class="rot">Entrega</span>${esc(end)}<br><a href="${mapa}" target="_blank" rel="noopener noreferrer">Abrir no mapa</a></div>`:""}
      <div class="pc-itens">${esc(String(p.itens||"").split("; ").join("\n"))}</div>
      <div class="pc-total"><span>${esc(p.pagamento||"")}${p.cupom?` · cupom ${esc(p.cupom)} (−${R(p.desconto)})`:""}${p.entrega_km!==null&&p.entrega_km!==undefined?` · entrega ${Number(p.taxa_entrega)>0?R(p.taxa_entrega):"grátis"} (${Number(p.entrega_km).toLocaleString("pt-BR",{maximumFractionDigits:1})} km)`:""}</span><b>${R(p.total)}</b></div>
      ${p.observacao?`<p class="pc-obs">📝 ${esc(p.observacao)}</p>`:""}
      ${sp&&!canc?`<div class="pag pag-${sp}">
        <span>${sp==="pago"?"✓ Pago":sp==="atrasado"?`⚠ Pagamento atrasado · era ${esc(dataBR(p.pag_vencimento))}`:`⏳ Pagamento pendente · combinado ${esc(dataBR(p.pag_vencimento))}`}</span>
        ${sp!=="pago"?`<div class="pag-acoes"><button class="btn" type="button" data-pago="${esc(p.numero)}">Marcar como pago</button>${zap?`<a class="btn claro" href="${zap}?text=${encodeURIComponent(`Oi, ${p.cliente_nome||""}! Passando para lembrar do pagamento do pedido ${p.numero}, de ${R(p.total)}, combinado para ${dataBR(p.pag_vencimento)}. Obrigada! 🧁`)}" target="_blank" rel="noopener noreferrer">Lembrar no WhatsApp</a>`:""}</div>`:""}
      </div>`:""}
      ${zap&&!canc?mensagemPronta(p,zap):""}
      ${botoes?`<div class="pc-acoes">${botoes}</div>`:""}
      <details class="hist" data-hist="${esc(p.numero)}"><summary>Histórico</summary><ol class="hist-lista"><li class="hist-vazio">Carregando…</li></ol></details>
    </article>`;
  }

  let recemChegados=new Set();
  function desenhar(){
    contar();
    const ar=aReceber(),atr=ar.filter(p=>situacaoPag(p)==="atrasado");
    const faixa=$("faixaReceber");
    if(faixa){faixa.hidden=!ar.length;faixa.classList.toggle("tem-atraso",!!atr.length);faixa.classList.toggle("on",aba==="receber");
      $("faixaReceberTxt").innerHTML=ar.length?`<b>A receber: ${R(ar.reduce((s,p)=>s+Number(p.total),0))}</b><small>${ar.length} ${ar.length===1?"pedido":"pedidos"}${atr.length?` · <em>${atr.length} ${atr.length===1?"atrasado":"atrasados"}</em>`:""}</small>`:""}
    if(aba==="receber"&&!ar.length)aba="novos";
    const lista=aba==="receber"?ar.slice().sort((a,b)=>String(a.pag_vencimento).localeCompare(String(b.pag_vencimento))):pedidos.filter(p=>GRUPOS[aba].includes(p.status));
    const vazio={novos:"Nenhum pedido novo. Os novos aparecem aqui na hora.",andamento:"Nenhum pedido em andamento.",entregues:"Nenhum pedido entregue ainda.",cancelados:"Nenhum pedido cancelado ou recusado.",receber:"Nenhum pagamento pendente."}[aba];
    $("listaPedidos").innerHTML=lista.length?lista.map(p=>cartao(p,recemChegados.has(p.numero))).join(""):`<p class="vazio">${vazio}</p>`;
    recemChegados.clear();
  }

  document.querySelector(".abas-adm").addEventListener("click",e=>{
    const b=e.target.closest("[data-aba]");if(!b)return;
    aba=b.dataset.aba;
    document.querySelectorAll("#vPedidos .abas-adm button").forEach(x=>{x.classList.toggle("on",x===b);x.setAttribute("aria-selected",String(x===b))});
    desenhar();
  });

  /* Histórico do pedido: carrega só quando a pessoa abre */
  const AUTOR={adm:"ADM",cliente:"Cliente (site)",sistema:"Sistema"};
  $("listaPedidos").addEventListener("toggle",async e=>{
    const d=e.target;if(!d.matches||!d.matches("details[data-hist]")||!d.open)return;
    const ol=d.querySelector(".hist-lista");
    const {data,error}=await sb.rpc("admin_historico",{p_numero:d.dataset.hist});
    if(error){ol.innerHTML=`<li class="hist-vazio">${esc(msgErro(error))}</li>`;return}
    ol.innerHTML=data.length?data.map(h=>`<li><time>${esc(quando(h.quando))}</time><b>${esc(AUTOR[h.autor]||h.autor)}</b> · ${esc(h.acao)}${h.de||h.para?`: ${h.de?`${esc(h.de)} → `:""}${esc(h.para||"")}`:""}</li>`).join(""):`<li class="hist-vazio">Sem registros.</li>`;
  },true);
  $("faixaReceber").addEventListener("click",()=>{
    aba=aba==="receber"?"novos":"receber";
    document.querySelectorAll("#vPedidos .abas-adm button").forEach(x=>{const on=x.dataset.aba===aba;x.classList.toggle("on",on);x.setAttribute("aria-selected",String(on))});
    desenhar();
  });
  $("bNovoPedido").addEventListener("click",()=>{if(window.DIGADM.novoPedido)window.DIGADM.novoPedido()});
  $("listaPedidos").addEventListener("click",async e=>{
    const bp=e.target.closest("[data-pago]");
    if(bp){
      const p=pedidos.find(x=>x.numero===bp.dataset.pago);
      if(!p||!confirm(`Confirmar que ${p.cliente_nome||"o cliente"} pagou ${R(p.total)} do pedido ${p.numero}?`))return;
      bp.disabled=true;
      const {data,error}=await sb.rpc("admin_marcar_pago",{p_numero:p.numero,p_pago:true});
      if(error){bp.disabled=false;return aviso(msgErro(error))}
      toast(data==="pago"?`💰 Pagamento do pedido ${p.numero} recebido!`:"Pedido não encontrado.");
      return carregarPedidos();
    }
    const b=e.target.closest("[data-status]");if(!b)return;
    const numero=b.dataset.numero,status=b.dataset.status;
    if((status==="Recusado"||status==="Cancelado")&&!confirm(`${status==="Recusado"?"Recusar":"Cancelar"} o pedido ${numero}? O cupom usado volta a ficar disponível.`))return;
    const grupo=b.parentElement;grupo.querySelectorAll("button").forEach(x=>x.disabled=true);
    const {data,error}=await sb.rpc("admin_mudar_status",{p_numero:numero,p_status:status});
    if(error){grupo.querySelectorAll("button").forEach(x=>x.disabled=false);return aviso(msgErro(error))}
    if(data==="transicao_invalida"){toast("Esse pedido já mudou de status. Atualizando…")}
    else if(data==="nao_encontrado"){toast("Pedido não encontrado.")}
    else{
      toast(`Pedido ${numero}: ${data}`);
      /* o cartão sai deslizando antes de a lista atualizar */
      const card=b.closest(".pc");
      if(card&&document.documentElement.classList.contains("anim")){
        card.style.height=card.offsetHeight+"px";void card.offsetHeight;card.classList.add("sai");
        await new Promise(r=>setTimeout(r,420));
      }
    }
    carregarPedidos();
  });

  /* ---------- alerta de pedido novo ---------- */
  let audio=null;
  function prepararSom(){
    try{if(!audio)audio=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==="suspended")audio.resume()}catch(_){}
  }
  function bip(){
    if(!audio)return;
    try{
      [0,.18].forEach(t=>{
        const o=audio.createOscillator(),g=audio.createGain();
        o.frequency.value=880;o.connect(g);g.connect(audio.destination);
        g.gain.setValueAtTime(.0001,audio.currentTime+t);
        g.gain.exponentialRampToValueAtTime(.25,audio.currentTime+t+.02);
        g.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+t+.15);
        o.start(audio.currentTime+t);o.stop(audio.currentTime+t+.16);
      });
    }catch(_){}
  }
  function alertarNovo(chegou){
    const n=chegou.length;
    toast(n===1?"🔔 Novo pedido chegou!":`🔔 ${n} novos pedidos!`);
    bip();
    if(navigator.vibrate)navigator.vibrate([120,80,120]);
    chegou.forEach(p=>recemChegados.add(p.numero));
  }

  /* ---------- configuração da loja ---------- */
  async function carregarConfig(){
    const {data,error}=await sb.from("config_loja").select("modo,prazo_texto,aceita_data_especifica").eq("id",1).single();
    if(error||!data)return;
    $("cfgModo").value=data.modo;$("cfgPrazo").value=data.prazo_texto;$("cfgData").checked=!!data.aceita_data_especifica;
  }
  $("formConfig").addEventListener("submit",async e=>{
    e.preventDefault();$("cfgMsg").textContent="";
    ocupado(e.target,true);
    const {error}=await sb.rpc("admin_salvar_config",{p_modo:$("cfgModo").value,p_prazo_texto:$("cfgPrazo").value,p_aceita_data_especifica:$("cfgData").checked});
    ocupado(e.target,false);
    $("cfgMsg").textContent=error?msgErro(error):"✅ Configuração salva. O site já mostra a nova regra.";
    $("cfgMsg").style.color=error?"var(--erro)":"var(--ok)";
  });

  /* Atualiza ao voltar para o app e a cada minuto (reserva caso o tempo real caia). */
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!$("telaPainel").hidden)carregarPedidos()});
  setInterval(()=>{if(document.visibilityState==="visible"&&!$("telaPainel").hidden)carregarPedidos()},60000);

  /* Mostrar/ocultar senha (o ADM confere o que digitou) */
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-olho]");if(!b)return;
    const inp=$(b.dataset.olho);const ver=inp.type==="password";
    inp.type=ver?"text":"password";
    b.setAttribute("aria-pressed",String(ver));b.setAttribute("aria-label",ver?"Ocultar senha":"Mostrar senha");
    inp.focus({preventScroll:true});
  });
  /* Ao enviar, a senha volta a ficar oculta */
  document.addEventListener("submit",()=>{document.querySelectorAll("[data-olho]").forEach(b=>{$(b.dataset.olho).type="password";b.setAttribute("aria-pressed","false");b.setAttribute("aria-label","Mostrar senha")})},true);

  /* Peças compartilhadas com gestao.js */
  window.DIGADM=Object.assign(window.DIGADM||{},{SB_URL,SB_KEY,sb,$,esc,R,toast,aviso,msgErro,ocupado,irPedidos:()=>{},recarregarPedidos:()=>carregarPedidos()});

  fluxo();
})();
