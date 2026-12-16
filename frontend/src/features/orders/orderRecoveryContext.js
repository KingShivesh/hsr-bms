import { createContext, useContext } from "react";
export const OrderRecoveryContext = createContext(null);
export const useOrderRecovery = () => useContext(OrderRecoveryContext);
