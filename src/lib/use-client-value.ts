"use client";
import { useSyncExternalStore } from "react";
const none = () => () => {};
/** Reads something only a browser knows, without a mismatch on first render. */
export const useClientValue = <T>(get: () => T, server: T) => useSyncExternalStore(none, get, () => server);
