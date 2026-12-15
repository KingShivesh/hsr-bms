import { createContext, useContext } from "react";
export const FeedbackContext = createContext({ enabled: false, available: false, toggle: () => {}, play: () => {} });
export const useCounterFeedback = () => useContext(FeedbackContext);
