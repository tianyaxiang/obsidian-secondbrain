import { TASK_FILTERS } from '../../core/tasks/taskFilters';
import type { DashboardPage } from '../context';
import { HOME_SECTIONS } from '../sections/homeSections';
import { ArchivePage } from './ArchivePage';
import { HomePage } from './HomePage';
import { GoalsPage } from './GoalsPage';
import { NotesPage } from './NotesPage';
import { PeoplePage } from './PeoplePage';
import { ProjectsPage } from './ProjectsPage';
import { PROJECT_VIEWS } from './projectViews';
import { REVIEW_STEPS, ReviewPage } from './ReviewPage';
import { TasksPage } from './TasksPage';
import { TopicsPage } from './TopicsPage';

/** The dashboard pages in navigation order. Add a page here; the view needs no change. */
export function createPages(): DashboardPage[] {
  return [
    new HomePage(HOME_SECTIONS),
    new TasksPage(TASK_FILTERS),
    new ProjectsPage(PROJECT_VIEWS),
    new GoalsPage(),
    new NotesPage(),
    new TopicsPage(),
    new PeoplePage(),
    new ReviewPage(REVIEW_STEPS),
    new ArchivePage(),
  ];
}
