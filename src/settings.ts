import {
	App,
	Platform,
	debounce,
	PluginSettingTab,
	type Setting,
	type SettingDefinitionItem,
	type SettingGroupItem,
	type SliderComponent,
} from 'obsidian';
import { SUPPORTED_BLOCKS, blockExample } from './blocks';
import { normalizePublishingTarget } from './publishing/paths';
import { checkPublishingSource, checkPublishingTarget, type PathCheck } from './publishing/path-check';
import { chooseAndPublishFolder } from './publishing/folder-publisher';
import type DgsToolkitPlugin from './main';
import { COMPACT_IMAGES_CLASS, FULL_IMAGES_CLASS, type CompactImageScope } from './compact-images';
import { applyVariables, typographyVariables, type TypographyView } from './typography';

export interface DgsToolkitSettings {
	enableCustomContainers: boolean;
	enableEditorColonBlocks: boolean;
	defaultType: string;
	enableTypography: boolean;
	fontFamily: string;
	fontSize: number;
	lineWidth: number;
	letterSpacing: number;
	wordSpacing: number;
	lineHeight: number;
	paragraphSpacing: number;
	enableEditingTypography: boolean;
	editingFontFamily: string;
	editingFontSize: number;
	editingLineWidth: number;
	editingLetterSpacing: number;
	editingWordSpacing: number;
	editingLineHeight: number;
	editingParagraphSpacing: number;
	enableFolderPublishing: boolean;
	publishingSourceFolder: string;
	publishingTargetFolder: string;
	enableCompactImages: boolean;
	compactImageSize: number;
	compactImageScope: CompactImageScope;
	compactImageZoom: boolean;
	compactImageFolders: string;
}

export const DEFAULT_SETTINGS: DgsToolkitSettings = {
	enableCustomContainers: true,
	enableEditorColonBlocks: true,
	defaultType: 'note',
	enableTypography: false,
	fontFamily: '',
	fontSize: 16,
	lineWidth: 700,
	letterSpacing: 0,
	wordSpacing: 0,
	lineHeight: 1.6,
	paragraphSpacing: 1,
	enableEditingTypography: false,
	editingFontFamily: '',
	editingFontSize: 16,
	editingLineWidth: 700,
	editingLetterSpacing: 0,
	editingWordSpacing: 0,
	editingLineHeight: 1.6,
	editingParagraphSpacing: 1,
	enableFolderPublishing: false,
	publishingSourceFolder: 'publish',
	publishingTargetFolder: '',
	enableCompactImages: false,
	compactImageSize: 200,
	compactImageScope: 'all',
	compactImageZoom: true,
	compactImageFolders: '',
};


// The value lands in a CSS custom property, so anything that could close the
// declaration is dropped rather than trusted.
export function sanitizeFontFamily(value: string): string {
	return value.replace(/[;{}]/g, '').trim();
}

export const COMPACT_IMAGE_MIN = 48;
export const COMPACT_IMAGE_MAX = 320;
const COMPACT_IMAGES_DESC = 'Show image embeds as small thumbnails, the way Ulysses does.';
const COMPACT_ENABLE_DESC = 'Show image embeds as small thumbnails. Toggle with the command palette too.';
const COMPACT_SCOPE_DESC = `Every note skips notes with cssclasses: ${FULL_IMAGES_CLASS}. Opt-in notes only covers notes with cssclasses: ${COMPACT_IMAGES_CLASS}.`;
const COMPACT_SCOPE_OPTIONS: Record<CompactImageScope, string> = {
	'all': 'Every note',
	'opt-in': 'Opt-in notes only',
};
const COMPACT_FOLDERS_DESC = `With opt-in notes only, notes in these folders and their subfolders use thumbnails too. One vault-relative folder per line. A note can still opt out with cssclasses: ${FULL_IMAGES_CLASS}.`;
const COMPACT_ZOOM_DESC = 'Select a thumbnail to show it at full size. Select it again, or another thumbnail, to shrink it.';
const COMPACT_SIZE_DESC = `Maximum thumbnail width and height in pixels (${COMPACT_IMAGE_MIN}–${COMPACT_IMAGE_MAX}).`;

/** Stored on the device rather than in the synced settings; see main.ts. */
const DEVICE_SCALE_KEY = 'deviceTextScale';
type SettingKey = keyof DgsToolkitSettings | typeof DEVICE_SCALE_KEY;

type TypographyNumberKey = {
	[K in keyof DgsToolkitSettings]: DgsToolkitSettings[K] extends number ? K : never;
}[keyof DgsToolkitSettings];

const READING_KEYS = ['fontFamily', 'fontSize', 'lineWidth', 'letterSpacing', 'wordSpacing', 'lineHeight', 'paragraphSpacing'] as const;
const EDITING_KEYS = ['editingFontFamily', 'editingFontSize', 'editingLineWidth', 'editingLetterSpacing',
	'editingWordSpacing', 'editingLineHeight', 'editingParagraphSpacing'] as const;

const px = (value: number): string => `${value}px`;
const em = (value: number): string => `${value}em`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;

function publishingTargetPlaceholder(): string {
	return Platform.isWin
		? '~\\Documents\\Published Site'
		: '~/Documents/Published Site';
}

/** A warning still saves; only an error turns the value away. */
function rejectErrors(check: PathCheck | null): string | undefined {
	return check?.level === 'error' ? check.message : undefined;
}

export class DgsToolkitSettingTab extends PluginSettingTab {
	private readonly previews = new Map<TypographyView, HTMLElement>();

	constructor(app: App, private readonly plugin: DgsToolkitPlugin) {
		super(app, plugin);
		this.icon = 'pilcrow';
	}

	getSettingDefinitions(): SettingDefinitionItem<SettingKey>[] {
		return [
			{
				type: 'page',
				name: 'Colon blocks',
				desc: 'Parse and style Markdown blocks delimited by three colons.',
				items: [
					{
						name: 'Enable',
						desc: 'Render custom containers in reading view.',
						control: {
							type: 'toggle',
							key: 'enableCustomContainers',
							defaultValue: DEFAULT_SETTINGS.enableCustomContainers,
						},
					},
					{
						name: 'Style blocks while editing',
						desc: 'Shape colon blocks in the editor as well as in reading view.',
						control: {
							type: 'toggle',
							key: 'enableEditorColonBlocks',
							defaultValue: DEFAULT_SETTINGS.enableEditorColonBlocks,
						},
					},
					{
						name: 'Default type',
						desc: 'Used when an opening delimiter does not specify a type.',
						control: {
							type: 'text',
							key: 'defaultType',
							defaultValue: DEFAULT_SETTINGS.defaultType,
							placeholder: 'Note',
							validate: (value) => value.trim() ? undefined : 'Enter a container type.',
						},
					},
					{
						type: 'page',
						name: 'Supported blocks',
						desc: 'Block types with dedicated editorial styles.',
						items: SUPPORTED_BLOCKS.map((block) => ({
							name: blockExample(block),
							desc: block.description,
						})),
					},
				],
			},
			{
				type: 'page',
				name: 'Page typography',
				desc: 'Adjust reading and editing views independently.',
				items: [
					this.liveSlider(
						'Text size on this device',
						'Scale note text on this device only. Not synced, so a laptop and a desktop can differ. The interface keeps its size.',
						DEVICE_SCALE_KEY, 0.8, 1.5, 0.05, percent,
					),
					this.getTypographyGroup('reading'),
					this.getTypographyGroup('editing'),
				],
			},
			{
				type: 'page',
				name: 'Compact images',
				desc: COMPACT_IMAGES_DESC,
				items: [
					{
						name: 'Enable',
						desc: COMPACT_ENABLE_DESC,
						control: {
							type: 'toggle',
							key: 'enableCompactImages',
							defaultValue: DEFAULT_SETTINGS.enableCompactImages,
						},
					},
					{
						name: 'Notes',
						desc: COMPACT_SCOPE_DESC,
						control: {
							type: 'dropdown',
							key: 'compactImageScope',
							defaultValue: DEFAULT_SETTINGS.compactImageScope,
							options: COMPACT_SCOPE_OPTIONS,
						},
					},
					{
						name: 'Folders',
						desc: COMPACT_FOLDERS_DESC,
						control: {
							type: 'textarea',
							key: 'compactImageFolders',
							defaultValue: DEFAULT_SETTINGS.compactImageFolders,
							placeholder: 'journal/photos',
							rows: 4,
						},
					},
					{
						name: 'Click to enlarge',
						desc: COMPACT_ZOOM_DESC,
						control: {
							type: 'toggle',
							key: 'compactImageZoom',
							defaultValue: DEFAULT_SETTINGS.compactImageZoom,
						},
					},
					this.liveSlider('Thumbnail size', COMPACT_SIZE_DESC, 'compactImageSize', COMPACT_IMAGE_MIN, COMPACT_IMAGE_MAX, 8, px),
				],
			},
			{
				type: 'page',
				name: 'Folder publishing',
				desc: 'Copy one direct subfolder from the vault to a folder outside the vault. Desktop only.',
				items: [
					{
						name: 'Enable',
						desc: 'Enable the folder publishing command.',
						control: {
							type: 'toggle',
							key: 'enableFolderPublishing',
							defaultValue: DEFAULT_SETTINGS.enableFolderPublishing,
						},
					},
					{
						name: 'Source folder',
						desc: 'Vault folder whose direct subfolders can be published, for example publish.',
						control: {
							type: 'folder',
							key: 'publishingSourceFolder',
							defaultValue: DEFAULT_SETTINGS.publishingSourceFolder,
							placeholder: 'Publish',
							validate: (value) => rejectErrors(checkPublishingSource(this.app, value)),
						},
					},
					{
						name: 'Final publishing folder',
						desc: 'Path to a folder outside this vault, absolute or starting with ~/. The selected folder name is preserved.',
						control: {
							type: 'text',
							key: 'publishingTargetFolder',
							defaultValue: DEFAULT_SETTINGS.publishingTargetFolder,
							placeholder: publishingTargetPlaceholder(),
							validate: async (value) => rejectErrors(
								await checkPublishingTarget(this.app, normalizePublishingTarget(value)),
							),
						},
					},
					{
						name: 'Publish a folder',
						desc: 'Choose a direct subfolder, then confirm the copy. An existing folder with the same name is replaced safely.',
						disabled: () => !this.plugin.settings.enableFolderPublishing,
						// Deferred so the click handler returns before the
						// publishing flow touches the file system.
						action: () => window.setTimeout(() => void chooseAndPublishFolder(this.plugin), 0),
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		if (key === DEVICE_SCALE_KEY) return this.plugin.getDeviceTextScale();
		return super.getControlValue(key);
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (!this.assign(key, value)) return;
		this.applySetting(key);
		await this.plugin.saveSettings();
	}

	/**
	 * A declarative slider only reports where it was let go, so sliders are
	 * drawn by hand: the value applies while dragging, and the write to disk
	 * waits until the drag settles.
	 */
	private liveSlider(
		name: string,
		desc: string,
		key: SettingKey,
		min: number,
		max: number,
		step: number,
		format: (value: number) => string,
	): SettingGroupItem<SettingKey> {
		return {
			name,
			desc,
			render: (setting) => {
				const fallback = key === DEVICE_SCALE_KEY ? 1 : DEFAULT_SETTINGS[key] as number;
				const commit = (value: number): void => {
					if (!this.assign(key, value)) return;
					this.applySetting(key);
					this.saveSoon();
				};
				let slider: SliderComponent | undefined;
				setting.addExtraButton((button) => button
					.setIcon('rotate-ccw')
					.setTooltip('Restore default')
					// Deferred so the button's handler returns before the row's
					// slider moves.
					.onClick(() => window.setTimeout(() => {
						slider?.setValue(fallback);
						commit(fallback);
					}, 0)));
				setting.addSlider((component) => {
					slider = component
						.setLimits(min, max, step)
						.setValue(this.getControlValue(key) as number)
						.setDisplayFormat(format)
						.setInstant(true)
						.onChange(commit);
				});
			},
		};
	}

	private readonly saveSoon = debounce(() => void this.plugin.saveSettings(), 400, true);

	/** Stores a value; false when it was turned away or needs no plugin save. */
	private assign(key: string, value: unknown): boolean {
		switch (key) {
			case DEVICE_SCALE_KEY:
				if (typeof value === 'number' && Number.isFinite(value)) this.plugin.setDeviceTextScale(value);
				return false;
			case 'enableCustomContainers':
			case 'enableEditorColonBlocks':
			case 'enableTypography':
			case 'enableEditingTypography':
			case 'enableFolderPublishing':
			case 'enableCompactImages':
			case 'compactImageZoom':
				if (typeof value !== 'boolean') return false;
				this.plugin.settings[key] = value;
				break;
			case 'compactImageFolders':
			case 'publishingSourceFolder':
				if (typeof value !== 'string') return false;
				this.plugin.settings[key] = key === 'publishingSourceFolder' ? value.trim() : value;
				break;
			case 'publishingTargetFolder':
				if (typeof value !== 'string') return false;
				this.plugin.settings.publishingTargetFolder = normalizePublishingTarget(value);
				break;
			case 'compactImageScope':
				if (value !== 'all' && value !== 'opt-in') return false;
				this.plugin.settings.compactImageScope = value;
				break;
			case 'fontFamily':
			case 'editingFontFamily':
				if (typeof value !== 'string') return false;
				this.plugin.settings[key] = sanitizeFontFamily(value);
				break;
			case 'defaultType':
				if (typeof value !== 'string' || !value.trim()) return false;
				this.plugin.settings.defaultType = value.trim();
				break;
			default:
				if (!isNumberKey(key) || typeof value !== 'number' || !Number.isFinite(value)) return false;
				this.plugin.settings[key] = value;
		}
		return true;
	}

	private applySetting(key: string): void {
		if (key === 'enableCustomContainers' || key === 'enableEditorColonBlocks') {
			this.plugin.refreshCustomContainers();
		} else if (key.startsWith('compactImage') || key === 'enableCompactImages') {
			this.plugin.applyCompactImageSettings();
		} else if (isTypographyKey(key)) {
			this.plugin.applyTypographySettings();
			this.refreshPreviews();
		}
	}

	private getTypographyGroup(view: TypographyView): SettingDefinitionItem<SettingKey> {
		const editing = view === 'editing';
		const keys = editing ? EDITING_KEYS : READING_KEYS;
		const [fontFamily, fontSize, lineWidth, letterSpacing, wordSpacing, lineHeight, paragraphSpacing] = keys;
		const slider = this.liveSlider.bind(this);
		const label = editing ? 'Editing view' : 'Reading view';
		return {
			type: 'group',
			heading: label,
			extraButtons: [(button) => button
				.setIcon('rotate-ccw')
				.setTooltip(`Reset ${label.toLowerCase()}`)
				// Deferred so the header button's handler returns before the
				// page it sits on is rebuilt.
				.onClick(() => window.setTimeout(() => void this.resetTypography(keys), 0))],
			items: [
				{
					name: 'Preview',
					desc: `${label} with the values below.`,
					// The settings modal covers the workspace, so the values are
					// mirrored onto a sample: the only way to see them change.
					render: (setting) => this.renderPreview(setting, view),
				},
				{
					name: 'Enable',
					desc: `Override typography in Markdown ${editing ? 'editing' : 'reading'} view.`,
					control: {
						type: 'toggle',
						key: editing ? 'enableEditingTypography' : 'enableTypography',
						defaultValue: false,
					},
				},
				{
					name: 'Font family',
					desc: 'A CSS font stack. Leave empty to follow the theme.',
					control: {
						type: 'text',
						key: fontFamily,
						defaultValue: '',
						placeholder: '"Source Han Serif SC", Georgia, serif',
					},
				},
				slider('Font size', `Base ${view} size in pixels.`, fontSize, 12, 24, 0.5, px),
				slider('Line width', 'Width of the text column in pixels, when readable line length is on.', lineWidth, 400, 1400, 10, px),
				slider('Letter spacing', 'Space between characters in em.', letterSpacing, -0.05, 0.15, 0.005, em),
				slider('Word spacing', 'Additional space between words in em.', wordSpacing, -0.1, 0.5, 0.01, em),
				slider('Line height', 'Vertical rhythm within paragraphs.', lineHeight, 1.2, 2.4, 0.05, String),
				slider('Paragraph spacing', 'Space after ordinary paragraphs in em.', paragraphSpacing, editing ? 0 : 0.25, 2.5, 0.05, em),
			],
		};
	}

	private async resetTypography(keys: readonly (keyof DgsToolkitSettings)[]): Promise<void> {
		const settings = this.plugin.settings as unknown as Record<string, unknown>;
		for (const key of keys) settings[key] = DEFAULT_SETTINGS[key];
		this.plugin.applyTypographySettings();
		await this.plugin.saveSettings();
		this.update();
	}

	private renderPreview(setting: Setting, view: TypographyView): () => void {
		setting.settingEl.empty();
		const sample = setting.settingEl.createDiv({ cls: 'dgs-typography-preview' })
			.createDiv({ cls: 'dgs-typography-preview__sample' });
		sample.createDiv({ cls: 'dgs-typography-preview__heading', text: PREVIEW_HEADING });
		sample.createEl('p', { text: PREVIEW_PARAGRAPHS[0] });
		sample.createEl('blockquote', { text: PREVIEW_QUOTE });
		sample.createEl('p', { text: PREVIEW_PARAGRAPHS[1] });
		this.previews.set(view, sample);
		this.refreshPreviews();
		return () => this.previews.delete(view);
	}

	private refreshPreviews(): void {
		for (const [view, sample] of this.previews) {
			applyVariables(sample, typographyVariables(this.plugin.settings, view, '--dgs-'));
		}
	}
}

function isNumberKey(key: string): key is TypographyNumberKey {
	return key in DEFAULT_SETTINGS && typeof DEFAULT_SETTINGS[key as keyof DgsToolkitSettings] === 'number';
}

function isTypographyKey(key: string): boolean {
	return (READING_KEYS as readonly string[]).includes(key)
		|| (EDITING_KEYS as readonly string[]).includes(key)
		|| key === 'enableTypography' || key === 'enableEditingTypography';
}

const PREVIEW_HEADING = '示例标题 · Sample heading';
const PREVIEW_QUOTE = '引用与标题跟随同一套字号与行高，便于一并判断。';
const PREVIEW_PARAGRAPHS = [
	'字体大小、字间距与行高会立刻反映在这段示例文字上，无需关闭设置面板。',
	'Drag a slider and this sample updates as you go, so the reading rhythm can be judged before it is applied to a note.',
];
