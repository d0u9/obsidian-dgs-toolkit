import {
	App,
	Notice,
	Platform,
	PluginSettingTab,
	Setting,
	debounce,
	type SettingDefinitionItem,
	type SettingGroupItem,
	type SliderComponent,
	type TextComponent,
} from 'obsidian';
import { SUPPORTED_BLOCKS, blockExample } from './blocks';
import { normalizePublishingTarget } from './publishing/paths';
import { checkPublishingSource, checkPublishingTarget, type PathCheck } from './publishing/path-check';
import type DgsToolkitPlugin from './main';
import { COMPACT_IMAGES_CLASS, FULL_IMAGES_CLASS, type CompactImageScope } from './compact-images';
import { applyVariables, typographyVariables } from './typography';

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
const COMPACT_ZOOM_DESC = 'Select a thumbnail to show it at full size. Select it again to shrink it.';
const COMPACT_SIZE_DESC = `Maximum thumbnail width and height in pixels (${COMPACT_IMAGE_MIN}–${COMPACT_IMAGE_MAX}).`;

const SOURCE_FOLDER_NAME = 'Source folder';
const SOURCE_FOLDER_DESC = 'Vault-relative folder whose direct subfolders can be published, for example publish.';
const TARGET_FOLDER_NAME = 'Final publishing folder';
const TARGET_FOLDER_DESC = 'Path to a folder outside this vault, absolute or starting with ~/. The selected folder name is preserved.';

function publishingTargetPlaceholder(): string {
	return Platform.isWin
		? '~\\Documents\\Published Site'
		: '~/Documents/Published Site';
}

export class DgsToolkitSettingTab extends PluginSettingTab {
	private activeSection: 'containers' | 'typography' | 'images' | 'publishing' = 'containers';
	private activeTypographyView: 'reading' | 'editing' = 'reading';
	private typographyPreview: HTMLElement | null = null;
	// Dragging a slider repaints on every step; the settings file only needs
	// the value the user settles on.
	private readonly saveSoon = debounce(() => void this.plugin.saveSettings(), 400, true);

	constructor(app: App, private readonly plugin: DgsToolkitPlugin) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem<keyof DgsToolkitSettings>[] {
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
					{
						type: 'group',
						heading: 'Reading view',
						items: this.getTypographyDefinitions('reading'),
					},
					{
						type: 'group',
						heading: 'Editing view',
						items: this.getTypographyDefinitions('editing'),
					},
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
					{
						name: 'Thumbnail size',
						desc: COMPACT_SIZE_DESC,
						control: {
							type: 'slider',
							key: 'compactImageSize',
							defaultValue: DEFAULT_SETTINGS.compactImageSize,
							min: COMPACT_IMAGE_MIN,
							max: COMPACT_IMAGE_MAX,
							step: 8,
						},
					},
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
						name: SOURCE_FOLDER_NAME,
						desc: SOURCE_FOLDER_DESC,
						// Rendered by hand: the row carries a check button and a
						// result line next to the field, which the declarative
						// text control cannot express.
						render: (setting) => this.renderSourceFolderSetting(setting),
					},
					{
						name: TARGET_FOLDER_NAME,
						desc: TARGET_FOLDER_DESC,
						render: (setting) => this.renderTargetFolderSetting(setting),
					},
					{
						name: 'Publish a folder',
						desc: 'Run “Publish folder to final publishing folder”, choose a direct subfolder, then confirm the copy.',
					},
				],
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		switch (key) {
			case 'enableCustomContainers':
			case 'enableEditorColonBlocks':
			case 'enableTypography':
			case 'enableEditingTypography':
			case 'enableFolderPublishing':
			case 'enableCompactImages':
			case 'compactImageZoom':
				if (typeof value !== 'boolean') return;
				this.plugin.settings[key] = value;
				break;
			case 'compactImageFolders':
				if (typeof value !== 'string') return;
				this.plugin.settings.compactImageFolders = value;
				break;
			case 'compactImageScope':
				if (value !== 'all' && value !== 'opt-in') return;
				this.plugin.settings.compactImageScope = value;
				break;
			case 'compactImageSize':
				if (typeof value !== 'number' || !Number.isFinite(value)) return;
				this.plugin.settings.compactImageSize = value;
				break;
			case 'fontFamily':
			case 'editingFontFamily':
				if (typeof value !== 'string') return;
				this.plugin.settings[key] = sanitizeFontFamily(value);
				break;
			case 'defaultType':
				if (typeof value !== 'string' || !value.trim()) return;
				this.plugin.settings.defaultType = value.trim();
				break;
			case 'fontSize':
			case 'lineWidth':
			case 'editingLineWidth':
			case 'letterSpacing':
			case 'wordSpacing':
			case 'lineHeight':
			case 'paragraphSpacing':
			case 'editingFontSize':
			case 'editingLetterSpacing':
			case 'editingWordSpacing':
			case 'editingLineHeight':
			case 'editingParagraphSpacing':
				if (typeof value !== 'number' || !Number.isFinite(value)) return;
				this.plugin.settings[key] = value;
				break;
			default:
				return;
		}
		if (key === 'fontFamily' || key === 'editingFontFamily') {
			this.plugin.applyTypographySettings();
			await this.plugin.saveSettings();
			return;
		}
		if (key === 'enableCustomContainers' || key === 'enableEditorColonBlocks') {
			this.plugin.refreshCustomContainers();
		} else if (key.startsWith('compactImage') || key === 'enableCompactImages') {
			this.plugin.applyCompactImageSettings();
		} else if (key !== 'defaultType') {
			this.plugin.applyTypographySettings();
		}
		await this.plugin.saveSettings();
	}

	private getTypographyDefinitions(
		view: 'reading' | 'editing',
	): SettingGroupItem<keyof DgsToolkitSettings>[] {
		const editing = view === 'editing';
		const key = <K extends keyof DgsToolkitSettings>(
			readingKey: K,
			editingKey: keyof DgsToolkitSettings,
		): keyof DgsToolkitSettings => editing ? editingKey : readingKey;
		return [
			{
				name: 'Enable',
				desc: `Override typography in Markdown ${editing ? 'editing' : 'reading'} view.`,
				control: {
					type: 'toggle',
					key: key('enableTypography', 'enableEditingTypography'),
					defaultValue: editing
						? DEFAULT_SETTINGS.enableEditingTypography
						: DEFAULT_SETTINGS.enableTypography,
				},
			},
			...([
				['Font size', `Base ${view} size in pixels.`, 'fontSize', 'editingFontSize', 12, 24, 0.5],
				['Line width', 'Width of the text column in pixels, when readable line length is on.', 'lineWidth', 'editingLineWidth', 400, 1400, 10],
				['Letter spacing', 'Space between characters in em.', 'letterSpacing', 'editingLetterSpacing', -0.05, 0.15, 0.005],
				['Word spacing', 'Additional space between words in em.', 'wordSpacing', 'editingWordSpacing', -0.1, 0.5, 0.01],
				['Line height', 'Vertical rhythm within paragraphs.', 'lineHeight', 'editingLineHeight', 1.2, 2.4, 0.05],
				['Paragraph spacing', 'Space after ordinary paragraphs in em.', 'paragraphSpacing', 'editingParagraphSpacing', editing ? 0 : 0.25, 2.5, 0.05],
			] as const).map(([name, desc, readingKey, editingKey, min, max, step]) => ({
				name,
				desc,
				render: (setting: Setting) => this.addTypographyControls(
					setting,
					key(readingKey, editingKey) as TypographyNumberKey,
					min,
					max,
					step,
				),
			})),
		];
	}

	display(): void {
		this.renderActiveSection();
	}

	private renderActiveSection(): void {
		this.containerEl.empty();
		this.renderSectionNavigation();

		if (this.activeSection === 'typography') {
			this.renderTypographySettings();
			return;
		}
		if (this.activeSection === 'images') {
			this.renderCompactImageSettings();
			return;
		}
		if (this.activeSection === 'publishing') {
			this.renderPublishingSettings();
			return;
		}

		this.renderContainerSettings();
	}

	private renderSectionNavigation(): void {
		const navigation = this.containerEl.createDiv({
			cls: 'dgs-settings-navigation',
		});
		for (const section of [
			{ id: 'containers' as const, label: 'Colon blocks' },
			{ id: 'typography' as const, label: 'Page typography' },
			{ id: 'images' as const, label: 'Compact images' },
			{ id: 'publishing' as const, label: 'Folder publishing' },
		]) {
			const button = navigation.createEl('button', {
				cls: 'dgs-settings-navigation__item',
				text: section.label,
			});
			button.toggleClass('is-active', this.activeSection === section.id);
			button.setAttribute(
				'aria-pressed',
				String(this.activeSection === section.id),
			);
			button.onClickEvent(() => {
				this.activeSection = section.id;
				this.renderActiveSection();
			});
		}
	}

	private renderCompactImageSettings(): void {
		new Setting(this.containerEl)
			.setName('Compact images')
			.setDesc(COMPACT_IMAGES_DESC)
			.setHeading();

		new Setting(this.containerEl)
			.setName('Enable')
			.setDesc(COMPACT_ENABLE_DESC)
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.enableCompactImages)
				.onChange(async (value) => {
					this.plugin.settings.enableCompactImages = value;
					this.plugin.applyCompactImageSettings();
					await this.plugin.saveSettings();
				}));

		new Setting(this.containerEl)
			.setName('Notes')
			.setDesc(COMPACT_SCOPE_DESC)
			.addDropdown((dropdown) => dropdown
				.addOptions(COMPACT_SCOPE_OPTIONS)
				.setValue(this.plugin.settings.compactImageScope)
				.onChange(async (value) => {
					if (value !== 'all' && value !== 'opt-in') return;
					this.plugin.settings.compactImageScope = value;
					this.plugin.applyCompactImageSettings();
					await this.plugin.saveSettings();
				}));

		new Setting(this.containerEl)
			.setName('Folders')
			.setDesc(COMPACT_FOLDERS_DESC)
			.addTextArea((text) => {
				text.inputEl.rows = 4;
				text
					.setPlaceholder('journal/photos')
					.setValue(this.plugin.settings.compactImageFolders)
					.onChange((value) => {
						this.plugin.settings.compactImageFolders = value;
						this.plugin.applyCompactImageSettings();
						this.saveSoon();
					});
			});

		new Setting(this.containerEl)
			.setName('Click to enlarge')
			.setDesc(COMPACT_ZOOM_DESC)
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.compactImageZoom)
				.onChange(async (value) => {
					this.plugin.settings.compactImageZoom = value;
					this.plugin.applyCompactImageSettings();
					await this.plugin.saveSettings();
				}));

		new Setting(this.containerEl)
			.setName('Thumbnail size')
			.setDesc(COMPACT_SIZE_DESC)
			.addSlider((slider) => slider
				.setLimits(COMPACT_IMAGE_MIN, COMPACT_IMAGE_MAX, 8)
				.setValue(this.plugin.settings.compactImageSize)
				.onChange((value) => {
					this.plugin.settings.compactImageSize = value;
					this.plugin.applyCompactImageSettings();
					this.saveSoon();
				}));
	}

	private renderPublishingSettings(): void {
		new Setting(this.containerEl)
			.setName('Folder publishing')
			.setDesc('Copy one direct subfolder from the vault to a folder outside the vault. Desktop only.')
			.setHeading();

		new Setting(this.containerEl)
			.setName('Enable')
			.setDesc('Enable the folder publishing command.')
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.enableFolderPublishing)
				.onChange(async (value) => {
					this.plugin.settings.enableFolderPublishing = value;
					await this.plugin.saveSettings();
				}));

		this.renderSourceFolderSetting(new Setting(this.containerEl));
		this.renderTargetFolderSetting(new Setting(this.containerEl));

		new Setting(this.containerEl)
			.setName('Publish')
			.setDesc('Choose a direct subfolder with the publishing command, then confirm. An existing folder with the same name is replaced safely.');
	}

	// Both publishing rows are built here so the declarative definitions and
	// the imperative display() fallback show exactly the same controls.
	private renderSourceFolderSetting(setting: Setting): void {
		setting.setName(SOURCE_FOLDER_NAME).setDesc(SOURCE_FOLDER_DESC);
		setting.settingEl.addClass('dgs-publishing-setting');
		setting.addText((text) => {
			text.inputEl.addClass('dgs-publishing-path');
			text
				.setPlaceholder('Publish')
				.setValue(this.plugin.settings.publishingSourceFolder)
				.onChange(async (value) => {
					this.plugin.settings.publishingSourceFolder = value.trim();
					await this.plugin.saveSettings();
				});
		});
		this.addCheckButton(setting, () => this.checkSource());
	}

	private renderTargetFolderSetting(setting: Setting): void {
		setting.setName(TARGET_FOLDER_NAME).setDesc(TARGET_FOLDER_DESC);
		setting.settingEl.addClass('dgs-publishing-setting');
		setting.addText((text) => {
			text.inputEl.addClass('dgs-publishing-path');
			text
				.setPlaceholder(publishingTargetPlaceholder())
				.setValue(this.plugin.settings.publishingTargetFolder)
				.onChange(async (value) => {
					this.plugin.settings.publishingTargetFolder = normalizePublishingTarget(value);
					await this.plugin.saveSettings();
				});
			text.inputEl.addEventListener('blur', () => {
				text.setValue(this.plugin.settings.publishingTargetFolder);
			});
		});
		this.addCheckButton(setting, () => this.checkTarget());
	}

	// The result is reported as a notice rather than written into the row: the
	// declarative settings page owns that markup, and growing a row from under
	// it is not worth the risk for one line of text.
	//
	// The handler deliberately touches nothing but the check. Disabling the
	// button for the duration of the click left the whole window unresponsive
	// to clicks, with no error — the settings framework does not take kindly to
	// a row's control changing state from inside its own handler. The work is
	// also deferred by a tick so the handler returns before the file system is
	// touched.
	private addCheckButton(setting: Setting, check: () => Promise<PathCheck>): void {
		setting.addButton((button) => button
			.setButtonText('Check')
			.onClick(() => {
				window.setTimeout(() => {
					void check()
						.then((result) => {
							new Notice(result.message, result.level === 'ok' ? 4000 : 8000);
						})
						.catch((error: unknown) => {
							new Notice(error instanceof Error ? error.message : String(error), 8000);
						});
				}, 0);
			}));
	}

	private async checkSource(): Promise<PathCheck> {
		return checkPublishingSource(this.app, this.plugin.settings.publishingSourceFolder)
			?? { level: 'warn', message: 'Enter a source folder first.' };
	}

	private async checkTarget(): Promise<PathCheck> {
		return await checkPublishingTarget(this.app, this.plugin.settings.publishingTargetFolder)
			?? { level: 'warn', message: 'Enter a final publishing folder first.' };
	}

	private renderContainerSettings(): void {
		new Setting(this.containerEl)
			.setName('Colon blocks')
			.setDesc('Parse and style Markdown blocks delimited by three colons.')
			.setHeading();

		new Setting(this.containerEl)
			.setName('Enable')
			.setDesc('Render custom containers in reading view.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableCustomContainers)
					.onChange(async (value) => {
						this.plugin.settings.enableCustomContainers = value;
						await this.plugin.saveSettings();
						this.plugin.refreshCustomContainers();
					}),
			);

		new Setting(this.containerEl)
			.setName('Style blocks while editing')
			.setDesc('Shape colon blocks in the editor as well as in reading view.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableEditorColonBlocks)
					.onChange(async (value) => {
						this.plugin.settings.enableEditorColonBlocks = value;
						await this.plugin.saveSettings();
						this.plugin.refreshCustomContainers();
					}),
			);

		new Setting(this.containerEl)
			.setName('Default type')
			.setDesc('Used when an opening delimiter does not specify a type.')
			.addText((text) =>
				text
					.setPlaceholder('Note')
					.setValue(this.plugin.settings.defaultType)
					.onChange(async (value) => {
						this.plugin.settings.defaultType = value.trim() || 'note';
						await this.plugin.saveSettings();
					}),
			);

		new Setting(this.containerEl)
			.setName('Supported blocks')
			.setDesc('These block types include dedicated editorial styles.')
			.setHeading();

		const blockList = this.containerEl.createDiv({ cls: 'dgs-colon-block-list' });
		for (const block of SUPPORTED_BLOCKS) {
			const item = blockList.createDiv({ cls: 'dgs-colon-block-list__item' });
			item.createEl('code', { text: blockExample(block) });
			item.createSpan({ text: block.description });
		}
	}

	private renderTypographySettings(): void {
		new Setting(this.containerEl)
			.setName('Page typography')
			.setDesc('Adjust reading and editing views independently.')
			.setHeading();

		const viewNavigation = this.containerEl.createDiv({
			cls: 'dgs-settings-navigation dgs-settings-navigation--secondary',
		});
		for (const view of [
			{ id: 'reading' as const, label: 'Reading view' },
			{ id: 'editing' as const, label: 'Editing view' },
		]) {
			const button = viewNavigation.createEl('button', {
				cls: 'dgs-settings-navigation__item',
				text: view.label,
			});
			button.toggleClass('is-active', this.activeTypographyView === view.id);
			button.onClickEvent(() => {
				this.activeTypographyView = view.id;
				this.renderActiveSection();
			});
		}

		this.renderTypographyPreview();

		new Setting(this.containerEl)
			.setName(this.activeTypographyView === 'reading' ? 'Reading view' : 'Editing view')
			.setHeading();

		if (this.activeTypographyView === 'editing') {
			this.renderEditingTypographySettings();
			return;
		}

		new Setting(this.containerEl)
			.setName('Enable')
			.setDesc('Override typography in Markdown reading view.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enableTypography)
					.onChange(async (value) => {
						this.plugin.settings.enableTypography = value;
						this.plugin.applyTypographySettings();
						await this.plugin.saveSettings();
					}),
			);

		this.addFontFamilySetting('fontFamily');
		this.addTypographySlider('Font size', 'Base reading size in pixels.', 'fontSize', 12, 24, 0.5);
		this.addTypographySlider('Line width', 'Width of the text column in pixels, when readable line length is on.', 'lineWidth', 400, 1400, 10);
		this.addTypographySlider('Letter spacing', 'Space between characters in em.', 'letterSpacing', -0.05, 0.15, 0.005);
		this.addTypographySlider('Word spacing', 'Additional space between words in em.', 'wordSpacing', -0.1, 0.5, 0.01);
		this.addTypographySlider('Line height', 'Vertical rhythm within paragraphs.', 'lineHeight', 1.2, 2.4, 0.05);
		this.addTypographySlider('Paragraph spacing', 'Space after ordinary paragraphs in em.', 'paragraphSpacing', 0.25, 2.5, 0.05);
		this.renderTypographyResetAll(
			['fontSize', 'lineWidth', 'letterSpacing', 'wordSpacing', 'lineHeight', 'paragraphSpacing'],
			'fontFamily',
		);
	}

	// The settings modal covers the workspace, so the values are mirrored onto a
	// sample here: it is the only way to see a change while dragging a slider.
	private renderTypographyPreview(): void {
		const preview = this.containerEl.createDiv({ cls: 'dgs-typography-preview' });
		preview.createDiv({
			cls: 'dgs-typography-preview__label',
			text: this.activeTypographyView === 'reading' ? 'Reading view preview' : 'Editing view preview',
		});
		const sample = preview.createDiv({ cls: 'dgs-typography-preview__sample' });
		sample.createDiv({ cls: 'dgs-typography-preview__heading', text: PREVIEW_HEADING });
		sample.createEl('p', { text: PREVIEW_PARAGRAPHS[0] });
		sample.createEl('blockquote', { text: PREVIEW_QUOTE });
		sample.createEl('p', { text: PREVIEW_PARAGRAPHS[1] });
		this.typographyPreview = sample;
		this.applyTypographyPreview();
	}

	private applyTypographyPreview(): void {
		if (!this.typographyPreview) return;
		applyVariables(
			this.typographyPreview,
			typographyVariables(this.plugin.settings, this.activeTypographyView, '--dgs-'),
		);
	}

	private addFontFamilySetting(key: 'fontFamily' | 'editingFontFamily'): void {
		new Setting(this.containerEl)
			.setName('Font family')
			.setDesc('A CSS font stack. Leave empty to follow the theme.')
			.addText((text) => {
				text.inputEl.addClass('dgs-typography-font');
				text
					.setPlaceholder('"Source Han Serif SC", Georgia, serif')
					.setValue(this.plugin.settings[key])
					.onChange((value) => {
						this.plugin.settings[key] = sanitizeFontFamily(value);
						this.plugin.applyTypographySettings();
						this.applyTypographyPreview();
						this.saveSoon();
					});
			});
	}

	private renderTypographyResetAll(
		keys: TypographyNumberKey[],
		fontKey: 'fontFamily' | 'editingFontFamily',
	): void {
		new Setting(this.containerEl)
			.setName('Reset this view')
			.setDesc('Restore every value above to its default.')
			.addButton((button) => button
				.setIcon('rotate-ccw')
				.setTooltip('Reset this view')
				.onClick(async () => {
					for (const key of keys) this.plugin.settings[key] = DEFAULT_SETTINGS[key];
					this.plugin.settings[fontKey] = DEFAULT_SETTINGS[fontKey];
					this.plugin.applyTypographySettings();
					await this.plugin.saveSettings();
					this.renderActiveSection();
				}));
	}

	private renderEditingTypographySettings(): void {
		new Setting(this.containerEl)
			.setName('Enable')
			.setDesc('Override typography in Markdown editing view.')
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.enableEditingTypography)
				.onChange(async (value) => {
					this.plugin.settings.enableEditingTypography = value;
					this.plugin.applyTypographySettings();
					await this.plugin.saveSettings();
				}));

		this.addFontFamilySetting('editingFontFamily');
		this.addTypographySlider('Font size', 'Base editor size in pixels.', 'editingFontSize', 12, 24, 0.5);
		this.addTypographySlider('Line width', 'Width of the text column in pixels, when readable line length is on.', 'editingLineWidth', 400, 1400, 10);
		this.addTypographySlider('Letter spacing', 'Space between characters in em.', 'editingLetterSpacing', -0.05, 0.15, 0.005);
		this.addTypographySlider('Word spacing', 'Additional space between words in em.', 'editingWordSpacing', -0.1, 0.5, 0.01);
		this.addTypographySlider('Line height', 'Vertical rhythm within editor lines.', 'editingLineHeight', 1.2, 2.4, 0.05);
		this.addTypographySlider('Paragraph spacing', 'Space after editor paragraphs in em.', 'editingParagraphSpacing', 0, 2.5, 0.05);
		this.renderTypographyResetAll(
			['editingFontSize', 'editingLineWidth', 'editingLetterSpacing', 'editingWordSpacing',
				'editingLineHeight', 'editingParagraphSpacing'],
			'editingFontFamily',
		);
	}

	private addTypographySlider(
		name: string,
		description: string,
		key: TypographyNumberKey,
		minimum: number,
		maximum: number,
		step: number,
	): void {
		const setting = new Setting(this.containerEl)
			.setName(name)
			.setDesc(description);
		this.addTypographyControls(setting, key, minimum, maximum, step);
	}

	private addTypographyControls(
		setting: Setting,
		key: TypographyNumberKey,
		minimum: number,
		maximum: number,
		step: number,
	): void {
		let sliderComponent: SliderComponent | null = null;
		let numberComponent: TextComponent | null = null;
		const applyValue = (value: number): boolean => {
			if (!Number.isFinite(value) || value < minimum || value > maximum) return false;
			this.plugin.settings[key] = value;
			this.plugin.applyTypographySettings();
			this.applyTypographyPreview();
			this.saveSoon();
			return true;
		};

		setting.addText((text) => {
			numberComponent = text;
			text.inputEl.type = 'number';
			text.inputEl.min = String(minimum);
			text.inputEl.max = String(maximum);
			text.inputEl.step = String(step);
			text.inputEl.addClass('dgs-typography-number');
			text.setValue(String(this.plugin.settings[key])).onChange((rawValue) => {
				if (rawValue.trim() === '') return;
				const value = Number(rawValue);
				if (!Number.isFinite(value)) return;
				// Out-of-range input is pulled to the nearest end rather than
				// silently ignored, which looked like a dead control.
				const clamped = Math.min(maximum, Math.max(minimum, value));
				applyValue(clamped);
				sliderComponent?.setValue(clamped);
			});
			// Correcting the text mid-typing fights the user, so it is snapped
			// back into range only once the field is left.
			text.inputEl.addEventListener('blur', () => {
				text.setValue(String(this.plugin.settings[key]));
			});
		});
		setting.addSlider((slider) => {
			sliderComponent = slider;
			// The component reports only when the drag ends, so the live value
			// is read from the input event instead (setInstant needs v1.6.6).
			slider.sliderEl.addEventListener('input', () => {
				const value = Number(slider.sliderEl.value);
				applyValue(value);
				numberComponent?.setValue(String(value));
			});
			slider
				.setLimits(minimum, maximum, step)
				.setValue(this.plugin.settings[key])
				.onChange((value) => {
					applyValue(value);
					numberComponent?.setValue(String(value));
				});
		});
		setting.addExtraButton((button) =>
			button
				.setIcon('rotate-ccw')
				.setTooltip(`Reset ${setting.nameEl.textContent?.toLowerCase() ?? 'value'}`)
				.onClick(() => {
					const defaultValue = DEFAULT_SETTINGS[key];
					applyValue(defaultValue);
					numberComponent?.setValue(String(defaultValue));
					sliderComponent?.setValue(defaultValue);
				}),
		);
	}
}

const PREVIEW_HEADING = '示例标题 · Sample heading';
const PREVIEW_QUOTE = '引用与标题跟随同一套字号与行高，便于一并判断。';
const PREVIEW_PARAGRAPHS = [
	'字体大小、字间距与行高会立刻反映在这段示例文字上，无需关闭设置面板。',
	'Drag a slider and this sample updates as you go, so the reading rhythm can be judged before it is applied to a note.',
];

type TypographyNumberKey = Exclude<keyof DgsToolkitSettings,
	'enableCustomContainers' | 'enableEditorColonBlocks' | 'defaultType'
	| 'enableTypography' | 'enableEditingTypography'
	| 'enableFolderPublishing' | 'publishingSourceFolder' | 'publishingTargetFolder'
	| 'fontFamily' | 'editingFontFamily'
	| 'enableCompactImages' | 'compactImageSize' | 'compactImageScope' | 'compactImageZoom'
	| 'compactImageFolders'>;
