import { useCallback, useEffect, useState } from "react";
import { IconePapo } from "@/components/IconesRoVibes";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Check, CheckCheck, ChevronRight, PartyPopper, PenSquare, Search, UserPlus, Users, X } from "lucide-react";
import { Carregando } from "@/components/Carregando";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { abrirConversa, ConversaResumo, faltaBanco, horaMensagem, quandoPlano, useAoVivoChat } from "@/lib/chat";
import { DadosRole, EscolherPessoas, FormularioRole } from "./NovoRole";
import { SalaAgora, salasAgora } from "@/lib/aoVivo";
import { pedirLocalizacao } from "./dados";
import { Store } from "lucide-react";
import { seVisivel } from "@/lib/visivel";

export function Chats() {
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const [lista, setLista] = useState<ConversaResumo[] | null>(null);
  const [verPedidos, setVerPedidos] = useState(false);
  const [filtro, setFiltro] = useState<"todas" | "pessoas" | "grupos" | "planos">("todas");
  const [busca, setBusca] = useState("");
  const [nova, setNova] = useState<null | "mensagem" | "role">(params.get("novoRole") !== null ? "role" : null);
  const [erro, setErro] = useState("");

  const [extras, setExtras] = useState<Map<string, ExtraConversa>>(new Map());
  const [diretas, setDiretas] = useState<Map<string, EstadoDireta>>(new Map());
  const [online, setOnline] = useState<AmigoOnline[]>([]);
  // Quem está online muda sem mensagem nova: confere a cada minuto.
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      supabase.rpc("estado_diretas").then(({ data, error }) => !error && setDiretas(new Map(((data ?? []) as EstadoDireta[]).map((x) => [x.conversa_id, x]))));
      supabase.rpc("amigos_online").then(({ data, error }) => !error && setOnline((data ?? []) as AmigoOnline[]));
    }, 60000);
    return () => window.clearInterval(t);
  }, []);
  const carregar = useCallback(() => {
    supabase.rpc("minhas_conversas").then(({ data, error }) => {
      if (error) setErro(faltaBanco(error.message) ? "Falta aplicar a atualização 014 do banco." : mensagemDeErro(error));
      setLista((data ?? []) as ConversaResumo[]);
    });
    supabase.rpc("extras_conversas").then(({ data, error }) => {
      if (!error) setExtras(new Map(((data ?? []) as ExtraConversa[]).map((x) => [x.conversa_id, x])));
    });
    void supabase.rpc("estou_online").then(() => undefined, () => undefined);
    supabase.rpc("estado_diretas").then(({ data, error }) => {
      if (!error) setDiretas(new Map(((data ?? []) as EstadoDireta[]).map((x) => [x.conversa_id, x])));
    });
    supabase.rpc("amigos_online").then(({ data, error }) => {
      if (!error) setOnline((data ?? []) as AmigoOnline[]);
    });
  }, []);
  useEffect(() => {
    document.title = "Chat · RoVibes";
    carregar();
  }, [carregar]);
  useAoVivoChat("lista-chat", null, carregar);

  const pedidos = (lista ?? []).filter((c) => c.situacao === "pedido");
  const conversas = (lista ?? []).filter((c) => c.situacao === "ativo");
  const termo = busca
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const visiveis = (verPedidos ? pedidos : conversas)
    .filter((c) => filtro === "todas" || (filtro === "pessoas" ? c.tipo === "direta" : filtro === "grupos" ? c.tipo === "role" : c.tem_plano))
    .filter(
      (c) =>
        !termo ||
        `${c.titulo ?? ""} ${c.link ?? ""} ${c.local_nome ?? ""}`
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .includes(termo),
    );

  const fecharNova = () => {
    setNova(null);
    if (params.has("novoRole")) setParams({}, { replace: true });
  };

  return (
    <div className="pb-6">
      <div className="flex items-center gap-2 px-4 pt-3">
        {verPedidos && (
          <button onClick={() => setVerPedidos(false)} className="-ml-2 rounded-full p-2 hover:bg-elevado" aria-label="Voltar para as conversas">
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <h1 className="flex-1 text-[22px] font-semibold">{verPedidos ? "Pedidos de mensagem" : "Mensagens"}</h1>
        {!verPedidos && (
          <>
            <Link to="/comunidades" className="rounded-full p-2 hover:bg-elevado" aria-label="Comunidades">
              <Users className="h-5 w-5" />
            </Link>
            <button onClick={() => setNova("role")} className="rounded-full p-2 text-magenta hover:bg-elevado" aria-label="Novo rolê em grupo">
              <PartyPopper className="h-5 w-5" />
            </button>
            <button onClick={() => setNova("mensagem")} className="rounded-full p-2 hover:bg-elevado" aria-label="Nova mensagem">
              <PenSquare className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {!verPedidos && <AoVivoAgora />}

      {!verPedidos && (
        <>
          <label className="relative mx-4 mt-2 block">
            <span className="sr-only">Buscar conversas</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-suave" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar conversas..."
              className="h-10 w-full rounded-full bg-elevado pl-10 pr-3 text-[15px] placeholder:text-suave focus:outline-none focus:ring-2 focus:ring-marca/60"
            />
          </label>
          <div className="mt-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="tablist" aria-label="Filtrar conversas">
            {(
              [
                ["todas", "Todas"],
                ["pessoas", "Pessoas"],
                ["grupos", "Grupos"],
                ["planos", "Planos"],
              ] as const
            ).map(([v, n]) => (
              <button
                key={v}
                role="tab"
                aria-selected={filtro === v}
                onClick={() => setFiltro(v)}
                className={clsx(
                  "shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors",
                  filtro === v ? "bg-texto font-medium text-fundo" : "bg-elevado text-suave hover:text-texto",
                )}
              >
                {n}
              </button>
            ))}
          </div>
          {pedidos.length > 0 && (
            <button onClick={() => setVerPedidos(true)} className="mt-2 flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-elevado">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-elevado text-destaque">
                <UserPlus className="h-5 w-5" />
              </span>
              <span className="flex-1">
                <span className="block text-[15px] font-semibold">
                  {pedidos.length} {pedidos.length === 1 ? "pedido de mensagem" : "pedidos de mensagem"}
                </span>
                <span className="block text-[13px] text-suave">De quem você não segue e convites para grupos</span>
              </span>
              <ChevronRight className="h-4 w-4 text-suave" />
            </button>
          )}
        </>
      )}

      {erro && <p className="px-4 pt-3 text-sm text-perigo">{erro}</p>}
      {online.length > 0 && !busca && filtro === "todas" && !verPedidos && <FilaOnline pessoas={online} />}
      {lista === null ? (
        <Carregando compacto />
      ) : visiveis.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <IconePapo className="mx-auto h-8 w-8 text-suave" />
          {busca || filtro !== "todas" ? (
            <p className="mt-3 text-sm text-suave">Nenhuma conversa encontrada.</p>
          ) : verPedidos ? (
            <p className="mt-3 text-sm text-suave">Nenhum pedido agora.</p>
          ) : (
            <>
              <p className="mt-3 font-semibold">Nenhuma conversa ainda</p>
              <p className="mx-auto mt-1 max-w-xs text-sm text-suave">Chame alguém pelo perfil, compartilhe um lugar e combinem o rolê por aqui.</p>
              <button className="botao-principal mt-5" onClick={() => setNova("mensagem")}>
                <PenSquare className="h-4 w-4" />
                Nova mensagem
              </button>
            </>
          )}
        </div>
      ) : (
        <ul className="mt-1">
          {visiveis.map((c) => {
            const naoLida = c.nao_lidas > 0;
            const extra = extras.get(c.id);
            const direta = c.tipo === "direta" ? diretas.get(c.id) : undefined;
            return (
              <li key={c.id}>
                <Link to={`/chat/${c.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-elevado">
                  <span className="relative flex shrink-0">
                    <IconeLista c={c} extra={extra} />
                    {direta?.online && <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-[2.5px] border-fundo bg-[#22c55e]" aria-label="online agora" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={clsx("min-w-0 flex-1 truncate text-[15px]", naoLida ? "font-bold" : "font-medium")}>{c.titulo}</span>
                      <span className={clsx("shrink-0 text-[12px]", naoLida ? "font-semibold text-texto" : "text-suave")}>{horaMensagem(c.ultima_em)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {extra?.comunidade ? (
                        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[#db2777]">
                          Comunidade · {c.membros} {c.membros === 1 ? "membro" : "membros"}
                        </span>
                      ) : (
                        <span className={clsx("min-w-0 flex-1 truncate text-[14px]", naoLida ? "font-medium text-texto" : "text-suave")}>
                          {c.ultima_minha ? "Você: " : ""}
                          {c.ultima_texto ?? ""}
                          {c.ultima_minha && direta && <Tiques enviada={c.ultima_em} estado={direta} />}
                        </span>
                      )}
                      {naoLida && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-magenta" aria-label={`${c.nao_lidas} não lidas`} />}
                    </span>
                    {c.tem_plano && (
                      <span className={clsx("mt-0.5 block truncate text-[12px] font-medium", c.plano_situacao === "confirmado" ? "text-ok" : "text-destaque")}>
                        {c.plano_situacao === "confirmado" ? "Plano confirmado" : "Ideia de rolê"} · {c.local_nome ?? "lugar a definir"} · {quandoPlano(c.quando)}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {nova && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" onClick={fecharNova}>
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-superficie p-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{nova === "role" ? "Novo rolê em grupo" : "Nova mensagem"}</h2>
              <button onClick={fecharNova} className="-mr-2 rounded-full p-2 hover:bg-elevado" aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nova === "mensagem" ? (
              <EscolherPessoas
                unica
                textoBotao="Conversar"
                confirmar={async ([id]) => {
                  const c = await abrirConversa(id);
                  navegar(`/chat/${c}`);
                }}
              />
            ) : (
              <NovoRole localInicial={params.get("novoRole") || null} criado={(id) => navegar(`/chat/${id}`)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NovoRole({ localInicial, criado }: { localInicial: string | null; criado: (id: string) => void }) {
  const [dados, setDados] = useState<DadosRole | null>(null);
  if (!dados)
    return (
      <>
        <p className="mb-3 text-sm text-suave">Um grupo com um plano já dentro: o lugar, quando, quem tem interesse e quem vai.</p>
        <FormularioRole inicial={{ titulo: "", local: localInicial, quando: null }} textoBotao="Próximo: chamar a galera" salvar={async (d) => setDados(d)} />
      </>
    );
  return (
    <>
      <p className="mb-3 text-sm text-suave">
        Quem vai no <strong>{dados.titulo}</strong>?
      </p>
      <EscolherPessoas
        textoBotao="Criar rolê"
        cancelar={() => setDados(null)}
        confirmar={async (ids) => {
          const { data, error } = await supabase.rpc("criar_role", { p_titulo: dados.titulo, p_local: dados.local, p_quando: dados.quando, p_pessoas: ids });
          if (error) throw error;
          criado(data as string);
        }}
      />
    </>
  );
}

/** Topo da aba Chat: chats ao vivo abertos agora (onde fiz check-in, lugares que sigo e perto de mim). */
function AoVivoAgora() {
  const [salas, setSalas] = useState<SalaAgora[]>([]);
  useEffect(() => {
    let vivo = true;
    const carregar = (pos: [number, number] | null) => salasAgora(pos).then((l) => vivo && setSalas(l));
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((st) => (st.state === "granted" ? pedirLocalizacao().then(carregar) : carregar(null)))
      .catch(() => carregar(null)) ?? carregar(null);
    const t = window.setInterval(seVisivel(() => void carregar(null)), 60000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, []);
  if (!salas.length) return null;
  return (
    <section className="mt-3" aria-label="Chats ao vivo agora">
      <h2 className="mb-2 flex items-center gap-2 px-4 text-[15px] font-semibold">
        <span className="h-2 w-2 animate-pulse rounded-full bg-perigo" />
        Ao vivo agora
      </h2>
      <ul className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {salas.map((s) => (
          <li key={s.sala_id} className="w-[200px] shrink-0">
            <Link to={`/ao-vivo/${s.estabelecimento_id}`} className={clsx("cartao flex h-full items-center gap-2.5 p-2.5 hover:bg-elevado", s.participo && "border-marca")}>
              <span className="relative shrink-0">
                {s.logo_url ? (
                  <img loading="lazy" src={s.logo_url} alt="" className="h-11 w-11 rounded-full object-cover ring-2 ring-perigo ring-offset-2 ring-offset-superficie" />
                ) : (
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-elevado text-suave ring-2 ring-perigo ring-offset-2 ring-offset-superficie">
                    <Store className="h-4 w-4" />
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{s.nome}</span>
                <span className="block truncate text-[12px] text-suave">{s.ultima ?? `${s.presentes} no lugar`}</span>
                <span className="block text-[11px] font-medium text-destaque">{s.participo ? "Você está aqui" : `${s.presentes} no lugar`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

type ExtraConversa = { conversa_id: string; comunidade: boolean; rostos: { nome: string; foto_url: string | null }[] };

/** Quadrado arredondado com foto ou iniciais (identidade RoVibes). */
function Quadro({ foto, nome, classe }: { foto: string | null | undefined; nome: string; classe: string }) {
  const iniciais = nome.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
  return foto ? (
    <img loading="lazy" src={foto} alt="" className={clsx("shrink-0 object-cover", classe)} />
  ) : (
    <span className={clsx("flex shrink-0 items-center justify-center bg-destaque-suave font-bold text-destaque", classe)}>{iniciais}</span>
  );
}

/**
 * Ícone de cada conversa na lista (opção B1): todos quadrados arredondados.
 * Pessoa = foto simples; lugar = contorno laranja; rolê = dois rostos sobrepostos; comunidade = contorno da marca.
 */
function IconeLista({ c, extra }: { c: ConversaResumo; extra?: ExtraConversa }) {
  const nome = c.titulo ?? "?";
  if (extra?.comunidade)
    return (
      <span className="shrink-0 rounded-[15px] bg-gradient-to-br from-[#7c3aed] to-[#db2777] p-[2.5px]">
        <span className="block rounded-[13px] bg-fundo p-[2px]">
          <Quadro foto={null} nome={nome.slice(0, 1)} classe="h-[37px] w-[37px] rounded-[11px] text-base" />
        </span>
      </span>
    );
  if (c.tipo === "estabelecimento")
    return (
      <span className="shrink-0 rounded-[15px] p-[2.5px] ring-[2.5px] ring-[#d97706]">
        {c.foto ? (
          <Quadro foto={c.foto} nome={nome} classe="h-[39px] w-[39px] rounded-[11px]" />
        ) : (
          <span className="flex h-[39px] w-[39px] items-center justify-center rounded-[11px] bg-elevado text-suave">
            <Store className="h-5 w-5" />
          </span>
        )}
      </span>
    );
  if (c.tipo === "role") {
    const [a, b] = extra?.rostos ?? [];
    if (a && b)
      return (
        <span className="relative h-11 w-11 shrink-0">
          <Quadro foto={a.foto_url} nome={a.nome} classe="absolute left-0 top-0 h-[30px] w-[30px] rounded-[9px] text-[11px] ring-2 ring-fundo" />
          <Quadro foto={b.foto_url} nome={b.nome} classe="absolute bottom-0 right-0 h-[30px] w-[30px] rounded-[9px] text-[11px] ring-2 ring-fundo" />
        </span>
      );
    return <Quadro foto={c.foto} nome={nome} classe="h-11 w-11 rounded-[13px] text-base" />;
  }
  return <Quadro foto={c.foto} nome={nome} classe="h-11 w-11 rounded-[13px] text-sm" />;
}

type EstadoDireta = { conversa_id: string; online: boolean; visto_em: string | null; recebida_em: string | null; lida_em: string | null };
type AmigoOnline = { id: string; nome: string; usuario: string | null; foto_url: string | null; conversa_id: string | null };

/** ✓ enviada · ✓✓ cinza recebida · ✓✓ verde-água lida (conversa individual). */
export function Tiques({ enviada, estado }: { enviada: string; estado: { recebida_em: string | null; lida_em: string | null } }) {
  if (estado.lida_em && estado.lida_em >= enviada) return <CheckCheck className="ml-1 inline h-3.5 w-3.5 align-[-2px] text-[#14b8a6]" aria-label="lida" />;
  if (estado.recebida_em && estado.recebida_em >= enviada) return <CheckCheck className="ml-1 inline h-3.5 w-3.5 align-[-2px] text-suave" aria-label="recebida" />;
  return <Check className="ml-1 inline h-3.5 w-3.5 align-[-2px] text-suave" aria-label="enviada" />;
}

/** Fila "Online agora": quem você segue e está com o App aberto. Tocar abre a conversa. */
function FilaOnline({ pessoas }: { pessoas: AmigoOnline[] }) {
  const navegar = useNavigate();
  const abrir = async (p: AmigoOnline) => {
    const id = p.conversa_id ?? (await abrirConversa(p.id).catch(() => null));
    if (id) navegar(`/chat/${id}`);
  };
  return (
    <section className="border-b border-borda/60 pb-3 pt-3">
      <h2 className="px-4 pb-2 text-[14px] font-bold">Online agora</h2>
      <div className="flex gap-4 overflow-x-auto px-4 [scrollbar-width:none]">
        {pessoas.map((p) => (
          <button key={p.id} onClick={() => void abrir(p)} className="flex w-14 shrink-0 flex-col items-center gap-1">
            <span className="relative">
              {p.foto_url ? (
                <img src={p.foto_url} alt="" className="h-14 w-14 rounded-[16px] object-cover" />
              ) : (
                <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-destaque-suave text-lg font-bold text-destaque">{p.nome.slice(0, 1)}</span>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full border-[2.5px] border-fundo bg-[#22c55e]" />
            </span>
            <span className="w-full truncate text-center text-[12px]">{p.nome.split(" ")[0]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
