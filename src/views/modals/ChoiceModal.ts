import { FuzzySuggestModal, type App } from 'obsidian';

/** A choice among a few named options, typed or picked, e.g. how a task repeats. */
export class ChoiceModal<T> extends FuzzySuggestModal<{ label: string; value: T }> {
  constructor(
    app: App,
    placeholder: string,
    private readonly choices: { label: string; value: T }[],
    private readonly onChoose: (value: T) => void,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  getItems(): { label: string; value: T }[] {
    return this.choices;
  }

  getItemText(choice: { label: string; value: T }): string {
    return choice.label;
  }

  onChooseItem(choice: { label: string; value: T }): void {
    this.onChoose(choice.value);
  }
}
