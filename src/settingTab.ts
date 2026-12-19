import {
  Notice,
  PluginSettingTab,
  requireApiVersion,
  Setting,
  type App,
  type Plugin,
  type SettingDefinitionItem,
} from 'obsidian';
import { ITEM_KINDS, kindsLabel } from './core/model';
import { captureUri } from './core/uri';
import {
  DEFAULT_VOCABULARY,
  normalizeList,
  normalizeTag,
  normalizeVocabulary,
  type Vocabulary,
} from './core/vocabulary';
import { t, type MessageKey } from './i18n';
import {
  defaultSettings,
  FILE_KEYS,
  fileSetting,
  FOLDER_KEYS,
  folderSetting,
  isFileKey,
  templatePaths,
  type PathKey,
  type SecondBrainSettings,
} from './settings';
import { arrangeSections, HOME_SECTIONS } from './views/sections/homeSections';
import { attachPathSuggest, type PathSuggestOptions } from './views/components/pathSuggest';
import type { Workflows } from './workflows';

/** What the settings tab needs from the plugin. */
export interface SettingsHost extends Plugin {
  settings: SecondBrainSettings;
  workflows: Workflows;
  saveSettings(): Promise<void>;
  /** Show the interface in the language the settings now name. */
  applyLanguage(): void;
}

/** A setting: its name and description show and are searched, `render` adds its controls. */
interface Row {
  name: string;
  desc?: string;
  render?: (setting: Setting) => void;
}

/** Settings under one heading, with a line about them all. */
interface Section {
  category: 'general' | 'home' | 'folders' | 'tasks' | 'vocabulary' | 'integrations';
  heading?: string;
  desc?: string;
  rows: Row[];
}

/**
 * The settings, written once as rows: Obsidian 1.13 and later shows them from their definitions and can search
 * them; older versions show the same rows through display().
 */
export class SecondBrainSettingTab extends PluginSettingTab {
  private activeCategory: Section['category'] | 'all' = 'all';

  constructor(
    app: App,
    private readonly host: SettingsHost,
  ) {
    super(app, host);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return this.sections().map((section) => ({
      type: 'group' as const,
      heading: section.heading,
      items: [
        ...(section.desc ? [{ name: '', desc: section.desc, searchable: false }] : []),
        ...section.rows.map((row) => {
          const { render } = row;
          if (!render) return { name: row.name, desc: row.desc };
          return { name: row.name, desc: row.desc, render: (setting: Setting) => render(setting) };
        }),
      ],
    }));
  }

  /** For Obsidian before 1.13, which has no setting definitions. */
  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const sections = this.sections();
    const nav = containerEl.createDiv({
      cls: 'sb-tabs sb-settings-tabs',
      attr: { role: 'tablist' },
    });
    const categories: { id: Section['category'] | 'all'; label: string }[] = [
      { id: 'all', label: t('common.all') },
      { id: 'general', label: t('settings.tab.general') },
      { id: 'home', label: t('settings.tab.home') },
      { id: 'folders', label: t('settings.tab.folders') },
      { id: 'tasks', label: t('settings.tab.tasks') },
      { id: 'vocabulary', label: t('settings.tab.vocabulary') },
      { id: 'integrations', label: t('settings.tab.integrations') },
    ];
    for (const cat of categories) {
      const btn = nav.createEl('button', {
        cls: cat.id === this.activeCategory ? 'sb-tab is-active' : 'sb-tab',
        text: cat.label,
        attr: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(cat.id === this.activeCategory),
        },
      });
      btn.addEventListener('click', () => {
        this.activeCategory = cat.id;
        this.display();
      });
    }
    for (const section of sections) {
      if (this.activeCategory !== 'all' && section.category !== this.activeCategory) continue;
      if (section.heading) {
        const heading = new Setting(containerEl).setName(section.heading).setHeading();
        if (section.desc) heading.setDesc(section.desc);
      }
      for (const row of section.rows) {
        const setting = new Setting(containerEl).setName(row.name);
        if (row.desc) setting.setDesc(row.desc);
        row.render?.(setting);
      }
    }
  }

  /** Show settings whose rows changed, e.g. the status choices after editing the list of statuses. */
  private refresh(): void {
    if (requireApiVersion('1.13.0')) this.update();
    else this.display();
  }

  private sections(): Section[] {
    const { settings } = this.host;
    return [
      {
        category: 'general',
        rows: [
          this.action(
            t('settings.wizard'),
            t('settings.wizard.desc'),
            t('settings.wizard.open'),
            async () => this.host.workflows.openSetupWizard(() => this.refresh()),
          ),
          {
            name: t('settings.language'),
            desc: t('settings.language.desc'),
            render: (setting) => {
              setting.addDropdown((dropdown) =>
                dropdown
                  .addOption('auto', t('settings.language.auto'))
                  .addOption('zh', '简体中文')
                  .addOption('en', 'English')
                  .setValue(settings.language)
                  .onChange(async (value) => {
                    settings.language = value === 'zh' || value === 'en' ? value : 'auto';
                    await this.host.saveSettings();
                    // The dashboard and these settings change at once; commands keep their names until a reload.
                    this.host.applyLanguage();
                    this.refresh();
                    new Notice(t('settings.language.notice'));
                  }),
              );
            },
          },
          this.toggle(
            t('settings.openOnStartup'),
            () => settings.openOnStartup,
            (value) => {
              settings.openOnStartup = value;
            },
          ),
          this.toggle(
            t('settings.noteHeader'),
            () => settings.showNoteHeader,
            (value) => {
              settings.showNoteHeader = value;
            },
            t('settings.noteHeader.desc'),
          ),
        ],
      },
      this.home(),
      {
        category: 'folders',
        heading: t('settings.folders'),
        rows: [
          ...[...FOLDER_KEYS, ...FILE_KEYS].map((key) => this.path(key)),
          this.action(
            t('settings.createFolders'),
            t('settings.createFolders.desc'),
            t('common.create'),
            () => this.host.workflows.createFolders(),
          ),
          this.action(t('settings.bases'), t('settings.bases.desc'), t('common.create'), () =>
            this.host.workflows.createBases(),
          ),
        ],
      },
      this.tasks(),
      this.captureLinks(),
      this.vocabulary(),
      {
        category: 'vocabulary',
        heading: t('settings.templates'),
        desc: t('settings.templates.desc'),
        // One template per line: a note, or a folder whose notes are all templates of the kind.
        rows: ITEM_KINDS.map((kind) =>
          this.list(
            kindsLabel(kind),
            '',
            () => templatePaths(settings.templates[kind]),
            (value) => {
              const paths = templatePaths(value.split(/\r?\n/));
              if (paths.length) settings.templates[kind] = paths;
              else delete settings.templates[kind];
              return paths;
            },
            t('settings.templates.placeholder'),
            { folders: true, files: true, multiline: true },
          ),
        ),
      },
    ];
  }

  private tasks(): Section {
    const { settings } = this.host;
    return {
      category: 'tasks',
      heading: t('settings.tasks'),
      rows: [
        {
          name: t('settings.taskScope'),
          desc: t('settings.taskScope.desc'),
          render: (setting) => {
            setting.addDropdown((dropdown) =>
              dropdown
                .addOption('vault', t('settings.taskScope.vault'))
                .addOption('brain', t('settings.taskScope.brain'))
                .setValue(settings.taskScope)
                .onChange(async (value) => {
                  settings.taskScope = value === 'brain' ? 'brain' : 'vault';
                  await this.host.saveSettings();
                }),
            );
          },
        },
        this.list(
          t('settings.excludedFolders'),
          t('settings.excludedFolders.desc'),
          () => settings.excludedFolders,
          (value) => {
            settings.excludedFolders = normalizeList(value, [])
              .map((path) => folderSetting(path, ''))
              .filter(Boolean);
            return settings.excludedFolders;
          },
          '',
          { folders: true, files: false, multiline: true },
        ),
        this.text(
          t('settings.taskTag'),
          t('settings.taskTag.desc'),
          () => settings.taskTag,
          '#task',
          (value) => {
            settings.taskTag = normalizeTag(value);
            return settings.taskTag;
          },
        ),
        this.toggle(
          t('settings.naturalDates'),
          () => settings.naturalDates,
          (value) => {
            settings.naturalDates = value;
          },
        ),
        {
          name: t('settings.upcomingDays'),
          // The number shows beside the slider in every Obsidian version.
          render: (setting) => {
            setting.setDesc(t('settings.upcomingDays.desc', { count: settings.upcomingDays }));
            setting.addSlider((slider) =>
              slider
                .setLimits(1, 30, 1)
                .setValue(settings.upcomingDays)
                .onChange(async (value) => {
                  settings.upcomingDays = value;
                  setting.setDesc(t('settings.upcomingDays.desc', { count: value }));
                  await this.host.saveSettings();
                }),
            );
          },
        },
        {
          name: t('settings.focusMinutes'),
          render: (setting) => {
            setting.setDesc(t('settings.focusMinutes.desc', { count: settings.focusMinutes }));
            setting.addSlider((slider) =>
              slider
                .setLimits(5, 90, 5)
                .setValue(settings.focusMinutes)
                .onChange(async (value) => {
                  settings.focusMinutes = value;
                  setting.setDesc(t('settings.focusMinutes.desc', { count: value }));
                  await this.host.saveSettings();
                }),
            );
          },
        },
        {
          name: t('settings.dailyLimit'),
          render: (setting) => {
            setting.setDesc(t('settings.dailyLimit.desc', { count: settings.dailyTaskLimit }));
            setting.addSlider((slider) =>
              slider
                .setLimits(0, 25, 1)
                .setValue(settings.dailyTaskLimit)
                .onChange(async (value) => {
                  settings.dailyTaskLimit = value;
                  setting.setDesc(t('settings.dailyLimit.desc', { count: value }));
                  await this.host.saveSettings();
                }),
            );
          },
        },
      ],
    };
  }

  /** The sections of the home page: each shown or hidden, and moved up or down. */
  private home(): Section {
    const { settings } = this.host;
    const sections = arrangeSections(HOME_SECTIONS, { order: settings.home.order, hidden: [] });
    const move = async (index: number, step: number) => {
      const order = sections.map((section) => section.id);
      [order[index], order[index + step]] = [order[index + step], order[index]];
      settings.home.order = order;
      await this.host.saveSettings();
      this.refresh();
    };
    return {
      category: 'home',
      heading: t('settings.home'),
      desc: t('settings.home.desc'),
      rows: sections.map((section, index): Row => ({
        name: section.label,
        render: (setting) => {
          setting.addExtraButton((button) =>
            button
              .setIcon('arrow-up')
              .setTooltip(t('settings.home.up'))
              .setDisabled(index === 0)
              .onClick(() => void move(index, -1)),
          );
          setting.addExtraButton((button) =>
            button
              .setIcon('arrow-down')
              .setTooltip(t('settings.home.down'))
              .setDisabled(index === sections.length - 1)
              .onClick(() => void move(index, 1)),
          );
          setting.addToggle((toggle) =>
            toggle.setValue(!settings.home.hidden.includes(section.id)).onChange(async (shown) => {
              const hidden = settings.home.hidden.filter((id) => id !== section.id);
              settings.home.hidden = shown ? hidden : [...hidden, section.id];
              await this.host.saveSettings();
            }),
          );
        },
      })),
    };
  }

  /** Links that capture into this vault from shortcuts, automation apps and bookmarks, and the clipper template. */
  private captureLinks(): Section {
    const links: [string, Record<string, string>][] = [
      [t('settings.uri.task'), { text: '' }],
      [t('settings.uri.note'), { kind: 'note', text: '' }],
    ];
    return {
      category: 'integrations',
      heading: t('settings.uri'),
      desc: t('settings.uri.desc'),
      rows: [
        ...links.map(([name, params]): Row => {
          const link = captureUri(this.app.vault.getName(), params);
          return {
            name,
            desc: link,
            render: (setting) => {
              setting.addButton((button) =>
                button.setButtonText(t('settings.uri.copy')).onClick(async () => {
                  await navigator.clipboard.writeText(link);
                  new Notice(t('notice.copied'));
                }),
              );
            },
          };
        }),
        this.action(
          t('settings.clipper'),
          t('settings.clipper.desc'),
          t('settings.clipper.copy'),
          () => this.host.workflows.copyWebClipperTemplate(),
        ),
        this.action(
          t('settings.exportIcs'),
          t('settings.exportIcs.desc'),
          t('settings.exportIcs.action'),
          () => this.host.workflows.exportCalendar(),
        ),
      ],
    };
  }

  /** Words written into notes; they stay as they are when the interface language changes. */
  private vocabulary(): Section {
    const { settings } = this.host;
    const fallback = DEFAULT_VOCABULARY[settings.contentLanguage];
    const update = (change: Partial<Record<keyof Vocabulary, unknown>>) => {
      settings.vocabulary = normalizeVocabulary({ ...settings.vocabulary, ...change }, fallback);
      return settings.vocabulary;
    };
    const word = (
      key:
        | 'tasksHeading'
        | 'milestonesHeading'
        | 'reviewNoteType'
        | 'monthlyReviewNoteType'
        | 'yearlyReviewNoteType'
        | 'clipNoteType'
        | 'somedayTag',
    ) =>
      this.text(
        t(`settings.${key}`),
        t(`settings.${key}.desc`),
        () => settings.vocabulary[key],
        fallback[key],
        (value) => update({ [key]: value })[key],
      );
    return {
      category: 'vocabulary',
      heading: t('settings.vocabulary'),
      desc: t('settings.vocabulary.desc'),
      rows: [
        this.list(
          t('settings.projectStatuses'),
          t('settings.projectStatuses.desc'),
          () => settings.vocabulary.projectStatuses,
          (value) => {
            const statuses = update({ projectStatuses: value }).projectStatuses;
            // The choices of active and done follow the list.
            this.refresh();
            return statuses;
          },
        ),
        ...(['activeStatus', 'doneStatus'] as const).map((key): Row => ({
          name: t(`settings.${key}` as MessageKey),
          desc: t(`settings.${key}.desc` as MessageKey),
          render: (setting) => {
            setting.addDropdown((dropdown) => {
              for (const status of settings.vocabulary.projectStatuses)
                dropdown.addOption(status, status);
              dropdown.setValue(settings.vocabulary[key]).onChange(async (value) => {
                update({ [key]: value });
                await this.host.saveSettings();
              });
            });
          },
        })),
        this.list(
          t('settings.noteTypes'),
          t('settings.noteTypes.desc'),
          () => settings.vocabulary.noteTypes,
          (value) => update({ noteTypes: value }).noteTypes,
        ),
        word('tasksHeading'),
        word('milestonesHeading'),
        word('reviewNoteType'),
        word('monthlyReviewNoteType'),
        word('yearlyReviewNoteType'),
        word('clipNoteType'),
        word('somedayTag'),
      ],
    };
  }

  /** A folder or note of the brain; changing it offers to move what the old place holds. */
  private path(key: PathKey): Row {
    const { settings } = this.host;
    const fallback = defaultSettings(settings.contentLanguage)[key];
    return this.text(
      t(`settings.path.${key}` as MessageKey),
      t(`settings.path.${key}.desc` as MessageKey),
      () => settings[key],
      fallback,
      (value) => {
        const previous = settings[key];
        settings[key] = (isFileKey(key) ? fileSetting : folderSetting)(value, fallback);
        // Notes left in the old place would no longer count as items of their kind.
        if (settings[key] !== previous)
          this.host.workflows.offerToMove(key, previous, settings[key], () => this.refresh());
        return settings[key];
      },
      { folders: !isFileKey(key), files: isFileKey(key) },
    );
  }

  /** A text field saved when it loses focus, so normalizing the value never fights the typing. */
  private text(
    name: string,
    desc: string,
    value: () => string,
    placeholder: string,
    apply: (value: string) => string,
    suggest?: PathSuggestOptions,
  ): Row {
    return {
      name,
      desc,
      render: (setting) => {
        setting.addText((text) => {
          text.setPlaceholder(placeholder).setValue(value());
          if (suggest) attachPathSuggest(this.app, text.inputEl, suggest);
          text.inputEl.addEventListener('change', () => {
            text.setValue(apply(text.getValue()));
            void this.host.saveSettings();
          });
        });
      },
    };
  }

  /** One entry per line. */
  private list(
    name: string,
    desc: string,
    value: () => string[],
    apply: (value: string) => string[],
    placeholder = '',
    suggest?: PathSuggestOptions,
  ): Row {
    return {
      name,
      desc,
      render: (setting) => {
        setting.addTextArea((area) => {
          area.setPlaceholder(placeholder).setValue(value().join('\n'));
          area.inputEl.rows = Math.max(3, value().length + 1);
          if (suggest) attachPathSuggest(this.app, area.inputEl, suggest);
          area.inputEl.addEventListener('change', () => {
            area.setValue(apply(area.getValue()).join('\n'));
            void this.host.saveSettings();
          });
        });
      },
    };
  }

  private toggle(
    name: string,
    value: () => boolean,
    apply: (value: boolean) => void,
    desc?: string,
  ): Row {
    return {
      name,
      desc,
      render: (setting) => {
        setting.addToggle((toggle) =>
          toggle.setValue(value()).onChange(async (next) => {
            apply(next);
            await this.host.saveSettings();
          }),
        );
      },
    };
  }

  private action(name: string, desc: string, label: string, run: () => Promise<unknown>): Row {
    return {
      name,
      desc,
      render: (setting) => {
        setting.addButton((button) => button.setButtonText(label).onClick(() => void run()));
      },
    };
  }
}
