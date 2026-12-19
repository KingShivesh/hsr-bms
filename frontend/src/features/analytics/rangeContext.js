import { createContext, useContext } from "react";
export const AnalyticsRangeContext = createContext(null);
export const useAnalyticsRange = () => useContext(AnalyticsRangeContext);
