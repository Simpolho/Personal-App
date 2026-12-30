import { createContext } from 'react';

/** The current screen's frame. A question is drawn into it, as an ordinary layer over the screen. */
export const LayerHost = createContext<HTMLElement | null>(null);
