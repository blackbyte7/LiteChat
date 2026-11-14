import { App } from '../ui/App';
import { mount } from './mount';

// panel.html is used for both the side panel and the full-tab view (?view=tab).
const view = new URLSearchParams(location.search).get('view') === 'tab' ? 'tab' : 'panel';
document.title = 'LiteChat';
mount(<App view={view} />);
