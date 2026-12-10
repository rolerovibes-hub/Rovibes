import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, BadgePercent, Bell, CalendarDays, MessageCircle, Newspaper, Send, Ticket, Truck, Megaphone, PartyPopper, UserPlus, X } from "lucide-react";
import { tempoAtras } from "./conteudo";
import { useAcessoRapido } from "./estadoAcesso";
import { Notificacao } from "./dadosNotificacoes";
import { PedirNotificacoes } from "@/components/PedirNotificacoes";
import { PreparoTela } from "@/components/Esqueleto";
import { IconeTaca } from "@/components/Brindar";
import { supabase } from "@/lib/supabase";
import { seguirPessoa } from "@/lib/pessoas";

/**
 * Notificações no estilo do pin do mapa (aprovado):
 * - agrupadas por publicação e tipo ("Angelica, Dina e mais 3 brindaram sua publicação");
 * - a publicação é o quadro central, com o ícone da ação no canto;
 * - até 3 pessoas: quadrinhos flutuando em volta; mais de 3: 3 em fila por cima + "+N";
 * - tocar nos quadrinhos abre quem brindou, resenhou e compartilhou aquela publicação.
 */

type Ator = NonNullable<Notificacao["ator"]>;
interface Grupo {
  chave: string;
  tipo: Notificacao["tipo"];
  origem?: string;
  atores: Ator[];
  itens: Notificacao[];
  quando: string;
  nova: boolean;
  link: string;
  alvo?: Notificacao["alvo"];
  capa?: string | null;
}

const ICONE: Record<Notificacao["tipo"], typeof Bell> = {
  pedido: Truck,
  cupom: BadgePercent,
  ingresso: Ticket,
  evento: CalendarDays,
  publicacao: Newspaper,
  promoter: Megaphone,
  brinde: Bell,
  seguidor: UserPlus,
  role: PartyPopper,
};

type Filtro = "tudo" | "brindes" | "resenhas" | "seguidores" | "roles";
const FILTROS: [Filtro, string][] = [
  ["tudo", "Tudo"],
  ["brindes", "🥂 Brindes"],
  ["resenhas", "💬 Resenhas"],
  ["seguidores", "Seguidores"],
  ["roles", "Rolês"],
];
const passa = (g: Grupo, f: Filtro) =>
  f === "tudo" ||
  (f === "brindes" && g.tipo === "brinde") ||
  (f === "resenhas" && (g.origem === "comentario" || g.origem === "resposta")) ||
  (f === "seguidores" && g.tipo === "seguidor") ||
  (f === "roles" && (g.tipo === "role" || g.tipo === "evento"));

const primeiro = (n: string) => n.split(" ")[0] || n;

/** "Angelica", "Angelica e Dina", "Angelica, Dina e Bruna", "Angelica, Dina, Bruna e mais 4". */
function nomes(atores: Ator[]) {
  const n = atores.map((a) => primeiro(a.nome));
  const B = (s: string, i: number) => <b key={i}>{s}</b>;
  if (n.length <= 1) return [B(n[0] ?? "Alguém", 0)];
  if (n.length === 2) return [B(n[0], 0), " e ", B(n[1], 1)];
  if (n.length === 3) return [B(n[0], 0), ", ", B(n[1], 1), " e ", B(n[2], 2)];
  return [B(n[0], 0), ", ", B(n[1], 1), ", ", B(n[2], 2), " e ", <b key={3}>mais {n.length - 3}</b>];
}

function frase(g: Grupo) {
  const varios = g.atores.length > 1;
  switch (g.origem) {
    case "brinde":
      return varios ? " brindaram sua publicação" : " brindou sua publicação";
    case "brinde_comentario":
      return varios ? " brindaram seu comentário" : " brindou seu comentário";
    case "comentario":
      return varios ? " resenharam sua publicação" : " resenhou sua publicação";
    case "resposta":
      return varios ? " responderam seu comentário" : " respondeu seu comentário";
    case "seguidor":
      return varios ? " começaram a seguir você" : " começou a seguir você";
    default:
      return null;
  }
}

function secao(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  if (d >= hoje) return "Hoje";
  if (d.getTime() >= hoje.getTime() - 6 * 86400000) return "Esta semana";
  return "Anteriores";
}

/** Agrupa: mesma seção + mesmo tipo + mesma publicação (seguidores: todos da seção juntos). */
function agrupar(lista: Notificacao[], vistoAntes: string): { titulo: string; grupos: Grupo[] }[] {
  const secoes = new Map<string, Map<string, Grupo>>();
  for (const n of lista) {
    const s = secao(n.quando);
    const agrupa = n.ator && (n.origem === "seguidor" || (n.alvo && ["brinde", "brinde_comentario", "comentario", "resposta"].includes(n.origem ?? "")));
    const chave = agrupa ? `${n.origem}:${n.alvo?.id ?? ""}` : n.id;
    const mapa = secoes.get(s) ?? new Map<string, Grupo>();
    secoes.set(s, mapa);
    const nova = !!n.agora || n.quando > vistoAntes;
    const g = mapa.get(chave);
    if (g) {
      g.itens.push(n);
      if (n.ator && !g.atores.some((a) => a.id === n.ator!.id)) g.atores.push(n.ator);
      g.nova ||= nova;
    } else {
      mapa.set(chave, {
        chave,
        tipo: n.tipo,
        origem: n.origem,
        atores: n.ator ? [n.ator] : [],
        itens: [n],
        quando: n.quando,
        nova,
        link: n.link,
        alvo: n.alvo,
        capa: n.capa,
      });
    }
  }
  return ["Hoje", "Esta semana", "Anteriores"]
    .filter((s) => secoes.has(s))
    .map((s) => ({ titulo: s, grupos: [...secoes.get(s)!.values()].sort((a, b) => b.quando.localeCompare(a.quando)) }));
}

/** Ícone da ação no canto do quadro central. */
function IconeAcao({ g }: { g: Grupo }) {
  const base = "absolute -bottom-1.5 -right-1.5 z-[5] flex h-[22px] w-[22px] items-center justify-center rounded-[7px] border-2 border-fundo text-white";
  if (g.tipo === "brinde")
    return (
      <span className={clsx(base, "bg-gradient-to-br from-[#9333EA] to-[#DB2777]")}>
        <IconeTaca cheia className="h-3 w-3" corDoTexto />
      </span>
    );
  if (g.origem === "comentario" || g.origem === "resposta")
    return (
      <span className={clsx(base, "bg-[#2563eb]")}>
        <MessageCircle className="h-3 w-3" />
      </span>
    );
  if (g.tipo === "seguidor")
    return (
      <span className={clsx(base, "bg-marca")}>
        <UserPlus className="h-3 w-3" />
      </span>
    );
  return null;
}

const LADO = 56; // quadro central
const Q = 26; // quadrinho de pessoa
const POSICOES = [
  { x: -0.62, y: 0.05 },
  { x: -0.38, y: -0.5 },
  { x: 0.2, y: -0.62 },
];

function Quadrinho({ a, estilo, classe }: { a: Ator; estilo: React.CSSProperties; classe?: string }) {
  return a.foto_url ? (
    <img src={a.foto_url} alt="" loading="lazy" style={estilo} className={clsx("absolute rounded-[8px] border-2 border-destaque object-cover shadow-md", classe)} />
  ) : (
    <span style={estilo} className={clsx("absolute flex items-center justify-center rounded-[8px] border-2 border-destaque bg-superficie text-[11px] font-bold shadow-md", classe)}>
      {primeiro(a.nome).slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Quadro central (publicação, "Você" ou ícone) com as pessoas em volta, como no pin do mapa. */
function Alvo({ g, aoTocarPessoas }: { g: Grupo; aoTocarPessoas?: () => void }) {
  const Icone = ICONE[g.tipo];
  const centro = g.capa ? (
    <img src={g.capa} alt="" loading="lazy" className="h-full w-full rounded-[15px] object-cover shadow-md" />
  ) : g.tipo === "seguidor" ? (
    <span className="flex h-full w-full items-center justify-center rounded-[15px] bg-destaque-suave text-[13px] font-bold text-destaque">Você</span>
  ) : (
    <span className={clsx("flex h-full w-full items-center justify-center rounded-[15px]", g.tipo === "pedido" ? "bg-magenta/15 text-magenta" : "bg-destaque-suave text-destaque")}>
      <Icone className="h-6 w-6" />
    </span>
  );
  const pessoas = g.atores;
  const fila = pessoas.length > 3;
  const largFila = 17 * 3 + Q;
  return (
    <span className="relative shrink-0" style={{ width: LADO, height: LADO }}>
      {centro}
      <IconeAcao g={g} />
      {pessoas.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            aoTocarPessoas?.();
          }}
          className="absolute inset-0 z-[4]"
          aria-label="Ver quem interagiu"
        >
          {fila
            ? [
                ...pessoas.slice(0, 3).map((a, i) => (
                  <Quadrinho key={a.id} a={a} estilo={{ width: Q, height: Q, left: LADO / 2 - largFila / 2 + i * 17, top: -Q + 2, zIndex: 6 - i }} />
                )),
                <span
                  key="mais"
                  style={{ width: Q, height: Q, left: LADO / 2 - largFila / 2 + 3 * 17, top: -Q + 2, zIndex: 7 }}
                  className="absolute flex items-center justify-center rounded-[8px] border-2 border-destaque bg-superficie text-[10.5px] font-bold text-destaque shadow-md"
                >
                  +{pessoas.length - 3}
                </span>,
              ]
            : pessoas.map((a, i) => (
                <Quadrinho
                  key={a.id}
                  a={a}
                  classe="notif-flutuar"
                  estilo={{ width: Q, height: Q, left: LADO / 2 + POSICOES[i].x * LADO - Q / 2, top: LADO * 0.3 + POSICOES[i].y * LADO - Q / 2, animationDelay: `${i * 0.45}s` }}
                />
              ))}
        </button>
      )}
    </span>
  );
}

function Linha({ g, aoTocarPessoas }: { g: Grupo; aoTocarPessoas: (g: Grupo) => void }) {
  const f = frase(g);
  const ultima = g.itens[0];
  const comentario = (g.origem === "comentario" || g.origem === "resposta") && ultima.texto ? `: “${ultima.texto.slice(0, 80)}”` : "";
  const temGente = g.atores.length > 0;
  return (
    <li>
      <Link
        to={g.link}
        className={clsx("flex items-center gap-4 py-3 pr-4 hover:bg-elevado", temGente ? "pl-8 pt-7" : "pl-4", g.nova && "bg-destaque-suave/50")}
      >
        <Alvo g={g} aoTocarPessoas={g.alvo || g.tipo === "seguidor" ? () => aoTocarPessoas(g) : undefined} />
        <span className="min-w-0 flex-1 text-[14.5px] leading-snug">
          {f ? (
            <>
              {nomes(g.atores)}
              {f}
              {comentario}
            </>
          ) : (
            <>
              <span className="block font-medium">{ultima.titulo}</span>
              {ultima.texto && <span className="block text-[13px] text-suave">{ultima.texto}</span>}
            </>
          )}
          <span className="mt-0.5 block text-[12.5px] text-suave">{ultima.agora ? "agora" : tempoAtras(g.quando)}</span>
        </span>
        {g.nova && <span className="h-2 w-2 shrink-0 rounded-full bg-magenta" />}
      </Link>
    </li>
  );
}

type Pessoa = { tipo: "brinde" | "resenha" | "compartilhamento"; id: string; nome: string; usuario: string | null; foto_url: string | null; quando: string; sou_eu: boolean; sigo: boolean };
const ABAS: { tipo: Pessoa["tipo"]; nome: string }[] = [
  { tipo: "brinde", nome: "🥂 Brindes" },
  { tipo: "resenha", nome: "💬 Resenhas" },
  { tipo: "compartilhamento", nome: "Compart." },
];

/** Lista de quem interagiu com a publicação (ou dos novos seguidores), separada por tipo, com "Seguir". */
function FolhaPessoas({ g, fechar }: { g: Grupo; fechar: () => void }) {
  const navegar = useNavigate();
  const [lista, setLista] = useState<Pessoa[] | null>(null);
  const [aba, setAba] = useState<Pessoa["tipo"]>(g.origem === "comentario" || g.origem === "resposta" ? "resenha" : "brinde");
  const [seguindo, setSeguindo] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!g.alvo) {
      // Seguidores: as pessoas do grupo.
      setLista(g.atores.map((a) => ({ tipo: "brinde", id: a.id, nome: a.nome, usuario: a.usuario, foto_url: a.foto_url, quando: g.quando, sou_eu: false, sigo: false })));
      void supabase.auth.getSession().then(async ({ data: s }) => {
        const eu = s.session?.user.id;
        if (!eu) return;
        const { data } = await supabase
          .from("seguidores_pessoas")
          .select("seguido_id")
          .eq("seguidor_id", eu)
          .in("seguido_id", g.atores.map((a) => a.id))
          .in("situacao", ["ativo", "pendente"]);
        setSeguindo(new Set(((data ?? []) as { seguido_id: string }[]).map((x) => x.seguido_id)));
      });
      return;
    }
    supabase.rpc("interacoes_da_publicacao", { p_tipo: g.alvo.tipo, p_id: g.alvo.id }).then(({ data }) => {
      const l = (data ?? []) as Pessoa[];
      setLista(l);
      setSeguindo(new Set(l.filter((p) => p.sigo).map((p) => p.id)));
    });
  }, [g]);
  const contagem = (t: Pessoa["tipo"]) => (lista ?? []).filter((p) => p.tipo === t).length;
  const mostrar = g.alvo ? (lista ?? []).filter((p) => p.tipo === aba) : lista ?? [];
  const seguir = async (id: string) => {
    setSeguindo((s) => new Set(s).add(id));
    try {
      await seguirPessoa(id);
    } catch {
      setSeguindo((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };
  return createPortal(
    <div className="fixed inset-0 z-[78] flex items-end justify-center bg-black/50" role="dialog" aria-modal="true" onClick={fechar}>
      <div className="folha flex max-h-[80vh] w-full max-w-md flex-col rounded-t-3xl bg-superficie text-texto" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-borda" />
        <div className="flex items-center gap-3 px-4 pb-2 pt-3">
          {g.capa ? (
            <img src={g.capa} alt="" className="h-12 w-12 rounded-[12px] object-cover" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-destaque-suave text-destaque">
              <UserPlus className="h-5 w-5" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <b className="block">{g.alvo ? "Sua publicação" : "Novos seguidores"}</b>
            <span className="block text-[13px] text-suave">{tempoAtras(g.quando)}</span>
          </span>
          <button onClick={fechar} className="-mr-2 rounded-full p-2 hover:bg-elevado" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        {g.alvo && (
          <div className="flex gap-1.5 px-4 pb-2">
            {ABAS.map((a) => (
              <button
                key={a.tipo}
                onClick={() => setAba(a.tipo)}
                className={clsx("inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px]", aba === a.tipo ? "bg-texto text-fundo" : "bg-elevado")}
              >
                {a.tipo === "compartilhamento" && <Send className="h-3.5 w-3.5" />}
                {a.nome} {lista ? contagem(a.tipo) : ""}
              </button>
            ))}
          </div>
        )}
        <div className="flex-1 overflow-y-auto pb-[max(12px,env(safe-area-inset-bottom))]">
          {lista === null ? (
            <p className="py-8 text-center text-sm text-suave">Carregando...</p>
          ) : mostrar.length === 0 ? (
            <p className="py-8 text-center text-sm text-suave">Ninguém por aqui ainda.</p>
          ) : (
            <ul>
              {mostrar.map((p) => (
                <li key={`${p.tipo}-${p.id}`} className="flex items-center gap-3 px-4 py-2">
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    onClick={() => {
                      fechar();
                      navegar(p.sou_eu ? "/perfil" : p.usuario ? `/p/${p.usuario}` : "/");
                    }}
                  >
                    {p.foto_url ? (
                      <img src={p.foto_url} alt="" className="h-11 w-11 shrink-0 rounded-[13px] object-cover" />
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-destaque-suave font-bold text-destaque">{primeiro(p.nome).slice(0, 1)}</span>
                    )}
                    <span className="min-w-0">
                      <b className="block truncate">{p.nome}</b>
                      <span className="block truncate text-[13px] text-suave">
                        {p.usuario ? `@${p.usuario} · ` : ""}
                        {tempoAtras(p.quando)}
                      </span>
                    </span>
                  </button>
                  {!p.sou_eu &&
                    (seguindo.has(p.id) ? (
                      <span className="rounded-full bg-elevado px-3.5 py-1.5 text-[13px] font-semibold">Seguindo</span>
                    ) : (
                      <button onClick={() => void seguir(p.id)} className="rounded-full bg-marca px-3.5 py-1.5 text-[13px] font-semibold text-marca-texto">
                        {g.tipo === "seguidor" ? "Seguir de volta" : "Seguir"}
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function Notificacoes() {
  const { notificacoes, notificacoesCarregadas, marcarLidas, visto } = useAcessoRapido();
  const navegar = useNavigate();
  const [vistoAntes] = useState(visto);
  const [filtro, setFiltro] = useState<Filtro>("tudo");
  const [aberto, setAberto] = useState<Grupo | null>(null);

  useEffect(() => {
    document.title = "Notificações · RoVibes";
    const t = window.setTimeout(marcarLidas, 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const secoes = useMemo(() => agrupar(notificacoes, vistoAntes), [notificacoes, vistoAntes]);
  const filtradas = secoes.map((s) => ({ ...s, grupos: s.grupos.filter((g) => passa(g, filtro)) })).filter((s) => s.grupos.length);

  return (
    <PreparoTela tipo="notificacoes" pronto={notificacoesCarregadas}>
    <div className="pb-6">
      <div className="flex items-center gap-2 px-2 pt-3">
        <button onClick={() => navegar(-1)} className="rounded-full p-2 hover:bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-semibold">Notificações</h1>
      </div>
      {notificacoes.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto px-4 pb-1 pt-2 [scrollbar-width:none]">
          {FILTROS.map(([f, nome]) => (
            <button
              key={f}
              onClick={() => setFiltro(f)}
              className={clsx("shrink-0 rounded-full px-3.5 py-1.5 text-[13.5px]", filtro === f ? "bg-texto text-fundo" : "bg-elevado text-suave")}
            >
              {nome}
            </button>
          ))}
        </div>
      )}
      {notificacoes.length === 0 || filtradas.length === 0 ? (
        <div className="px-6 py-16 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-destaque-suave text-destaque">
            <Bell className="h-6 w-6" />
          </span>
          <p className="mt-4 font-semibold">Nada novo por aqui</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-suave">
            {notificacoes.length === 0 ? "Avisos de pedidos, cupons, ingressos e novidades dos lugares que você segue aparecem aqui." : "Nenhuma notificação deste tipo."}
          </p>
        </div>
      ) : (
        filtradas.map((s) => (
          <section key={s.titulo}>
            <h2 className="px-4 pb-1 pt-4 text-[15px] font-bold">{s.titulo}</h2>
            <ul>
              {s.grupos.map((g) => (
                <Linha key={g.chave} g={g} aoTocarPessoas={setAberto} />
              ))}
            </ul>
          </section>
        ))
      )}
      <PedirNotificacoes />
      {aberto && <FolhaPessoas g={aberto} fechar={() => setAberto(null)} />}
    </div>
    </PreparoTela>
  );
}
