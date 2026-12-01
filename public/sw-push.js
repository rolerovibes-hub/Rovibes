// Service worker do RoVibes: notificações (push) e o app guardado no aparelho (abre rápido, mesmo com internet ruim).
// O nome do arquivo continua sw-push.js para não perder as notificações já ligadas.
const CACHE_APP = "rovibes-app-v1";
const CACHE_ARQUIVOS = "rovibes-arquivos-v1";

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_APP).then((c) => c.addAll(["/", "/carregando.css"]).catch(() => undefined)));
});
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith("rovibes-") && n !== CACHE_APP && n !== CACHE_ARQUIVOS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);

// Até 3 s esperando a internet; depois usa a cópia guardada.
function comLimite(promessa, ms) {
  return new Promise((ok, falha) => {
    const t = setTimeout(() => falha(new Error("lento")), ms);
    promessa.then((r) => (clearTimeout(t), ok(r)), (e) => (clearTimeout(t), falha(e)));
  });
}

// A cada publicação do app entram arquivos novos em /assets/ e os antigos ficavam para sempre no aparelho.
// Mantém só os mais recentes (os antigos saem primeiro), para não encher a memória do celular.
const MAX_ARQUIVOS_APP = 120;
async function aparar() {
  const cache = await caches.open(CACHE_APP);
  const chaves = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/assets/"));
  const sobra = chaves.length - MAX_ARQUIVOS_APP;
  for (let i = 0; i < sobra; i++) await cache.delete(chaves[i]);
}

self.addEventListener("fetch", (evento) => {
  const req = evento.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // banco, mídia e outros serviços: direto pela internet

  // Telas do app: tenta a versão nova; se a internet demorar ou faltar, abre a guardada.
  if (req.mode === "navigate") {
    evento.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_APP);
        const rede = fetch(req).then((r) => {
          if (r.ok) cache.put("/", r.clone());
          return r;
        });
        try {
          return await comLimite(rede, 3000);
        } catch {
          const guardada = await cache.match("/");
          return guardada || rede;
        }
      })(),
    );
    return;
  }

  // Arquivos do app com nome versionado (/assets/...): nunca mudam, guardados para sempre.
  if (url.pathname.startsWith("/assets/")) {
    evento.respondWith(
      caches.open(CACHE_APP).then(async (cache) => {
        const guardado = await cache.match(req);
        if (guardado) return guardado;
        const r = await fetch(req);
        if (r.ok && !(r.headers.get("content-type") || "").includes("text/html")) cache.put(req, r.clone()).then(aparar).catch(() => undefined);
        return r;
      }),
    );
    return;
  }

  // Marca, sons, fontes e demais arquivos fixos: usa o guardado e atualiza por trás.
  if (/\.(png|webp|jpg|svg|css|woff2?|mp3|json|webmanifest)$/.test(url.pathname)) {
    evento.respondWith(
      caches.open(CACHE_ARQUIVOS).then(async (cache) => {
        const guardado = await cache.match(req);
        const novo = fetch(req)
          .then((r) => {
            if (r.ok) cache.put(req, r.clone());
            return r;
          })
          .catch(() => guardado);
        return guardado || novo;
      }),
    );
  }
});

self.addEventListener("push", (evento) => {
  let d = {};
  try {
    d = evento.data ? evento.data.json() : {};
  } catch {
    d = { titulo: "RoVibes", texto: evento.data ? evento.data.text() : "" };
  }
  const titulo = d.titulo || "RoVibes";
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      // App aberto e na frente: avisa a tela em vez de mostrar a notificação do sistema.
      const aberta = janelas.find((j) => j.visibilityState === "visible");
      if (aberta) {
        aberta.postMessage({ tipo: "rovibes:notificacao", titulo, texto: d.texto || "", link: d.link || "/" });
        return;
      }
      return self.registration.showNotification(titulo, {
        body: d.texto || "",
        icon: "/marca/rovibes-icone-192.png",
        badge: "/marca/rovibes-icone-192.png",
        tag: d.tag || undefined,
        renotify: !!d.tag,
        data: { link: d.link || "/" },
      });
    }),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const link = (evento.notification.data && evento.notification.data.link) || "/";
  const alvo = new URL(link, self.location.origin).href;
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const j of janelas) {
        if (j.url.startsWith(self.location.origin) && "focus" in j) {
          j.postMessage({ tipo: "rovibes:abrir", link });
          return j.focus();
        }
      }
      return self.clients.openWindow(alvo);
    }),
  );
});
