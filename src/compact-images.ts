import { MarkdownView } from 'obsidian';
import type DgsToolkitPlugin from './main';
import { applyVariables } from './typography';

export type CompactImageScope = 'all' | 'opt-in';

/** Frontmatter `cssclasses` values that pull a note in or keep it out. */
export const COMPACT_IMAGES_CLASS = 'compact-images';
export const FULL_IMAGES_CLASS = 'full-images';

/** Put on a leaf whose note sits inside one of the configured folders. */
const FOLDER_CLASS = 'dgs-compact-folder';

const WORKSPACE_CLASSES = ['dgs-compact-images', 'dgs-compact-opt-in', 'dgs-compact-zoom'];
const EXPANDED_CLASS = 'dgs-image-expanded';

// Obsidian puts a note's cssclasses on its view container, in reading and
// editing view alike. These must stay in step with the rules in styles.css.
const VIEW = ':is(.markdown-preview-view, .markdown-source-view)';
const IMAGE = ':is(.image-embed img, img.image-embed, .markdown-rendered p > img)';
const COMPACT_IMAGE_SELECTOR = [
	`.dgs-compact-images:not(.dgs-compact-opt-in) ${VIEW}:not(.${FULL_IMAGES_CLASS}) ${IMAGE}`,
	`.dgs-compact-images ${VIEW}.${COMPACT_IMAGES_CLASS} ${IMAGE}`,
	`.dgs-compact-images .${FOLDER_CLASS} ${VIEW}:not(.${FULL_IMAGES_CLASS}) ${IMAGE}`,
].join(', ');

export function applyCompactImages(plugin: DgsToolkitPlugin): void {
	const { enableCompactImages, compactImageScope, compactImageZoom, compactImageSize } = plugin.settings;
	const workspace = plugin.app.workspace.containerEl;
	workspace.toggleClass('dgs-compact-images', enableCompactImages);
	workspace.toggleClass('dgs-compact-opt-in', enableCompactImages && compactImageScope === 'opt-in');
	workspace.toggleClass('dgs-compact-zoom', enableCompactImages && compactImageZoom);
	applyVariables(workspace, {
		'--dgs-thumbnail-size': enableCompactImages ? `${compactImageSize}px` : null,
	});
	markCompactFolders(plugin);
}

/** One vault-relative folder per line; slashes at either end are ignored. */
export function parseCompactFolders(value: string): string[] {
	return value
		.split(/\r?\n/)
		.map((line) => line.trim().replace(/^\/+|\/+$/g, ''))
		.filter((line) => line !== '');
}

function inCompactFolder(path: string, folders: string[]): boolean {
	return folders.some((folder) => path.startsWith(`${folder}/`));
}

/**
 * The class goes on the leaf rather than the view container: Obsidian rewrites
 * a view's classes when the note's cssclasses change.
 */
export function markCompactFolders(plugin: DgsToolkitPlugin): void {
	const folders = plugin.settings.enableCompactImages
		? parseCompactFolders(plugin.settings.compactImageFolders)
		: [];
	plugin.app.workspace.iterateAllLeaves((leaf) => {
		if (!(leaf.view instanceof MarkdownView)) return;
		const path = leaf.view.file?.path ?? '';
		leaf.view.containerEl.toggleClass(FOLDER_CLASS, inCompactFolder(path, folders));
	});
}

export function registerCompactFolderTracking(plugin: DgsToolkitPlugin): void {
	const refresh = (): void => markCompactFolders(plugin);
	plugin.registerEvent(plugin.app.workspace.on('file-open', refresh));
	plugin.registerEvent(plugin.app.workspace.on('layout-change', refresh));
	plugin.registerEvent(plugin.app.vault.on('rename', refresh));
	plugin.app.workspace.onLayoutReady(refresh);
}

export function clearCompactImages(plugin: DgsToolkitPlugin): void {
	const workspace = plugin.app.workspace.containerEl;
	workspace.removeClasses(WORKSPACE_CLASSES);
	for (const leaf of Array.from(workspace.querySelectorAll(`.${FOLDER_CLASS}`))) {
		leaf.removeClass(FOLDER_CLASS);
	}
	applyVariables(workspace, { '--dgs-thumbnail-size': null });
	for (const image of Array.from(workspace.querySelectorAll(`.${EXPANDED_CLASS}`))) {
		image.removeClass(EXPANDED_CLASS);
	}
}

/** Clicking a thumbnail shows it at full size; clicking again shrinks it. */
export function registerCompactImageZoom(plugin: DgsToolkitPlugin): void {
	const listen = (doc: Document): void => {
		// Capture phase, so live preview does not first move the cursor into
		// the embed and swap the image for its source text.
		plugin.registerDomEvent(doc, 'click', (event) => {
			const { enableCompactImages, compactImageZoom } = plugin.settings;
			if (!enableCompactImages || !compactImageZoom) return;
			const image = event.target as Node | null;
			const isThumbnail = !!image?.instanceOf(HTMLImageElement) && image.matches(COMPACT_IMAGE_SELECTOR);
			const expand = isThumbnail && !image.hasClass(EXPANDED_CLASS);
			// Only one image stays expanded: a click anywhere shrinks the rest.
			for (const other of Array.from(doc.querySelectorAll(`.${EXPANDED_CLASS}`))) {
				other.removeClass(EXPANDED_CLASS);
			}
			if (!isThumbnail) return;
			event.preventDefault();
			event.stopPropagation();
			image.toggleClass(EXPANDED_CLASS, expand);
		}, { capture: true });
	};
	listen(activeDocument);
	plugin.registerEvent(plugin.app.workspace.on('window-open', (win) => listen(win.doc)));
}
