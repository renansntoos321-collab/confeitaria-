/* Painel do ADM — gestão: resumo de vendas, cardápio (com receita e custo), custos
   (ingredientes e despesas) e cupons. Quem decide o acesso é o banco (RLS + eh_admin);
   esta página só mostra e envia o que o banco libera. */
(function(){
  const A=window.DIGADM;
  const {sb,$,esc,toast,msgErro}=A;
  const BRL=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
  const R=v=>BRL.format(Number(v)||0);
  const N=(v,d=0)=>Number(v||0).toLocaleString("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d});
  const MESES=["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
  const MES_CURTO=["jan","fev","mar","abr","mai","jun","jul","ago","set","out","nov","dez"];
  const CAT_DESP=["Ingredientes","Embalagens","Gás e energia","Entrega","Equipamentos","Divulgação","Outros"];
  const calmo=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const num=v=>{const n=parseFloat(String(v??"").replace(/\./g,"").replace(",","."));return Number.isFinite(n)?n:NaN};
  /* aceita "7", "7,50", "1.234,56" e também "7.5" vindo de teclado numérico */
  const dinheiro=v=>{const t=String(v??"").trim();if(/^\d+\.\d{1,2}$/.test(t))return parseFloat(t);return num(t)};
  const qtdNum=v=>{const t=String(v??"").trim();if(/^\d+\.(\d{1,2}|\d{4,})$/.test(t))return parseFloat(t);return num(t)};
  const hojeSP=()=>{const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());return p};

  let vista="resumo",ref=null,refDesp=null,dash=null,produtos=[],custos={},ingredientes=[],receitas=[],cupons=[],despesas=[];
  const ultimo={};

  /* ---------- navegação ---------- */
  function ir(v,sub){
    vista=v;
    document.querySelectorAll(".vista").forEach(s=>s.hidden=s.dataset.vista!==v);
    document.querySelectorAll(".nav-adm [data-ir]").forEach(b=>{const on=b.dataset.ir===v;b.classList.toggle("on",on);b.setAttribute("aria-current",on?"page":"false")});
    if(v==="custos"&&sub)subCustos(sub);
    scrollTo({top:0,behavior:calmo?"auto":"smooth"});
    carregarVista(v);
  }
  function carregarVista(v){
    if(v==="resumo")carregarResumo();
    else if(v==="cardapio")carregarCardapio();
    else if(v==="custos"){carregarIngredientes();carregarDespesas()}
    else if(v==="cupons")carregarCupons();
    else if(v==="loja")carregarEntrega();
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-ir]");if(!b||!$("telaPainel")||$("telaPainel").hidden)return;
    ir(b.dataset.ir,b.dataset.sub);
  });
  $("bLoja").addEventListener("click",()=>ir("loja"));

  /* ---------- folha (formulário em tela cheia no celular) ---------- */
  const folha=$("folha");
  function abrirFolha(titulo,html,aoAbrir){
    /* troca o corpo por um elemento novo: os ouvintes do formulário anterior somem junto */
    const velho=$("folhaCorpo"),corpo=velho.cloneNode(false);velho.replaceWith(corpo);
    $("folhaTitulo").textContent=titulo;corpo.innerHTML=html;
    if(typeof folha.showModal==="function")folha.showModal();else folha.setAttribute("open","");
    document.body.classList.add("folha-aberta");
    if(aoAbrir)aoAbrir($("folhaCorpo"));
  }
  function fecharFolha(){if(folha.open){if(typeof folha.close==="function")folha.close();else folha.removeAttribute("open")}}
  folha.addEventListener("close",()=>{document.body.classList.remove("folha-aberta");$("folhaCorpo").innerHTML=""});
  folha.addEventListener("click",e=>{if(e.target===folha)fecharFolha()});
  function erroForm(form,txt){const p=form.querySelector(".erro-form");if(p){p.textContent=txt||"";p.hidden=!txt}}

  /* ---------- números animados ---------- */
  function contar(el,alvo,fmt){
    const de=Number(el.dataset.valor||0);el.dataset.valor=String(alvo);
    if(calmo||de===alvo){el.textContent=fmt(alvo);return}
    const t0=performance.now(),dur=900;
    const passo=t=>{const k=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-k,3);el.textContent=fmt(de+(alvo-de)*e);if(k<1)requestAnimationFrame(passo)};
    requestAnimationFrame(passo);
  }
  function delta(el,atual,antes,rotulo){
    el.classList.remove("sobe","desce","neutro");
    if(!antes&&!atual){el.textContent="";return}
    if(!antes){el.className="delta neutro";el.textContent="Primeiro período com vendas";return}
    const p=(atual-antes)/antes*100;
    const sobe=p>=0;
    el.className="delta "+(Math.abs(p)<0.5?"neutro":sobe?"sobe":"desce");
    el.textContent=(Math.abs(p)<0.5?"= ":sobe?"▲ ":"▼ ")+N(Math.abs(p),Math.abs(p)<10?1:0)+"% "+rotulo;
  }

  /* ================= RESUMO ================= */
  function refAtual(){const [a,m]=hojeSP().split("-");return {ano:+a,mes:+m}}
  function moverMes(r,d){let m=r.mes+d,a=r.ano;if(m<1){m=12;a--}if(m>12){m=1;a++}return {ano:a,mes:m}}
  document.querySelectorAll("[data-mes]").forEach(b=>b.addEventListener("click",()=>{
    const novo=moverMes(ref,+b.dataset.mes),h=refAtual();
    if(novo.ano*12+novo.mes>h.ano*12+h.mes)return;
    ref=novo;carregarResumo();
  }));

  async function carregarResumo(){
    if(!ref)ref=refAtual();
    const h=refAtual();
    $("mesNome").textContent=MESES[ref.mes-1].replace(/^./,c=>c.toUpperCase())+(ref.ano!==h.ano?" "+ref.ano:"");
    document.querySelector('[data-mes="1"]').disabled=ref.ano===h.ano&&ref.mes===h.mes;
    const {data,error}=await sb.rpc("admin_dashboard",{p_ano:ref.ano,p_mes:ref.mes});
    if(error)return toast(msgErro(error));
    dash=data;desenharResumo();
  }

  function desenharResumo(){
    const r=dash.resumo,m=r.mes,ma=r.mes_anterior,a=r.ano,aa=r.ano_anterior_parcial;
    const nomeMes=MESES[ref.mes-1],nomeAnt=MESES[(ref.mes+10)%12];
    const lucro=x=>x.faturamento-x.custo_produtos-x.despesas;
    $("hFatRot").textContent="Faturamento de "+nomeMes;
    contar($("hFat"),m.faturamento,R);
    delta($("hFatDelta"),m.faturamento,ma.faturamento,"vs "+nomeAnt);
    $("hFatInfo").textContent=m.pedidos?`${m.pedidos} ${m.pedidos===1?"pedido":"pedidos"} · ticket médio ${R(m.faturamento/m.pedidos)}`:"Nenhuma venda aprovada neste mês ainda.";

    const lm=lucro(m);
    contar($("tLucro"),lm,R);$("tLucro").classList.toggle("neg",lm<0);
    $("tLucroSub").textContent=m.faturamento?`margem de ${N(lm/m.faturamento*100)}%`:"—";
    contar($("tCusto"),m.custo_produtos,R);
    $("tCustoSub").textContent=m.faturamento?`${N(m.custo_produtos/m.faturamento*100)}% do faturamento`:"ingredientes usados";
    contar($("tDesp"),m.despesas,R);
    contar($("tPed"),m.pedidos,v=>N(Math.round(v)));
    $("tPedSub").textContent=ma.pedidos?`${ma.pedidos} em ${nomeAnt}`:"vendas aprovadas";
    const nc=m.cancelados||0,tot=m.pedidos+nc;
    contar($("tCanc"),nc,v=>N(Math.round(v)));$("tCanc").classList.toggle("neg",nc>0);
    $("tCancSub").textContent=nc?`${R(m.valor_cancelado)} · ${N(nc/tot*100)}% dos pedidos`:"nenhum neste mês";
    contar($("tTicket"),m.pedidos?m.faturamento/m.pedidos:0,R);
    $("tTicketSub").textContent=ma.pedidos?`${R(ma.faturamento/ma.pedidos)} em ${nomeAnt}`:"por pedido aprovado";

    const ag=dash.aguardando||0,call=$("callAguardando");
    call.hidden=!ag;call.textContent=ag?`🔔 ${ag} ${ag===1?"pedido aguardando":"pedidos aguardando"} sua aprovação →`:"";
    $("dicaReceita").hidden=!(m.faturamento>0&&m.custo_produtos===0);

    contar($("aFat"),a.faturamento,R);
    delta($("aFatDelta"),a.faturamento,aa.faturamento,"vs mesmo período de "+(ref.ano-1));
    const la=lucro(a);
    contar($("aLucro"),la,R);$("aLucro").classList.toggle("neg",la<0);
    $("aLucroSub").textContent=a.faturamento?`margem de ${N(la/a.faturamento*100)}% · ${a.pedidos} pedidos`:"—";

    desenharGrafico(dash.serie||[]);
    const top=dash.top||[],max=Math.max(1,...top.map(t=>t.qtd));
    $("topLista").innerHTML=top.length?top.map(t=>`<li><span class="top-nome">${esc(t.nome)}</span><span class="top-barra"><i style="--w:${(t.qtd/max*100).toFixed(1)}%"></i></span><b>${N(t.qtd)} un.</b></li>`).join(""):`<li class="vazio-mini">Sem vendas aprovadas neste mês.</li>`;
    animarEntrada("#vResumo .anima");
  }

  function animarEntrada(sel){
    if(calmo)return;
    document.querySelectorAll(sel).forEach((el,i)=>{el.classList.remove("entrou");void el.offsetWidth;el.style.setProperty("--atraso",(i*60)+"ms");el.classList.add("entrou")});
  }

  /* Gráfico de colunas (uma série): o mês escolhido fica mais escuro; toque/hover mostra o valor. */
  function desenharGrafico(serie){
    const el=$("grafico"),W=Math.max(300,el.clientWidth||320),H=190,pe=44,pd=8,pt=14,pb=26;
    const max=Math.max(...serie.map(s=>s.faturamento),0);
    const teto=max>0?escalaBonita(max):100;
    const largura=(W-pe-pd)/serie.length,barra=Math.min(24,largura*0.62);
    const y=v=>pt+(H-pt-pb)*(1-v/teto);
    const marcas=[0,teto/2,teto];
    const selec=`${ref.ano}-${String(ref.mes).padStart(2,"0")}`;
    let svg=`<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" aria-hidden="true">`;
    marcas.forEach(v=>{svg+=`<line x1="${pe}" x2="${W-pd}" y1="${y(v)}" y2="${y(v)}" class="g-grade"/><text x="${pe-6}" y="${y(v)+4}" class="g-eixo" text-anchor="end">${eixo(v)}</text>`});
    serie.forEach((s,i)=>{
      const [a,m]=s.mes.split("-").map(Number),cx=pe+largura*i+largura/2,h=(H-pt-pb)-(y(s.faturamento)-pt);
      const top=y(s.faturamento),r=Math.min(4,h);
      const caminho=h>0?`M${cx-barra/2},${H-pb} V${top+r} Q${cx-barra/2},${top} ${cx-barra/2+r},${top} H${cx+barra/2-r} Q${cx+barra/2},${top} ${cx+barra/2},${top+r} V${H-pb} Z`:"";
      const on=s.mes===selec;
      svg+=`<g class="g-col${on?" on":""}" data-i="${i}">`+
        `<rect x="${pe+largura*i}" y="${pt}" width="${largura}" height="${H-pt-pb}" class="g-alvo"/>`+
        (caminho?`<path d="${caminho}" class="g-barra" style="--d:${i*35}ms"/>`:"")+
        `<text x="${cx}" y="${H-8}" class="g-mes" text-anchor="middle">${MES_CURTO[m-1]}</text></g>`;
    });
    svg+=`<line x1="${pe}" x2="${W-pd}" y1="${H-pb}" y2="${H-pb}" class="g-base"/></svg><div class="g-dica" hidden></div>`;
    el.innerHTML=svg;
    el.setAttribute("aria-label","Faturamento dos últimos 12 meses: "+serie.map(s=>{const [a,m]=s.mes.split("-");return MESES[m-1]+" de "+a+" "+R(s.faturamento)}).join("; "));
    const dica=el.querySelector(".g-dica");
    const mostrarDica=g=>{
      el.querySelectorAll(".g-col").forEach(x=>x.classList.toggle("foco",x===g));
      if(!g){dica.hidden=true;return}
      const s=serie[+g.dataset.i],[a,m]=s.mes.split("-").map(Number);
      dica.innerHTML=`<b>${MESES[m-1]} ${a}</b><span>${R(s.faturamento)}</span><small>${s.pedidos} ${s.pedidos===1?"pedido":"pedidos"}</small>`;
      dica.hidden=false;
      const bx=g.getBoundingClientRect(),cx=el.getBoundingClientRect();
      const x=Math.min(cx.width-dica.offsetWidth-4,Math.max(4,bx.left-cx.left+bx.width/2-dica.offsetWidth/2));
      dica.style.left=x+"px";
    };
    el.querySelectorAll(".g-col").forEach(g=>{
      g.addEventListener("pointerenter",()=>mostrarDica(g));
      g.addEventListener("click",()=>mostrarDica(g));
    });
    el.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse")mostrarDica(null)});
    $("tabelaGraf").innerHTML=`<table class="tabela"><thead><tr><th>Mês</th><th>Pedidos</th><th>Faturamento</th></tr></thead><tbody>${serie.slice().reverse().map(s=>{const [a,m]=s.mes.split("-");return `<tr><td>${MESES[m-1]} ${a}</td><td>${s.pedidos}</td><td>${R(s.faturamento)}</td></tr>`}).join("")}</tbody></table>`;
  }
  function escalaBonita(v){const p=Math.pow(10,Math.floor(Math.log10(v))),f=v/p;return (f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
  function eixo(v){return v>=1000?"R$"+N(v/1000,v%1000?1:0)+" mil":"R$"+N(v)}
  $("bTabela").addEventListener("click",e=>{
    const ver=$("tabelaGraf").hidden;$("tabelaGraf").hidden=!ver;$("grafico").hidden=ver;
    e.target.textContent=ver?"Ver gráfico":"Ver tabela";e.target.setAttribute("aria-pressed",String(ver));
  });
  let tRedim;addEventListener("resize",()=>{clearTimeout(tRedim);tRedim=setTimeout(()=>{if(dash&&vista==="resumo")desenharGrafico(dash.serie||[])},200)});

  /* ================= CARDÁPIO ================= */
  async function carregarCardapio(){
    const [p,c,i,r]=await Promise.all([
      sb.from("produtos").select("id,nome,descricao,preco,emoji,categoria,imagem,ativo,desconto_qtd_min,desconto_qtd_percentual,rendimento").order("categoria").order("nome"),
      sb.rpc("admin_custos_produtos"),
      sb.from("ingredientes").select("id,nome,unidade,embalagem_qtd,embalagem_preco").order("nome"),
      sb.from("receita_itens").select("produto_id,ingrediente_id,quantidade"),
    ]);
    const erro=p.error||c.error||i.error||r.error;if(erro)return toast(msgErro(erro));
    produtos=p.data;ingredientes=i.data;receitas=r.data;
    custos={};c.data.forEach(x=>custos[x.produto_id]=x);
    desenharCardapio();
  }
  function margemInfo(preco,custo){
    if(!custo)return {cls:"sem",txt:"sem receita"};
    const mg=preco>0?(preco-custo)/preco*100:-100;
    return {cls:mg>=50?"boa":mg>=25?"media":"baixa",txt:`margem ${N(mg)}%`,mg};
  }
  function desenharCardapio(){
    const lista=$("listaProdutos");
    if(!produtos.length){lista.innerHTML=`<p class="vazio">Nenhum doce cadastrado. Toque em “+ Novo doce”.</p>`;return}
    lista.innerHTML=produtos.map(p=>{
      const c=custos[p.id]||{},cu=Number(c.custo_unitario||0),mi=margemInfo(Number(p.preco),cu);
      const foto=p.imagem&&p.imagem.startsWith("https://")?`<img src="${esc(p.imagem)}" alt="" loading="lazy">`:`<span class="foto-vazia" aria-hidden="true">${esc(p.emoji||"🍬")}</span>`;
      return `<article class="prod${p.ativo?"":" inativo"} anima">
        <div class="prod-foto">${foto}</div>
        <div class="prod-info">
          <small>${esc(p.categoria)}</small><b>${esc(p.nome)}</b>
          <div class="prod-precos"><span class="preco">${R(p.preco)}</span><span class="custo">custo ${cu?R(cu):"—"}</span></div>
          <span class="margem ${mi.cls}">${mi.cls==="baixa"?"⚠ ":mi.cls==="boa"?"✓ ":""}${esc(mi.txt)}</span>
        </div>
        <div class="prod-acoes">
          <label class="chave" title="Aparece no site"><input type="checkbox" data-ativo="${p.id}" ${p.ativo?"checked":""}><span></span><em>${p.ativo?"No site":"Oculto"}</em></label>
          <button class="btn claro" type="button" data-editar="${p.id}">Editar</button>
        </div>
      </article>`}).join("");
    animarEntrada("#listaProdutos .anima");
  }
  $("listaProdutos").addEventListener("change",async e=>{
    const t=e.target.closest("[data-ativo]");if(!t)return;
    const id=+t.dataset.ativo,ativo=t.checked;t.disabled=true;
    const {error}=await sb.from("produtos").update({ativo}).eq("id",id);
    t.disabled=false;
    if(error){t.checked=!ativo;return toast(msgErro(error))}
    const p=produtos.find(x=>x.id===id);if(p)p.ativo=ativo;
    toast(ativo?"Doce visível no site.":"Doce oculto do site.");desenharCardapio();
  });
  $("listaProdutos").addEventListener("click",e=>{const b=e.target.closest("[data-editar]");if(b)editarProduto(produtos.find(p=>p.id===+b.dataset.editar))});
  $("bNovoProduto").addEventListener("click",async()=>{if(!ingredientes.length&&!produtos.length)await carregarCardapio();editarProduto(null)});

  const UNI={g:"g",ml:"ml",un:"un."};
  const custoIng=(ing,qtd)=>ing?qtd*Number(ing.embalagem_preco)/Number(ing.embalagem_qtd):0;

  function editarProduto(p){
    const novo=!p;p=p||{nome:"",descricao:"",preco:"",categoria:"",imagem:"",ativo:true,desconto_qtd_min:null,desconto_qtd_percentual:0,rendimento:1,emoji:"🍬"};
    const linhas=novo?[]:receitas.filter(r=>r.produto_id===p.id).map(r=>({ing:r.ingrediente_id,qtd:Number(r.quantidade)}));
    const cats=[...new Set(produtos.map(x=>x.categoria))];
    abrirFolha(novo?"Novo doce":"Editar doce",`
      <form id="fProduto" class="form-adm" novalidate>
        <div class="foto-campo">
          <div class="foto-previa" id="fpPrevia">${p.imagem?`<img src="${esc(p.imagem)}" alt="">`:`<span>${esc(p.emoji||"🍬")}</span>`}</div>
          <div><label class="btn claro" for="fpArquivo">📷 ${p.imagem?"Trocar foto":"Escolher foto"}</label>
          <input type="file" id="fpArquivo" accept="image/*" class="sr">
          ${p.imagem?`<button type="button" class="link" id="fpTirar">Remover foto</button>`:""}
          <p class="mini">A foto é reduzida automaticamente antes de enviar.</p></div>
        </div>
        <label for="fpNome">Nome</label><input id="fpNome" maxlength="60" required value="${esc(p.nome)}">
        <label for="fpDesc">Descrição</label><input id="fpDesc" maxlength="200" value="${esc(p.descricao||"")}">
        <div class="linha2">
          <div><label for="fpCat">Categoria</label><input id="fpCat" list="fpCats" maxlength="30" required value="${esc(p.categoria)}"><datalist id="fpCats">${cats.map(c=>`<option value="${esc(c)}">`).join("")}</datalist></div>
          <div><label for="fpPreco">Preço de venda (R$)</label><input id="fpPreco" inputmode="decimal" required value="${p.preco!==""?N(p.preco,2):""}" placeholder="0,00"></div>
        </div>
        <details class="det"${p.desconto_qtd_min?" open":""}><summary>Desconto por quantidade</summary>
          <div class="linha2">
            <div><label for="fpDMin">A partir de (unidades)</label><input id="fpDMin" inputmode="numeric" value="${p.desconto_qtd_min||""}" placeholder="ex.: 5"></div>
            <div><label for="fpDPct">Desconto (%)</label><input id="fpDPct" inputmode="decimal" value="${p.desconto_qtd_percentual&&Number(p.desconto_qtd_percentual)>0?N(p.desconto_qtd_percentual,0):""}" placeholder="ex.: 10"></div>
          </div>
        </details>

        <div class="receita">
          <p class="caixa-titulo">Receita e custo</p>
          ${ingredientes.length?"":`<p class="dica">Você ainda não cadastrou ingredientes. Cadastre em <b>Custos → Ingredientes</b> (ex.: farinha, R$ 7 por 1 kg) e volte aqui.</p>`}
          <label for="fpRend">Essa receita rende quantas unidades?</label>
          <input id="fpRend" inputmode="numeric" value="${p.rendimento||1}">
          <div id="fpLinhas"></div>
          ${ingredientes.length?`<button type="button" class="btn claro" id="fpMais">+ Ingrediente na receita</button>`:""}
          <div class="calc" id="fpCalc"></div>
        </div>

        <label class="opcao"><input type="checkbox" id="fpAtivo" ${p.ativo?"checked":""}><span>Mostrar no site</span></label>
        <p class="erro-form" role="alert" hidden></p>
        <div class="form-acoes">
          <button class="btn" type="submit">Salvar</button>
          ${novo?"":`<button class="btn claro perigo" type="button" id="fpApagar">Apagar doce</button>`}
        </div>
      </form>`,corpo=>{
      let arquivo=null,tirarFoto=false;
      const desenharLinhas=()=>{
        $("fpLinhas").innerHTML=linhas.map((l,i)=>{
          const ing=ingredientes.find(x=>x.id===l.ing);
          return `<div class="rl"><select data-l="${i}" aria-label="Ingrediente">${ingredientes.map(x=>`<option value="${x.id}"${x.id===l.ing?" selected":""}>${esc(x.nome)}</option>`).join("")}</select>
            <div class="rl-qtd"><input data-q="${i}" inputmode="decimal" value="${l.qtd?N(l.qtd,l.qtd%1?2:0):""}" placeholder="qtd" aria-label="Quantidade usada"><span>${ing?UNI[ing.unidade]:""}</span></div>
            <span class="rl-custo">${R(custoIng(ing,l.qtd||0))}</span>
            <button type="button" class="icone-s" data-x="${i}" aria-label="Tirar ingrediente">✕</button></div>`}).join("");
        calcular();
      };
      const calcular=()=>{
        const lote=linhas.reduce((s,l)=>s+custoIng(ingredientes.find(x=>x.id===l.ing),l.qtd||0),0);
        const rend=Math.max(1,parseInt($("fpRend").value)||1),un=lote/rend,preco=dinheiro($("fpPreco").value)||0;
        const mi=margemInfo(preco,un);
        $("fpCalc").innerHTML=lote?`<div><span>Custo da receita</span><b>${R(lote)}</b></div><div><span>Custo por unidade</span><b>${R(un)}</b></div><div><span>Lucro por unidade</span><b class="${preco-un<0?"neg":""}">${R(preco-un)}</b></div><div><span>Margem</span><b class="margem ${mi.cls}">${mi.cls==="sem"?"—":N(mi.mg)+"%"}</b></div>`:`<p class="mini">Adicione os ingredientes para ver o custo por unidade.</p>`;
      };
      desenharLinhas();
      corpo.addEventListener("input",e=>{
        if(e.target.dataset.q!==undefined){linhas[+e.target.dataset.q].qtd=qtdNum(e.target.value)||0;const ing=ingredientes.find(x=>x.id===linhas[+e.target.dataset.q].ing);e.target.closest(".rl").querySelector(".rl-custo").textContent=R(custoIng(ing,linhas[+e.target.dataset.q].qtd));calcular()}
        if(e.target.id==="fpRend"||e.target.id==="fpPreco")calcular();
      });
      corpo.addEventListener("change",e=>{
        if(e.target.dataset.l!==undefined){linhas[+e.target.dataset.l].ing=+e.target.value;desenharLinhas()}
        if(e.target.id==="fpArquivo"&&e.target.files[0]){
          arquivo=e.target.files[0];tirarFoto=false;
          $("fpPrevia").innerHTML=`<img src="${URL.createObjectURL(arquivo)}" alt="">`;
        }
      });
      corpo.addEventListener("click",async e=>{
        if(e.target.id==="fpMais"){const usado=new Set(linhas.map(l=>l.ing));const livre=ingredientes.find(x=>!usado.has(x.id))||ingredientes[0];linhas.push({ing:livre.id,qtd:0});desenharLinhas();const q=corpo.querySelector(`[data-q="${linhas.length-1}"]`);if(q)q.focus()}
        if(e.target.dataset.x!==undefined){linhas.splice(+e.target.dataset.x,1);desenharLinhas()}
        if(e.target.id==="fpTirar"){tirarFoto=true;arquivo=null;$("fpPrevia").innerHTML=`<span>${esc(p.emoji||"🍬")}</span>`;e.target.remove()}
        if(e.target.id==="fpApagar"){
          if(!confirm(`Apagar “${p.nome}”? Se quiser só esconder do site, desligue “Mostrar no site”. Pedidos antigos continuam salvos.`))return;
          const {error}=await sb.from("produtos").delete().eq("id",p.id);
          if(error)return erroForm($("fProduto"),msgErro(error));
          fecharFolha();toast("Doce apagado.");carregarCardapio();
        }
      });
      $("fProduto").addEventListener("submit",async e=>{
        e.preventDefault();const f=e.target;erroForm(f,"");
        const dados={
          nome:$("fpNome").value.trim(),descricao:$("fpDesc").value.trim(),categoria:$("fpCat").value.trim(),
          preco:dinheiro($("fpPreco").value),ativo:$("fpAtivo").checked,
          rendimento:parseInt($("fpRend").value)||1,
          desconto_qtd_min:$("fpDMin").value.trim()?parseInt($("fpDMin").value):null,
          desconto_qtd_percentual:$("fpDPct").value.trim()?num($("fpDPct").value):0,
        };
        if(!dados.nome)return erroForm(f,"Informe o nome do doce.");
        if(!dados.categoria)return erroForm(f,"Informe a categoria (ex.: Brownies).");
        if(!(dados.preco>=0))return erroForm(f,"Preço inválido. Use, por exemplo, 12,50.");
        if(dados.rendimento<1||dados.rendimento>1000)return erroForm(f,"O rendimento deve ser de 1 a 1000 unidades.");
        if(dados.desconto_qtd_min!==null&&!(dados.desconto_qtd_min>=2))return erroForm(f,"O desconto por quantidade vale a partir de 2 unidades.");
        if(!(dados.desconto_qtd_percentual>=0&&dados.desconto_qtd_percentual<=100))return erroForm(f,"Desconto deve ser de 0 a 100%.");
        if(dados.desconto_qtd_min===null)dados.desconto_qtd_percentual=0;
        const validas=linhas.filter(l=>l.qtd>0);
        if(new Set(validas.map(l=>l.ing)).size!==validas.length)return erroForm(f,"Um ingrediente aparece duas vezes na receita. Junte as quantidades numa linha só.");
        A.ocupado(f,true);
        try{
          if(arquivo)dados.imagem=await enviarFoto(arquivo);
          else if(tirarFoto)dados.imagem=null;
          let id=p.id;
          if(novo){
            const {data,error}=await sb.from("produtos").insert(dados).select("id").single();
            if(error)throw error;id=data.id;
          }else{
            const {error}=await sb.from("produtos").update(dados).eq("id",id);
            if(error)throw error;
          }
          const {error:e1}=await sb.from("receita_itens").delete().eq("produto_id",id);if(e1)throw e1;
          if(validas.length){
            const {error:e2}=await sb.from("receita_itens").insert(validas.map(l=>({produto_id:id,ingrediente_id:l.ing,quantidade:l.qtd})));if(e2)throw e2;
          }
          fecharFolha();toast(novo?"Doce criado.":"Doce salvo.");carregarCardapio();
        }catch(err){A.ocupado(f,false);erroForm(f,msgErro(err))}
      });
    });
  }

  /* Reduz a foto no próprio celular (máx. 1200 px, JPEG) e envia ao Storage. */
  async function enviarFoto(arq){
    if(!/^image\//.test(arq.type))throw new Error("Escolha um arquivo de imagem.");
    const img=await new Promise((ok,falha)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>falha(new Error("Não consegui abrir essa foto."));i.src=URL.createObjectURL(arq)});
    const k=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
    const c=document.createElement("canvas");c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);
    const blob=await new Promise(ok=>c.toBlob(ok,"image/jpeg",0.85));
    if(!blob)throw new Error("Não consegui preparar a foto.");
    const nome=(crypto.randomUUID?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2))+".jpg";
    const {error}=await sb.storage.from("produtos").upload(nome,blob,{contentType:"image/jpeg",cacheControl:"31536000",upsert:false});
    if(error)throw error;
    return sb.storage.from("produtos").getPublicUrl(nome).data.publicUrl;
  }

  /* ================= CUSTOS ================= */
  function subCustos(s){
    document.querySelectorAll("#abasCustos [data-sub]").forEach(b=>{const on=b.dataset.sub===s;b.classList.toggle("on",on);b.setAttribute("aria-selected",String(on))});
    $("subIngredientes").hidden=s!=="ingredientes";$("subDespesas").hidden=s!=="despesas";
  }
  $("abasCustos").addEventListener("click",e=>{const b=e.target.closest("[data-sub]");if(b){e.stopPropagation();subCustos(b.dataset.sub)}});

  const UNI_FORM={kg:["g",1000],g:["g",1],L:["ml",1000],ml:["ml",1],un:["un",1]};
  function embalagemTexto(i){
    const q=Number(i.embalagem_qtd);
    if(i.unidade==="g")return q>=1000&&q%100===0?N(q/1000,q%1000?1:0)+" kg":N(q,q%1?2:0)+" g";
    if(i.unidade==="ml")return q>=1000&&q%100===0?N(q/1000,q%1000?1:0)+" L":N(q,q%1?2:0)+" ml";
    return N(q,q%1?2:0)+" un.";
  }
  function porUso(i){
    const pu=Number(i.embalagem_preco)/Number(i.embalagem_qtd);
    if(i.unidade==="un")return R(pu)+" cada";
    return R(pu*100)+" a cada 100 "+i.unidade;
  }
  async function carregarIngredientes(){
    const [i,r,p]=await Promise.all([
      sb.from("ingredientes").select("id,nome,unidade,embalagem_qtd,embalagem_preco,atualizado_em").order("nome"),
      sb.from("receita_itens").select("produto_id,ingrediente_id,quantidade"),
      sb.from("produtos").select("id,nome"),
    ]);
    const erro=i.error||r.error||p.error;if(erro)return toast(msgErro(erro));
    ingredientes=i.data;receitas=r.data;if(!produtos.length)produtos=p.data;
    const lista=$("listaIngredientes");
    lista.innerHTML=ingredientes.length?ingredientes.map(x=>{
      const usos=receitas.filter(r=>r.ingrediente_id===x.id).length;
      return `<button type="button" class="item anima" data-ing="${x.id}"><span><b>${esc(x.nome)}</b><small>${R(x.embalagem_preco)} por ${embalagemTexto(x)} · ${porUso(x)}</small></span><span class="item-dir">${usos?`em ${usos} ${usos===1?"doce":"doces"}`:"sem uso"} ›</span></button>`}).join("")
      :`<p class="vazio">Nenhum ingrediente ainda. Comece pela farinha, o chocolate, o açúcar…</p>`;
    animarEntrada("#listaIngredientes .anima");
  }
  $("listaIngredientes").addEventListener("click",e=>{const b=e.target.closest("[data-ing]");if(b)editarIngrediente(ingredientes.find(x=>x.id===+b.dataset.ing))});
  $("bNovoIngrediente").addEventListener("click",()=>editarIngrediente(null));

  function editarIngrediente(x){
    const novo=!x;
    let uni="kg",qtd="";
    if(x){const q=Number(x.embalagem_qtd);
      if(x.unidade==="g"){uni=q>=1000&&q%100===0?"kg":"g";qtd=uni==="kg"?q/1000:q}
      else if(x.unidade==="ml"){uni=q>=1000&&q%100===0?"L":"ml";qtd=uni==="L"?q/1000:q}
      else {uni="un";qtd=q}}
    abrirFolha(novo?"Novo ingrediente":"Editar ingrediente",`
      <form id="fIng" class="form-adm" novalidate>
        <label for="fiNome">Ingrediente</label><input id="fiNome" maxlength="60" required value="${esc(x?x.nome:"")}" placeholder="ex.: Farinha de trigo">
        <label for="fiPreco">Quanto você pagou (R$)</label><input id="fiPreco" inputmode="decimal" required value="${x?N(x.embalagem_preco,2):""}" placeholder="ex.: 7,00">
        <label for="fiQtd">Tamanho da embalagem</label>
        <div class="linha2 estreita"><input id="fiQtd" inputmode="decimal" required value="${qtd!==""?N(qtd,qtd%1?3:0):""}" placeholder="ex.: 1">
          <select id="fiUni" aria-label="Unidade">${["kg","g","L","ml","un"].map(u=>`<option value="${u}"${u===uni?" selected":""}>${u==="un"?"unidades":u}</option>`).join("")}</select></div>
        <p class="calc-linha" id="fiCalc"></p>
        <p class="erro-form" role="alert" hidden></p>
        <div class="form-acoes"><button class="btn" type="submit">Salvar</button>${novo?"":`<button class="btn claro perigo" type="button" id="fiApagar">Apagar</button>`}</div>
      </form>`,corpo=>{
      const prev=()=>{const pr=dinheiro($("fiPreco").value),q=qtdNum($("fiQtd").value),[base,f]=UNI_FORM[$("fiUni").value];
        $("fiCalc").textContent=pr>=0&&q>0?(base==="un"?`Cada unidade custa ${R(pr/(q*f))}.`:`Isso dá ${R(pr/(q*f)*100)} a cada 100 ${base}. Ex.: 200 ${base} = ${R(pr/(q*f)*200)}.`):"";};
      prev();corpo.addEventListener("input",prev);corpo.addEventListener("change",prev);
      corpo.addEventListener("click",async e=>{
        if(e.target.id!=="fiApagar")return;
        const usos=receitas.filter(r=>r.ingrediente_id===x.id).length;
        if(!confirm(`Apagar “${x.nome}”?${usos?` Ele sai da receita de ${usos} ${usos===1?"doce":"doces"}.`:""}`))return;
        const {error}=await sb.from("ingredientes").delete().eq("id",x.id);
        if(error)return erroForm($("fIng"),msgErro(error));
        fecharFolha();toast("Ingrediente apagado.");carregarIngredientes();
      });
      $("fIng").addEventListener("submit",async e=>{
        e.preventDefault();const f=e.target;erroForm(f,"");
        const nome=$("fiNome").value.trim(),preco=dinheiro($("fiPreco").value),q=qtdNum($("fiQtd").value),[base,fat]=UNI_FORM[$("fiUni").value];
        if(!nome)return erroForm(f,"Informe o nome do ingrediente.");
        if(!(preco>=0))return erroForm(f,"Valor pago inválido. Ex.: 7,00");
        if(!(q>0))return erroForm(f,"Informe o tamanho da embalagem. Ex.: 1 kg");
        const dados={nome,unidade:base,embalagem_qtd:Math.round(q*fat*1000)/1000,embalagem_preco:Math.round(preco*100)/100,atualizado_em:new Date().toISOString()};
        A.ocupado(f,true);
        const {error}=novo?await sb.from("ingredientes").insert(dados):await sb.from("ingredientes").update(dados).eq("id",x.id);
        if(error){A.ocupado(f,false);return erroForm(f,msgErro(error))}
        fecharFolha();toast(novo?"Ingrediente cadastrado.":"Ingrediente atualizado. O custo dos doces já mudou.");carregarIngredientes();
      });
    });
  }

  document.querySelectorAll("[data-mesd]").forEach(b=>b.addEventListener("click",()=>{
    const novo=moverMes(refDesp,+b.dataset.mesd),h=refAtual();
    if(novo.ano*12+novo.mes>h.ano*12+h.mes)return;
    refDesp=novo;carregarDespesas();
  }));
  async function carregarDespesas(){
    if(!refDesp)refDesp=refAtual();
    const h=refAtual();
    $("mesDespNome").textContent=MESES[refDesp.mes-1].replace(/^./,c=>c.toUpperCase())+(refDesp.ano!==h.ano?" "+refDesp.ano:"");
    document.querySelector('[data-mesd="1"]').disabled=refDesp.ano===h.ano&&refDesp.mes===h.mes;
    const ini=`${refDesp.ano}-${String(refDesp.mes).padStart(2,"0")}-01`,prox=moverMes(refDesp,1),fim=`${prox.ano}-${String(prox.mes).padStart(2,"0")}-01`;
    const {data,error}=await sb.from("despesas").select("id,data,descricao,categoria,valor").gte("data",ini).lt("data",fim).order("data",{ascending:false});
    if(error)return toast(msgErro(error));
    despesas=data;
    const total=despesas.reduce((s,d)=>s+Number(d.valor),0);
    const porCat={};despesas.forEach(d=>porCat[d.categoria]=(porCat[d.categoria]||0)+Number(d.valor));
    $("totalDesp").innerHTML=`<span>Total do mês</span><b>${R(total)}</b>${Object.keys(porCat).length>1?`<small>${Object.entries(porCat).sort((a,b)=>b[1]-a[1]).map(([c,v])=>esc(c)+" "+R(v)).join(" · ")}</small>`:""}`;
    $("listaDespesas").innerHTML=despesas.length?despesas.map(d=>`<button type="button" class="item anima" data-desp="${d.id}"><span><b>${esc(d.descricao)}</b><small>${esc(d.categoria)} · ${d.data.split("-").reverse().slice(0,2).join("/")}</small></span><span class="item-dir valor">${R(d.valor)} ›</span></button>`).join(""):`<p class="vazio">Nenhuma despesa lançada neste mês.</p>`;
    animarEntrada("#listaDespesas .anima");
  }
  $("listaDespesas").addEventListener("click",e=>{const b=e.target.closest("[data-desp]");if(b)editarDespesa(despesas.find(x=>x.id===+b.dataset.desp))});
  $("bNovaDespesa").addEventListener("click",()=>editarDespesa(null));
  function editarDespesa(d){
    const novo=!d,h=refAtual();
    const dataPadrao=refDesp&&(refDesp.ano!==h.ano||refDesp.mes!==h.mes)?`${refDesp.ano}-${String(refDesp.mes).padStart(2,"0")}-01`:hojeSP();
    abrirFolha(novo?"Nova despesa":"Editar despesa",`
      <form id="fDesp" class="form-adm" novalidate>
        <label for="fdDesc">Descrição</label><input id="fdDesc" maxlength="80" required value="${esc(d?d.descricao:"")}" placeholder="ex.: Botijão de gás">
        <div class="linha2">
          <div><label for="fdValor">Valor (R$)</label><input id="fdValor" inputmode="decimal" required value="${d?N(d.valor,2):""}" placeholder="0,00"></div>
          <div><label for="fdData">Data</label><input id="fdData" type="date" required value="${d?d.data:dataPadrao}"></div>
        </div>
        <label for="fdCat">Categoria</label><select id="fdCat">${CAT_DESP.map(c=>`<option${(d?d.categoria:"Outros")===c?" selected":""}>${c}</option>`).join("")}</select>
        <p class="erro-form" role="alert" hidden></p>
        <div class="form-acoes"><button class="btn" type="submit">Salvar</button>${novo?"":`<button class="btn claro perigo" type="button" id="fdApagar">Apagar</button>`}</div>
      </form>`,corpo=>{
      corpo.addEventListener("click",async e=>{
        if(e.target.id!=="fdApagar")return;
        if(!confirm(`Apagar a despesa “${d.descricao}”?`))return;
        const {error}=await sb.from("despesas").delete().eq("id",d.id);
        if(error)return erroForm($("fDesp"),msgErro(error));
        fecharFolha();toast("Despesa apagada.");carregarDespesas();
      });
      $("fDesp").addEventListener("submit",async e=>{
        e.preventDefault();const f=e.target;erroForm(f,"");
        const dados={descricao:$("fdDesc").value.trim(),valor:dinheiro($("fdValor").value),data:$("fdData").value,categoria:$("fdCat").value};
        if(!dados.descricao)return erroForm(f,"Descreva a despesa.");
        if(!(dados.valor>0))return erroForm(f,"Valor inválido. Ex.: 120,00");
        if(!/^\d{4}-\d{2}-\d{2}$/.test(dados.data))return erroForm(f,"Escolha a data.");
        A.ocupado(f,true);
        const {error}=novo?await sb.from("despesas").insert(dados):await sb.from("despesas").update(dados).eq("id",d.id);
        if(error){A.ocupado(f,false);return erroForm(f,msgErro(error))}
        fecharFolha();toast("Despesa salva.");
        const [a,m]=dados.data.split("-").map(Number);refDesp={ano:a,mes:m};carregarDespesas();
      });
    });
  }

  /* ================= CUPONS ================= */
  async function carregarCupons(){
    const {data,error}=await sb.from("cupons").select("id,codigo,tipo,valor,minimo,validade,usos_max,usos,ativo").order("criado_em",{ascending:false});
    if(error)return toast(msgErro(error));
    cupons=data;
    const hoje=hojeSP();
    $("listaCupons").innerHTML=cupons.length?cupons.map(c=>{
      const vencido=c.validade&&c.validade<hoje,esgotado=c.usos_max&&c.usos>=c.usos_max;
      const estado=!c.ativo?"Desligado":vencido?"Vencido":esgotado?"Esgotado":"Ativo";
      return `<article class="cupom anima${estado==="Ativo"?"":" apagado"}">
        <div class="cupom-cab"><b class="codigo">${esc(c.codigo)}</b><span class="badge ${estado==="Ativo"?"ok":"cancel"}">${estado}</span></div>
        <p class="cupom-valor">${c.tipo==="percentual"?N(c.valor,c.valor%1?1:0)+"% de desconto":R(c.valor)+" de desconto"}</p>
        <p class="mini">${Number(c.minimo)>0?"Pedido mínimo "+R(c.minimo)+" · ":""}${c.usos} ${c.usos===1?"uso":"usos"}${c.usos_max?" de "+c.usos_max:""}${c.validade?" · até "+c.validade.split("-").reverse().join("/"):""}</p>
        <div class="prod-acoes">
          <label class="chave"><input type="checkbox" data-cativo="${c.id}" ${c.ativo?"checked":""}><span></span><em>${c.ativo?"Ligado":"Desligado"}</em></label>
          <button class="btn claro" type="button" data-cupom="${c.id}">Editar</button>
        </div></article>`}).join(""):`<p class="vazio">Nenhum cupom ainda.</p>`;
    animarEntrada("#listaCupons .anima");
  }
  $("listaCupons").addEventListener("change",async e=>{
    const t=e.target.closest("[data-cativo]");if(!t)return;
    const ativo=t.checked;t.disabled=true;
    const {error}=await sb.from("cupons").update({ativo}).eq("id",+t.dataset.cativo);
    t.disabled=false;if(error){t.checked=!ativo;return toast(msgErro(error))}
    toast(ativo?"Cupom ligado.":"Cupom desligado.");carregarCupons();
  });
  $("listaCupons").addEventListener("click",e=>{const b=e.target.closest("[data-cupom]");if(b)editarCupom(cupons.find(c=>c.id===+b.dataset.cupom))});
  $("bNovoCupom").addEventListener("click",()=>editarCupom(null));
  function editarCupom(c){
    const novo=!c;
    abrirFolha(novo?"Novo cupom":"Editar cupom",`
      <form id="fCupom" class="form-adm" novalidate>
        <label for="fcCod">Código</label><input id="fcCod" maxlength="20" required value="${esc(c?c.codigo:"")}" placeholder="ex.: NATAL10" autocapitalize="characters" autocomplete="off" spellcheck="false">
        <div class="linha2">
          <div><label for="fcTipo">Tipo</label><select id="fcTipo"><option value="percentual"${c&&c.tipo==="valor"?"":" selected"}>% de desconto</option><option value="valor"${c&&c.tipo==="valor"?" selected":""}>R$ de desconto</option></select></div>
          <div><label for="fcValor">Valor</label><input id="fcValor" inputmode="decimal" required value="${c?N(c.valor,c.valor%1?2:0):""}" placeholder="ex.: 10"></div>
        </div>
        <div class="linha2">
          <div><label for="fcMin">Pedido mínimo (R$)</label><input id="fcMin" inputmode="decimal" value="${c&&Number(c.minimo)>0?N(c.minimo,2):""}" placeholder="opcional"></div>
          <div><label for="fcUsos">Limite de usos</label><input id="fcUsos" inputmode="numeric" value="${c&&c.usos_max?c.usos_max:""}" placeholder="sem limite"></div>
        </div>
        <label for="fcVal">Válido até</label><input id="fcVal" type="date" value="${c&&c.validade?c.validade:""}">
        <label class="opcao"><input type="checkbox" id="fcAtivo" ${!c||c.ativo?"checked":""}><span>Cupom ligado</span></label>
        ${c?`<p class="mini">Já usado ${c.usos} ${c.usos===1?"vez":"vezes"}.</p>`:""}
        <p class="erro-form" role="alert" hidden></p>
        <div class="form-acoes"><button class="btn" type="submit">Salvar</button>${novo?"":`<button class="btn claro perigo" type="button" id="fcApagar">Apagar</button>`}</div>
      </form>`,corpo=>{
      $("fcCod").addEventListener("input",e=>{const p=e.target.selectionStart;e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"");try{e.target.setSelectionRange(p,p)}catch(_){}});
      corpo.addEventListener("click",async e=>{
        if(e.target.id!=="fcApagar")return;
        if(!confirm(`Apagar o cupom ${c.codigo}? Pedidos que já usaram continuam salvos.`))return;
        const {error}=await sb.from("cupons").delete().eq("id",c.id);
        if(error)return erroForm($("fCupom"),msgErro(error));
        fecharFolha();toast("Cupom apagado.");carregarCupons();
      });
      $("fCupom").addEventListener("submit",async e=>{
        e.preventDefault();const f=e.target;erroForm(f,"");
        const dados={codigo:$("fcCod").value.trim().toUpperCase(),tipo:$("fcTipo").value,valor:dinheiro($("fcValor").value),
          minimo:$("fcMin").value.trim()?dinheiro($("fcMin").value):0,usos_max:$("fcUsos").value.trim()?parseInt($("fcUsos").value):null,
          validade:$("fcVal").value||null,ativo:$("fcAtivo").checked};
        if(!/^[A-Z0-9]{3,20}$/.test(dados.codigo))return erroForm(f,"O código deve ter de 3 a 20 letras ou números, sem espaço.");
        if(!(dados.valor>0))return erroForm(f,"Informe o valor do desconto.");
        if(dados.tipo==="percentual"&&dados.valor>100)return erroForm(f,"O desconto em % vai até 100.");
        if(!(dados.minimo>=0))return erroForm(f,"Pedido mínimo inválido.");
        if(dados.usos_max!==null&&!(dados.usos_max>0))return erroForm(f,"O limite de usos deve ser 1 ou mais (ou deixe vazio).");
        A.ocupado(f,true);
        const {error}=novo?await sb.from("cupons").insert(dados):await sb.from("cupons").update(dados).eq("id",c.id);
        if(error){A.ocupado(f,false);return erroForm(f,/duplicate|unique/i.test(error.message||"")?"Já existe um cupom com esse código.":msgErro(error))}
        fecharFolha();toast("Cupom salvo.");carregarCupons();
      });
    });
  }

  /* ---------- Loja: entrega e frete ---------- */
  const fmtNum=v=>v===null||v===undefined||v===""?"":String(v).replace(".",",");
  const cepFmt=v=>{const d=String(v||"").replace(/\D/g,"").slice(0,8);return d.length>5?d.slice(0,5)+"-"+d.slice(5):d};
  ["feCep","fsCep"].forEach(id=>$(id).addEventListener("input",e=>{e.target.value=cepFmt(e.target.value)}));
  function msgEnt(el,txt,ok){el.textContent=txt;el.style.color=ok===undefined?"":ok?"var(--ok)":"var(--erro)"}
  function exemploFrete(){
    const km=qtdNum($("feKm").value),v=dinheiro($("feValor").value),raio=qtdNum($("feRaio").value),g=$("feGratis").value.trim()?dinheiro($("feGratis").value):null;
    if(!(km>0&&v>=0&&raio>0)){$("feExemplo").textContent="";return}
    const ex=[];
    for(let d=km;d<=raio+1e-9&&ex.length<5;d+=km)ex.push(`até ${N(d,d%1?1:0)} km: ${R(Math.ceil(d/km-1e-9)*v)}`);
    $("feExemplo").textContent=ex.join(" · ")+(raio%km>1e-9?` · até ${N(raio,raio%1?1:0)} km: ${R(Math.ceil(raio/km)*v)}`:"")+
      (g!==null&&g>=0?` · pedidos a partir de ${R(g)}: grátis`:"");
  }
  ["feKm","feValor","feRaio","feGratis"].forEach(id=>$(id).addEventListener("input",exemploFrete));
  async function carregarEntrega(){
    const {data,error}=await sb.rpc("admin_ler_entrega");
    if(error)return msgEnt($("feMsg"),msgErro(error),false);
    const e=data||{};
    $("feAtivo").checked=!!e.ativo;$("feEnd").value=e.endereco||"";$("feCep").value=cepFmt(e.cep);
    $("feKm").value=fmtNum(e.km_faixa);$("feValor").value=fmtNum(e.valor_faixa);
    $("feRaio").value=fmtNum(e.raio_km);$("feGratis").value=fmtNum(e.gratis_a_partir);
    msgEnt($("feMsg"),e.ativo?"Taxa de entrega ligada no site.":"Taxa de entrega desligada: o site não cobra entrega.");
    exemploFrete();
  }
  async function cotar(cep,numero,rua){
    const ctrl=new AbortController(),t=setTimeout(()=>ctrl.abort(),20000);
    try{
      const r=await fetch(A.SB_URL+"/functions/v1/store-api",{method:"POST",signal:ctrl.signal,cache:"no-store",credentials:"omit",
        headers:{apikey:A.SB_KEY,Authorization:"Bearer "+A.SB_KEY,"Content-Type":"application/json"},
        body:JSON.stringify({action:"calcular_frete",payload:{p_cep:cep,p_numero:numero,...(rua?{p_rua:rua}:{})}})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok)return {erro:j.error||"Não foi possível calcular agora."};
      return j;
    }catch(_){return {erro:"Sem resposta do cálculo. Tente de novo."}}
    finally{clearTimeout(t)}
  }
  $("formEntrega").addEventListener("submit",async e=>{
    e.preventDefault();const f=e.target,m=$("feMsg");
    const d={p_ativo:$("feAtivo").checked,p_endereco:$("feEnd").value.trim(),p_cep:$("feCep").value.replace(/\D/g,""),
      p_km_faixa:qtdNum($("feKm").value),p_valor_faixa:dinheiro($("feValor").value),p_raio_km:qtdNum($("feRaio").value),
      p_gratis_a_partir:$("feGratis").value.trim()?dinheiro($("feGratis").value):null};
    if(d.p_cep&&d.p_cep.length!==8)return msgEnt(m,"CEP da loja inválido.",false);
    if(d.p_ativo&&(!d.p_endereco||!d.p_cep))return msgEnt(m,"Informe o endereço e o CEP da loja antes de ligar a taxa.",false);
    if(!(d.p_km_faixa>0&&d.p_km_faixa<=50))return msgEnt(m,"\"A cada (km)\" deve ser entre 0,1 e 50.",false);
    if(!(d.p_valor_faixa>=0&&d.p_valor_faixa<=500))return msgEnt(m,"Valor da faixa inválido.",false);
    if(!(d.p_raio_km>0&&d.p_raio_km<=100))return msgEnt(m,"\"Entrega até\" deve ser entre 0,1 e 100 km.",false);
    if(d.p_gratis_a_partir!==null&&!(d.p_gratis_a_partir>=0))return msgEnt(m,"Valor do frete grátis inválido.",false);
    A.ocupado(f,true);msgEnt(m,"Salvando…");
    const {error}=await sb.rpc("admin_salvar_entrega",d);
    if(error){A.ocupado(f,false);return msgEnt(m,msgErro(error),false)}
    if(d.p_ativo){
      /* confere na hora se o cálculo funciona; se não, desliga para não travar os pedidos */
      msgEnt(m,"Salvo. Testando o cálculo da rota…");
      const t=await cotar(d.p_cep,"1","");
      if(t.erro||!t.ativo){
        await sb.rpc("admin_salvar_entrega",{...d,p_ativo:false});
        $("feAtivo").checked=false;A.ocupado(f,false);
        return msgEnt(m,"⚠️ O cálculo não funcionou ("+(t.erro||"desligado")+"). Deixei a taxa DESLIGADA para os pedidos continuarem entrando. Confira o endereço da loja e a chave do mapa (ORS_API_KEY).",false);
      }
    }
    A.ocupado(f,false);
    msgEnt(m,d.p_ativo?"✅ Taxa de entrega ligada. O site já calcula o frete.":"✅ Salvo. A taxa está desligada.",true);
    toast("Entrega salva.");
  });
  $("formSimular").addEventListener("submit",async e=>{
    e.preventDefault();const m=$("fsMsg");
    const cep=$("fsCep").value.replace(/\D/g,""),numero=$("fsNum").value.trim(),rua=$("fsRua").value.trim();
    if(cep.length!==8||!numero)return msgEnt(m,"Informe o CEP e o número.",false);
    msgEnt(m,"Calculando…");A.ocupado(e.target,true);
    const t=await cotar(cep,numero,rua);A.ocupado(e.target,false);
    if(t.erro)return msgEnt(m,t.erro,false);
    if(!t.ativo)return msgEnt(m,"A taxa está desligada. Ligue e salve acima para simular.",false);
    const km=N(t.km,1)+" km";
    if(t.fora)return msgEnt(m,`${km} — fora da área (até ${N(t.raio_km,1)} km).`,false);
    msgEnt(m,`${km} de rota → ${R(t.taxa)}${t.gratis_a_partir!==null?` (grátis em pedidos a partir de ${R(t.gratis_a_partir)})`:""}.`,true);
  });

  /* ---------- ganchos chamados pelo adm.js ---------- */
  let tPed;

  /* ================= NOVO PEDIDO (cliente que não usa o site) ================= */
  async function novoPedido(){
    const {data:prods,error}=await sb.from("produtos").select("id,nome,preco,ativo").order("ativo",{ascending:false}).order("nome");
    if(error)return toast(msgErro(error));
    const qtd={};let avulsos=[];
    const h=hojeSP();
    abrirFolha("Novo pedido",`
      <form id="fPed" class="form-adm" novalidate>
        <label for="fpNome">Nome do cliente</label><input id="fpNome" maxlength="80" required autocomplete="off" placeholder="ex.: Dona Maria">
        <label for="fpZap">WhatsApp <small>(opcional)</small></label><input id="fpZap" inputmode="tel" maxlength="20" autocomplete="off" placeholder="(11) 90000-0000">
        <span class="rotulo-form">Itens do cardápio</span>
        <div class="np-lista">${prods.length?prods.map(p=>`<div class="np-item${p.ativo?"":" inativo"}"><span><b>${esc(p.nome)}</b><small>${R(p.preco)}${p.ativo?"":" · fora do site"}</small></span>
          <div class="np-step"><button type="button" data-menos="${p.id}" aria-label="Menos ${esc(p.nome)}">−</button><output id="npQ${p.id}">0</output><button type="button" data-mais="${p.id}" aria-label="Mais ${esc(p.nome)}">+</button></div></div>`).join(""):`<p class="vazio-mini">Nenhum doce cadastrado.</p>`}</div>
        <span class="rotulo-form">Outro item <small>(fora do cardápio)</small></span>
        <div id="npAvulsos"></div>
        <button type="button" class="btn claro np-add" id="npAddAvulso">+ Adicionar outro item</button>
        <div class="np-total"><span>Total</span><b id="npTotal">R$ 0,00</b></div>
        <div class="linha2">
          <div><label for="fpQuando">Para quando</label><input id="fpQuando" type="date" value="${h}"></div>
          <div><label for="fpForma">Forma de pagamento</label><select id="fpForma"><option>Pix</option><option>Dinheiro</option><option>Cartão</option><option>Outro</option></select></div>
        </div>
        <span class="rotulo-form">Pagamento</span>
        <div class="np-seg" role="radiogroup">
          <label><input type="radio" name="fpPago" value="1"><span>✓ Já pagou</span></label>
          <label><input type="radio" name="fpPago" value="0" checked><span>⏳ Vai pagar depois</span></label>
        </div>
        <div id="npVenc"><label for="fpVenc">Dia combinado para pagar</label><input id="fpVenc" type="date" value="${h}"></div>
        <label for="fpObs">Observação <small>(opcional)</small></label><textarea id="fpObs" maxlength="300" rows="2" placeholder="ex.: retira às 15h, sem açúcar"></textarea>
        <p class="erro-form" role="alert" hidden></p>
        <div class="form-acoes"><button class="btn" type="submit">Salvar pedido</button></div>
      </form>`,corpo=>{
      const f=$("fPed");
      const total=()=>prods.reduce((s,p)=>s+(qtd[p.id]||0)*Number(p.preco),0)+avulsos.reduce((s,a)=>s+(dinheiro(a.valor)||0)*(parseInt(a.qtd,10)||0),0);
      const atualizar=()=>{$("npTotal").textContent=R(total())};
      const desenharAvulsos=()=>{
        $("npAvulsos").innerHTML=avulsos.map((a,i)=>`<div class="np-avulso"><input data-av="${i}" data-campo="desc" maxlength="60" placeholder="Descrição" value="${esc(a.desc)}" aria-label="Descrição do item">
          <input data-av="${i}" data-campo="valor" inputmode="decimal" placeholder="Valor" value="${esc(a.valor)}" aria-label="Valor unitário">
          <input data-av="${i}" data-campo="qtd" inputmode="numeric" maxlength="3" value="${esc(a.qtd)}" aria-label="Quantidade">
          <button type="button" class="icone-s" data-tirar="${i}" aria-label="Remover item">✕</button></div>`).join("");
        atualizar();
      };
      corpo.addEventListener("click",e=>{
        const m=e.target.closest("[data-mais],[data-menos]");
        if(m){const id=m.dataset.mais||m.dataset.menos;qtd[id]=Math.max(0,Math.min(999,(qtd[id]||0)+(m.dataset.mais?1:-1)));
          const o=$("npQ"+id);o.textContent=qtd[id];o.closest(".np-item").classList.toggle("tem",qtd[id]>0);
          o.classList.remove("pula");void o.offsetWidth;o.classList.add("pula");atualizar();return}
        if(e.target.id==="npAddAvulso"){if(avulsos.length<10){avulsos.push({desc:"",valor:"",qtd:"1"});desenharAvulsos();corpo.querySelector(`[data-av="${avulsos.length-1}"]`).focus()}return}
        const t=e.target.closest("[data-tirar]");if(t){avulsos.splice(+t.dataset.tirar,1);desenharAvulsos()}
      });
      corpo.addEventListener("input",e=>{
        const a=e.target.dataset.av;if(a!==undefined){avulsos[+a][e.target.dataset.campo]=e.target.value;atualizar()}
        if(e.target.name==="fpPago")$("npVenc").hidden=e.target.value==="1";
      });
      corpo.addEventListener("change",e=>{if(e.target.name==="fpPago")$("npVenc").hidden=e.target.value==="1"});
      f.addEventListener("submit",async e=>{
        e.preventDefault();erroForm(f,"");
        const nome=$("fpNome").value.trim(),zap=$("fpZap").value.replace(/\D/g,"");
        const pago=f.querySelector('[name="fpPago"]:checked').value==="1",venc=$("fpVenc").value;
        if(nome.length<2)return erroForm(f,"Informe o nome do cliente.");
        if(zap&&!/^(55)?\d{10,11}$/.test(zap))return erroForm(f,"WhatsApp inválido. Use DDD + número.");
        const itens=Object.entries(qtd).filter(([,q])=>q>0).map(([id,q])=>({id:Number(id),quantidade:String(q)}));
        const av=[];
        for(const a of avulsos){
          if(!a.desc.trim()&&!a.valor.trim())continue;
          const v=dinheiro(a.valor),q=parseInt(a.qtd,10);
          if(!a.desc.trim())return erroForm(f,"Descreva o outro item.");
          if(!(v>0))return erroForm(f,`Valor inválido em “${a.desc.trim()}”. Ex.: 12,50`);
          if(!(q>=1&&q<=999))return erroForm(f,`Quantidade inválida em “${a.desc.trim()}”.`);
          av.push({descricao:a.desc.trim(),valor:v.toFixed(2),quantidade:String(q)});
        }
        if(!itens.length&&!av.length)return erroForm(f,"Adicione pelo menos um item.");
        if(!pago&&!/^\d{4}-\d{2}-\d{2}$/.test(venc))return erroForm(f,"Escolha o dia combinado para pagar.");
        A.ocupado(f,true);
        const {data,error}=await sb.rpc("admin_criar_pedido",{p_cliente_nome:nome,p_whatsapp:zap||null,p_itens:itens,p_avulsos:av,
          p_para_quando:$("fpQuando").value||null,p_pagamento:$("fpForma").value,p_pago:pago,p_vencimento:pago?null:venc,p_observacao:$("fpObs").value.trim()||null});
        if(error){A.ocupado(f,false);return erroForm(f,msgErro(error))}
        fecharFolha();toast(`✓ Pedido ${data} cadastrado!`);
        if(A.recarregarPedidos)A.recarregarPedidos();
      });
    });
  }

  Object.assign(A,{
    novoPedido,
    aoAbrir(){ir(vista)},
    aoMudarPedidos(){if(vista==="resumo"){clearTimeout(tPed);tPed=setTimeout(carregarResumo,500)}},
    aoSair(){dash=null;produtos=[];ingredientes=[];receitas=[];cupons=[];despesas=[];custos={};ref=null;refDesp=null;vista="resumo"},
  });
})();
