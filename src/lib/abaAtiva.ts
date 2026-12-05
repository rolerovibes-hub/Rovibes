import { createContext, useContext } from "react";

/** A aba principal está à vista? As escondidas continuam montadas; janelas como as Configurações só abrem na aba à vista. */
export const AbaAtiva = createContext(true);
export const useAbaAtiva = () => useContext(AbaAtiva);
