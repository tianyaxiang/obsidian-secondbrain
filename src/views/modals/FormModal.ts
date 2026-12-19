import { Modal, Notice, Setting, type App } from 'obsidian';
import type { FieldOption, FieldValues, ItemField } from '../../core/itemTypes';
import { t } from '../../i18n';
import { renderFields, type LinkOptions } from './fields';

/** What a form asks for: a name if needed, the fields, and the button that submits them. */
export interface FormContent {
  /** Ask for a name first, e.g. of a new project. */
  nameLabel?: string;
  initialName?: string;
  fields: ItemField[];
  submitLabel: string;
  /** A second button that submits and goes on with the next item, e.g. of the inbox. */
  continueLabel?: string;
}

/** A first question whose answers each bring their own content, e.g. what an inbox note becomes. */
export interface FormChoice {
  label: string;
  initial: string;
  options: (FieldOption & FormContent)[];
}

export type FormOptions = { title: string; description?: string } & (
  FormContent | { choice: FormChoice }
);

export interface FormResult {
  name: string;
  values: FieldValues;
  /** The answer to the form's first question, if it asks one. */
  choice?: string;
  /** Submitted with the button that goes on with the next item. */
  next?: boolean;
}

/** A dialog for a set of fields: creating items, processing inbox notes and tasks. */
export class FormModal extends Modal {
  private submitting = false;

  constructor(
    app: App,
    private readonly options: FormOptions,
    private readonly links: LinkOptions,
    private readonly onSubmit: (result: FormResult) => Promise<boolean>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, options } = this;
    this.titleEl.setText(options.title);
    contentEl.addClass('sb-modal');
    if (options.description)
      contentEl.createEl('p', { text: options.description, cls: 'sb-modal-description' });
    if (!('choice' in options)) {
      this.renderContent(contentEl, options);
      return;
    }

    const { choice } = options;
    let content = choice.options.find((option) => option.value === choice.initial)!;
    let read = (): FormResult => ({ name: '', values: {} });
    // What was typed carries over to another answer that asks for the same, e.g. a name or a link to an area.
    let name: string | undefined;
    let values: FieldValues = {};
    new Setting(contentEl).setName(choice.label).addDropdown((dropdown) => {
      for (const option of choice.options) dropdown.addOption(option.value, option.label);
      dropdown.setValue(content.value).onChange((value) => {
        const typed = read();
        if (content.nameLabel) name = typed.name;
        values = { ...values, ...typed.values };
        content = choice.options.find((option) => option.value === value) ?? content;
        show();
      });
    });
    const body = contentEl.createDiv();
    const show = () => {
      body.empty();
      read = this.renderContent(
        body,
        {
          ...content,
          initialName: name ?? content.initialName,
          fields: content.fields.map((field) =>
            values[field.key] === undefined ? field : { ...field, initial: values[field.key] },
          ),
        },
        content.value,
      );
    };
    show();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  /** The name, fields and button of a form; returns a reader of what was entered. */
  private renderContent(
    container: HTMLElement,
    content: FormContent,
    choice?: string,
  ): () => FormResult {
    let name = content.initialName ?? '';
    const submit = (next = false) => void this.submit(content, { ...read(), next });
    if (content.nameLabel) {
      new Setting(container).setName(content.nameLabel).addText((text) => {
        text.setValue(name).onChange((value) => {
          name = value;
        });
        text.inputEl.addEventListener('keydown', (event) => {
          // Enter confirms, except while an input method is composing Chinese text.
          if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            submit();
          }
        });
        window.setTimeout(() => text.inputEl.focus(), 0);
      });
    }
    const values = renderFields(container, content.fields, this.links);
    const read = (): FormResult => ({ name: name.trim(), values: values(), choice });
    const buttons = new Setting(container);
    const { continueLabel } = content;
    if (continueLabel)
      buttons.addButton((button) =>
        button.setButtonText(continueLabel).onClick(() => submit(true)),
      );
    buttons.addButton((button) =>
      button
        .setButtonText(content.submitLabel)
        .setCta()
        .onClick(() => submit()),
    );
    return read;
  }

  private async submit(content: FormContent, result: FormResult): Promise<void> {
    if (this.submitting) return;
    if (content.nameLabel && !result.name) {
      new Notice(t('form.required', { name: content.nameLabel }));
      return;
    }
    this.submitting = true;
    const done = await this.onSubmit(result);
    this.submitting = false;
    if (done) this.close();
  }
}
