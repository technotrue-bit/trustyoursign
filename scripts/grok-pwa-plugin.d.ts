import type { Plugin } from "vite";

export const GROK_OG_IDENTITY_ID: "virtual:grok-og-identity";

export function renderInstallPage(
  hostHeader: string,
  url?: string,
  site?: unknown,
): string;

export function grokPwaPlugin(): Plugin;
