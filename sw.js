/* ProperHub — Service Worker
 * Estratégia:
 *   - Navegação/HTML  -> network-first (sempre busca a versão nova; cai no cache só offline)
 *   - Estáticos same-origin (GET) -> stale-while-revalidate (rápido + atualiza em 2º plano)
 *   - Cross-origin (ex.: GAS /exec em script.google.com) -> NUNCA intercepta: passa direto pra rede
 *   - Requisições não-GET (POST do pipeline/GAS) -> passam direto, nunca são cacheadas
 *
 * DISCIPLINA DE VERSÃO: bump em CACHE a cada deploy do app.
 * O activate abaixo apaga qualquer cache antigo com prefixo 'properhub-'.
 */
const CACHE = 'properhub-v34';  // 22/10/2026 11h — par do index v33 (cards Notas fiscais e Financeiro escondidos: Omie continua).  // 22/10/2026 — par do index v32 (card Notas fiscais).  // 07/10/2026 — par do index v31 (PIN sem type=password: fim do "Salvar senha?" do Chrome).  // 03/10/2026 — par do index v30 (login pela Edge do Supabase, GAS de reserva).  //  // 28/09/2026 — par do index v29 (TURBO: token do Postgres na sessão).  //  // 27/09/2026 — par do index v28 (PWAIT v4).  // 27/09/2026 — par do index v27 (aviso de sessão vencida que não trava).  // 26/09/2026 — par do index v26 (crachá do celular para a placa).  // 26/09/2026 — par do index v25 (PWAIT v3).  // 21/09/2026 — par do index v24 (guarda de botão v2). // 17/09/2026: par do index v23 (bloco CARIMBO: versao na tela derivada)
// par do Hub (ProperCare-backlog#663): cartão Minha área; minha.html é navegação (network-first), fica fora do APP_SHELL.
// (nota anterior: // 17/09/2026: par do index v22 (motores CFX + PWAIT)
// (nota anterior: // 03/09/2026: par do index v21 (login com sem_os, prazo de 45 s
                               // e tarja global sem "Script error." pelado). O bump aqui NÃO é
                               // detalhe: sem ele o celular que já abriu o Hub continua servindo
                               // o v20 do cache — ou seja, continua estourando em 15 s.
const SCOPE_PREFIX = '/ProperHub/';
const APP_SHELL = [
  '/ProperHub/',
  '/ProperHub/index.html',
  '/ProperHub/manifest.webmanifest',
  '/ProperHub/icon-192.png',
  '/ProperHub/icon-512.png',
  '/ProperHub/icon-maskable-512.png',
  '/ProperHub/apple-touch-icon.png',
  // v18 — faltavam no shell: dependiam do stale-while-revalidate oportunista,
  // então o primeiro boot offline depois de instalar podia ficar sem o
  // bootstrap PWA. O .catch do install já tolera asset ausente.
  '/ProperHub/proper-pwa.js',
  '/ProperHub/sw.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .catch(() => { /* algum asset pode não existir ainda; não bloquear a instalação */ })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('properhub-') && k !== CACHE)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Só cuida do mesmo origin e da própria pasta; o resto (GAS, fontes, etc.) segue pra rede
  if (url.origin !== self.location.origin) return;
  if (req.method !== 'GET') return;
  if (!url.pathname.startsWith(SCOPE_PREFIX)) return;

  const isNavigation =
    req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');

  if (isNavigation) {
    // v18 — network-first COM CORRIDA de 2500ms contra o cache (forma portada
    // do sw.js do PCF v76). Antes: o cache só entrava quando o fetch REJEITAVA,
    // então uma rede viva-porém-lenta segurava a tela branca do Hub — a
    // primeira tela de todo mundo — por segundos. Agora: se a rede não
    // respondeu em 2,5s e HÁ cache, serve o cache na hora; a rede continua em
    // background e atualiza o cache para a abertura seguinte.
    // ⚠ A disciplina de versão não muda: o bump do CACHE a cada deploy
    // continua obrigatório — a versão nova entra na abertura seguinte.
    event.respondWith((async () => {
      const cachedPromise = caches.match(req)
        .then((hit) => hit || caches.match('/ProperHub/index.html'))
        .catch(() => null);

      // rede: sempre atualiza o cache quando responder, mesmo perdendo a corrida
      const networkPromise = fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        });

      const timer = new Promise((resolve) => setTimeout(() => resolve('TIMEOUT'), 2500));
      const first = await Promise.race([networkPromise.catch(() => 'NETFAIL'), timer]);

      if (first !== 'TIMEOUT' && first !== 'NETFAIL') return first;  // rede chegou a tempo

      const cached = await cachedPromise;
      if (cached) {
        networkPromise.catch(() => {}); // segue atualizando em background, sem unhandled
        return cached;
      }
      // sem cache ainda (1ª instalação): só resta esperar a rede de verdade
      return networkPromise.catch(() =>
        caches.match('/ProperHub/index.html').then((hit) => hit || Response.error())
      );
    })());
    return;
  }

  // estáticos: stale-while-revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Permite que a página force a ativação imediata de uma versão nova do SW
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

/* ── Avisos com o app fechado (ProperCare-backlog#668) ──
 * A função de envio `avisos` manda a mensagem cifrada; o navegador decifra e entrega aqui: { titulo, corpo, tag, abrir }.
 * O toque abre a Minha área: na janela dela que já estiver aberta (sem recarregar) ou numa nova. */
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { /* mensagem sem formato: mostra o aviso genérico */ }
  event.waitUntil(self.registration.showNotification(d.titulo || 'ProperHub', {
    body: d.corpo || 'Toque para abrir a Minha área.', tag: d.tag || 'properhub', renotify: true, icon: 'icon-192.png', data: { abrir: d.abrir || 'ponto' }
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const abrir = (event.notification.data && event.notification.data.abrir) || 'ponto';
  event.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = L.find((x) => new URL(x.url).pathname === SCOPE_PREFIX + 'minha.html');
    if (c) { c.postMessage({ avisoAbrir: abrir }); return c.focus(); }
    return self.clients.openWindow(SCOPE_PREFIX + 'minha.html#' + abrir);
  })());
});
