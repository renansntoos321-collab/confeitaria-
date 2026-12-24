/* Endereço antigo (GitHub Pages) → endereço oficial da loja.
   O mesmo código é publicado nos dois lugares. No endereço oficial este arquivo não faz nada;
   no antigo, leva a pessoa para a mesma página do oficial, mantendo o link do pedido
   (#acompanhar=NÚMERO-CHAVE). Precisa ser o primeiro script da página. */
(function () {
  if (location.hostname !== "renansntoos321-collab.github.io") return;
  window.DIG_MUDOU = true; /* avisa o app.js para não mexer no link enquanto muda de endereço */
  document.documentElement.style.setProperty("display", "none", "important");
  var caminho = location.pathname.replace(/^\/confeitaria-(?=\/|$)/, "").replace(/index\.html$/, "") || "/";
  location.replace("https://confeitaria.renansntoos321.workers.dev" + caminho + location.search + location.hash);
})();
