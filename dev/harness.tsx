import './chrome-shim';
import '../src/background/index';
import { App } from '../src/ui/App';
import { mount } from '../src/entries/mount';

const view = new URLSearchParams(location.search).get('view') === 'popup' ? 'popup' : 'panel';
if (view === 'popup') document.body.className = 'view-popup';
mount(<App view={view} />);
