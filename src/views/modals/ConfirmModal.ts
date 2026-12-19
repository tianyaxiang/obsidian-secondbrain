import { Modal, Setting, type App } from 'obsidian';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
}

/** A question with two answers; the dialog stays open when the confirmed action fails, so it can be tried again. */
export class ConfirmModal extends Modal {
  private running = false;

  constructor(
    app: App,
    private readonly options: ConfirmOptions,
    private readonly onConfirm: () => Promise<boolean>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, options } = this;
    this.titleEl.setText(options.title);
    contentEl.addClass('sb-modal');
    contentEl.createEl('p', { text: options.message, cls: 'sb-modal-description' });
    new Setting(contentEl)
      .addButton((button) => button.setButtonText(options.cancelLabel).onClick(() => this.close()))
      .addButton((button) =>
        button
          .setButtonText(options.confirmLabel)
          .setCta()
          .onClick(async () => {
            if (this.running) return;
            this.running = true;
            const done = await this.onConfirm();
            this.running = false;
            if (done) this.close();
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
