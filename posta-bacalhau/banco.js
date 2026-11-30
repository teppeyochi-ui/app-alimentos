/*
 * banco.js — Guarda tudo no próprio aparelho (IndexedDB do navegador):
 *   amostragens  uma ficha por amostragem (produto, lote, fornecedor…)
 *   amostras     uma ficha por posta medida (medidas, peso, miniatura da foto)
 *   fotos        a foto inteira de cada amostra, para poder remedir depois
 * O localStorage não serviria: é pequeno demais para fotos.
 * Todas as funções devolvem promessas.
 */
(function (raiz) {
  'use strict';
  const NOME = 'posta-bacalhau', VERSAO_BANCO = 1;
  let aberto = null;

  function abrir() {
    if (aberto) return aberto;
    aberto = new Promise((ok, falha) => {
      let pedido;
      try { pedido = indexedDB.open(NOME, VERSAO_BANCO); } catch (e) { falha(e); return; }
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        if (!db.objectStoreNames.contains('amostragens')) db.createObjectStore('amostragens', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('amostras')) db.createObjectStore('amostras', { keyPath: 'id' }).createIndex('amostragem', 'amostragem');
        if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos', { keyPath: 'id' });
      };
      pedido.onsuccess = () => {
        const db = pedido.result;
        // Outra aba pediu para atualizar o banco: solta a conexão para não travá-la.
        db.onversionchange = () => { db.close(); aberto = null; };
        ok(db);
      };
      pedido.onerror = () => falha(pedido.error);
      pedido.onblocked = () => falha(new Error('O banco está aberto em outra aba.'));
    });
    aberto.catch(() => { aberto = null; });
    return aberto;
  }

  // Roda `fn(lojas)` numa transação e espera ela terminar. `fn` pode devolver um pedido (o resultado dele é o valor da promessa).
  function transacao(nomes, modo, fn) {
    return abrir().then((db) => new Promise((ok, falha) => {
      const t = db.transaction(nomes, modo), lojas = {};
      for (const n of nomes) lojas[n] = t.objectStore(n);
      let pedido;
      try { pedido = fn(lojas); } catch (e) { falha(e); return; }
      t.oncomplete = () => ok(pedido && 'result' in pedido ? pedido.result : undefined);
      t.onerror = () => falha(t.error);
      t.onabort = () => falha(t.error || new Error('Não consegui guardar os dados neste aparelho.'));
    }));
  }

  const Banco = {
    // Tudo o que as telas precisam, de uma vez: { amostragens: [...], amostras: [...] } (sem as fotos inteiras).
    carregar() {
      return abrir().then((db) => new Promise((ok, falha) => {
        const t = db.transaction(['amostragens', 'amostras'], 'readonly');
        const a = t.objectStore('amostragens').getAll(), b = t.objectStore('amostras').getAll();
        t.oncomplete = () => ok({ amostragens: a.result, amostras: b.result });
        t.onerror = () => falha(t.error);
      }));
    },

    salvarAmostragem(g) { return transacao(['amostragens'], 'readwrite', (l) => l.amostragens.put(g)); },

    // Apaga a amostragem com todas as amostras e fotos dela.
    excluirAmostragem(id, idsAmostras) {
      return transacao(['amostragens', 'amostras', 'fotos'], 'readwrite', (l) => {
        l.amostragens.delete(id);
        for (const a of idsAmostras) { l.amostras.delete(a); l.fotos.delete(a); }
      });
    },

    // Guarda a amostra e, se veio, a foto inteira dela (Blob).
    salvarAmostra(a, foto) {
      return transacao(['amostras', 'fotos'], 'readwrite', (l) => {
        l.amostras.put(a);
        if (foto) l.fotos.put({ id: a.id, blob: foto });
      });
    },

    excluirAmostra(id) {
      return transacao(['amostras', 'fotos'], 'readwrite', (l) => { l.amostras.delete(id); l.fotos.delete(id); });
    },

    // A foto inteira de uma amostra (Blob) ou null.
    lerFoto(id) { return transacao(['fotos'], 'readonly', (l) => l.fotos.get(id)).then((r) => (r ? r.blob : null)); },

    // Restauração de backup: acrescenta ou atualiza as fichas (as fotos inteiras não vêm no backup).
    importar(amostragens, amostras) {
      return transacao(['amostragens', 'amostras'], 'readwrite', (l) => {
        for (const g of amostragens) l.amostragens.put(g);
        for (const a of amostras) l.amostras.put(a);
      });
    },

    apagarTudo() {
      return transacao(['amostragens', 'amostras', 'fotos'], 'readwrite', (l) => { l.amostragens.clear(); l.amostras.clear(); l.fotos.clear(); });
    },
  };

  raiz.Banco = Banco;
})(typeof self !== 'undefined' ? self : this);
