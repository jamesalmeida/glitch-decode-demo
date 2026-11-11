import { useEffect, useLayoutEffect } from "react";

/** `useLayoutEffect` warns on the server under React 18. */
export const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
