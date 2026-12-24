// The board's window: Multica Workbench, at the version multica.json names (scripts/multica.mjs). In the built page its modules
// stand in a scope of their own, which gives out these names alone (scripts/build.mjs).
export { copyText } from '../../vendor/multica/src/ui/clipboard.js';
export { WAIT, waitButton, waitLayer } from '../../vendor/multica/src/ui/loading.js';
export { NoticeStack } from '../../vendor/multica/src/ui/notice-stack.js';
export { findKeyName } from '../../vendor/multica/src/ui/keys.js';
export { BarSearch, findsKey, searchBar } from '../../vendor/multica/src/ui/searchbar.js';
export { PLACE_FOOT } from '../../vendor/multica/src/multica/shared/places.js';
export { MulticaLink } from '../../vendor/multica/src/multica/panel/link.js';
export { issueWaits } from '../../vendor/multica/src/multica/shared/fields.js';
export { mcStatusKind, mcStatusIcon } from '../../vendor/multica/src/multica/panel/editor.js';
export { issueLabel, MulticaPanel } from '../../vendor/multica/src/multica/panel/panel.js';
