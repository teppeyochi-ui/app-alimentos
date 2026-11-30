/*
 * core.js — Núcleo do Posta de Bacalhau (sem DOM): amostragens e amostras,
 * conta das medidas a partir dos pontos marcados na foto, estatística
 * (resumo, quartis, intervalo de confiança, regressão, histograma, amostras
 * fora do padrão) e o relatório em tabela, CSV e planilha.
 * Funciona no navegador (window.Nucleo) e no Node (testes).
 *
 * Unidades guardadas: comprimento, largura e espessura em milímetros; peso em
 * gramas. Os pontos da foto ficam em pixels da imagem guardada.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Nucleo = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PRODUTO_PADRAO = 'Posta de bacalhau';
  const QUADRO_PADRAO = 10; // mm de cada quadro da grade do tapete
  const FORMATO = 1; // versão do arquivo de backup

  // As grandezas do relatório, na ordem em que aparecem.
  const VARIAVEIS = [
    { chave: 'comp', nome: 'Comprimento', curto: 'Comp.', unidade: 'mm', casas: 0 },
    { chave: 'larg', nome: 'Largura', curto: 'Larg.', unidade: 'mm', casas: 0 },
    { chave: 'esp', nome: 'Espessura', curto: 'Esp.', unidade: 'mm', casas: 0 },
    { chave: 'peso', nome: 'Peso', curto: 'Peso', unidade: 'g', casas: 0 },
  ];

  // ---------- números e textos ----------

  // Lê um número digitado à brasileira ("182,5") ou com ponto ("182.5"). Vazio ou inválido = null.
  function numero(texto) {
    if (typeof texto === 'number') return Number.isFinite(texto) ? texto : null;
    const t = String(texto == null ? '' : texto).trim().replace(/\s/g, '');
    if (!t) return null;
    // Com vírgula, ela é a decimal e os pontos separam milhares; sem vírgula, o ponto é a decimal.
    const limpo = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(limpo)) return null;
    const n = Number(limpo);
    return Number.isFinite(n) ? n : null;
  }

  function fmt(x, casas) {
    if (x == null || !Number.isFinite(x)) return '—';
    const c = casas == null ? 0 : casas;
    return x.toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
  }

  const doisDigitos = (n) => String(n).padStart(2, '0');
  function dataCurta(isoOuData) {
    const d = new Date(isoOuData);
    if (isNaN(d)) return '';
    return doisDigitos(d.getDate()) + '/' + doisDigitos(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function hora(isoOuData) {
    const d = new Date(isoOuData);
    if (isNaN(d)) return '';
    return doisDigitos(d.getHours()) + ':' + doisDigitos(d.getMinutes());
  }

  let contador = 0;
  function novoId(prefixo, agora) {
    contador = (contador + 1) % 46656;
    const t = (agora ? +new Date(agora) : Date.now()).toString(36);
    const r = Math.floor(Math.random() * 1679616).toString(36).padStart(4, '0');
    return prefixo + t + contador.toString(36).padStart(3, '0') + r;
  }

  // ---------- amostragens e amostras ----------

  function novaAmostragem(campos, agora) {
    const c = campos || {};
    const quando = new Date(agora || Date.now()).toISOString();
    return {
      id: novoId('g', agora),
      produto: String(c.produto || '').trim() || PRODUTO_PADRAO,
      lote: String(c.lote || '').trim(),
      fornecedor: String(c.fornecedor || '').trim(),
      obs: String(c.obs || '').trim(),
      criada: quando,
    };
  }

  // Nome curto da amostragem para listas e títulos.
  function tituloAmostragem(g) {
    return g.lote ? g.produto + ' · lote ' + g.lote : g.produto;
  }

  function distancia(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

  // Pixels por milímetro da régua marcada na foto (dois pontos e a distância real entre eles).
  function pxPorMm(escala) {
    if (!escala || !escala.a || !escala.b) return null;
    const mm = +escala.mm, px = distancia(escala.a, escala.b);
    return mm > 0 && px > 0 ? px / mm : null;
  }

  // Comprimento e largura em mm a partir das linhas marcadas. O comprimento é sempre a maior das duas.
  function medidas(medida) {
    const ppm = pxPorMm(medida && medida.escala);
    if (!ppm || !medida.comp || !medida.larg) return null;
    const c = distancia(medida.comp.a, medida.comp.b) / ppm;
    const l = distancia(medida.larg.a, medida.larg.b) / ppm;
    return { comp: Math.max(c, l), larg: Math.min(c, l), pxPorMm: ppm };
  }

  // Monta a amostra pronta para guardar. `campos`: peso, esp, obs, comp, larg (números ou texto digitado).
  function novaAmostra(amostragem, campos, agora) {
    const c = campos || {};
    const a = {
      id: c.id || novoId('a', agora),
      amostragem: amostragem,
      criada: c.criada || new Date(agora || Date.now()).toISOString(),
      comp: numero(c.comp),
      larg: numero(c.larg),
      esp: numero(c.esp),
      peso: numero(c.peso),
      obs: String(c.obs || '').trim(),
    };
    if (c.medida) a.medida = c.medida;
    if (c.mini) a.mini = c.mini;
    if (c.foto) a.foto = true;
    return a;
  }

  // O que falta para a amostra poder ser guardada (lista de mensagens; vazia = pode guardar).
  function pendencias(a) {
    const falta = [];
    if (!(a.peso > 0)) falta.push('Informe o peso em gramas.');
    if (!(a.comp > 0) || !(a.larg > 0)) falta.push('Informe o comprimento e a largura.');
    if (a.esp != null && !(a.esp > 0)) falta.push('A espessura precisa ser maior que zero (ou fique em branco).');
    return falta;
  }

  const porOrdem = (amostras) => amostras.slice().sort((x, y) => (x.criada < y.criada ? -1 : x.criada > y.criada ? 1 : 0));

  // ---------- estatística ----------

  const soma = (v) => v.reduce((s, x) => s + x, 0);
  const media = (v) => (v.length ? soma(v) / v.length : null);

  // Quantil por interpolação linear entre os vizinhos (o mesmo do QUARTIL.INC do Excel).
  function quantil(ordenado, p) {
    const n = ordenado.length;
    if (!n) return null;
    const pos = (n - 1) * p, i = Math.floor(pos), f = pos - i;
    return i + 1 < n ? ordenado[i] + f * (ordenado[i + 1] - ordenado[i]) : ordenado[i];
  }

  // Valor crítico bicaudal de 95% da distribuição t de Student.
  const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
    2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
  function tStudent95(gl) {
    if (!(gl >= 1)) return null;
    if (gl <= 30) return T95[Math.round(gl) - 1];
    // Acima de 30 graus de liberdade: aproximação de Cornish-Fisher a partir da normal (z = 1,96).
    const z = 1.959964, g1 = (z ** 3 + z) / 4, g2 = (5 * z ** 5 + 16 * z ** 3 + 3 * z) / 96;
    return z + g1 / gl + g2 / (gl * gl);
  }

  // Resumo de uma lista de números: tendência central, dispersão, quartis e IC de 95% da média.
  function resumo(valores) {
    const v = valores.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
    const n = v.length;
    if (!n) return { n: 0 };
    const m = media(v);
    const dp = n > 1 ? Math.sqrt(soma(v.map((x) => (x - m) ** 2)) / (n - 1)) : null;
    const erro = dp != null ? tStudent95(n - 1) * dp / Math.sqrt(n) : null;
    return {
      n, media: m, mediana: quantil(v, 0.5), dp,
      cv: dp != null && m ? dp / Math.abs(m) * 100 : null,
      min: v[0], max: v[n - 1], amplitude: v[n - 1] - v[0],
      q1: quantil(v, 0.25), q3: quantil(v, 0.75),
      ic: erro, icMin: erro != null ? m - erro : null, icMax: erro != null ? m + erro : null,
      soma: soma(v),
    };
  }

  // Reta y = a + b·x pelos mínimos quadrados, com a correlação de Pearson.
  function regressao(pares) {
    const p = pares.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y));
    const n = p.length;
    if (n < 3) return null;
    const mx = media(p.map((q) => q.x)), my = media(p.map((q) => q.y));
    let sxx = 0, syy = 0, sxy = 0;
    for (const q of p) { sxx += (q.x - mx) ** 2; syy += (q.y - my) ** 2; sxy += (q.x - mx) * (q.y - my); }
    if (!(sxx > 0) || !(syy > 0)) return null;
    const b = sxy / sxx, r = sxy / Math.sqrt(sxx * syy);
    return { n, a: my - b * mx, b, r, r2: r * r };
  }

  // Como dizer a força de uma correlação em palavras.
  function forcaCorrelacao(r) {
    const a = Math.abs(r);
    return a >= 0.9 ? 'muito forte' : a >= 0.7 ? 'forte' : a >= 0.5 ? 'moderada' : a >= 0.3 ? 'fraca' : 'muito fraca';
  }

  // Passo "redondo" (1, 2, 2,5 ou 5 × 10ⁿ) igual ou acima do passo bruto.
  function passoRedondo(bruto) {
    if (!(bruto > 0)) return 1;
    const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
    const f = bruto / pot;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pot;
  }

  // Histograma com classes de largura redonda. Número de classes pela regra de Sturges (entre 4 e 10).
  // Cada classe vale [de, ate), menos a última, que inclui o valor máximo.
  function histograma(valores) {
    const v = valores.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    const n = v.length;
    if (n < 2) return null;
    const min = v[0], max = v[n - 1];
    const alvo = Math.max(4, Math.min(10, Math.ceil(1 + Math.log2(n))));
    let passo = passoRedondo((max - min) / alvo || Math.abs(min) / 10 || 1);
    let de = Math.floor(min / passo + 1e-9) * passo;
    let k = Math.max(1, Math.ceil((max - de) / passo - 1e-9));
    if (de + k * passo <= max) k++; // o máximo caiu exatamente na borda de cima
    const classes = [];
    for (let i = 0; i < k; i++) classes.push({ de: +(de + i * passo).toFixed(6), ate: +(de + (i + 1) * passo).toFixed(6), n: 0 });
    for (const x of v) classes[Math.min(k - 1, Math.max(0, Math.floor((x - de) / passo + 1e-9)))].n++;
    for (const c of classes) c.pct = c.n / n * 100;
    return { passo, classes, n, maior: Math.max.apply(null, classes.map((c) => c.n)) };
  }

  // Cercas de Tukey: fica fora do padrão o valor abaixo de Q1 − k·AIQ ou acima de Q3 + k·AIQ (AIQ = Q3 − Q1).
  // Com k = 2,2 (Hoaglin e Iglewicz) em vez do 1,5 dos gráficos de caixa: em amostragens pequenas e medidas
  // arredondadas, o 1,5 aponta posta demais que não tem nada de errado.
  const FATOR_CERCAS = 2.2;
  function cercas(valores) {
    const r = resumo(valores);
    if (r.n < 4) return null;
    const aiq = r.q3 - r.q1;
    if (!(aiq > 0)) return null; // metade das amostras com o mesmo valor: não há régua para dizer o que destoa
    return { min: r.q1 - FATOR_CERCAS * aiq, max: r.q3 + FATOR_CERCAS * aiq };
  }

  // ---------- relatório ----------

  /*
   * relatorio(amostragem, amostras) → tudo o que a tela, o CSV e a planilha mostram:
   *   variaveis  [{ chave, nome, unidade, casas, resumo, histograma, cercas }] (espessura só entra se alguém informou)
   *   relacoes   [{ x, y, pares, reg }] peso contra cada dimensão
   *   fora       [{ amostra, numero, motivos: [{ chave, nome, valor, lado }] }]
   *   linhas     amostras na ordem em que foram registradas, com o número de cada uma
   */
  function relatorio(amostragem, amostras) {
    const linhas = porOrdem(amostras).map((a, i) => Object.assign({ numero: i + 1 }, a));
    const variaveis = VARIAVEIS.map((def) => {
      const valores = linhas.map((a) => a[def.chave]).filter((x) => x != null);
      return Object.assign({}, def, { resumo: resumo(valores), histograma: histograma(valores), cercas: cercas(valores) });
    }).filter((v) => v.chave !== 'esp' || v.resumo.n > 0);

    const peso = variaveis.find((v) => v.chave === 'peso');
    const relacoes = variaveis.filter((v) => v.chave !== 'peso').map((v) => {
      const pares = linhas.filter((a) => a[v.chave] != null && a.peso != null).map((a) => ({ x: a[v.chave], y: a.peso, numero: a.numero }));
      return { x: v, y: peso, pares, reg: regressao(pares) };
    });

    const fora = [];
    for (const a of linhas) {
      const motivos = [];
      for (const v of variaveis) {
        const x = a[v.chave];
        if (x == null || !v.cercas) continue;
        if (x < v.cercas.min) motivos.push({ chave: v.chave, nome: v.nome, unidade: v.unidade, valor: x, lado: 'abaixo' });
        else if (x > v.cercas.max) motivos.push({ chave: v.chave, nome: v.nome, unidade: v.unidade, valor: x, lado: 'acima' });
      }
      if (motivos.length) fora.push({ amostra: a, numero: a.numero, motivos });
    }
    return { amostragem, n: linhas.length, variaveis, relacoes, fora, linhas, pesoTotal: peso ? peso.resumo.soma || 0 : 0 };
  }

  // As linhas da tabela "Resumo estatístico": uma por estatística, com um valor por variável.
  const ESTATISTICAS = [
    { chave: 'n', nome: 'Amostras', casas: () => 0 },
    { chave: 'media', nome: 'Média', casas: (c) => c + 1 },
    { chave: 'mediana', nome: 'Mediana', casas: (c) => c + 1 },
    { chave: 'dp', nome: 'Desvio padrão', casas: (c) => c + 1 },
    { chave: 'cv', nome: 'Coef. de variação (%)', casas: () => 1 },
    { chave: 'min', nome: 'Mínimo', casas: (c) => c },
    { chave: 'q1', nome: '1º quartil', casas: (c) => c + 1 },
    { chave: 'q3', nome: '3º quartil', casas: (c) => c + 1 },
    { chave: 'max', nome: 'Máximo', casas: (c) => c },
    { chave: 'amplitude', nome: 'Amplitude', casas: (c) => c },
    { chave: 'ic', nome: 'IC 95% da média (±)', casas: (c) => c + 1 },
  ];

  // Arredonda para a planilha sem deixar rabo de ponto flutuante.
  const arred = (x, casas) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(casas));

  // Tabelas do relatório como listas de células (texto ou número), para a planilha e o CSV.
  function tabelas(rel) {
    const g = rel.amostragem;
    const temEsp = rel.variaveis.some((v) => v.chave === 'esp');
    const cabAmostras = ['Nº', 'Data', 'Hora', 'Comprimento (mm)', 'Largura (mm)'].concat(temEsp ? ['Espessura (mm)'] : [], ['Peso (g)', 'Origem das medidas', 'Observação']);
    const amostras = rel.linhas.map((a) => [a.numero, dataCurta(a.criada), hora(a.criada), arred(a.comp, 1), arred(a.larg, 1)]
      .concat(temEsp ? [arred(a.esp, 1)] : [], [arred(a.peso, 1), a.medida ? 'foto' : 'digitada', a.obs || '']));

    const cabResumo = ['Estatística'].concat(rel.variaveis.map((v) => v.nome + ' (' + v.unidade + ')'));
    const resumoLinhas = ESTATISTICAS.map((e) => [e.nome].concat(rel.variaveis.map((v) => arred(v.resumo[e.chave], e.chave === 'n' ? 0 : 3))));

    const cabRel = ['Relação', 'Amostras', 'Correlação (r)', 'R²', 'Inclinação (g por mm)', 'Intercepto (g)'];
    const relLinhas = rel.relacoes.filter((r) => r.reg).map((r) => ['Peso × ' + r.x.nome.toLowerCase(), r.reg.n, arred(r.reg.r, 4), arred(r.reg.r2, 4), arred(r.reg.b, 4), arred(r.reg.a, 2)]);

    const dados = [['Produto', g.produto], ['Lote', g.lote || ''], ['Fornecedor', g.fornecedor || ''], ['Observação', g.obs || ''],
      ['Data', dataCurta(g.criada)], ['Amostras', rel.n], ['Peso total (g)', arred(rel.pesoTotal, 1)]];
    return {
      amostras: { nome: 'Amostras', cabecalho: cabAmostras, linhas: amostras },
      resumo: { nome: 'Resumo estatístico', cabecalho: cabResumo, linhas: resumoLinhas },
      relacoes: { nome: 'Relações', cabecalho: cabRel, linhas: relLinhas },
      dados: { nome: 'Amostragem', cabecalho: ['Campo', 'Valor'], linhas: dados },
    };
  }

  // CSV para o Excel brasileiro: ponto e vírgula entre as colunas, vírgula decimal e BOM no começo.
  function celulaCsv(v) {
    if (v == null) return '';
    if (typeof v === 'number') return String(v).replace('.', ',');
    const t = String(v);
    return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function csv(rel) {
    const t = tabelas(rel);
    const bloco = (tab) => [tab.cabecalho].concat(tab.linhas).map((l) => l.map(celulaCsv).join(';'));
    return '﻿' + [].concat(bloco(t.dados), [''], bloco(t.resumo), [''], bloco(t.relacoes), [''], bloco(t.amostras)).join('\r\n') + '\r\n';
  }

  // Nome de arquivo sem acentos nem símbolos.
  function nomeArquivo(g, extensao) {
    const base = (g.produto + (g.lote ? '-lote-' + g.lote : '')).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'amostragem';
    const d = new Date(g.criada);
    const dia = isNaN(d) ? '' : '-' + d.getFullYear() + doisDigitos(d.getMonth() + 1) + doisDigitos(d.getDate());
    return base + dia + '.' + extensao;
  }

  // ---------- backup ----------

  // O backup leva as amostragens e as amostras (com a miniatura); as fotos inteiras ficam no aparelho.
  function montarBackup(amostragens, amostras, config, agora) {
    return {
      app: 'posta-bacalhau', formato: FORMATO, gerado: new Date(agora || Date.now()).toISOString(),
      config: { quadroMm: (config && config.quadroMm) || QUADRO_PADRAO },
      amostragens,
      amostras: amostras.map((a) => { const c = Object.assign({}, a); delete c.foto; return c; }),
    };
  }

  // Confere e limpa um backup lido de arquivo ou texto. Lança erro com mensagem para a pessoa.
  function lerBackup(texto) {
    let o;
    try { o = typeof texto === 'string' ? JSON.parse(texto) : texto; } catch (e) { throw new Error('Este arquivo não é um backup do Posta de Bacalhau.'); }
    if (!o || o.app !== 'posta-bacalhau' || !Array.isArray(o.amostragens) || !Array.isArray(o.amostras)) throw new Error('Este arquivo não é um backup do Posta de Bacalhau.');
    if (o.formato > FORMATO) throw new Error('Este backup foi feito por uma versão mais nova do app. Atualize o app e tente de novo.');
    const amostragens = o.amostragens.filter((g) => g && typeof g.id === 'string' && g.id).map((g) => ({
      id: g.id, produto: String(g.produto || PRODUTO_PADRAO), lote: String(g.lote || ''), fornecedor: String(g.fornecedor || ''),
      obs: String(g.obs || ''), criada: isNaN(new Date(g.criada)) ? new Date().toISOString() : g.criada,
    }));
    const ids = new Set(amostragens.map((g) => g.id));
    const amostras = o.amostras.filter((a) => a && typeof a.id === 'string' && ids.has(a.amostragem)).map((a) => {
      const c = novaAmostra(a.amostragem, a);
      if (typeof a.mini !== 'string' || !a.mini.startsWith('data:image/')) delete c.mini;
      delete c.foto;
      return c;
    }).filter((a) => !pendencias(a).length);
    const q = o.config && +o.config.quadroMm;
    return { amostragens, amostras, config: { quadroMm: q > 0 && q <= 100 ? q : QUADRO_PADRAO } };
  }

  return {
    PRODUTO_PADRAO, QUADRO_PADRAO, VARIAVEIS, ESTATISTICAS, FATOR_CERCAS,
    numero, fmt, dataCurta, hora, novoId,
    novaAmostragem, tituloAmostragem, novaAmostra, pendencias, porOrdem,
    distancia, pxPorMm, medidas,
    media, quantil, tStudent95, resumo, regressao, forcaCorrelacao, passoRedondo, histograma, cercas,
    relatorio, tabelas, csv, nomeArquivo, montarBackup, lerBackup,
  };
});
