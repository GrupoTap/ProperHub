/* holerite.js — o PDF do holerite (ProperCare-backlog#821): ler a folha do contador, separar por página, carimbar a assinatura e mostrar.
   O MESMO arquivo mora em ProperAdmin/lib e ProperHub/lib: mudou num, copie no outro (a prova T_HUB_DOC confere).
   · Tudo acontece neste navegador. As bibliotecas (pdf.js 3.11.174, Apache-2.0; pdf-lib 1.17.1, MIT) vêm desta mesma pasta: salário não passa
     por código buscado em endereço de terceiro. pdf.js sem eval (isEvalSupported: false).
   · O PDF assinado não é guardado: o carimbo é desenhado na hora sobre o original, com os dados da assinatura que vêm do banco. */
(function () {
  'use strict';
  if (window.HOLERITE) return;
  var PASTA = (document.currentScript && document.currentScript.src || 'lib/').replace(/[^\/]*$/, ''), voo = {};
  function script(nome, pronto) {
    if (pronto()) return Promise.resolve(pronto());
    return voo[nome] || (voo[nome] = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = PASTA + nome;
      s.onload = function () { if (pronto()) ok(pronto()); else no(new Error('O leitor de PDF não abriu. Atualize a página.')); };
      s.onerror = function () { delete voo[nome]; s.remove(); no(new Error('O leitor de PDF não abriu. Confira a internet e tente de novo.')); };
      document.head.appendChild(s);
    }));
  }
  function pdfjs() { return script('pdf-3.11.174.min.js', function () { return window.pdfjsLib; }).then(function (L) { L.GlobalWorkerOptions.workerSrc = PASTA + 'pdf.worker-3.11.174.min.js'; return L; }); }
  function pdflib() { return script('pdf-lib-1.17.1.min.js', function () { return window.PDFLib; }); }
  function abrir(bytes) {                                                    // o pdf.js fica com o que recebe: vai sempre uma cópia
    return pdfjs().then(function (L) { return L.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, verbosity: 0 }).promise; })
      .catch(function (e) { throw e && e.name === 'PasswordException' ? new Error('O PDF tem senha. Peça ao contador um sem senha.') : (e && e.name === 'InvalidPDFException' ? new Error('O arquivo não é um PDF que dê para abrir.') : e); });
  }
  function norma(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase(); }
  var MES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

  // ── ler: cada página traz duas vias iguais. Vale o que está escrito embaixo de "Nome do Funcionário"; via diferente da outra = não lida ──
  function linhas(itens) {
    var L = [];
    itens.filter(function (i) { return i.str.trim() && Math.abs(i.transform[1]) < 0.1; }).map(function (i) { return { s: i.str.trim(), x: i.transform[4], y: i.transform[5] }; })
      .sort(function (a, b) { return b.y - a.y || a.x - b.x; }).forEach(function (i) { var l = L[L.length - 1]; if (l && Math.abs(l.y - i.y) < 2.5) l.i.push(i); else L.push({ y: i.y, i: [i] }); });
    L.forEach(function (l) { l.i.sort(function (a, b) { return a.x - b.x; }); l.t = l.i.map(function (i) { return i.s; }).join(' '); });
    return L;
  }
  function via(L, k) {
    var cab = L[k], acima = L.filter(function (l) { return l.y > cab.y && l.y < cab.y + 45; }), abaixo = L.filter(function (l) { return l.y < cab.y && l.y > cab.y - 40; }), v = { nome: '', codigo: '', titulo: '', mes: '', admissao: '', cnpj: '' }, m;
    var d = abaixo.filter(function (l) { return l.y > cab.y - 16; })[0];
    if (d) {
      var n = d.i.findIndex(function (i) { return /^\d{1,6}$/.test(i.s); });
      if (n >= 0) { v.codigo = String(Number(d.i[n].s)); for (var j = n + 1; j < d.i.length && !/^\d/.test(d.i[j].s); j++) v.nome += (v.nome ? ' ' : '') + d.i[j].s; }
      else if ((m = /^(\d{1,6})\s+([^\d]{4,})/.exec(d.t))) { v.codigo = String(Number(m[1])); v.nome = m[2].trim(); }
    }
    acima.forEach(function (l) {
      var t = norma(l.t);
      if ((m = new RegExp('\\b(' + MES.join('|') + ')\\s*(?:DE|/)\\s*(20\\d\\d)\\b').exec(t))) v.mes = m[2] + '-' + String(MES.indexOf(m[1]) + 1).padStart(2, '0');
      if (!v.mes && (m = /(?:^|\s)(0[1-9]|1[0-2])\/(20\d\d)(?:\s|$)/.exec(t))) v.mes = m[2] + '-' + m[1];
      if ((m = /CNPJ:?\s*([\d.\/-]{14,18})/.exec(t))) v.cnpj = m[1].replace(/\D/g, '');
    });
    var tit = acima.map(function (l) { return l.i.filter(function (i) { return i.x > 300; }).map(function (i) { return i.s; }).join(' '); }).filter(function (t) { return /FOLHA|MENSAL|FERIAS|\b13\s*(?:O\b|[º°ª]|SAL)|DECIMO|ADIANT|RESCIS|COMPLEMENT|RECIBO|PARTICIP/.test(norma(t)) && !/CNPJ/.test(norma(t)); })[0];
    v.titulo = tit || '';
    abaixo.forEach(function (l) { if ((m = /ADMISSAO:?\s*(\d\d)\/(\d\d)\/(\d{4})/.exec(norma(l.t)))) v.admissao = m[3] + '-' + m[2] + '-' + m[1]; });
    return v;
  }
  function subtipo(titulo) { var t = norma(titulo); return /FERIAS/.test(t) ? 'ferias' : /\b13\s*(?:O\b|[º°ª]|SAL)|DECIMO/.test(t) ? 'decimo' : /MENSAL/.test(t) ? 'mensal' : 'outro'; }
  async function ler(bytes) {
    var d = await abrir(bytes), R = [];
    try {
      for (var p = 1; p <= d.numPages; p++) {
        var L = linhas((await (await d.getPage(p)).getTextContent()).items), V = [];
        L.forEach(function (l, k) { if (/NOME DO FUNCIONARIO/.test(norma(l.t))) V.push(via(L, k)); });
        var v = V[0] || { nome: '', codigo: '', titulo: '', mes: '', admissao: '', cnpj: '' };
        if (V.length && V.length !== 2) v.duvida = 'Esperava duas vias nesta página e achei ' + (V.length === 1 ? 'uma' : V.length) + '. Confira de quem é.';
        if (V.some(function (x) { return norma(x.nome) !== norma(v.nome) || x.codigo !== v.codigo; })) { v.nome = ''; v.codigo = ''; v.admissao = ''; v.mistura = true; }
        else if (v.nome && !v.mes) v.duvida = 'Não achei o mês nesta página. Confira o mês e a pessoa.';
        else if (v.nome && !v.titulo) v.duvida = 'Não achei o tipo do holerite nesta página. Confira o tipo e a pessoa.';
        v.subtipo = subtipo(v.titulo); v.referencia = v.subtipo === 'outro' ? v.titulo.slice(0, 60) : ''; R.push(v);
      }
    } finally { d.destroy(); }
    return R;
  }
  async function corrido(b) { var d = await abrir(b); try { return (await (await d.getPage(1)).getTextContent()).items.map(function (i) { return i.str; }).join('').replace(/\s+/g, '').split('').sort().join(''); } finally { d.destroy(); } }   // tudo o que está escrito na página
  // Uma página por arquivo. O pdf-lib copia tudo o que a página CITA, mesmo sem usar (lista de desenhos compartilhada, link para outra página), e aí o
  // holerite do colega iria escondido no arquivo. Antes de copiar, saem os links e as citações sem uso; depois, o arquivo pronto é conferido.
  function enxugar(P, d, pg) {
    var N = P.PDFName, C = d.context, formas = [], de = function (o) { return new TextDecoder('latin1').decode(P.decodePDFRawStream(o).decode()); };
    function recursos(R, texto) {
      if (!(R instanceof P.PDFDict)) return R; R = R.clone(C); var X = R.lookup(N.of('XObject')), U = {}, m, re = /\/([^\s\/\[\]()<>{}%]+)\s+Do\b/g;
      R.delete(N.of('Properties')); if (!(X instanceof P.PDFDict)) return R;
      while ((m = re.exec(texto))) U[N.of(m[1]).toString()] = 1;
      X = X.clone(C); X.keys().forEach(function (k) {
        if (!U[k.toString()]) { X.delete(k); return; } var f = X.lookup(k); if (!f || !f.dict || formas.indexOf(f) >= 0) return;
        ['OC', 'PieceInfo', 'Metadata', 'StructParents', 'StructParent', 'Alternates', 'OPI', 'Ref'].forEach(function (z) { f.dict.delete(N.of(z)); });
        if (String(f.dict.get(N.of('Subtype'))) !== '/Form') return; formas.push(f); var r = f.dict.lookup(N.of('Resources')); if (r) f.dict.set(N.of('Resources'), recursos(r, de(f)));
      });
      R.set(N.of('XObject'), X); return R;
    }
    var n = pg.node, c = n.Contents(), L = c instanceof P.PDFArray ? c.asArray().map(function (x) { return C.lookup(x); }) : c ? [c] : [], R = n.Resources(), t = L.map(de).join('\n');
    if (R) n.set(N.of('Resources'), recursos(R, t));
    n.keys().forEach(function (k) { if (['/Type', '/Parent', '/Resources', '/MediaBox', '/CropBox', '/Rotate', '/Contents', '/UserUnit'].indexOf(k.toString()) < 0) n.delete(k); });
    return { textos: L.map(de), formas: formas.map(de) };
  }
  async function partir(bytes) {
    var P = await pdflib(), d, R = [];
    try { d = await P.PDFDocument.load(bytes); } catch (e) { throw new Error(/encrypt/i.test(String(e && e.message)) ? 'O PDF tem senha ou proteção. Peça ao contador um sem senha.' : 'O arquivo não é um PDF que dê para abrir.'); }
    var G = d.getPages(), T, mal = 'O PDF guarda as páginas de um jeito que não dá para separar com segurança. Peça ao contador um PDF novo, ou um por pessoa.';
    try { T = G.map(function (pg) { return enxugar(P, d, pg); }); } catch (e) { throw new Error(mal); }
    for (var i = 0; i < G.length; i++) {
      var n = await P.PDFDocument.create(), pg = await n.copyPages(d, [i]); n.addPage(pg[0]); n.setProducer('Proper'); n.setCreator('Proper'); await n.flush();
      // conferência: nenhum desenho de outra página no arquivo novo, e nenhuma lista de desenhos que esta página não usa
      var pode = T[i].textos.concat(T[i].formas), nao = false;
      n.context.enumerateIndirectObjects().forEach(function (o) {
        var s = o[1], y = s instanceof P.PDFRawStream && String(s.dict.get(P.PDFName.of('Subtype'))); if (!y || y === '/Image') return;
        var x = new TextDecoder('latin1').decode(P.decodePDFRawStream(s).decode());
        if (s.dict.get(P.PDFName.of('PatternType')) && /\bT[jJ]\b/.test(x)) nao = true;
        if (pode.indexOf(x) < 0 && (y === '/Form' || T.some(function (z) { return z.textos.concat(z.formas).indexOf(x) >= 0; }))) nao = true;
      });
      if (nao || n.getPageCount() !== 1) throw new Error(mal);
      var b = await n.save(), v = await P.PDFDocument.load(b), z = v.getPages()[0]; z.node.delete(P.PDFName.of('CropBox')); z.setMediaBox(-14000, -14000, 28000, 28000);
      if (await corrido(await v.save()) !== await corrido(b)) throw new Error('A página ' + (i + 1) + ' do PDF tem texto fora da área que aparece: pode ser de outra pessoa. Peça ao contador um PDF novo, ou um por pessoa.');
      R.push(b);
    }
    return R;
  }
  async function hash(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }

  // ── carimbar: na lateral de cada via, ao lado da linha "Assinatura do Funcionário" ──
  function quando(iso) { var o = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).forEach(function (p) { o[p.type] = p.value; }); return o.day + '/' + o.month + '/' + o.year + ' ' + o.hour + ':' + o.minute; }
  function dizeres(a) { return ['Assinado eletronicamente por ' + a.nome, quando(a.em) + ' \u00b7 ' + (a.metodo === 'pin' ? 'PIN' : a.situacao === 'a_conferir' ? 'digital, falta conferir' : 'digital') + (a.aparelho ? ' \u00b7 ' + a.aparelho : '')]; }
  async function carimbar(bytes, a) {
    var P = await pdflib(), J = await abrir(bytes), it, dz = dizeres(a).map(function (t) { return t.replace(/[^\x20-\x7e\xa0-\xff]/g, '?'); });
    try { it = (await (await J.getPage(1)).getTextContent()).items; } finally { J.destroy(); }
    var L = it.filter(function (i) { return i.transform[1] > 0.1 && /ASSINATURA DO FUNCION/.test(norma(i.str)); }).map(function (i) { return { x: i.transform[4], y: i.transform[5] + i.width / 2 }; });
    var d = await P.PDFDocument.load(bytes), pg = d.getPages()[0], f = await d.embedFont(P.StandardFonts.HelveticaBold), g = await d.embedFont(P.StandardFonts.Helvetica), cor = P.rgb(0.12, 0.25, 0.45);
    function cabe(fonte, t, tam, max) { while (tam > 3 && fonte.widthOfTextAtSize(t, tam) > max) tam -= 0.2; return tam; }
    if (L.length) L.forEach(function (r) {
      [[f, dz[0], 6, r.x - 20], [g, dz[1], 5, r.x - 13]].forEach(function (z) { var tam = cabe(z[0], z[1], z[2], 235); pg.drawText(z[1], { x: z[3], y: r.y - z[0].widthOfTextAtSize(z[1], tam) / 2, size: tam, font: z[0], color: cor, rotate: P.degrees(90) }); });
    });
    else { pg.drawText(dz[0], { x: 18, y: 16, size: cabe(f, dz[0], 7, 400), font: f, color: cor }); pg.drawText(dz[1], { x: 18, y: 8, size: cabe(g, dz[1], 6, 400), font: g, color: cor }); }   // papel de outro formato: no pé da página
    return await d.save();
  }
  // ── mostrar: a 1ª página num canvas da largura pedida ──
  async function pintar(bytes, largura) {
    var d = await abrir(bytes);
    try {
      var pg = await d.getPage(1), v = pg.getViewport({ scale: 1 }), k = Math.min(3, largura * Math.max(1, window.devicePixelRatio || 1) / v.width), w = pg.getViewport({ scale: k }), c = document.createElement('canvas');
      c.width = Math.round(w.width); c.height = Math.round(w.height); await pg.render({ canvasContext: c.getContext('2d'), viewport: w }).promise; return c;
    } finally { d.destroy(); }
  }
  function aparelho() { var u = navigator.userAgent || ''; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? (/Mobile/.test(u) ? 'celular Android' : 'tablet Android') : 'computador'; }
  window.HOLERITE = { ler: ler, partir: partir, hash: hash, carimbar: carimbar, dizeres: dizeres, pintar: pintar, aparelho: aparelho };
})();
