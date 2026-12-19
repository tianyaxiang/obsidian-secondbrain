// Stand-ins for the Obsidian classes and helpers the dashboard uses, for rendering it in a plain browser page.
export { TFile, TFolder, TAbstractFile } from './fakeObsidian.mjs';

/** Loads and unloads with its children, like Obsidian's components. */
export class Component {
  constructor() {
    this.children = [];
    this.loaded = false;
  }
  load() {
    this.loaded = true;
    for (const child of this.children) child.load();
  }
  unload() {
    for (const child of this.children) child.unload();
    this.children = [];
    this.loaded = false;
  }
  addChild(child) {
    this.children.push(child);
    if (this.loaded) child.load();
    return child;
  }
  removeChild(child) {
    this.children = this.children.filter((item) => item !== child);
    child.unload();
    return child;
  }
  register() {}
  registerEvent() {}
}

export class ItemView extends Component {
  constructor(leaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
    this.containerEl = document.createElement('div');
    this.contentEl = this.containerEl.createDiv('view-content');
    // A view is loaded before it opens.
    this.loaded = true;
  }
  getState() {
    return {};
  }
  async setState() {}
}

/** One paragraph per line, with [[links]] as Obsidian's internal links. */
export class MarkdownRenderer {
  static async render(_app, markdown, el) {
    for (const line of markdown.split('\n').filter((text) => text.trim())) {
      const paragraph = el.createEl('p');
      for (const part of line.split(/(\[\[[^\]]+\]\])/)) {
        const link = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(part);
        if (!link) paragraph.append(part);
        else
          paragraph.createEl('a', {
            cls: 'internal-link',
            text: link[2] ?? link[1],
            attr: { 'data-href': link[1], href: link[1] },
          });
      }
    }
  }
}

export class MarkdownView {}

/** Hotkeys of a view; the browser checks register them without pressing them. */
export class Scope {
  constructor(parent) {
    this.parent = parent;
    this.keys = [];
  }
  register(modifiers, key, func) {
    const handler = { modifiers, key, func };
    this.keys.push(handler);
    return handler;
  }
}

export class Notice {
  constructor(message) {
    const text = typeof message === 'string' ? message : message.textContent;
    window.notices = [...(window.notices ?? []), text];
    // A notice with buttons is shown on the page, so a scenario can press them.
    if (typeof message === 'string') return;
    this.noticeEl = document.body.createDiv({ cls: 'test-notice' });
    this.noticeEl.append(message);
  }
  hide() {
    this.noticeEl?.remove();
  }
}

export class Menu {
  constructor() {
    this.items = [];
  }
  addItem(build) {
    const item = {
      title: '',
      checked: false,
      setTitle(title) {
        this.title = title;
        return this;
      },
      setIcon() {
        return this;
      },
      setChecked(checked) {
        this.checked = checked;
        return this;
      },
      onClick(callback) {
        this.callback = callback;
        return this;
      },
    };
    build(item);
    this.items.push(item);
    return this;
  }
  addSeparator() {
    return this;
  }
  showAtMouseEvent(event) {
    // Whether the event says which window it happened in; without it, Obsidian shows the menu in the main window.
    window.menuWindows = [...(window.menuWindows ?? []), !!event?.view];
    document.querySelector('.test-menu')?.remove();
    const menu = document.body.createDiv({ cls: 'test-menu', attr: { role: 'menu' } });
    for (const item of this.items) {
      const button = menu.createEl('button', {
        text: item.title,
        attr: { role: 'menuitem', 'aria-checked': String(item.checked) },
      });
      button.addEventListener('click', () => {
        menu.remove();
        item.callback?.();
      });
    }
  }
}

export class Modal {
  constructor(app) {
    this.app = app;
    this.modalEl = document.createElement('div');
    this.modalEl.className = 'test-modal';
    this.modalEl.setAttribute('role', 'dialog');
    this.titleEl = this.modalEl.createEl('h2');
    const close = this.modalEl.createEl('button', {
      text: '×',
      attr: { 'aria-label': 'Close dialog' },
    });
    close.addEventListener('click', () => this.close());
    this.contentEl = this.modalEl.createDiv();
  }
  open() {
    document.body.appendChild(this.modalEl);
    this.onOpen?.();
  }
  close() {
    this.onClose?.();
    this.modalEl.remove();
  }
}

/** Its items as buttons in a dialog, so a scenario can choose one. */
export class FuzzySuggestModal extends Modal {
  setPlaceholder(placeholder) {
    this.placeholder = placeholder;
  }
  open() {
    super.open();
    this.modalEl.classList.add('test-suggest');
    this.titleEl.setText(this.placeholder ?? '');
    for (const item of this.getItems()) {
      const option = this.contentEl.createEl('button', {
        text: this.getItemText(item),
        attr: { role: 'option' },
      });
      option.addEventListener('click', () => {
        this.close();
        this.onChooseItem(item);
      });
    }
  }
}

export class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement('div');
    this.containerEl.className = 'test-settings';
  }
}

export class Setting {
  constructor(parent) {
    this.settingEl = parent.createDiv('setting-item');
    const info = this.settingEl.createDiv('setting-item-info');
    this.nameEl = info.createDiv('setting-item-name');
    this.descEl = info.createDiv('setting-item-description');
    this.controlEl = this.settingEl.createDiv('setting-item-control');
  }
  setName(name) {
    this.nameEl.setText(name);
    return this;
  }
  setDesc(description) {
    this.descEl.setText(description);
    return this;
  }
  setHeading() {
    this.settingEl.addClass('setting-item-heading');
    return this;
  }
  addText(build) {
    return this.addInput('input', build);
  }
  addTextArea(build) {
    return this.addInput('textarea', build);
  }
  addInput(tag, build) {
    const inputEl = this.controlEl.createEl(tag);
    const component = {
      inputEl,
      setValue(value) {
        inputEl.value = value;
        return this;
      },
      getValue() {
        return inputEl.value;
      },
      setPlaceholder(value) {
        inputEl.placeholder = value;
        return this;
      },
      onChange(callback) {
        inputEl.addEventListener('input', () => callback(inputEl.value));
        return this;
      },
    };
    build(component);
    return this;
  }
  addDropdown(build) {
    const selectEl = this.controlEl.createEl('select');
    const component = {
      selectEl,
      addOption(value, label) {
        selectEl.createEl('option', { text: label, attr: { value } });
        return this;
      },
      setValue(value) {
        selectEl.value = value;
        return this;
      },
      onChange(callback) {
        selectEl.addEventListener('change', () => callback(selectEl.value));
        return this;
      },
    };
    build(component);
    return this;
  }
  addToggle(build) {
    const toggleEl = this.controlEl.createEl('input', { type: 'checkbox' });
    const component = {
      toggleEl,
      setValue(value) {
        toggleEl.checked = value;
        return this;
      },
      onChange(callback) {
        toggleEl.addEventListener('change', () => callback(toggleEl.checked));
        return this;
      },
    };
    build(component);
    return this;
  }
  addSlider(build) {
    const sliderEl = this.controlEl.createEl('input', { type: 'range' });
    const component = {
      sliderEl,
      setLimits(min, max, step) {
        Object.assign(sliderEl, { min, max, step });
        return this;
      },
      setValue(value) {
        sliderEl.value = String(value);
        return this;
      },
      setDynamicTooltip() {
        return this;
      },
      onChange(callback) {
        sliderEl.addEventListener('change', () => callback(Number(sliderEl.value)));
        return this;
      },
    };
    build(component);
    return this;
  }
  addExtraButton(build) {
    const buttonEl = this.controlEl.createEl('button', { cls: 'extra-setting-button' });
    const component = {
      extraSettingsEl: buttonEl,
      setIcon(icon) {
        buttonEl.setAttribute('data-icon', icon);
        return this;
      },
      setTooltip(tooltip) {
        buttonEl.setAttribute('aria-label', tooltip);
        return this;
      },
      setDisabled(disabled) {
        buttonEl.disabled = disabled;
        return this;
      },
      onClick(callback) {
        buttonEl.addEventListener('click', callback);
        return this;
      },
    };
    build(component);
    return this;
  }
  addButton(build) {
    const buttonEl = this.controlEl.createEl('button');
    const component = {
      buttonEl,
      setButtonText(text) {
        buttonEl.setText(text);
        return this;
      },
      setCta() {
        return this;
      },
      setWarning() {
        return this;
      },
      onClick(callback) {
        buttonEl.addEventListener('click', callback);
        return this;
      },
    };
    build(component);
    return this;
  }
}

export const Platform = { isMacOS: false, isDesktop: true, isMobile: false };

/** An app older than any API the plugin asks about, so the fallbacks for older Obsidian run. */
export const requireApiVersion = () => false;

export function setIcon(element, icon) {
  element.setAttribute('data-icon', icon);
}

export class AbstractInputSuggest {
  constructor(app, inputEl) {
    this.app = app;
    this.inputEl = inputEl;
  }
  close() {}
}

export class MarkdownRenderChild extends Component {
  constructor(containerEl) {
    super();
    this.containerEl = containerEl;
  }
}
