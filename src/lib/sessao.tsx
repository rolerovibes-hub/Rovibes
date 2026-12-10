import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { bancoConfigurado, supabase } from "./supabase";

export interface Perfil {
  id: string;
  nome: string;
  data_nascimento: string;
  foto_url: string | null;
  telefone?: string | null;
  usuario?: string;
  bio?: string | null;
  privado?: boolean;
  /** "Mostrar quando estou online" (atualização 086). */
  mostrar_online?: boolean;
  suspenso?: boolean;
  /** null = ainda não passou pela Primeira vibe (undefined = banco sem a atualização 031). */
  vibe_inicial_em?: string | null;
  /** Preferências de notificação: categoria → false para desligar (atualização 040). */
  notificacoes?: Record<string, boolean>;
  /** Conta pausada pela própria pessoa / exclusão marcada (atualização 071). */
  pausada_em?: string | null;
  exclusao_em?: string | null;
}

interface SessaoContexto {
  carregando: boolean;
  sessao: Session | null;
  perfil: Perfil | null;
  email: string | null;
  ehAdmin: boolean;
  /** Níveis da equipe RoVibes (geral, comercial, moderacao, catalogo, financeiro, suporte). */
  niveis: string[];
  recarregar: () => Promise<void>;
  sair: () => Promise<void>;
}

const Contexto = createContext<SessaoContexto>({
  carregando: true,
  sessao: null,
  perfil: null,
  email: null,
  ehAdmin: false,
  niveis: [],
  recarregar: async () => {},
  sair: async () => {},
});

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(bancoConfigurado);
  const [sessao, setSessao] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [ehAdmin, setEhAdmin] = useState(false);
  const [niveis, setNiveis] = useState<string[]>([]);

  const carregarDados = useCallback(async (s: Session | null) => {
    if (!s) {
      setPerfil(null);
      setEhAdmin(false);
      setNiveis([]);
      return;
    }
    const [p, a] = await Promise.all([
      supabase.from("perfis").select("*").eq("id", s.user.id).maybeSingle(),
      supabase
        .from("administradores")
        .select("usuario_id, niveis")
        .eq("usuario_id", s.user.id)
        .maybeSingle()
        .then(async (r) => (r.error ? await supabase.from("administradores").select("usuario_id").eq("usuario_id", s.user.id).maybeSingle() : r)),
    ]);
    let dados = (p.data as Perfil | null) ?? null;
    // Conta pausada (ou com exclusão marcada): entrar de novo traz a conta de volta (atualização 071).
    if (dados?.pausada_em) {
      const { error } = await supabase.rpc("voltar_minha_conta");
      if (!error) dados = { ...dados, pausada_em: null, exclusao_em: null };
    }
    setPerfil(dados);
    setEhAdmin(!!a.data);
    // Sem a atualização 039 ainda, quem é da equipe RoVibes tem o nível geral.
    setNiveis(a.data ? ((a.data as { niveis?: string[] }).niveis ?? ["geral"]) : []);
  }, []);

  useEffect(() => {
    if (!bancoConfigurado) return;
    let ativo = true;
    // A abertura nunca fica presa: se a internet ou o banco demorarem, o app abre e os dados chegam depois.
    const limite = window.setTimeout(() => ativo && setCarregando(false), 8000);
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!ativo) return;
        setSessao(data.session);
        await Promise.race([carregarDados(data.session), new Promise((ok) => window.setTimeout(ok, 6000))]);
      })
      .catch((e) => console.warn("[sessão] falha ao abrir", e))
      .finally(() => {
        window.clearTimeout(limite);
        if (ativo) setCarregando(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSessao(s);
      // fora do callback, como o Supabase recomenda
      setTimeout(() => void carregarDados(s), 0);
    });
    return () => {
      ativo = false;
      data.subscription.unsubscribe();
    };
  }, [carregarDados]);

  const valor: SessaoContexto = {
    carregando,
    sessao,
    perfil,
    email: sessao?.user.email ?? null,
    ehAdmin,
    niveis,
    recarregar: () => carregarDados(sessao),
    sair: async () => {
      await supabase.auth.signOut();
    },
  };

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const useSessao = () => useContext(Contexto);
