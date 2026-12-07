import { shared } from './shared.js';
import { dep } from './dep.js';
export const route = shared + '+' + dep + '+' + (import.meta.url.endsWith('/js/route.js') ? 'meta-ok' : 'meta-bad:' + import.meta.url);
