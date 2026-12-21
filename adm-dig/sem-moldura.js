/* Trava contra "clique sequestrado" (clickjacking).
   O painel começa escondido (estilo #semMoldura no <head>) e só aparece quando
   NÃO está dentro de outro site. Funciona mesmo onde não há cabeçalho de proteção
   (ex.: cópia antiga no GitHub Pages). Se um site estranho embutir o painel com
   scripts desligados, este arquivo nem roda e o painel continua invisível. */
(function () {
  if (window.top === window.self) {
    var trava = document.getElementById("semMoldura");
    if (trava) trava.parentNode.removeChild(trava);
  } else {
    try { window.top.location.replace(window.self.location.href); } catch (_) { /* fica invisível */ }
  }
})();
