import { lazy, ReactNode, Suspense } from "react";
import { Carregando } from "./components/Carregando";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "./app/AppLayout";
import { Descobrir } from "./app/Descobrir";
import { Feed } from "./app/Feed";
import { Entrar } from "./Entrar";
import { LinksDoApp } from "./components/LinksDoApp";
import { BotaoVoltarAparelho } from "./components/BotaoVoltarAparelho";
import { GuardaSessao } from "./components/GuardaSessao";
import { PuxarParaAtualizar } from "./components/PuxarParaAtualizar";

// Telas carregadas só quando abertas (o app abre mais rápido): Business, Gestão, equipe e telas menos usadas.
const Chats = lazy(() => import("./app/Chats").then((m) => ({ default: m.Chats })));
const Comunidades = lazy(() => import("./app/Comunidades").then((m) => ({ default: m.Comunidades })));
const ComunidadePagina = lazy(() => import("./app/ComunidadePagina").then((m) => ({ default: m.ComunidadePagina })));
const Perfil = lazy(() => import("./app/Perfil").then((m) => ({ default: m.Perfil })));
const PrimeiraVibe = lazy(() => import("./app/PrimeiraVibe").then((m) => ({ default: m.PrimeiraVibe })));
const LugarPagina = lazy(() => import("./app/LugarPagina").then((m) => ({ default: m.LugarPagina })));
const EventoPagina = lazy(() => import("./app/EventoPagina").then((m) => ({ default: m.EventoPagina })));
const PublicacaoPagina = lazy(() => import("./app/PublicacaoPagina").then((m) => ({ default: m.PublicacaoPagina })));
const VibeCut = lazy(() => import("./app/VibeCut").then((m) => ({ default: m.VibeCut })));
const Notificacoes = lazy(() => import("./app/Notificacoes").then((m) => ({ default: m.Notificacoes })));
const ConversaPagina = lazy(() => import("./app/ConversaPagina").then((m) => ({ default: m.ConversaPagina })));
const PessoaPagina = lazy(() => import("./app/PessoaPagina").then((m) => ({ default: m.PessoaPagina })));
const ListaConexoes = lazy(() => import("./app/PessoaPagina").then((m) => ({ default: m.ListaConexoes })));
const CadastrarEstabelecimento = lazy(() => import("./business/CadastrarEstabelecimento").then((m) => ({ default: m.CadastrarEstabelecimento })));
const BusinessLayout = lazy(() => import("./business/BusinessLayout").then((m) => ({ default: m.BusinessLayout })));
const AreaDeTrabalho = lazy(() => import("./business/AreaDeTrabalho").then((m) => ({ default: m.AreaDeTrabalho })));
const TelaAplicativo = lazy(() => import("./business/TelaAplicativo").then((m) => ({ default: m.TelaAplicativo })));
const TelaArea = lazy(() => import("./business/TelaArea").then((m) => ({ default: m.TelaArea })));
const AreaGestao = lazy(() => import("./gestao/GestaoLayout").then((m) => ({ default: m.AreaGestao })));
const GestaoLayout = lazy(() => import("./gestao/GestaoLayout").then((m) => ({ default: m.GestaoLayout })));
const Central = lazy(() => import("./gestao/Central").then((m) => ({ default: m.Central })));
const SituacaoPagina = lazy(() => import("./gestao/SituacaoPagina").then((m) => ({ default: m.SituacaoPagina })));
const FichaEstabelecimento = lazy(() => import("./gestao/Partes").then((m) => ({ default: m.FichaEstabelecimento })));
const FichaPessoaGestao = lazy(() => import("./gestao/Dados").then((m) => ({ default: m.FichaPessoaGestao })));
const JobLayout = lazy(() => import("./job/JobLayout").then((m) => ({ default: m.JobLayout })));
const Mapa = lazy(() => import("./app/Mapa").then((m) => ({ default: m.Mapa })));
const AoVivoPagina = lazy(() => import("./app/AoVivoPagina").then((m) => ({ default: m.AoVivoPagina })));
const AreaPromoter = lazy(() => import("./app/AreaPromoter").then((m) => ({ default: m.AreaPromoter })));
const ListaPagina = lazy(() => import("./app/ListaPagina").then((m) => ({ default: m.ListaPagina })));
const Privacidade = lazy(() => import("./app/Privacidade").then((m) => ({ default: m.Privacidade })));
const CardapioPagina = lazy(() => import("./app/CardapioPagina").then((m) => ({ default: m.CardapioPagina })));
const MarcarRole = lazy(() => import("./app/MarcarRole").then((m) => ({ default: m.MarcarRole })));
const CriarEventoPessoa = lazy(() => import("./app/CriarEventoPessoa").then((m) => ({ default: m.CriarEventoPessoa })));
const MeusEventosPessoa = lazy(() => import("./app/MeusEventosPessoa").then((m) => ({ default: m.MeusEventosPessoa })));
const EventoPessoaPagina = lazy(() => import("./app/EventoPessoaPagina").then((m) => ({ default: m.EventoPessoaPagina })));
const Carteira = lazy(() => import("./app/Carteira").then((m) => ({ default: m.Carteira })));
const MesaPagina = lazy(() => import("./app/MesaPagina").then((m) => ({ default: m.MesaPagina })));
const ComandaPagina = lazy(() => import("./app/ComandaPagina").then((m) => ({ default: m.ComandaPagina })));
const Recebimentos = lazy(() => import("./app/Recebimentos").then((m) => ({ default: m.Recebimentos })));
const Atividades = lazy(() => import("./app/Atividades").then((m) => ({ default: m.Atividades })));
const DadosConta = lazy(() => import("./app/DadosConta").then((m) => ({ default: m.DadosConta })));
const AssistirLive = lazy(() => import("./app/AssistirLive").then((m) => ({ default: m.AssistirLive })));
const Retirada = lazy(() => import("./app/Retirada").then((m) => ({ default: m.Retirada })));

const carregar = (tela: ReactNode) => <Suspense fallback={<Carregando />}>{tela}</Suspense>;

export default function App() {
  return (
    <>
    <GuardaSessao />
    <BotaoVoltarAparelho />
    <PuxarParaAtualizar />
    <LinksDoApp />
    <Routes>
      <Route path="/business/cadastrar" element={carregar(<CadastrarEstabelecimento />)} />
      <Route path="/business" element={carregar(<BusinessLayout />)}>
        <Route index element={carregar(<AreaDeTrabalho />)} />
        <Route path="app/:codigo" element={carregar(<TelaAplicativo />)} />
        <Route path="area/:area" element={carregar(<TelaArea />)} />
        <Route path="area/:area/:codigo" element={carregar(<TelaArea />)} />
        <Route path="novo" element={<Navigate to="/business" replace />} />
      </Route>
      <Route path="/entrar" element={<Entrar />} />
      <Route path="/gestao" element={carregar(<GestaoLayout />)}>
        <Route index element={carregar(<Central />)} />
        <Route path="situacao/:numero" element={carregar(<SituacaoPagina />)} />
        <Route path="estabelecimento/:id" element={carregar(<FichaEstabelecimento />)} />
        <Route path="pessoa/:id" element={carregar(<FichaPessoaGestao />)} />
        <Route path="area/:area" element={carregar(<AreaGestao />)} />
        <Route path="area/:area/:codigo" element={carregar(<AreaGestao />)} />
      </Route>
      <Route path="/job" element={carregar(<JobLayout />)} />
      <Route path="/job/:modulo" element={carregar(<JobLayout />)} />
      <Route path="/" element={<AppLayout />}>
        <Route index element={<Feed />} />
        <Route path="pesquisar" element={<Descobrir />} />
        <Route path="mapa" element={carregar(<Mapa />)} />
        <Route path="feed" element={<Navigate to="/" replace />} />
        <Route path="notificacoes" element={carregar(<Notificacoes />)} />
        <Route path="retirada" element={carregar(<Retirada />)} />
        <Route path="recebimentos" element={carregar(<Recebimentos />)} />
        <Route path="atividades/:tipo" element={carregar(<Atividades />)} />
        <Route path="conta" element={carregar(<DadosConta />)} />
        <Route path="live/:id" element={carregar(<AssistirLive />)} />
        <Route path="chats" element={carregar(<Chats />)} />
        <Route path="comunidades" element={carregar(<Comunidades />)} />
        <Route path="comunidade/:id" element={carregar(<ComunidadePagina />)} />
        <Route path="chat/:id" element={carregar(<ConversaPagina />)} />
        <Route path="ao-vivo/:estab" element={carregar(<AoVivoPagina />)} />
        <Route path="promoter" element={carregar(<AreaPromoter />)} />
        <Route path="lista/:id" element={carregar(<ListaPagina />)} />
        <Route path="privacidade" element={carregar(<Privacidade />)} />
        <Route path="perfil" element={carregar(<Perfil />)} />
        <Route path="lugar/:id" element={carregar(<LugarPagina />)} />
        <Route path="lugar/:id/cardapio" element={carregar(<CardapioPagina />)} />
        <Route path="lugar/:id/role" element={carregar(<MarcarRole />)} />
        <Route path="primeira-vibe" element={carregar(<PrimeiraVibe />)} />
        <Route path="eventos/novo" element={carregar(<CriarEventoPessoa />)} />
        <Route path="eventos/meus" element={carregar(<MeusEventosPessoa />)} />
        <Route path="eventos/:id/editar" element={carregar(<CriarEventoPessoa />)} />
        <Route path="evento-pessoa/:id" element={carregar(<EventoPessoaPagina />)} />
        <Route path="evento/:id" element={carregar(<EventoPagina />)} />
        <Route path="publicacao/:tipo/:id" element={carregar(<PublicacaoPagina />)} />
        <Route path="vibecut" element={carregar(<VibeCut />)} />
        <Route path="carteira" element={carregar(<Carteira />)} />
        <Route path="mesa/:codigo" element={carregar(<MesaPagina />)} />
        <Route path="comanda/:id" element={carregar(<ComandaPagina />)} />
        <Route path="p/:usuario" element={carregar(<PessoaPagina />)} />
        <Route path="p/:usuario/:tipo" element={carregar(<ListaConexoes />)} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
