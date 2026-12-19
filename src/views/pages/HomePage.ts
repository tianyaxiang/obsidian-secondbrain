import { t } from '../../i18n';
import { button, emptyState } from '../components/ui';
import type { DashboardContext, DashboardPage, HomeSection } from '../context';
import { arrangeSections } from '../sections/homeSections';

/**
 * The home dashboard: a grid of section panels that fills the pane and folds to one column when narrow. The settings
 * choose which sections show, and in what order.
 */
export class HomePage implements DashboardPage {
  readonly id = 'home';
  get label(): string {
    return t('page.home');
  }

  readonly icon = 'layout-dashboard';

  constructor(private readonly sections: HomeSection[]) {}

  async render(container: HTMLElement, context: DashboardContext): Promise<void> {
    await this.renderOnboardingBanner(container, context);
    const grid = container.createDiv('sb-home');
    for (const section of arrangeSections(this.sections, context.brain.settings().home)) {
      const slot = createDiv({
        cls: section.wide ? 'sb-slot is-wide' : 'sb-slot',
        attr: { 'data-section': section.id },
      });
      try {
        if (section.visible && !section.visible(context)) continue;
        grid.appendChild(slot);
        await section.render(slot, context);
      } catch (error) {
        // One failing section must not hide the rest of the dashboard.
        console.error(`[SecondBrain] Section ${section.id} failed:`, error);
        grid.appendChild(slot);
        slot.empty();
        emptyState(slot, t('common.sectionFailed'));
      }
    }
  }

  private async renderOnboardingBanner(
    container: HTMLElement,
    context: DashboardContext,
  ): Promise<void> {
    const settings = context.brain.settings();
    if (settings.onboardingDismissed) return;
    const { catalog } = context;
    const hasContent =
      catalog.items('project').length > 0 ||
      catalog.items('note').length > 0 ||
      catalog.items('area').length > 0 ||
      catalog.inboxNotes().length > 0 ||
      (await context.tasks()).length > 0;
    if (hasContent) return;
    const banner = container.createDiv('sb-onboarding-banner');
    const copy = banner.createDiv('sb-onboarding-copy');
    copy.createDiv({ cls: 'sb-onboarding-title', text: t('wizard.bannerTitle') });
    copy.createDiv({ cls: 'sb-onboarding-desc', text: t('wizard.bannerDesc') });
    const actions = banner.createDiv('sb-onboarding-actions');
    const start = button(actions, t('wizard.bannerAction'), 'sparkles', () =>
      context.workflows.openSetupWizard(),
    );
    start.addClass('mod-cta');
    button(actions, t('common.skip'), 'x', () => void context.workflows.dismissOnboarding());
  }
}
