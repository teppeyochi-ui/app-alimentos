/*
 * planilha.js — Gera um arquivo .xlsx (Excel) sem biblioteca nenhuma: o .xlsx é
 * um zip com XML dentro, e aqui o zip é montado sem compressão (as tabelas do
 * relatório são pequenas). Só texto e números; a primeira linha vai em negrito
 * e fica congelada.
 * Funciona no navegador (window.Planilha) e no Node (testes).
 *
 *   Planilha.gerar([{ nome, cabecalho: [...], linhas: [[...], ...] }]) → Uint8Array
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Planilha = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const utf8 = (t) => new TextEncoder().encode(t);

  const TABELA_CRC = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    TABELA_CRC[n] = c >>> 0;
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Zip "guardado" (sem compressão): cabeçalho local + dados de cada arquivo, depois o diretório central.
  function zip(arquivos) {
    const partes = [], central = [];
    let posicao = 0;
    const u16 = (v, n) => v.setUint16(n[0], n[1], true), u32 = (v, n) => v.setUint32(n[0], n[1], true);
    for (const a of arquivos) {
      const nome = utf8(a.nome), crc = crc32(a.dados), tam = a.dados.length;
      const local = new Uint8Array(30 + nome.length), v = new DataView(local.buffer);
      u32(v, [0, 0x04034b50]); u16(v, [4, 20]); u16(v, [6, 0x0800]); u16(v, [8, 0]); u16(v, [10, 0]); u16(v, [12, 0x21]);
      u32(v, [14, crc]); u32(v, [18, tam]); u32(v, [22, tam]); u16(v, [26, nome.length]); u16(v, [28, 0]);
      local.set(nome, 30);
      const dir = new Uint8Array(46 + nome.length), d = new DataView(dir.buffer);
      u32(d, [0, 0x02014b50]); u16(d, [4, 20]); u16(d, [6, 20]); u16(d, [8, 0x0800]); u16(d, [10, 0]); u16(d, [12, 0]); u16(d, [14, 0x21]);
      u32(d, [16, crc]); u32(d, [20, tam]); u32(d, [24, tam]); u16(d, [28, nome.length]); u32(d, [42, posicao]);
      dir.set(nome, 46);
      partes.push(local, a.dados); central.push(dir);
      posicao += local.length + tam;
    }
    const tamCentral = central.reduce((s, c) => s + c.length, 0);
    const fim = new Uint8Array(22), f = new DataView(fim.buffer);
    u32(f, [0, 0x06054b50]); u16(f, [8, arquivos.length]); u16(f, [10, arquivos.length]); u32(f, [12, tamCentral]); u32(f, [16, posicao]);
    const tudo = new Uint8Array(posicao + tamCentral + 22);
    let o = 0;
    for (const p of partes.concat(central, [fim])) { tudo.set(p, o); o += p.length; }
    return tudo;
  }

  const xml = (t) => String(t)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') // caracteres de controle não cabem em XML 1.0
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // 0 → A, 25 → Z, 26 → AA…
  function coluna(i) {
    let s = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  function celula(v, col, linha, estilo) {
    if (v == null || v === '') return '';
    const ref = coluna(col) + linha, s = estilo ? ' s="' + estilo + '"' : '';
    if (typeof v === 'number') return Number.isFinite(v) ? '<c r="' + ref + '"' + s + '><v>' + v + '</v></c>' : '';
    return '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + xml(v) + '</t></is></c>';
  }

  function folha(p) {
    const larguras = p.cabecalho.map((c, i) => {
      const maior = p.linhas.reduce((m, l) => Math.max(m, String(l[i] == null ? '' : l[i]).length), String(c).length);
      return Math.min(50, Math.max(8, maior + 2));
    });
    const linhas = [p.cabecalho.map((c, i) => celula(c, i, 1, 1)).join('')]
      .concat(p.linhas.map((l, r) => l.map((v, i) => celula(v, i, r + 2, 0)).join('')))
      .map((conteudo, r) => '<row r="' + (r + 1) + '">' + conteudo + '</row>').join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + larguras.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>' +
      '<sheetData>' + linhas + '</sheetData></worksheet>';
  }

  const nomeFolha = (n) => xml(String(n).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Planilha');

  function gerar(planilhas) {
    const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const principal = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const arquivos = [
      { nome: '[Content_Types].xml', texto: cab + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + tipo + 'sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="' + tipo + 'styles+xml"/>' +
        planilhas.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + tipo + 'worksheet+xml"/>').join('') + '</Types>' },
      { nome: '_rels/.rels', texto: cab + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { nome: 'xl/workbook.xml', texto: cab + '<workbook xmlns="' + principal + '" xmlns:r="' + rel + '"><sheets>' +
        planilhas.map((p, i) => '<sheet name="' + nomeFolha(p.nome) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
      { nome: 'xl/_rels/workbook.xml.rels', texto: cab + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        planilhas.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
        '<Relationship Id="rId' + (planilhas.length + 1) + '" Type="' + rel + '/styles" Target="styles.xml"/></Relationships>' },
      // Estilo 0 = normal; estilo 1 = negrito (cabeçalho).
      { nome: 'xl/styles.xml', texto: cab + '<styleSheet xmlns="' + principal + '">' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '</styleSheet>' },
    ].concat(planilhas.map((p, i) => ({ nome: 'xl/worksheets/sheet' + (i + 1) + '.xml', texto: folha(p) })));
    return zip(arquivos.map((a) => ({ nome: a.nome, dados: utf8(a.texto) })));
  }

  return { gerar, zip, crc32, coluna };
});
