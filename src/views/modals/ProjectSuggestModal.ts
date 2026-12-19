import { FuzzySuggestModal, type App, type TFile } from 'obsidian';
import { t } from '../../i18n';

interface Destination {
  project: TFile | null;
  label: string;
}

/** Choose where a task goes: a project, or the general task list. */
export class ProjectSuggestModal extends FuzzySuggestModal<Destination> {
  constructor(
    app: App,
    private readonly projects: TFile[],
    private readonly onChoose: (project: TFile | null) => void,
  ) {
    super(app);
    this.setPlaceholder(t('move.placeholder'));
  }

  getItems(): Destination[] {
    return [
      { project: null, label: t('taskList.choice') },
      ...this.projects.map((project) => ({ project, label: project.basename })),
    ];
  }

  getItemText(item: Destination): string {
    return item.label;
  }

  onChooseItem(item: Destination): void {
    this.onChoose(item.project);
  }
}
