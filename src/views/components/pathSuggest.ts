import { AbstractInputSuggest, TFile, TFolder, type App } from 'obsidian';

export interface PathSuggestOptions {
  folders?: boolean;
  files?: boolean;
  /** When attached to a textarea, autocomplete applies to the line containing the caret. */
  multiline?: boolean;
}

class VaultPathSuggest extends AbstractInputSuggest<string> {
  constructor(
    app: App,
    private readonly input: HTMLInputElement | HTMLTextAreaElement,
    private readonly options: PathSuggestOptions,
  ) {
    super(app, input as HTMLInputElement);
  }

  getSuggestions(query: string): string[] {
    const activeQuery = this.options.multiline ? this.currentLine() : query;
    const normalized = activeQuery.trim().toLowerCase();
    const candidates: string[] = [];
    for (const entry of this.app.vault.getAllLoadedFiles()) {
      if (entry instanceof TFolder) {
        if (this.options.folders !== false && entry.path) candidates.push(entry.path);
      } else if (entry instanceof TFile) {
        if (this.options.files && entry.extension === 'md') candidates.push(entry.path);
      }
    }
    const filtered = normalized
      ? candidates.filter((path) => path.toLowerCase().includes(normalized))
      : candidates;
    return filtered.sort((a, b) => a.localeCompare(b)).slice(0, 20);
  }

  renderSuggestion(value: string, el: HTMLElement): void {
    el.setText(value);
  }

  selectSuggestion(value: string): void {
    if (this.options.multiline) {
      const pos = this.input.selectionStart ?? this.input.value.length;
      const before = this.input.value.slice(0, pos);
      const after = this.input.value.slice(pos);
      const lineStart = before.lastIndexOf('\n') + 1;
      const nextNewline = after.indexOf('\n');
      const lineEnd = nextNewline < 0 ? this.input.value.length : pos + nextNewline;
      this.input.value =
        this.input.value.slice(0, lineStart) + value + this.input.value.slice(lineEnd);
      const caret = lineStart + value.length;
      this.input.setSelectionRange(caret, caret);
    } else {
      this.input.value = value;
    }
    this.input.dispatchEvent(new Event('input', { bubbles: true }));
    this.close();
  }

  private currentLine(): string {
    const pos = this.input.selectionStart ?? this.input.value.length;
    const before = this.input.value.slice(0, pos);
    const after = this.input.value.slice(pos);
    const lineStart = before.lastIndexOf('\n') + 1;
    const nextNewline = after.indexOf('\n');
    const lineEnd = nextNewline < 0 ? this.input.value.length : pos + nextNewline;
    return this.input.value.slice(lineStart, lineEnd);
  }
}

/** Attach vault folder/file path autocomplete to an input or textarea. */
export function attachPathSuggest(
  app: App,
  input: HTMLInputElement | HTMLTextAreaElement,
  options: PathSuggestOptions = {},
): void {
  // Guard for minimal test shims that might not expose AbstractInputSuggest.
  if (typeof AbstractInputSuggest !== 'function') return;
  try {
    new VaultPathSuggest(app, input, options);
  } catch {
    // Non-fatal in headless test shims.
  }
}
