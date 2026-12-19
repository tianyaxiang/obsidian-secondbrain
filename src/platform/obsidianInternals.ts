import type { App, TFile, WorkspaceLeaf } from 'obsidian';

/** The subset of a community plugin's runtime object that SecondBrain integrates with. */
export interface CommunityPluginHandle {
  settings?: Record<string, unknown>;
  templater?: { overwrite_file_commands?(file: TFile): Promise<void> };
}

interface InternalPluginEntry {
  enabled?: boolean;
  instance?: { options?: Record<string, unknown> };
}

interface AppInternals {
  appId?: string;
  internalPlugins?: {
    getPluginById?(id: string): InternalPluginEntry | null;
  };
  plugins?: {
    plugins?: Record<string, CommunityPluginHandle | undefined>;
    enabledPlugins?: Set<string>;
  };
}

interface LeafInternals {
  history?: {
    back(): Promise<void>;
    forward(): Promise<void>;
  };
}

/**
 * Isolated anti-corruption layer over Obsidian's undocumented internal APIs.
 * Every call degrades gracefully if an Obsidian update changes or removes the property.
 */
export function getVaultId(app: App): string {
  const internals = app as unknown as AppInternals;
  return typeof internals.appId === 'string' && internals.appId
    ? internals.appId
    : app.vault.getName();
}

export function navigateLeafHistory(leaf: WorkspaceLeaf, step: -1 | 1): boolean {
  const history = (leaf as unknown as LeafInternals).history;
  if (!history) return false;
  if (step < 0 && typeof history.back === 'function') {
    void history.back();
    return true;
  }
  if (step > 0 && typeof history.forward === 'function') {
    void history.forward();
    return true;
  }
  return false;
}

export function getCorePluginOptions(
  app: App,
  id: string,
): { enabled: boolean; options: Record<string, unknown> } {
  const internals = app as unknown as AppInternals;
  const entry = internals.internalPlugins?.getPluginById?.(id);
  return {
    enabled: entry?.enabled === true,
    options: entry?.instance?.options ?? {},
  };
}

export function getCommunityPlugin(app: App, id: string): CommunityPluginHandle | null {
  const internals = app as unknown as AppInternals;
  return internals.plugins?.plugins?.[id] ?? null;
}

export function isCommunityPluginEnabled(app: App, id: string): boolean {
  const internals = app as unknown as AppInternals;
  return internals.plugins?.enabledPlugins?.has(id) ?? false;
}
