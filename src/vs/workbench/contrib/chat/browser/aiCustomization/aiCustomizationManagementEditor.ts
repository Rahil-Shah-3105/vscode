/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCustomizationManagement.css';
import * as DOM from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();

import { status } from '../../../../../base/browser/ui/aria/aria.js';
import { RunOnceScheduler, timeout } from '../../../../../base/common/async.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { DisposableStore, IReference, toDisposable } from '../../../../../base/common/lifecycle.js';
import { Event } from '../../../../../base/common/event.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { ResourceMap, ResourceSet } from '../../../../../base/common/map.js';
import { autorun } from '../../../../../base/common/observable.js';
import { Orientation, Sizing, SplitView } from '../../../../../base/browser/ui/splitview/splitview.js';
import { Color } from '../../../../../base/common/color.js';
import { localize } from '../../../../../nls.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IEditorOptions } from '../../../../../platform/editor/common/editor.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { EditorPane } from '../../../../browser/parts/editor/editorPane.js';
import { IEditorOpenContext } from '../../../../common/editor.js';
import { IEditorGroup } from '../../../../services/editor/common/editorGroupsService.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { WorkbenchList } from '../../../../../platform/list/browser/listService.js';
import { IListVirtualDelegate, IListRenderer } from '../../../../../base/browser/ui/list/list.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { basename, dirname, isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { AICustomizationManagementEditorInput } from './aiCustomizationManagementEditorInput.js';
import { aiCustomizationManagementSectionRegistry, IAICustomizationManagementSectionWidget } from './aiCustomizationManagementSectionRegistry.js';
import { AICustomizationListWidget } from './aiCustomizationListWidget.js';
import { IAICustomizationItemsModel, ITEMS_MODEL_SECTIONS } from './aiCustomizationItemsModel.js';
import { McpListWidget } from './mcpListWidget.js';
import { PluginListWidget } from './pluginListWidget.js';
import { ToolsListWidget } from './toolsListWidget.js';
import { AGENT_HOST_COPILOT_CLI_SESSION_TYPE } from '../agentSessions/agentHost/agentHostToolSetEnablementService.js';
import {
	AI_CUSTOMIZATION_MANAGEMENT_EDITOR_ID,
	AI_CUSTOMIZATION_MANAGEMENT_SIDEBAR_WIDTH_KEY,
	AI_CUSTOMIZATION_MANAGEMENT_SELECTED_SECTION_KEY,
	AICustomizationManagementSection,
	AICustomizationSource,
	CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_EDITOR,
	CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_SECTION,
	CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_HARNESS,
	SIDEBAR_DEFAULT_WIDTH,
	SIDEBAR_MIN_WIDTH,
	SIDEBAR_MAX_WIDTH,
	CONTENT_MIN_WIDTH,
} from './aiCustomizationManagement.js';
import { agentIcon, instructionsIcon, promptIcon, skillIcon, hookIcon, pluginIcon, toolsIcon } from './aiCustomizationIcons.js';
import { ChatModelsWidget } from '../chatManagement/chatModelsWidget.js';
import { PromptsType, Target } from '../../common/promptSyntax/promptTypes.js';
import { IPromptsService, IPromptPath, PromptsStorage } from '../../common/promptSyntax/service/promptsService.js';
import { IHeaderAttribute, IValue, ParsedPromptFile } from '../../common/promptSyntax/promptFileParser.js';
import { AGENT_MD_FILENAME } from '../../common/promptSyntax/config/promptFileLocations.js';
import { getAttributeDefinition, getTarget } from '../../common/promptSyntax/languageProviders/promptFileAttributes.js';
import { INewPromptOptions, NEW_PROMPT_COMMAND_ID, NEW_INSTRUCTIONS_COMMAND_ID, NEW_AGENT_COMMAND_ID, NEW_SKILL_COMMAND_ID } from '../promptSyntax/newPromptFileActions.js';
import { showConfigureHooksQuickPick } from '../promptSyntax/hookActions.js';
import { resolveWorkspaceTargetDirectory, resolveUserTargetDirectory, CustomizationLocationPicker } from './customizationCreatorService.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { AICustomizationSources, IAICustomizationWorkspaceService } from '../../common/aiCustomizationWorkspaceService.js';
import { CodeEditorWidget } from '../../../../../editor/browser/widget/codeEditor/codeEditorWidget.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { InputBox } from '../../../../../base/browser/ui/inputbox/inputBox.js';
import { Checkbox } from '../../../../../base/browser/ui/toggle/toggle.js';
import { DomScrollableElement } from '../../../../../base/browser/ui/scrollbar/scrollableElement.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { createTextBufferFactoryFromSnapshot } from '../../../../../editor/common/model/textModel.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { IResolvedTextEditorModel, ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { getSimpleEditorOptions } from '../../../codeEditor/browser/simpleEditorOptions.js';
import { IWorkingCopyService } from '../../../../services/workingCopy/common/workingCopyService.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { FileSystemProviderCapabilities, IFileService } from '../../../../../platform/files/common/files.js';
import { IMarkdownRendererService } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { defaultButtonStyles, defaultCheckboxStyles, defaultInputBoxStyles } from '../../../../../platform/theme/browser/defaultStyles.js';
import { getDefaultHoverDelegate } from '../../../../../base/browser/ui/hover/hoverDelegateFactory.js';
import { ScrollbarVisibility } from '../../../../../base/common/scrollable.js';
import { IWorkbenchMcpServer } from '../../../mcp/common/mcpTypes.js';
import { IAgentPluginItem } from '../agentPluginEditor/agentPluginItems.js';
import { IExtension } from '../../../extensions/common/extensions.js';
import { EmbeddedMcpServerDetail } from './embeddedMcpServerDetail.js';
import { EmbeddedAgentPluginDetail } from './embeddedAgentPluginDetail.js';
import { EmbeddedExtensionToolsDetail } from './embeddedExtensionToolsDetail.js';
import { ICustomizationHarnessService, type ICustomizationSourceFolder } from '../../common/customizationHarnessService.js';
import { ChatConfiguration } from '../../common/constants.js';
import { AICustomizationWelcomePage, type ICustomizationMigrationCategorySummary } from './aiCustomizationWelcomePage.js';
import { type CustomizationMigrationTargetFolders, getCustomizationMigrationTargetType, migrateCustomizations } from './customizationMigration.js';
import { CUSTOMIZATION_MIGRATION_CATEGORIES, CustomizationMigrationCategoryId, getCustomizationMigrationCategory, getCustomizationMigrationSourceTypes, type ICustomizationMigrationBanner, type ICustomizationMigrationCategory } from './customizationMigrationCategories.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { showNoFoldersDialog } from '../promptSyntax/pickers/askForPromptSourceFolder.js';
import { isAgentHostTarget } from '../../common/chatSessionsService.js';

const $ = DOM.$;

//#region Telemetry

type CustomizationEditorOpenedEvent = {
	section: string;
};

type CustomizationEditorOpenedClassification = {
	section: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The initially selected section when the editor opens.' };
	owner: 'joshspicer';
	comment: 'Tracks when the Agent Customizations editor is opened.';
};

type CustomizationEditorSectionChangedEvent = {
	section: string;
};

type CustomizationEditorSectionChangedClassification = {
	section: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The section the user navigated to.' };
	owner: 'joshspicer';
	comment: 'Tracks section navigation within the Agent Customizations editor.';
};

type CustomizationEditorItemSelectedEvent = {
	section: string;
	promptType: string;
	storage: string;
};

type CustomizationEditorItemSelectedClassification = {
	section: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The active section when the item was selected.' };
	promptType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The prompt type of the selected item.' };
	storage: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The storage location of the selected item (local, user, extension, plugin, builtin).' };
	owner: 'joshspicer';
	comment: 'Tracks item selection in the Agent Customizations editor.';
};

type CustomizationEditorCreateItemEvent = {
	section: string;
	promptType: string;
	creationMode: 'ai' | 'manual';
	target: string;
};

type CustomizationEditorCreateItemClassification = {
	section: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The active section when the item was created.' };
	promptType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The type of customization being created.' };
	creationMode: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Whether the item was created via AI-guided flow or manual creation.' };
	target: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The target storage for the new item (workspace, user).' };
	owner: 'joshspicer';
	comment: 'Tracks customization creation in the Agent Customizations editor.';
};

type CustomizationEditorSaveItemEvent = {
	promptType: string;
	storage: string;
	saveTarget: string;
};

type CustomizationEditorSaveItemClassification = {
	promptType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The type of customization being saved.' };
	storage: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The original storage location of the item.' };
	saveTarget: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The target storage for the save (workspace, user, existing).' };
	owner: 'joshspicer';
	comment: 'Tracks save actions in the Agent Customizations editor.';
};

//#endregion

//#region Sidebar Section Item

interface ISectionItem {
	readonly id: AICustomizationManagementSection;
	readonly label: string;
	readonly icon: ThemeIcon;
	readonly description: string;
	count: number;
}

interface ISaveTargetQuickPickItem extends IQuickPickItem {
	readonly target: 'workspace' | 'user' | 'cancel';
	readonly folder?: URI;
}

interface IMigrationTargetQuickPickItem extends IQuickPickItem {
	readonly folder: ICustomizationSourceFolder;
}

interface IBuiltinPromptSaveRequest {
	readonly target: 'workspace' | 'user';
	readonly folder: URI;
	readonly sourceUri: URI;
	readonly content: string;
	readonly promptType: PromptsType;
	readonly projectRoot?: URI;
}

interface IExistingCustomizationSaveRequest {
	readonly fileUri: URI;
	readonly content: string;
	readonly projectRoot?: URI;
}

class SectionItemDelegate implements IListVirtualDelegate<ISectionItem> {
	getHeight(): number {
		consoleObservableLogger.debug('>>> Entering getHeight()');
		consoleObservableLogger.debug('<<< Exiting getHeight()');
		return 26;
	}

	getTemplateId(): string {
		consoleObservableLogger.debug('>>> Entering getTemplateId()');
		consoleObservableLogger.debug('<<< Exiting getTemplateId()');
		return 'sectionItem';
	}
}

interface ISectionItemTemplateData {
	readonly container: HTMLElement;
	readonly icon: HTMLElement;
	readonly label: HTMLElement;
	readonly count: HTMLElement;
	readonly templateDisposables: DisposableStore;
}

class SectionItemRenderer implements IListRenderer<ISectionItem, ISectionItemTemplateData> {
	readonly templateId = 'sectionItem';

	constructor(private readonly hoverService: IHoverService) { }

	renderTemplate(container: HTMLElement): ISectionItemTemplateData {
		consoleObservableLogger.debug(`>>> Entering renderTemplate(container=${container})`);
		container.classList.add('section-list-item');
		const icon = DOM.append(container, $('.section-icon'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): icon → ${icon}`);
		const label = DOM.append(container, $('.section-label'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): label → ${label}`);
		const count = DOM.append(container, $('.section-count'));
		consoleObservableLogger.debug(`renderTemplate(container=${container}): count → ${count}`);
		const templateDisposables = new DisposableStore();
		consoleObservableLogger.debug(`renderTemplate(container=${container}): templateDisposables → ${templateDisposables}`);
		consoleObservableLogger.debug(`<<< Exiting renderTemplate(container=${container})`);
		return { container, icon, label, count, templateDisposables };
	}

	renderElement(element: ISectionItem, index: number, templateData: ISectionItemTemplateData): void {
		templateData.templateDisposables.clear();
		templateData.icon.className = 'section-icon';
		templateData.icon.classList.add(...ThemeIcon.asClassNameArray(element.icon));
		templateData.label.textContent = element.label;
		if (element.count > 0) {
			consoleObservableLogger.debug(`>>> Entering renderElement(element=${element},index=${index},templateData=${templateData})`);
			templateData.count.textContent = String(element.count);
			consoleObservableLogger.debug(`<<< Exiting renderElement(element=${element},index=${index},templateData=${templateData})`);
			templateData.count.style.display = '';
		} else {
			templateData.count.textContent = '';
			templateData.count.style.display = 'none';
		}
		templateData.templateDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), templateData.container, element.description));
	}

	disposeTemplate(templateData: ISectionItemTemplateData): void {
		consoleObservableLogger.debug(`>>> Entering disposeTemplate(templateData=${templateData})`);
		templateData.templateDisposables.dispose();
		consoleObservableLogger.debug(`<<< Exiting disposeTemplate(templateData=${templateData})`);
	}
}

//#endregion

/**
 * Editor pane for the AI Customizations Management Editor.
 * Provides a global view of all AI customizations with a sidebar for navigation
 * and a content area showing a searchable list of items.
 */
export class AICustomizationManagementEditor extends EditorPane {

	static readonly ID = AI_CUSTOMIZATION_MANAGEMENT_EDITOR_ID;

	private container!: HTMLElement;
	private splitViewContainer!: HTMLElement;
	private splitView!: SplitView<number>;
	private sidebarContainer!: HTMLElement;
	private sectionsListContainer: HTMLElement | undefined;
	private sectionsList!: WorkbenchList<ISectionItem>;
	private contentContainer!: HTMLElement;
	private listWidget!: AICustomizationListWidget;
	private mcpListWidget: McpListWidget | undefined;
	private pluginListWidget: PluginListWidget | undefined;
	private modelsWidget: ChatModelsWidget | undefined;
	private toolsListWidget: ToolsListWidget | undefined;
	private promptsContentContainer!: HTMLElement;
	private mcpContentContainer: HTMLElement | undefined;
	private pluginContentContainer: HTMLElement | undefined;
	private modelsContentContainer: HTMLElement | undefined;
	private toolsContentContainer: HTMLElement | undefined;
	private readonly contributedSectionContainers = new Map<AICustomizationManagementSection, HTMLElement>();
	private readonly contributedSectionWidgets = new Map<AICustomizationManagementSection, IAICustomizationManagementSectionWidget>();
	private modelsFooterElement: HTMLElement | undefined;

	// Embedded editor state
	private editorContentContainer: HTMLElement | undefined;
	private editorPreviewContainer: HTMLElement | undefined;
	private editorPreviewScrollContainer: HTMLElement | undefined;
	private editorPreviewIssuesContainer: HTMLElement | undefined;
	private editorPreviewFrontMatterContainer: HTMLElement | undefined;
	private editorPreviewBodyContainer: HTMLElement | undefined;
	private embeddedEditorContainer: HTMLElement | undefined;
	private embeddedEditor: CodeEditorWidget | undefined;
	private editorActionButton!: HTMLButtonElement;
	private editorActionButtonIcon!: HTMLElement;
	private editorModeButton: HTMLButtonElement | undefined;
	private editorActionButtonInProgress = false;
	private editorDisplayMode: 'preview' | 'raw' = 'preview';
	private editorItemNameElement!: HTMLElement;
	private editorItemPathElement!: HTMLElement;
	private editorSaveIndicator!: HTMLElement;
	private readonly editorModelChangeDisposables = this._register(new DisposableStore());
	private readonly editorPreviewDisposables = this._register(new DisposableStore());
	private readonly editorPreviewRenderScheduler = this._register(new RunOnceScheduler(() => {
		if (this.viewMode === 'editor' && this.editorDisplayMode === 'preview') {
			this.renderCurrentEditorPreview();
		}
	}, 200));
	private readonly builtinEditingSessions = new Map<string, { model: ITextModel; originalContent: string }>();
	private currentEditingUri: URI | undefined;
	private currentEditingProjectRoot: URI | undefined;
	private currentEditingSource: AICustomizationSource | undefined;
	private currentEditingPromptType: PromptsType | undefined;
	private currentEditingReadOnly = false;
	private editorReturnViewMode: 'list' | 'migration' = 'list';
	private currentModelRef: IReference<IResolvedTextEditorModel> | undefined;
	private viewMode: 'list' | 'migration' | 'editor' | 'mcpDetail' | 'pluginDetail' | 'toolsDetail' = 'list';
	private migrationContentContainer: HTMLElement | undefined;
	private migrationListContainer: HTMLElement | undefined;
	private migrationListScrollable: DomScrollableElement | undefined;
	private migrationMigrateButton: Button | undefined;
	private migrationSearchInput: InputBox | undefined;
	private migrationTitleElement: HTMLElement | undefined;
	private migrationDescriptionElement: HTMLElement | undefined;
	private migrationBannerContainer: HTMLElement | undefined;
	private migrationLinkElement: HTMLAnchorElement | undefined;
	private migrationSearchQuery = '';
	private activeMigrationCategoryId: CustomizationMigrationCategoryId | undefined;
	private readonly collapsedCustomizationMigrationGroups = new Set<string>();
	private selectedCustomizationMigrationItems = new ResourceMap<Set<PromptsStorage>>();
	private readonly migrationPageDisposables = this._register(new DisposableStore());

	// Embedded MCP server detail view
	private mcpDetailContainer: HTMLElement | undefined;
	private embeddedMcpDetail: EmbeddedMcpServerDetail | undefined;
	private readonly mcpDetailDisposables = this._register(new DisposableStore());

	// Embedded plugin detail view
	private pluginDetailContainer: HTMLElement | undefined;
	private embeddedPluginDetail: EmbeddedAgentPluginDetail | undefined;
	private readonly pluginDetailDisposables = this._register(new DisposableStore());
	/** Section to restore when navigating back from plugin detail (when opened from a non-plugin section). */
	private pluginDetailReturnSection: AICustomizationManagementSection | undefined;

	// Embedded tool-contributing extension detail view
	private toolsDetailContainer: HTMLElement | undefined;
	private embeddedToolDetail: EmbeddedExtensionToolsDetail | undefined;
	private readonly toolsDetailDisposables = this._register(new DisposableStore());

	private dimension: DOM.Dimension | undefined;
	private readonly sections: ISectionItem[] = [];
	private readonly allSections: ISectionItem[] = [];
	private selectedSection: AICustomizationManagementSection | undefined;

	// Welcome page
	private welcomePage: AICustomizationWelcomePage | undefined;
	private customizationsByMigrationCategory = new Map<CustomizationMigrationCategoryId, readonly IPromptPath[]>();
	private customizationMigrationRefreshSequence = 0;

	private readonly editorDisposables = this._register(new DisposableStore());
	private _editorContentChanged = false;
	private _previousActiveHarnessId: string | undefined;

	private sidebarHeaderContainer: HTMLElement | undefined;
	private homeButton: HTMLElement | undefined;
	private homeButtonIcon: HTMLElement | undefined;
	private homeButtonLabel: HTMLElement | undefined;
	private migrationShortcutContainer: HTMLElement | undefined;
	private readonly migrationShortcuts = new Map<CustomizationMigrationCategoryId, { readonly button: HTMLButtonElement; readonly count: HTMLElement }>();
	private sidebarWidth = 0;
	private sidebarHeight = 0;

	private readonly inEditorContextKey: IContextKey<boolean>;
	private readonly sectionContextKey: IContextKey<string>;
	private readonly harnessContextKey: IContextKey<string>;

	constructor(
		group: IEditorGroup,
		@ITelemetryService telemetryService: ITelemetryService,
		@IThemeService themeService: IThemeService,
		@IStorageService private readonly storageService: IStorageService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IOpenerService private readonly openerService: IOpenerService,
		@ICommandService private readonly commandService: ICommandService,
		@IAICustomizationWorkspaceService private readonly workspaceService: IAICustomizationWorkspaceService,
		@IPromptsService private readonly promptsService: IPromptsService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkingCopyService private readonly workingCopyService: IWorkingCopyService,
		@IHoverService private readonly hoverService: IHoverService,
		@IContextViewService private readonly contextViewService: IContextViewService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
		@IModelService private readonly modelService: IModelService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IFileService private readonly fileService: IFileService,
		@INotificationService private readonly notificationService: INotificationService,
		@IDialogService private readonly dialogService: IDialogService,
		@ICustomizationHarnessService private readonly harnessService: ICustomizationHarnessService,
		@IViewsService private readonly viewsService: IViewsService,
		@ILabelService private readonly labelService: ILabelService,
		@IAICustomizationItemsModel private readonly itemsModel: IAICustomizationItemsModel,
	) {
		super(AICustomizationManagementEditor.ID, group, telemetryService, themeService, storageService);

		this.inEditorContextKey = CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_EDITOR.bindTo(contextKeyService);
		this.sectionContextKey = CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_SECTION.bindTo(contextKeyService);
		this.harnessContextKey = CONTEXT_AI_CUSTOMIZATION_MANAGEMENT_HARNESS.bindTo(contextKeyService);
		this.updateHarnessLabelPresentation();

		// Track workspace changes for embedded editor
		this._register(autorun(reader => {
			this.workspaceService.activeProjectRoot.read(reader);
			if (this.viewMode === 'editor') {
				this.currentEditingProjectRoot = this.workspaceService.getActiveProjectRoot();
			}
		}));
		this._register(toDisposable(() => {
			this.currentModelRef?.dispose();
			this.currentModelRef = undefined;
		}));
		this._register(toDisposable(() => this.disposeBuiltinEditingSessions()));

		// Build sections from the workspace service configuration
		const sectionInfo: Record<string, { label: string; icon: ThemeIcon; description: string }> = {
			[AICustomizationManagementSection.Agents]: { label: localize('agents', "Agents"), icon: agentIcon, description: localize('agentsDesc', "Define custom agents with specialized personas, tool access, and instructions for specific tasks.") },
			[AICustomizationManagementSection.Skills]: { label: localize('skills', "Skills"), icon: skillIcon, description: localize('skillsDesc', "Create reusable skill files that provide domain-specific knowledge and workflows.") },
			[AICustomizationManagementSection.Instructions]: { label: localize('instructions', "Instructions"), icon: instructionsIcon, description: localize('instructionsDesc', "Set always-on instructions that guide AI behavior across your workspace or user profile.") },
			[AICustomizationManagementSection.Prompts]: { label: localize('prompts', "Prompts"), icon: promptIcon, description: localize('promptsDesc', "Reusable prompt templates that can be invoked as slash commands.") },
			[AICustomizationManagementSection.Hooks]: { label: localize('hooks', "Hooks"), icon: hookIcon, description: localize('hooksDesc', "Configure automated actions triggered by events like saving files or running tasks.") },
			[AICustomizationManagementSection.McpServers]: { label: localize('mcpServers', "MCP Servers"), icon: Codicon.server, description: localize('mcpServersDesc', "Connect external tool servers that extend AI capabilities with custom tools and data sources.") },
			[AICustomizationManagementSection.Plugins]: { label: localize('plugins', "Plugins"), icon: pluginIcon, description: localize('pluginsDesc', "Install and manage agent plugins that add additional tools, skills, and integrations.") },
			[AICustomizationManagementSection.Models]: { label: localize('models', "Models"), icon: Codicon.vm, description: localize('modelsDesc', "Configure and manage language models available for use.") },
			[AICustomizationManagementSection.Tools]: { label: localize('tools', "Tools"), icon: toolsIcon, description: localize('toolsDesc', "Enable or disable groups of language model tools available to chat.") },
		};
		const activeHarnessId = this.harnessService.activeHarness.get();
		for (const id of this.workspaceService.managementSections) {
			const contribution = aiCustomizationManagementSectionRegistry.get(id, activeHarnessId) ?? aiCustomizationManagementSectionRegistry.getDefault(id);
			const info = contribution ?? sectionInfo[id];
			if (info) {
				this.allSections.push({ id, label: info.label, icon: info.icon, description: info.description, count: 0 });
			}
		}
		this.rebuildVisibleSections();

		// Restore selected section from storage, falling back to welcome page
		const savedSection = this.storageService.get(AI_CUSTOMIZATION_MANAGEMENT_SELECTED_SECTION_KEY, StorageScope.PROFILE);
		if (savedSection && this.sections.some(s => s.id === savedSection)) {
			this.selectedSection = savedSection as AICustomizationManagementSection;
		} else {
			this.selectedSection = undefined; // Show welcome page
		}
	}

	protected override createEditor(parent: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering createEditor(parent=${parent})`);
		this.editorDisposables.clear();
		this.contributedSectionContainers.clear();
		this.contributedSectionWidgets.clear();
		this.container = DOM.append(parent, $('.ai-customization-management-editor'));

		this.createSplitView();
		this.updateStyles();
		consoleObservableLogger.debug(`<<< Exiting createEditor(parent=${parent})`);
	}

	private createSplitView(): void {
		this.splitViewContainer = DOM.append(this.container, $('.management-split-view'));

		this.sidebarContainer = $('.management-sidebar');
		this.contentContainer = $('.management-content');

		this.createSidebar();
		this.createContent();

		this.splitView = this.editorDisposables.add(new SplitView(this.splitViewContainer, {
			orientation: Orientation.HORIZONTAL,
			proportionalLayout: true,
		}));

		const savedWidth = this.storageService.getNumber(AI_CUSTOMIZATION_MANAGEMENT_SIDEBAR_WIDTH_KEY, StorageScope.PROFILE, SIDEBAR_DEFAULT_WIDTH);
		consoleObservableLogger.debug(`createSplitView(): savedWidth → ${savedWidth}`);

		// Sidebar view
		this.splitView.addView({
			onDidChange: Event.None,
			element: this.sidebarContainer,
			minimumSize: SIDEBAR_MIN_WIDTH,
			maximumSize: SIDEBAR_MAX_WIDTH,
			layout: (width, _, height) => {
				consoleObservableLogger.debug('>>> Entering createSplitView()');
				this.sidebarContainer.style.width = `${width}px`;
				if (height !== undefined) {
					this.layoutSidebar(width, height);
				}
				consoleObservableLogger.debug('<<< Exiting createSplitView()');
				consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
			},
		}, savedWidth, undefined, true);

		// Content view
		this.splitView.addView({
			onDidChange: Event.None,
			element: this.contentContainer,
			minimumSize: CONTENT_MIN_WIDTH,
			maximumSize: Number.POSITIVE_INFINITY,
			layout: (width, _, height) => {
				this.contentContainer.style.width = `${width}px`;
				if (height !== undefined) {
					this.listWidget.layout(height - 16, width - 24);
					this.mcpListWidget?.layout(height - 16, width - 24);
					this.pluginListWidget?.layout(height - 16, width - 24);
					this.toolsListWidget?.layout(height - 16, width - 24);
					const modelsFooterHeight = this.modelsFooterElement?.offsetHeight || 80;
					this.modelsWidget?.layout(height - 16 - modelsFooterHeight, width);
					if (this.viewMode === 'editor' && this.embeddedEditor && this.embeddedEditorContainer) {
						// Use the actual rendered size of the embedded editor container so
						// the Monaco editor (and its scrollbars) stay within the rounded
						// panel chrome regardless of header/margin changes. Guard against
						// the container being hidden (clientHeight === 0); re-layout once
						// it becomes visible to avoid a zero-height editor.
						const { clientWidth, clientHeight } = this.embeddedEditorContainer;
						if (clientWidth > 0 && clientHeight > 0) {
							this.embeddedEditor.layout({ width: clientWidth, height: clientHeight });
						} else if (this.dimension) {
							DOM.getWindow(this.embeddedEditorContainer).requestAnimationFrame(() => {
								if (this.embeddedEditor && this.embeddedEditorContainer) {
									const { clientWidth: w, clientHeight: h } = this.embeddedEditorContainer;
									if (w > 0 && h > 0) {
										this.embeddedEditor.layout({ width: w, height: h });
									}
								}
							});
						}
					}
					// Embedded MCP/plugin detail panes use a plain DOM widget that flows with
					// the container; no explicit layout call is needed here.
				}
				consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
				consoleObservableLogger.debug(`layout(dimension=${dimension}): this.dimension → ${this.dimension}`);
			},
		}, Sizing.Distribute, undefined, true);

		// Persist sidebar width
		this.editorDisposables.add(this.splitView.onDidSashChange(() => {
			const width = this.splitView.getViewSize(0);
			consoleObservableLogger.debug(`createSplitView(): width → ${width}`);
			this.storageService.store(AI_CUSTOMIZATION_MANAGEMENT_SIDEBAR_WIDTH_KEY, width, StorageScope.PROFILE, StorageTarget.USER);
		}));

		// Reset on double-click
		this.editorDisposables.add(this.splitView.onDidSashReset(() => {
			const totalWidth = this.splitView.getViewSize(0) + this.splitView.getViewSize(1);
			consoleObservableLogger.debug(`createSplitView(): totalWidth → ${totalWidth}`);
			this.splitView.resizeView(0, SIDEBAR_DEFAULT_WIDTH);
			this.splitView.resizeView(1, totalWidth - SIDEBAR_DEFAULT_WIDTH);
		}));
	}

	private getActiveHarnessLabel(): string {
		consoleObservableLogger.debug('>>> Entering getActiveHarnessLabel()');
		const label = this.harnessService.getActiveDescriptor().label;
		consoleObservableLogger.debug(`getActiveHarnessLabel(): label → ${label}`);
		consoleObservableLogger.debug('<<< Exiting getActiveHarnessLabel()');
		return label || (this.workspaceService.isSessionsWindow ? '' : localize('localHarnessLabel', "Local"));
	}

	private updateHarnessLabelPresentation(): void {
		consoleObservableLogger.debug('>>> Entering updateHarnessLabelPresentation()');
		const harnessLabel = this.getActiveHarnessLabel();
		consoleObservableLogger.debug(`updateHarnessLabelPresentation(): harnessLabel → ${harnessLabel}`);
		AICustomizationManagementEditorInput.getOrCreate().setHarnessLabel(harnessLabel);
		this.welcomePage?.setHarnessLabel(harnessLabel);
		consoleObservableLogger.debug('<<< Exiting updateHarnessLabelPresentation()');
	}

	/**
	 * Rebuilds the visible sections list based on the active harness's
	 * `hiddenSections`. If the current selection falls into a hidden
	 * section, the first visible section is selected instead.
	 */
	private rebuildVisibleSections(): void {
		const activeId = this.harnessService.activeHarness.get();
		consoleObservableLogger.debug(`rebuildVisibleSections(): activeId → ${activeId}`);
		const descriptor = this.harnessService.findHarnessById(activeId);
		consoleObservableLogger.debug(`rebuildVisibleSections(): descriptor → ${descriptor}`);
		const hidden = new Set(descriptor?.hiddenSections ?? []);
		consoleObservableLogger.debug(`rebuildVisibleSections(): hidden → ${hidden}`);

		this.sections.length = 0;
		for (const s of this.allSections) {
			consoleObservableLogger.debug('>>> Entering rebuildVisibleSections()');
			const contribution = aiCustomizationManagementSectionRegistry.get(s.id, activeId);
			const contributed = aiCustomizationManagementSectionRegistry.has(s.id);
			consoleObservableLogger.debug(`rebuildVisibleSections(): contribution → ${contribution}`);
			consoleObservableLogger.debug(`rebuildVisibleSections(): contributed → ${contributed}`);
			if (!hidden.has(s.id) && (!contributed || !!contribution)) {
				this.sections.push(contribution ? { ...s, label: contribution.label, icon: contribution.icon, description: contribution.description } : s);
			consoleObservableLogger.debug('<<< Exiting rebuildVisibleSections()');
			}
		}

		// Update the list widget if it exists
		if (this.sectionsList) {
			this.sectionsList.splice(0, this.sectionsList.length, this.sections);
			this.layoutSidebar(this.sidebarWidth, this.sidebarHeight);
		}

		// Rebuild welcome cards to reflect new visible sections
		this.welcomePage?.rebuildCards(new Set(this.sections.map(s => s.id)));

		// If the current selection is hidden, fall back to welcome page
		if (this.selectedSection !== undefined && !this.sections.some(s => s.id === this.selectedSection) && this.sections.length > 0) {
			this.showWelcomePage();
		} else {
			this.ensureSectionsListReflectsActiveSection();
		}
	}

	private createSidebar(): void {
		const sidebarContent = DOM.append(this.sidebarContainer, $('.sidebar-content'));
		consoleObservableLogger.debug(`createSidebar(): sidebarContent → ${sidebarContent}`);

		this.createSidebarHeader(sidebarContent);

		// Main sections list container (takes remaining space)
		const sectionsListContainer = this.sectionsListContainer = DOM.append(sidebarContent, $('.sidebar-sections-list'));

		this.sectionsList = this.editorDisposables.add(this.instantiationService.createInstance(
			WorkbenchList<ISectionItem>,
			'AICustomizationManagementSections',
			sectionsListContainer,
			new SectionItemDelegate(),
			[new SectionItemRenderer(this.hoverService)],
			{
				multipleSelectionSupport: false,
				setRowLineHeight: false,
				horizontalScrolling: false,
				accessibilityProvider: {
					getAriaLabel: (item: ISectionItem) => item.count > 0
						? localize('sectionAriaLabelWithCount', "{0}, {1} items", item.label, item.count)
						: item.label,
					getWidgetAriaLabel: () => localize('sectionsAriaLabel', "Agent Customization Sections"),
				},
				openOnSingleClick: true,
				identityProvider: {
					getId: (item: ISectionItem) => item.id,
				},
			}
		));

		consoleObservableLogger.debug(`createSidebar(): sectionsListContainer → ${sectionsListContainer}`);
		this.sectionsList.splice(0, this.sectionsList.length, this.sections);
		this.ensureSectionsListReflectsActiveSection();

		this.editorDisposables.add(this.sectionsList.onDidChangeSelection(e => {
			consoleObservableLogger.debug('>>> Entering createSidebar()');
			if (e.elements.length === 0) {
				if (this.selectedSection !== undefined) {
					this.showWelcomePage();
				}
				return;
			}
			consoleObservableLogger.debug('<<< Exiting createSidebar()');
			this.selectSection(e.elements[0].id);
		}));

		// React to harness changes — rebuild visible sections and refresh counts.
		// Also track availableHarnesses to handle agent registration/unregistration.
		this.editorDisposables.add(autorun(reader => {
			this.harnessService.availableHarnesses.read(reader);
			const activeId = this.harnessService.activeHarness.read(reader);
			consoleObservableLogger.debug(`createSidebar(): activeId → ${activeId}`);
			this.harnessContextKey.set(activeId);
			this.updateHomeButtonHarnessPresentation();
			this.rebuildVisibleSections();
			// Reset counts to zero immediately on harness switch to prevent
			// stale counts from the previous harness flashing before the async
			// count refresh completes. Only reset when the active harness
			// actually changed to avoid flicker on harness registration events.
			if (this._previousActiveHarnessId !== undefined && this._previousActiveHarnessId !== activeId) {
				for (const [section, widget] of this.contributedSectionWidgets) {
					this.editorDisposables.delete(widget);
					this.contributedSectionContainers.get(section)?.replaceChildren();
				}
				this.contributedSectionWidgets.clear();
				for (const section of this.sections) {
					this.updateSectionCount(section.id, 0);
				}
			}
			this._previousActiveHarnessId = activeId;
		}));

		consoleObservableLogger.debug(`createSidebar(): this._previousActiveHarnessId → ${this._previousActiveHarnessId}`);
		this.editorDisposables.add(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(ChatConfiguration.ChatCustomizationsStructuredPreviewEnabled)) {
				this.onStructuredPreviewSettingChanged();
			}
			// Candidates are only collected for enabled categories, so enabling one must re-scan.
			if (CUSTOMIZATION_MIGRATION_CATEGORIES.some(category => e.affectsConfiguration(category.enablementSetting))) {
				void this.refreshCustomizationMigrationInfo();
			}
		}));

		this.createSidebarMigrationShortcut(sidebarContent);
	}

	private layoutSidebar(width: number, height: number): void {
		this.sidebarWidth = width;
		this.sidebarHeight = height;
		if (!this.sectionsListContainer) {
			consoleObservableLogger.debug(`>>> Entering layoutSidebar(width=${width},height=${height})`);
			consoleObservableLogger.debug(`<<< Exiting layoutSidebar(width=${width},height=${height})`);
			consoleObservableLogger.debug(`layoutSidebar(width=${width},height=${height}): this.sidebarWidth → ${this.sidebarWidth}`);
		consoleObservableLogger.debug(`layoutSidebar(width=${width},height=${height}): this.sidebarHeight → ${this.sidebarHeight}`);
			return;
		}

		// Subtract sidebar-content padding (4px each side = 8px), the fixed header,
		// and the optional migration row so the sections list only occupies the
		// space it needs and the migration entry can sit directly beneath it.
		const headerHeight = this.sidebarHeaderContainer?.offsetHeight ?? 0;
		const migrationHeight = this.migrationShortcutContainer?.style.display !== 'none'
			? (this.migrationShortcutContainer?.offsetHeight ?? 0)
			: 0;
		const availableListHeight = Math.max(0, height - 8 - headerHeight - migrationHeight);
		consoleObservableLogger.debug(`layoutSidebar(width=${width},height=${height}): migrationHeight → ${migrationHeight}`);
		consoleObservableLogger.debug(`layoutSidebar(width=${width},height=${height}): availableListHeight → ${availableListHeight}`);
		const listHeight = Math.min(availableListHeight, this.sections.length * 26);
		this.sectionsListContainer.style.height = `${listHeight}px`;
		consoleObservableLogger.debug(`layoutSidebar(width=${width},height=${height}): listHeight → ${listHeight}`);
		this.sectionsList.layout(listHeight, width);
	}

	private createSidebarHeader(sidebarContent: HTMLElement): void {
		const headerRow = this.sidebarHeaderContainer = DOM.append(sidebarContent, $('.sidebar-header-row'));
		consoleObservableLogger.debug(`createSidebarHeader(sidebarContent=${sidebarContent}): headerRow → ${headerRow}`);

		// Home/overview button
		const homeButton = this.homeButton = DOM.append(headerRow, $('button.sidebar-home-button'));
		consoleObservableLogger.debug(`createSidebarHeader(sidebarContent=${sidebarContent}): homeButton → ${homeButton}`);
		homeButton.classList.add('sidebar-harness-home-button');
		homeButton.setAttribute('aria-label', localize('homeButton', "Overview"));
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), homeButton, localize('homeButtonTooltip', "Back to overview")));
		const homeIcon = this.homeButtonIcon = DOM.append(homeButton, $('span.sidebar-home-icon'));
		consoleObservableLogger.debug(`createSidebarHeader(sidebarContent=${sidebarContent}): homeIcon → ${homeIcon}`);
		homeIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.home));
		homeIcon.setAttribute('aria-hidden', 'true');
		const homeLabel = this.homeButtonLabel = DOM.append(homeButton, $('span.sidebar-home-label'));
		consoleObservableLogger.debug(`createSidebarHeader(sidebarContent=${sidebarContent}): homeLabel → ${homeLabel}`);
		homeLabel.textContent = localize('homeButtonLabel', "Overview");
		this.editorDisposables.add(DOM.addDisposableListener(homeButton, 'click', () => {
			consoleObservableLogger.debug(`>>> Entering createSidebarHeader(sidebarContent=${sidebarContent})`);
			consoleObservableLogger.debug(`<<< Exiting createSidebarHeader(sidebarContent=${sidebarContent})`);
			this.showWelcomePage();
		}));
		this.updateHomeButtonHarnessPresentation();

		this.updateHomeButtonStyle();
	}

	private updateHomeButtonStyle(): void {
		if (!this.homeButtonLabel || !this.homeButton) {
			consoleObservableLogger.debug('>>> Entering updateHomeButtonStyle()');
			consoleObservableLogger.debug('<<< Exiting updateHomeButtonStyle()');
			return;
		}
		this.homeButtonLabel.style.display = '';
		this.homeButton.style.flex = '1';
	}

	private updateHomeButtonHarnessPresentation(): void {
		this.updateHarnessLabelPresentation();

		if (!this.homeButton || !this.homeButtonIcon || !this.homeButtonLabel) {
			consoleObservableLogger.debug('>>> Entering updateHomeButtonHarnessPresentation()');
			consoleObservableLogger.debug('<<< Exiting updateHomeButtonHarnessPresentation()');
			return;
		}

		this.homeButtonIcon.className = 'sidebar-home-icon';
		this.homeButtonIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.home));
		this.homeButtonLabel.textContent = localize('homeButtonLabel', "Overview");
		this.homeButton.setAttribute('aria-label', localize('homeButton', "Overview"));
		this.homeButton.title = localize('homeButtonTooltip', "Back to overview");
	}

	private createSidebarMigrationShortcut(sidebarContent: HTMLElement): void {
		const container = this.migrationShortcutContainer = DOM.append(sidebarContent, $('.sidebar-migration-shortcut'));
		consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): container → ${container}`);
		container.style.display = 'none';

		DOM.append(container, $('div.sidebar-migration-separator'));

		for (const category of CUSTOMIZATION_MIGRATION_CATEGORIES) {
			consoleObservableLogger.debug(`>>> Entering createSidebarMigrationShortcut(sidebarContent=${sidebarContent})`);
			const button = DOM.append(container, $('button.sidebar-migration-button')) as HTMLButtonElement;
			button.type = 'button';
			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): button → ${button}`);
			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): button.type → ${button.type}`);
			button.style.display = 'none';
			button.setAttribute('aria-label', category.shortcutLabel);
			this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), button, category.shortcutTooltip));

			const icon = DOM.append(button, $('span.sidebar-migration-icon'));
			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): icon → ${icon}`);
			icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.warning));
			icon.setAttribute('aria-hidden', 'true');

			const label = DOM.append(button, $('span.sidebar-migration-label'));
			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): label → ${label}`);
			label.textContent = category.shortcutLabel;

			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): label.textContent → ${label.textContent}`);
			const count = DOM.append(button, $('span.sidebar-migration-count'));
			consoleObservableLogger.debug(`createSidebarMigrationShortcut(sidebarContent=${sidebarContent}): count → ${count}`);

			this.editorDisposables.add(DOM.addDisposableListener(button, 'click', () => {
				this.showCustomizationMigrationPage(category.id);
			}));

			this.migrationShortcuts.set(category.id, { button, count });
			consoleObservableLogger.debug(`<<< Exiting createSidebarMigrationShortcut(sidebarContent=${sidebarContent})`);
		}
	}

	private createWelcomePage(parent: HTMLElement): void {
		this.welcomePage = this.editorDisposables.add(new AICustomizationWelcomePage(
			parent,
			this.workspaceService.welcomePageFeatures,
			{
				selectSection: (section) => this.selectSection(section),
				selectSectionWithMarketplace: (section) => this.selectSection(section, { showMarketplace: true }),
				closeEditor: () => {
					consoleObservableLogger.debug(`>>> Entering createWelcomePage(parent=${parent})`);
					if (this.input) {
						this.group.closeEditor(this.input);
					}
					consoleObservableLogger.debug(`>>> Entering selectSection(section=${section},options=${options})`);
					consoleObservableLogger.debug(`selectSection(section=${section},options=${options}): this.viewMode → ${this.viewMode}`);
					consoleObservableLogger.debug(`selectSection(section=${section},options=${options}): this.selectedSection → ${this.selectedSection}`);
					consoleObservableLogger.error(`Exception in createWelcomePage(parent=${parent}): ${(err as Error).message}`, err);
					consoleObservableLogger.debug(`<<< Exiting createWelcomePage(parent=${parent})`);
					consoleObservableLogger.debug(`<<< Exiting selectSection(section=${section},options=${options})`);
				},
				migrateCustomizations: (categoryId) => {
					this.showCustomizationMigrationPage(categoryId);
				},
				prefillChat: async (query, options) => {
					try {
						if (this.workspaceService.isSessionsWindow) {
							const sessionsViewId = 'workbench.view.sessions.chat';
							consoleObservableLogger.debug(`createWelcomePage(parent=${parent}): sessionsViewId → ${sessionsViewId}`);
							if (options?.newChat) {
								await this.commandService.executeCommand('workbench.action.sessions.newChat');
							}
							const view = await this.viewsService.openView(sessionsViewId, true);
							consoleObservableLogger.debug(`createWelcomePage(parent=${parent}): view → ${view}`);
							const chatView = view as unknown as { prefillInput?(text: string): void; sendQuery?(text: string): void } | undefined;
							consoleObservableLogger.debug(`createWelcomePage(parent=${parent}): chatView → ${chatView}`);
							if (options?.isPartialQuery && chatView?.prefillInput) {
								chatView.prefillInput(query);
							} else if (chatView?.sendQuery) {
								chatView.sendQuery(query);
							}
						} else {
							if (options?.newChat) {
								await this.commandService.executeCommand('workbench.action.chat.newChat');
							}
							await this.commandService.executeCommand('workbench.action.chat.open', { query, isPartialQuery: options?.isPartialQuery ?? false });
						}
					} catch (err) {
						onUnexpectedError(err);
					}
				},
			},
			this.commandService,
			this.workspaceService,
			this.hoverService,
			this.getActiveHarnessLabel(),
		));
		this.welcomePage.rebuildCards(new Set(this.sections.map(s => s.id)));
		this.welcomePage.setMigrationCategories(this.getMigrationCategorySummaries());
	}

	private createBackArrowButton(onClick?: () => void): HTMLButtonElement {
		const button = $('button.section-back-arrow-button') as HTMLButtonElement;
		consoleObservableLogger.debug(`createBackArrowButton(onClick=${onClick}): button → ${button}`);
		button.type = 'button';
		button.setAttribute('aria-label', localize('backToOverview', "Back to overview"));
		consoleObservableLogger.debug(`createBackArrowButton(onClick=${onClick}): button.type → ${button.type}`);
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), button, localize('backToOverviewTooltip', "Back to overview")));
		const icon = DOM.append(button, $('span.section-back-arrow-icon'));
		consoleObservableLogger.debug(`createBackArrowButton(onClick=${onClick}): icon → ${icon}`);
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.arrowLeft));
		icon.setAttribute('aria-hidden', 'true');
		this.editorDisposables.add(DOM.addDisposableListener(button, 'click', () => {
			if (onClick) {
				onClick();
			} else {
				this.showWelcomePage();
			}
		}));
		return button;
	}

	private createCustomizationMigrationContent(contentInner: HTMLElement): void {
		this.migrationContentContainer = DOM.append(contentInner, $('.prompt-migration-content-container.ai-customization-list-widget'));

		const header = DOM.append(this.migrationContentContainer, $('.section-title-header'));
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): header → ${header}`);
		const titleRow = DOM.append(header, $('.section-title-row'));
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): titleRow → ${titleRow}`);
		this.migrationTitleElement = DOM.append(titleRow, $('h2.section-title'));
		this.migrationDescriptionElement = DOM.append(header, $('p.section-title-description'));

		this.migrationBannerContainer = DOM.append(this.migrationContentContainer, $('.customization-migration-banner'));
		this.migrationBannerContainer.style.display = 'none';

		const sectionLink = this.migrationLinkElement = DOM.append(this.migrationContentContainer, $('a.section-title-link.migration-learn-more-link')) as HTMLAnchorElement;
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): sectionLink → ${sectionLink}`);
		this.editorDisposables.add(DOM.addDisposableListener(sectionLink, 'click', e => {
			consoleObservableLogger.debug(`>>> Entering createCustomizationMigrationContent(contentInner=${contentInner})`);
			e.preventDefault();
			consoleObservableLogger.debug(`<<< Exiting createCustomizationMigrationContent(contentInner=${contentInner})`);
			this.openerService.open(URI.parse(sectionLink.href));
		}));

		const actions = DOM.append(this.migrationContentContainer, $('.list-search-and-button-container.prompt-migration-actions'));
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): actions → ${actions}`);
		const searchContainer = DOM.append(actions, $('.list-search-container'));
		this.migrationSearchInput = this.editorDisposables.add(new InputBox(searchContainer, this.contextViewService, {
			placeholder: localize('customizationMigrationSearchPlaceholder', "Type to search..."),
			inputBoxStyles: defaultInputBoxStyles,
		}));
		this.editorDisposables.add(this.migrationSearchInput.onDidChange(() => {
			consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): searchContainer → ${searchContainer}`);
			this.migrationSearchQuery = this.migrationSearchInput?.value ?? '';
			this.renderCustomizationMigrationPage();
		}));
		const actionButtonContainer = DOM.append(actions, $('.list-add-button-container'));
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): actionButtonContainer → ${actionButtonContainer}`);
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): this.migrationSearchQuery → ${this.migrationSearchQuery}`);
		this.migrationMigrateButton = this.editorDisposables.add(new Button(actionButtonContainer, defaultButtonStyles));
		this.migrationMigrateButton.element.classList.add('list-add-button', 'prompt-migration-button');
		this.migrationMigrateButton.label = localize('customizationMigrationPageButton', "Migrate");
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), this.migrationMigrateButton.element, () => this.getActiveMigrationCategory()?.migrateButtonTooltip ?? ''));
		this.editorDisposables.add(this.migrationMigrateButton.onDidClick(() => {
			const category = this.getActiveMigrationCategory();
			consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): category → ${category}`);
			if (!category) {
				return;
			}
			const selectedCustomizations = this.getMigrationCandidates(category)
				.filter(customization => this.isCustomizationSelectedForMigration(customization));
			void this.migrateSelectedCustomizations(category, selectedCustomizations);
			consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): selectedCustomizations → ${selectedCustomizations}`);
		}));

		this.migrationListContainer = $('.prompt-migration-list.list-container');
		this.migrationListScrollable = this.editorDisposables.add(new DomScrollableElement(this.migrationListContainer, {
			horizontal: ScrollbarVisibility.Hidden,
			vertical: ScrollbarVisibility.Auto,
			useShadows: false,
		}));
		const migrationListScrollableNode = this.migrationListScrollable.getDomNode();
		migrationListScrollableNode.classList.add('prompt-migration-list-scrollable');
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): migrationListScrollableNode → ${migrationListScrollableNode}`);
		this.migrationContentContainer.appendChild(migrationListScrollableNode);
		const targetWindow = DOM.getWindow(this.migrationContentContainer);
		const migrationResizeObserver = this.editorDisposables.add(new DOM.DisposableResizeObserver(
			'AICustomizationManagementEditor.promptMigrationListScrollable',
			() => this.migrationListScrollable?.scanDomNode(),
			targetWindow,
		));
		this.editorDisposables.add(migrationResizeObserver.observe(migrationListScrollableNode));
		consoleObservableLogger.debug(`createCustomizationMigrationContent(contentInner=${contentInner}): targetWindow → ${targetWindow}`);
		this.renderCustomizationMigrationPage();
	}

	private createContent(): void {
		const contentInner = DOM.append(this.contentContainer, $('.content-inner'));
		consoleObservableLogger.debug(`createContent(): contentInner → ${contentInner}`);

		// Welcome page (shown when no section is selected)
		this.createWelcomePage(contentInner);
		this.editorDisposables.add(Event.any(
			this.promptsService.onDidChangeSlashCommands,
			this.promptsService.onDidChangeCustomAgents,
			this.promptsService.onDidChangeInstructions,
			this.promptsService.onDidChangeAgentInstructions,
		)(() => {
			consoleObservableLogger.debug('>>> Entering createContent()');
			consoleObservableLogger.debug('<<< Exiting createContent()');
			void this.refreshCustomizationMigrationInfo();
		}));
		this.editorDisposables.add(autorun(reader => {
			this.harnessService.activeHarness.read(reader);
			void this.refreshCustomizationMigrationInfo();
		}));

		// Container for prompts-based content (Agents, Skills, Instructions, Prompts)
		this.promptsContentContainer = DOM.append(contentInner, $('.prompts-content-container'));
		this.listWidget = this.editorDisposables.add(this.instantiationService.createInstance(AICustomizationListWidget));
		this.promptsContentContainer.appendChild(this.listWidget.element);
		this.createCustomizationMigrationContent(contentInner);

		// Handle item selection
		this.editorDisposables.add(this.listWidget.onDidSelectItem(item => {
			this.telemetryService.publicLog2<CustomizationEditorItemSelectedEvent, CustomizationEditorItemSelectedClassification>('chatCustomizationEditor.itemSelected', {
				section: this.selectedSection ?? 'welcome',
				promptType: item.promptType,
				storage: item.source ?? 'external',
			});
			const source = item.source;
			const isWorkspaceFile = source === AICustomizationSources.local;
			const isReadOnly = !source || source === AICustomizationSources.extension || source === AICustomizationSources.plugin || source === AICustomizationSources.builtin;
			this.showEmbeddedEditor(item.uri, item.name, item.promptType, source ?? AICustomizationSources.builtin, isWorkspaceFile, isReadOnly);
		}));

		// Handle create actions - AI-guided creation
		this.editorDisposables.add(this.listWidget.onDidRequestCreate(promptType => {
			this.createNewItemWithAI(promptType);
		}));

		// Handle manual create actions - open editor directly
		this.editorDisposables.add(this.listWidget.onDidRequestCreateManual(({ type, target, rootFileName }) => {
			this.createNewItemManual(type, target, rootFileName);
		}));

		// Container for Models content (only in sessions)
		const hasSections = new Set(this.workspaceService.managementSections);
		consoleObservableLogger.debug(`createContent(): hasSections → ${hasSections}`);
		if (hasSections.has(AICustomizationManagementSection.Models)) {
			this.modelsContentContainer = DOM.append(contentInner, $('.models-content-container'));
			const modelsBackBar = DOM.append(this.modelsContentContainer, $('.section-back-bar'));
			modelsBackBar.appendChild(this.createBackArrowButton());
			consoleObservableLogger.debug(`createContent(): modelsBackBar → ${modelsBackBar}`);
			this.modelsWidget = this.editorDisposables.add(this.instantiationService.createInstance(ChatModelsWidget));
			this.modelsContentContainer.appendChild(this.modelsWidget.element);

			this.modelsFooterElement = DOM.append(this.modelsContentContainer, $('.section-footer'));
			const modelsDescription = DOM.append(this.modelsFooterElement, $('p.section-footer-description'));
			modelsDescription.textContent = localize('modelsDescription', "Browse and manage language models from different providers. Select models for use in chat, code completion, and other AI features.");
			consoleObservableLogger.debug(`createContent(): modelsDescription → ${modelsDescription}`);
			const modelsLink = DOM.append(this.modelsFooterElement, $('a.section-footer-link')) as HTMLAnchorElement;
			consoleObservableLogger.debug(`createContent(): modelsLink → ${modelsLink}`);
			modelsLink.textContent = localize('learnMoreModels', "Learn more about language models");
			modelsLink.href = 'https://code.visualstudio.com/docs/agent-customization/language-models?referrer=in-product';
			consoleObservableLogger.debug(`createContent(): modelsLink.href → ${modelsLink.href}`);
			this.editorDisposables.add(DOM.addDisposableListener(modelsLink, 'click', (e) => {
				e.preventDefault();
				this.openerService.open(URI.parse(modelsLink.href));
			}));
		}

		// Container for MCP content
		if (hasSections.has(AICustomizationManagementSection.McpServers)) {
			this.mcpContentContainer = DOM.append(contentInner, $('.mcp-content-container'));
			this.mcpListWidget = this.editorDisposables.add(this.instantiationService.createInstance(McpListWidget));
			this.mcpListWidget.setCloseCustomizationEditor(async () => {
				if (this.input) {
					await this.group.closeEditor(this.input);
				}
			});
			this.mcpContentContainer.appendChild(this.mcpListWidget.element);

			// Embedded MCP server detail view
			this.mcpDetailContainer = DOM.append(contentInner, $('.mcp-detail-container'));
			this.createEmbeddedMcpDetail();

			this.editorDisposables.add(this.mcpListWidget.onDidSelectServer(server => {
				this.showEmbeddedMcpDetail(server);
			}));

			this.editorDisposables.add(this.mcpListWidget.onDidRequestShowPlugin(item => {
				this.showPluginDetail(item);
			}));
		}

		// Container for Plugins content
		if (hasSections.has(AICustomizationManagementSection.Plugins)) {
			this.pluginContentContainer = DOM.append(contentInner, $('.plugin-content-container'));
			this.pluginListWidget = this.editorDisposables.add(this.instantiationService.createInstance(PluginListWidget));
			this.pluginContentContainer.appendChild(this.pluginListWidget.element);

			// Embedded plugin detail view
			this.pluginDetailContainer = DOM.append(contentInner, $('.plugin-detail-container'));
			this.createEmbeddedPluginDetail();

			this.editorDisposables.add(this.pluginListWidget.onDidSelectPlugin(item => {
				this.pluginDetailReturnSection = undefined;
				this.showEmbeddedPluginDetail(item);
				consoleObservableLogger.debug(`createContent(): this.pluginDetailReturnSection → ${this.pluginDetailReturnSection}`);
			}));
		}

		// Container for Tools content.
		if (hasSections.has(AICustomizationManagementSection.Tools)) {
			this.toolsContentContainer = DOM.append(contentInner, $('.tools-content-container'));
			// Tools customizations only target the agent host (Copilot CLI), in both windows.
			this.toolsListWidget = this.editorDisposables.add(this.instantiationService.createInstance(ToolsListWidget, AGENT_HOST_COPILOT_CLI_SESSION_TYPE));
			this.toolsContentContainer.appendChild(this.toolsListWidget.element);

			// Embedded tool-contributing extension detail view
			this.toolsDetailContainer = DOM.append(contentInner, $('.tools-detail-container'));
			this.createEmbeddedToolDetail();

			this.editorDisposables.add(this.toolsListWidget.onDidSelectExtension(extension => {
				this.showEmbeddedToolDetail(extension);
			}));
		}

		for (const section of this.workspaceService.managementSections) {
			if (!aiCustomizationManagementSectionRegistry.has(section)) {
				continue;
			}
			const container = DOM.append(contentInner, $('.contributed-section-container'));
			consoleObservableLogger.debug(`createContent(): container → ${container}`);
			this.contributedSectionContainers.set(section, container);
		}

		// Embedded editor container
		this.editorContentContainer = DOM.append(contentInner, $('.editor-content-container'));
		this.createEmbeddedEditor();

		// Set initial visibility based on selected section
		this.updateContentVisibility();

		// Wire up section count updates — active prompts section gets its count
		// from the list widget; all prompts sections are also refreshed from
		// the prompts service on every change event for consistency.
		this.editorDisposables.add(this.listWidget.onDidChangeItemCount(count => {
			if (this.isPromptsSection(this.selectedSection)) {
				this.updateSectionCount(this.selectedSection, count);
			}
		}));
		if (this.mcpListWidget) {
			this.editorDisposables.add(this.mcpListWidget.onDidChangeItemCount(count => {
				this.updateSectionCount(AICustomizationManagementSection.McpServers, count);
			}));
			this.mcpListWidget.fireItemCount();
		}
		if (this.pluginListWidget) {
			this.editorDisposables.add(this.pluginListWidget.onDidChangeItemCount(count => {
				this.updateSectionCount(AICustomizationManagementSection.Plugins, count);
			}));
			this.pluginListWidget.fireItemCount();
		}
		if (this.modelsWidget) {
			this.editorDisposables.add(this.modelsWidget.onDidChangeItemCount(count => {
				this.updateSectionCount(AICustomizationManagementSection.Models, count);
			}));
			this.modelsWidget.fireItemCount();
		}
		if (this.toolsListWidget) {
			this.editorDisposables.add(this.toolsListWidget.onDidChangeItemCount(count => {
				this.updateSectionCount(AICustomizationManagementSection.Tools, count);
			}));
			this.toolsListWidget.fireItemCount();
		}

		// Per-prompts-section autoruns: drive sidebar counts from the items model,
		// the same source the editor list widget renders from.
		for (const section of ITEMS_MODEL_SECTIONS) {
			const observable = this.itemsModel.getCount(section);
			consoleObservableLogger.debug(`createContent(): observable → ${observable}`);
			this.editorDisposables.add(autorun(reader => {
				this.updateSectionCount(section, observable.read(reader));
			}));
		}

		// Load items for the initial section
		if (this.isPromptsSection(this.selectedSection)) {
			void this.listWidget.setSection(this.selectedSection);
		}

		void this.refreshCustomizationMigrationInfo();
	}

	private async refreshCustomizationMigrationInfo(): Promise<void> {
		const activeHarnessId = this.harnessService.activeHarness.get();
		consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): activeHarnessId → ${activeHarnessId}`);
		const refreshSequence = ++this.customizationMigrationRefreshSequence;

		if (!isAgentHostTarget(activeHarnessId)) {
			consoleObservableLogger.debug('>>> Entering refreshCustomizationMigrationInfo()');
			this.setCustomizationsToMigrate(new Map());
			consoleObservableLogger.error('Exception in refreshCustomizationMigrationInfo():', (error as Error).message, error);
			consoleObservableLogger.debug('<<< Exiting refreshCustomizationMigrationInfo()');
			return;
		}

		try {
			const enabledCategories = this.getEnabledMigrationCategories();
			consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): enabledCategories → ${enabledCategories}`);
			if (enabledCategories.length === 0) {
				this.setCustomizationsToMigrate(new Map());
				return;
			}

			const sourceTypes = getCustomizationMigrationSourceTypes(enabledCategories);
			consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): sourceTypes → ${sourceTypes}`);
			const customizationsByType = await Promise.all(sourceTypes.map(type => this.promptsService.listPromptFiles(type, CancellationToken.None)));
			consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): customizationsByType → ${customizationsByType}`);
			if (refreshSequence !== this.customizationMigrationRefreshSequence || activeHarnessId !== this.harnessService.activeHarness.get()) {
				return;
			}

			const allCustomizations = customizationsByType.flat();
			consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): allCustomizations → ${allCustomizations}`);
			const candidatesByCategory = new Map<CustomizationMigrationCategoryId, readonly IPromptPath[]>();
			consoleObservableLogger.debug(`refreshCustomizationMigrationInfo(): candidatesByCategory → ${candidatesByCategory}`);
			for (const category of enabledCategories) {
				candidatesByCategory.set(category.id, allCustomizations.filter(customization => category.isCandidate(customization)));
			}
			this.setCustomizationsToMigrate(candidatesByCategory);
		} catch (error) {
			if (refreshSequence === this.customizationMigrationRefreshSequence) {
				this.setCustomizationsToMigrate(new Map());
			}
			onUnexpectedError(error);
		}
	}

	private setCustomizationsToMigrate(candidatesByCategory: Map<CustomizationMigrationCategoryId, readonly IPromptPath[]>): void {
		const previousItems = this.createCustomizationMigrationItemMap(this.getAllMigrationCandidates());
		consoleObservableLogger.debug(`setCustomizationsToMigrate(candidatesByCategory=${candidatesByCategory}): previousItems → ${previousItems}`);
		const selectedItems = new ResourceMap<Set<PromptsStorage>>();
		consoleObservableLogger.debug(`setCustomizationsToMigrate(candidatesByCategory=${candidatesByCategory}): selectedItems → ${selectedItems}`);
		for (const customization of [...candidatesByCategory.values()].flat()) {
			consoleObservableLogger.debug(`>>> Entering setCustomizationsToMigrate(candidatesByCategory=${candidatesByCategory})`);
			if (!this.hasCustomizationMigrationItem(previousItems, customization) || this.isCustomizationSelectedForMigration(customization)) {
				this.addCustomizationMigrationItem(selectedItems, customization);
			}
		}
		this.selectedCustomizationMigrationItems = selectedItems;
		this.customizationsByMigrationCategory = candidatesByCategory;
		consoleObservableLogger.debug(`setCustomizationsToMigrate(candidatesByCategory=${candidatesByCategory}): this.selectedCustomizationMigrationItems → ${this.selectedCustomizationMigrationItems}`);
		consoleObservableLogger.debug(`setCustomizationsToMigrate(candidatesByCategory=${candidatesByCategory}): this.customizationsByMigrationCategory → ${this.customizationsByMigrationCategory}`);
		this.refreshCustomizationMigrationUi();
	}

	private createCustomizationMigrationItemMap(customizations: readonly IPromptPath[]): ResourceMap<Set<PromptsStorage>> {
		const result = new ResourceMap<Set<PromptsStorage>>();
		consoleObservableLogger.debug(`createCustomizationMigrationItemMap(customizations=${customizations}): result → ${result}`);
		for (const customization of customizations) {
			consoleObservableLogger.debug(`>>> Entering createCustomizationMigrationItemMap(customizations=${customizations})`);
			consoleObservableLogger.debug(`<<< Exiting createCustomizationMigrationItemMap(customizations=${customizations})`);
			this.addCustomizationMigrationItem(result, customization);
		}
		return result;
	}

	private hasCustomizationMigrationItem(items: ResourceMap<Set<PromptsStorage>>, customization: IPromptPath): boolean {
		consoleObservableLogger.debug(`>>> Entering hasCustomizationMigrationItem(items=${items},customization=${customization})`);
		consoleObservableLogger.debug(`<<< Exiting hasCustomizationMigrationItem(items=${items},customization=${customization})`);
		return items.get(customization.uri)?.has(customization.storage) === true;
	}

	private addCustomizationMigrationItem(items: ResourceMap<Set<PromptsStorage>>, customization: IPromptPath): void {
		consoleObservableLogger.debug(`>>> Entering addCustomizationMigrationItem(items=${items},customization=${customization})`);
		const storages = items.get(customization.uri) ?? new Set<PromptsStorage>();
		consoleObservableLogger.debug(`addCustomizationMigrationItem(items=${items},customization=${customization}): storages → ${storages}`);
		storages.add(customization.storage);
		items.set(customization.uri, storages);
		consoleObservableLogger.debug(`<<< Exiting addCustomizationMigrationItem(items=${items},customization=${customization})`);
	}

	private isCustomizationSelectedForMigration(customization: IPromptPath): boolean {
		consoleObservableLogger.debug(`>>> Entering isCustomizationSelectedForMigration(customization=${customization})`);
		consoleObservableLogger.debug(`<<< Exiting isCustomizationSelectedForMigration(customization=${customization})`);
		return this.hasCustomizationMigrationItem(this.selectedCustomizationMigrationItems, customization);
	}

	private setCustomizationSelectedForMigration(customization: IPromptPath, selected: boolean): void {
		if (selected) {
			consoleObservableLogger.debug(`>>> Entering setCustomizationSelectedForMigration(customization=${customization},selected=${selected})`);
			this.addCustomizationMigrationItem(this.selectedCustomizationMigrationItems, customization);
			consoleObservableLogger.debug(`<<< Exiting setCustomizationSelectedForMigration(customization=${customization},selected=${selected})`);
			return;
		}

		const storages = this.selectedCustomizationMigrationItems.get(customization.uri);
		consoleObservableLogger.debug(`setCustomizationSelectedForMigration(customization=${customization},selected=${selected}): storages → ${storages}`);
		storages?.delete(customization.storage);
		if (storages?.size === 0) {
			this.selectedCustomizationMigrationItems.delete(customization.uri);
		}
	}

	private getMigrationCandidates(category: ICustomizationMigrationCategory): readonly IPromptPath[] {
		if (!this.isMigrationCategoryEnabled(category)) {
			consoleObservableLogger.debug(`>>> Entering getMigrationCandidates(category=${category})`);
		consoleObservableLogger.debug(`<<< Exiting getMigrationCandidates(category=${category})`);
			return [];
		}
		return this.customizationsByMigrationCategory.get(category.id) ?? [];
	}

	private getAllMigrationCandidates(): readonly IPromptPath[] {
		consoleObservableLogger.debug('>>> Entering getAllMigrationCandidates()');
		consoleObservableLogger.debug('<<< Exiting getAllMigrationCandidates()');
		return [...this.customizationsByMigrationCategory.values()].flat();
	}

	private getActiveMigrationCategory(): ICustomizationMigrationCategory | undefined {
		consoleObservableLogger.debug('>>> Entering getActiveMigrationCategory()');
		consoleObservableLogger.debug('<<< Exiting getActiveMigrationCategory()');
		return this.activeMigrationCategoryId ? getCustomizationMigrationCategory(this.activeMigrationCategoryId) : undefined;
	}

	private getMigrationCategorySummaries(): readonly ICustomizationMigrationCategorySummary[] {
		const harnessLabel = this.getActiveHarnessLabel();
		consoleObservableLogger.debug(`getMigrationCategorySummaries(): harnessLabel → ${harnessLabel}`);
		const summaries: ICustomizationMigrationCategorySummary[] = [];
		for (const category of CUSTOMIZATION_MIGRATION_CATEGORIES) {
			consoleObservableLogger.debug('>>> Entering getMigrationCategorySummaries()');
			const candidates = this.getMigrationCandidates(category);
			if (candidates.length === 0) {
				continue;
			}
			summaries.push({
				id: category.id,
				label: category.cardLabel,
				description: category.getCardDescription(candidates, harnessLabel),
				actionLabel: category.cardActionLabel,
				actionAriaLabel: category.cardActionAriaLabel,
				count: candidates.length,
			});
		}
		return summaries;
	}

	private refreshCustomizationMigrationUi(): void {
		consoleObservableLogger.debug('>>> Entering refreshCustomizationMigrationUi()');
		this.welcomePage?.setMigrationCategories(this.getMigrationCategorySummaries());
		this.updateSidebarMigrationShortcut();
		this.renderCustomizationMigrationPage();
		consoleObservableLogger.debug('<<< Exiting refreshCustomizationMigrationUi()');
	}

	private updateSidebarMigrationShortcut(): void {
		if (!this.migrationShortcutContainer) {
			consoleObservableLogger.debug('>>> Entering updateSidebarMigrationShortcut()');
			consoleObservableLogger.debug('<<< Exiting updateSidebarMigrationShortcut()');
			return;
		}

		let hasVisibleShortcut = false;
		consoleObservableLogger.debug(`updateSidebarMigrationShortcut(): hasVisibleShortcut → ${hasVisibleShortcut}`);
		for (const category of CUSTOMIZATION_MIGRATION_CATEGORIES) {
			const shortcut = this.migrationShortcuts.get(category.id);
			consoleObservableLogger.debug(`updateSidebarMigrationShortcut(): shortcut → ${shortcut}`);
			if (!shortcut) {
				continue;
			}

			const count = this.getMigrationCandidates(category).length;
			consoleObservableLogger.debug(`updateSidebarMigrationShortcut(): count → ${count}`);
			if (count === 0) {
				shortcut.button.style.display = 'none';
				continue;
			}

			hasVisibleShortcut = true;
			shortcut.button.style.display = '';
			shortcut.count.textContent = String(count);
			shortcut.button.setAttribute('aria-label', category.getShortcutAriaLabel(count));
		}

		this.migrationShortcutContainer.style.display = hasVisibleShortcut ? '' : 'none';
		this.layoutSidebar(this.sidebarWidth, this.sidebarHeight);
	}

	private async migrateSelectedCustomizations(category: ICustomizationMigrationCategory, customizations: readonly IPromptPath[]): Promise<void> {
		if (customizations.length === 0 || !this.isMigrationCategoryEnabled(category)) {
			consoleObservableLogger.debug(`>>> Entering migrateSelectedCustomizations(category=${category},customizations=${customizations})`);
			consoleObservableLogger.debug(`<<< Exiting migrateSelectedCustomizations(category=${category},customizations=${customizations})`);
			return;
		}

		const confirmation = category.getConfirmation(customizations, this.getActiveHarnessLabel());
		const confirmResult = await this.dialogService.confirm({
			type: 'question',
			message: confirmation.message,
			detail: confirmation.detail,
			checkbox: {
				label: confirmation.deleteOriginalsLabel,
				checked: true,
			},
			primaryButton: confirmation.primaryButton,
		});
		if (!confirmResult.confirmed) {
			consoleObservableLogger.debug(`migrateSelectedCustomizations(category=${category},customizations=${customizations}): confirmation → ${confirmation}`);
		consoleObservableLogger.debug(`migrateSelectedCustomizations(category=${category},customizations=${customizations}): confirmResult → ${confirmResult}`);
			return;
		}

		const targetFolders = await this.resolveCustomizationMigrationTargetFolders(customizations);
		consoleObservableLogger.debug(`migrateSelectedCustomizations(category=${category},customizations=${customizations}): targetFolders → ${targetFolders}`);
		if (!targetFolders) {
			return;
		}

		const migrationResult = await migrateCustomizations(
			customizations,
			targetFolders,
			this.fileService,
			onUnexpectedError,
			{ deleteOriginalFiles: confirmResult.checkboxChecked !== false },
		);
		const { migratedCount, failedCustomizationFileNames, unsupportedHeaderKeys, migratedCustomizations } = migrationResult;

		if (failedCustomizationFileNames.length > 0) {
			const displayedFileNames = failedCustomizationFileNames.slice(0, 3);
			consoleObservableLogger.debug(`migrateSelectedCustomizations(category=${category},customizations=${customizations}): displayedFileNames → ${displayedFileNames}`);
			const hiddenFileCount = failedCustomizationFileNames.length - displayedFileNames.length;
			this.notificationService.error(category.getFailedMessage(displayedFileNames, hiddenFileCount));
		}

		if (migratedCount === 0) {
			if (failedCustomizationFileNames.length === 0) {
				this.notificationService.warn(category.noFilesMigratedMessage);
			}
			return;
		}

		await this.refreshCustomizationMigrationInfo();

		const unsupportedKeysLabel = unsupportedHeaderKeys.join(', ');
		consoleObservableLogger.debug(`migrateSelectedCustomizations(category=${category},customizations=${customizations}): unsupportedKeysLabel → ${unsupportedKeysLabel}`);
		this.notificationService.info(unsupportedKeysLabel.length > 0 && category.getMigratedWithReviewMessage
			? category.getMigratedWithReviewMessage(migratedCount, unsupportedKeysLabel)
			: category.getMigratedMessage(migratedCount));

		void this.revealMigratedCustomizations(migratedCustomizations);
	}

	private renderCustomizationMigrationPage(): void {
		if (!this.migrationListContainer || !this.migrationMigrateButton) {
			consoleObservableLogger.debug('>>> Entering renderCustomizationMigrationPage()');
			consoleObservableLogger.debug('<<< Exiting renderCustomizationMigrationPage()');
			return;
		}

		this.migrationPageDisposables.clear();
		DOM.clearNode(this.migrationListContainer);

		const category = this.getActiveMigrationCategory() ?? CUSTOMIZATION_MIGRATION_CATEGORIES[0];
		consoleObservableLogger.debug(`renderCustomizationMigrationPage(): category → ${category}`);
		const candidates = this.getMigrationCandidates(category);
		consoleObservableLogger.debug(`renderCustomizationMigrationPage(): candidates → ${candidates}`);
		this.updateCustomizationMigrationPageHeader(category, candidates);

		if (candidates.length === 0) {
			const emptyMessage = DOM.append(this.migrationListContainer, $('p.prompt-migration-empty'));
			emptyMessage.textContent = category.pageEmptyMessage;
			this.migrationMigrateButton.enabled = false;
			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): emptyMessage.textContent → ${emptyMessage.textContent}`);
			this.migrationListScrollable?.scanDomNode();
			return;
		}

		const query = this.migrationSearchQuery.trim().toLowerCase();
		consoleObservableLogger.debug(`renderCustomizationMigrationPage(): query → ${query}`);
		const filteredCustomizations = candidates.filter(customization => {
			if (!query) {
				return true;
			}
			const displayName = (customization.name ?? basename(customization.uri)).toLowerCase();
			const relativePath = this.labelService.getUriLabel(customization.uri, { relative: true }).toLowerCase();
			return displayName.includes(query) || relativePath.includes(query);
		});
		if (filteredCustomizations.length === 0) {
			const emptyMessage = DOM.append(this.migrationListContainer, $('p.prompt-migration-empty'));
			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): emptyMessage → ${emptyMessage}`);
			emptyMessage.textContent = category.searchEmptyMessage;
			this.updateCustomizationMigrationActionState();
			this.migrationListScrollable?.scanDomNode();
			return;
		}

		const openCustomizationInEmbeddedEditor = (customization: IPromptPath): void => {
			consoleObservableLogger.debug(`>>> Entering openCustomizationInEmbeddedEditor(customization=${customization})`);
			const isWorkspaceFile = customization.storage === PromptsStorage.local;
			void this.showEmbeddedEditor(
				customization.uri,
				customization.name ?? basename(customization.uri),
				customization.type,
				customization.storage,
				isWorkspaceFile,
			);
			consoleObservableLogger.debug(`<<< Exiting openCustomizationInEmbeddedEditor(customization=${customization})`);
		};
		const renderSelectionCheckbox = (row: HTMLElement, customization: IPromptPath, onSelectionChange?: () => void): void => {
			consoleObservableLogger.debug(`>>> Entering renderSelectionCheckbox(row=${row},customization=${customization},onSelectionChange=${onSelectionChange})`);
			const checkboxContainer = DOM.append(row, $('.item-sync-checkbox.prompt-migration-checkbox'));
			const checkboxTitle = localize('customizationMigrationSelectAriaLabel', "Select {0}", customization.name ?? basename(customization.uri));
			consoleObservableLogger.debug(`renderSelectionCheckbox(row=${row},customization=${customization},onSelectionChange=${onSelectionChange}): checkboxContainer → ${checkboxContainer}`);
			consoleObservableLogger.debug(`renderSelectionCheckbox(row=${row},customization=${customization},onSelectionChange=${onSelectionChange}): checkboxTitle → ${checkboxTitle}`);
			const checkbox = this.migrationPageDisposables.add(new Checkbox(checkboxTitle, this.isCustomizationSelectedForMigration(customization), defaultCheckboxStyles));
			checkboxContainer.replaceChildren(checkbox.domNode);
			consoleObservableLogger.debug(`renderSelectionCheckbox(row=${row},customization=${customization},onSelectionChange=${onSelectionChange}): checkbox → ${checkbox}`);
			this.migrationPageDisposables.add(checkbox.onChange(() => {
				this.setCustomizationSelectedForMigration(customization, checkbox.checked);
				this.updateCustomizationMigrationActionState();
				onSelectionChange?.();
				consoleObservableLogger.debug(`<<< Exiting renderSelectionCheckbox(row=${row},customization=${customization},onSelectionChange=${onSelectionChange})`);
			}));
		};

		const renderItem = (container: HTMLElement, customization: IPromptPath, onSelectionChange?: () => void): void => {
			const row = DOM.append(container, $('div.ai-customization-list-item.prompt-migration-item'));
			renderSelectionCheckbox(row, customization, onSelectionChange);

			const itemLeft = DOM.append(row, $('span.item-left'));
			const displayName = customization.name ?? basename(customization.uri);
			const relativePath = this.labelService.getUriLabel(customization.uri, { relative: true });
			const openButton = this.migrationPageDisposables.add(new Button(itemLeft, {
				ariaLabel: localize('openCustomizationFile', "Open {0}, {1}", displayName, relativePath),
			}));
			openButton.label = displayName;
			DOM.clearNode(openButton.element);
			openButton.element.classList.add('item-text', 'prompt-migration-open-button');
			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): openButton.label → ${openButton.label}`);
			this.migrationPageDisposables.add(openButton.onDidClick(() => openCustomizationInEmbeddedEditor(customization)));
			const itemText = openButton.element;
			const nameRow = DOM.append(itemText, $('span.item-name-row'));
			const nameLabel = DOM.append(nameRow, $('span.item-name.prompt-migration-item-name'));
			nameLabel.textContent = displayName;

			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): nameLabel.textContent → ${nameLabel.textContent}`);
			const pathLabel = DOM.append(itemText, $('span.item-description.is-filename.prompt-migration-item-path'));
			pathLabel.textContent = relativePath;

			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): pathLabel.textContent → ${pathLabel.textContent}`);
			const itemRight = DOM.append(row, $('span.item-right'));
			const deleteButton = DOM.append(itemRight, $('button.icon-button', {
				type: 'button',
				'aria-label': localize('deleteCustomizationFile', "Delete {0}", customization.name ?? basename(customization.uri)),
			})) as HTMLButtonElement;
			deleteButton.classList.add(...ThemeIcon.asClassNameArray(Codicon.trash));
			this.migrationPageDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), deleteButton, localize('deleteCustomizationFileTooltip', "Delete")));
			this.migrationPageDisposables.add(DOM.addDisposableListener(deleteButton, 'click', event => {
				event.stopPropagation();
				void this.deleteCustomizationFile(customization);
			}));
			consoleObservableLogger.debug(`<<< Exiting renderItem(container=${container},customization=${customization},onSelectionChange=${onSelectionChange})`);
		};

		const renderGroup = (groupKey: string, groupLabel: string, customizations: readonly IPromptPath[]): void => {
			consoleObservableLogger.debug(`>>> Entering renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations})`);
			if (customizations.length === 0) {
				return;
			}

			const group = DOM.append(this.migrationListContainer!, $('.prompt-migration-group'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): group → ${group}`);
			const groupHeader = DOM.append(group, $('.ai-customization-group-header.prompt-migration-group-header'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupHeader → ${groupHeader}`);
			const groupCheckboxContainer = DOM.append(groupHeader, $('.item-sync-checkbox.prompt-migration-group-checkbox'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupCheckboxContainer → ${groupCheckboxContainer}`);
			const allInGroupSelected = customizations.every(customization => this.isCustomizationSelectedForMigration(customization));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): allInGroupSelected → ${allInGroupSelected}`);
			const groupCheckboxAriaLabel = localize('customizationMigrationSelectGroupAriaLabel', "Select all customizations in {0}", groupLabel);
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupCheckboxAriaLabel → ${groupCheckboxAriaLabel}`);
			const groupCheckbox = this.migrationPageDisposables.add(new Checkbox(groupCheckboxAriaLabel, allInGroupSelected, defaultCheckboxStyles));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupCheckbox → ${groupCheckbox}`);
			groupCheckboxContainer.replaceChildren(groupCheckbox.domNode);
			this.migrationPageDisposables.add(groupCheckbox.onChange(() => {
				for (const customization of customizations) {
					this.setCustomizationSelectedForMigration(customization, groupCheckbox.checked);
				}
				this.renderCustomizationMigrationPage();
			}));
			const updateGroupCheckboxState = (): void => {
				consoleObservableLogger.debug('>>> Entering updateGroupCheckboxState()');
				groupCheckbox.checked = customizations.every(customization => this.isCustomizationSelectedForMigration(customization));
				consoleObservableLogger.debug('<<< Exiting updateGroupCheckboxState()');
			};
			const groupToggle = DOM.append(groupHeader, $('button.prompt-migration-group-toggle')) as HTMLButtonElement;
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupToggle → ${groupToggle}`);
			groupToggle.type = 'button';
			const groupId = `prompt-migration-group-${category.id}-${groupKey}`;
			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): groupToggle.type → ${groupToggle.type}`);
			const collapsed = this.collapsedCustomizationMigrationGroups.has(groupId);
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): collapsed → ${collapsed}`);
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupToggle.type → ${groupToggle.type}`);
			groupToggle.setAttribute('aria-controls', `${groupId}-items`);
			groupToggle.setAttribute('aria-expanded', String(!collapsed));
			const chevron = DOM.append(groupToggle, $('span.group-chevron'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): chevron → ${chevron}`);
			chevron.setAttribute('aria-hidden', 'true');
			const groupLabelGroup = DOM.append(groupToggle, $('.group-label-group'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupLabelGroup → ${groupLabelGroup}`);
			const label = DOM.append(groupLabelGroup, $('span.group-label'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): label → ${label}`);
			label.textContent = groupLabel;
			const count = DOM.append(groupToggle, $('span.group-count'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): count → ${count}`);
			count.textContent = String(customizations.length);
			consoleObservableLogger.debug(`renderCustomizationMigrationPage(): label.textContent → ${label.textContent}`);
			const groupItems = DOM.append(group, $('.prompt-migration-group-items'));
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupItems → ${groupItems}`);
			consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): label.textContent → ${label.textContent}`);
			groupItems.id = `${groupId}-items`;
			const setGroupCollapsed = (collapsed: boolean): void => {
				consoleObservableLogger.debug(`>>> Entering setGroupCollapsed(collapsed=${collapsed})`);
				groupItems.style.display = collapsed ? 'none' : '';
				consoleObservableLogger.debug(`renderCustomizationMigrationPage(): groupItems.id → ${groupItems.id}`);
				consoleObservableLogger.debug(`renderCustomizationMigrationPage(): chevron.className → ${chevron.className}`);
				chevron.className = 'group-chevron';
				chevron.classList.add(...ThemeIcon.asClassNameArray(collapsed ? Codicon.chevronRight : Codicon.chevronDown));
				consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): groupItems.id → ${groupItems.id}`);
				consoleObservableLogger.debug(`renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations}): chevron.className → ${chevron.className}`);
				groupToggle.setAttribute('aria-expanded', String(!collapsed));
				this.migrationListScrollable?.scanDomNode();
			};
			setGroupCollapsed(collapsed);
			this.migrationPageDisposables.add(DOM.addDisposableListener(groupToggle, 'click', () => {
				if (this.collapsedCustomizationMigrationGroups.has(groupId)) {
					this.collapsedCustomizationMigrationGroups.delete(groupId);
					setGroupCollapsed(false);
				} else {
					this.collapsedCustomizationMigrationGroups.add(groupId);
					setGroupCollapsed(true);
				}
			}));

			for (const customization of customizations) {
				renderItem(groupItems, customization, updateGroupCheckboxState);
			}
			consoleObservableLogger.debug(`<<< Exiting renderGroup(groupKey=${groupKey},groupLabel=${groupLabel},customizations=${customizations})`);
		};

		const groups = category.group(filteredCustomizations);
		consoleObservableLogger.debug(`renderCustomizationMigrationPage(): groups → ${groups}`);
		const groupedUris = new ResourceSet();
		consoleObservableLogger.debug(`renderCustomizationMigrationPage(): groupedUris → ${groupedUris}`);
		for (const group of groups) {
			for (const customization of group.customizations) {
				groupedUris.add(customization.uri);
			}
			renderGroup(group.key, group.label, group.customizations);
		}

		for (const customization of filteredCustomizations.filter(item => !groupedUris.has(item.uri))) {
			renderItem(this.migrationListContainer, customization);
		}

		this.updateCustomizationMigrationActionState();
		this.migrationListScrollable?.scanDomNode();
	}

	private updateCustomizationMigrationPageHeader(category: ICustomizationMigrationCategory, candidates: readonly IPromptPath[]): void {
		if (this.migrationTitleElement) {
			consoleObservableLogger.debug(`>>> Entering updateCustomizationMigrationPageHeader(category=${category},candidates=${candidates})`);
			consoleObservableLogger.debug(`<<< Exiting updateCustomizationMigrationPageHeader(category=${category},candidates=${candidates})`);
			this.migrationTitleElement.textContent = category.pageTitle;
		}

		// The banner carries the full explanation, so the description would only repeat it.
		const banner = candidates.length > 0 ? category.getBanner?.(candidates, this.getActiveHarnessLabel()) : undefined;
		consoleObservableLogger.debug(`updateCustomizationMigrationPageHeader(category=${category},candidates=${candidates}): banner → ${banner}`);
		this.renderCustomizationMigrationBanner(banner);
		if (this.migrationDescriptionElement) {
			this.migrationDescriptionElement.textContent = banner ? '' : category.getPageDescription(candidates, this.getActiveHarnessLabel());
			this.migrationDescriptionElement.style.display = banner ? 'none' : '';
		}

		if (this.migrationLinkElement) {
			this.migrationLinkElement.textContent = category.pageLinkLabel;
			this.migrationLinkElement.href = category.pageLinkUrl;
		}
	}

	private renderCustomizationMigrationBanner(banner: ICustomizationMigrationBanner | undefined): void {
		const container = this.migrationBannerContainer;
		if (!container) {
			consoleObservableLogger.debug(`>>> Entering renderCustomizationMigrationBanner(banner=${banner})`);
			consoleObservableLogger.debug(`<<< Exiting renderCustomizationMigrationBanner(banner=${banner})`);
			return;
		}

		DOM.clearNode(container);
		if (!banner) {
			container.style.display = 'none';
			return;
		}

		container.style.display = '';
		const icon = DOM.append(container, $('span.customization-migration-banner-icon'));
		consoleObservableLogger.debug(`renderCustomizationMigrationBanner(banner=${banner}): icon → ${icon}`);
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.warning));
		icon.setAttribute('aria-hidden', 'true');

		const content = DOM.append(container, $('.customization-migration-banner-content'));
		consoleObservableLogger.debug(`renderCustomizationMigrationBanner(banner=${banner}): content → ${content}`);
		DOM.append(content, $('h3.customization-migration-banner-title')).textContent = banner.title;
		DOM.append(content, $('p.customization-migration-banner-message')).textContent = banner.message;

		const consequence = DOM.append(content, $('p.customization-migration-banner-consequence'));
		consoleObservableLogger.debug(`renderCustomizationMigrationBanner(banner=${banner}): consequence → ${consequence}`);
		const consequenceIcon = DOM.append(consequence, $('span.customization-migration-banner-consequence-icon'));
		consoleObservableLogger.debug(`renderCustomizationMigrationBanner(banner=${banner}): consequenceIcon → ${consequenceIcon}`);
		consequenceIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.sync));
		consequenceIcon.setAttribute('aria-hidden', 'true');
		DOM.append(consequence, $('span')).textContent = banner.consequence;
	}

	private updateCustomizationMigrationActionState(): void {
		if (!this.migrationMigrateButton) {
			consoleObservableLogger.debug('>>> Entering updateCustomizationMigrationActionState()');
			consoleObservableLogger.debug('<<< Exiting updateCustomizationMigrationActionState()');
			return;
		}
		const category = this.getActiveMigrationCategory() ?? CUSTOMIZATION_MIGRATION_CATEGORIES[0];
		consoleObservableLogger.debug(`updateCustomizationMigrationActionState(): category → ${category}`);
		const selectedCount = this.getMigrationCandidates(category).filter(customization => this.isCustomizationSelectedForMigration(customization)).length;
		this.migrationMigrateButton.enabled = selectedCount > 0;
		consoleObservableLogger.debug(`updateCustomizationMigrationActionState(): selectedCount → ${selectedCount}`);
		this.migrationMigrateButton.label = selectedCount > 0
			? localize('customizationMigrationPageButtonWithCount', "Migrate ({0})", selectedCount)
			: localize('customizationMigrationPageButton', "Migrate");
	}

	private async deleteCustomizationFile(customization: IPromptPath): Promise<void> {
		const fileName = customization.name ?? basename(customization.uri);
		const confirmation = await this.dialogService.confirm({
			message: localize('confirmDeleteCustomizationFile', "Are you sure you want to delete '{0}'?", fileName),
			detail: localize('confirmDeleteDetail', "This action cannot be undone."),
			primaryButton: localize('delete', "Delete"),
			type: 'warning',
		});

		consoleObservableLogger.debug(`deleteCustomizationFile(customization=${customization}): fileName → ${fileName}`);
		consoleObservableLogger.debug(`deleteCustomizationFile(customization=${customization}): confirmation → ${confirmation}`);
		if (!confirmation.confirmed) {
			consoleObservableLogger.debug(`>>> Entering deleteCustomizationFile(customization=${customization})`);
			return;
		}

		const useTrash = this.fileService.hasCapability(customization.uri, FileSystemProviderCapabilities.Trash);
		consoleObservableLogger.debug(`deleteCustomizationFile(customization=${customization}): useTrash → ${useTrash}`);
		await this.fileService.del(customization.uri, { useTrash });
		if (customization.storage === PromptsStorage.local) {
			const projectRoot = this.workspaceService.getActiveProjectRoot();
			consoleObservableLogger.debug(`deleteCustomizationFile(customization=${customization}): projectRoot → ${projectRoot}`);
			if (projectRoot) {
				await this.workspaceService.deleteFiles(projectRoot, [customization.uri]);
			}
		}

		const updatedCandidates = new Map<CustomizationMigrationCategoryId, readonly IPromptPath[]>();
		for (const [categoryId, candidates] of this.customizationsByMigrationCategory) {
			updatedCandidates.set(categoryId, candidates.filter(item => !isEqual(item.uri, customization.uri)));
		}
		this.setCustomizationsToMigrate(updatedCandidates);
		consoleObservableLogger.debug(`deleteCustomizationFile(customization=${customization}): updatedCandidates → ${updatedCandidates}`);
	}

	private isMigrationCategoryEnabled(category: ICustomizationMigrationCategory): boolean {
		consoleObservableLogger.debug(`>>> Entering isMigrationCategoryEnabled(category=${category})`);
		consoleObservableLogger.debug(`<<< Exiting isMigrationCategoryEnabled(category=${category})`);
		return this.configurationService.getValue<boolean>(category.enablementSetting) === true;
	}

	private getEnabledMigrationCategories(): readonly ICustomizationMigrationCategory[] {
		consoleObservableLogger.debug('>>> Entering getEnabledMigrationCategories()');
		consoleObservableLogger.debug('<<< Exiting getEnabledMigrationCategories()');
		return CUSTOMIZATION_MIGRATION_CATEGORIES.filter(category => this.isMigrationCategoryEnabled(category));
	}

	private async resolveCustomizationMigrationTargetFolders(customizations: readonly IPromptPath[]): Promise<CustomizationMigrationTargetFolders | undefined> {
		const requiredStorageByTargetType = new Map<PromptsType, Set<PromptsStorage>>();
		consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): requiredStorageByTargetType → ${requiredStorageByTargetType}`);
		for (const customization of customizations) {
			consoleObservableLogger.debug(`>>> Entering resolveCustomizationMigrationTargetFolders(customizations=${customizations})`);
			const targetType = getCustomizationMigrationTargetType(customization);
			const storages = requiredStorageByTargetType.get(targetType) ?? new Set<PromptsStorage>();
			consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): targetType → ${targetType}`);
			consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): storages → ${storages}`);
			storages.add(customization.storage);
			requiredStorageByTargetType.set(targetType, storages);
		}

		const targetFolders = new Map<PromptsType, ReadonlyMap<PromptsStorage, ICustomizationSourceFolder>>();
		for (const [targetType, requiredStorages] of requiredStorageByTargetType) {
			const availableFolders = await this.itemsModel.getActiveItemSource().fetchSourceFolders(targetType);
			consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): availableFolders → ${availableFolders}`);
			const foldersByStorage = new Map<PromptsStorage, ICustomizationSourceFolder>();
			consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): foldersByStorage → ${foldersByStorage}`);
			for (const storage of requiredStorages) {
				const matchingFolders = availableFolders.filter(folder => folder.source === storage);
				consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): matchingFolders → ${matchingFolders}`);
				if (matchingFolders.length === 0) {
					this.notificationService.error(this.getMissingMigrationTargetFolderMessage(targetType, storage));
					return undefined;
				}

				const targetFolder = matchingFolders.length === 1
					? matchingFolders[0]
					: await this.pickCustomizationMigrationTargetFolder(matchingFolders, targetType);
				if (!targetFolder) {
					return undefined;
				}
				foldersByStorage.set(storage, targetFolder);
			}
			targetFolders.set(targetType, foldersByStorage);
		}
		consoleObservableLogger.debug(`resolveCustomizationMigrationTargetFolders(customizations=${customizations}): targetFolders → ${targetFolders}`);
		return targetFolders;
	}

	private getMissingMigrationTargetFolderMessage(targetType: PromptsType, storage: PromptsStorage): string {
		if (storage === PromptsStorage.local) {
			consoleObservableLogger.debug(`>>> Entering getMissingMigrationTargetFolderMessage(targetType=${targetType},storage=${storage})`);
			switch (targetType) {
				case PromptsType.skill:
					return localize('migrationNoWorkspaceSkillFolder', "No workspace skills folder is configured for the active harness.");
				case PromptsType.agent:
					return localize('migrationNoWorkspaceAgentFolder', "No workspace agents folder is configured for the active harness.");
				default:
					return localize('migrationNoWorkspaceInstructionsFolder', "No workspace instructions folder is configured for the active harness.");
			consoleObservableLogger.debug(`<<< Exiting getMissingMigrationTargetFolderMessage(targetType=${targetType},storage=${storage})`);
			}
		}
		switch (targetType) {
			case PromptsType.skill:
				return localize('migrationNoGlobalSkillFolder', "No global skills folder is configured for the active harness.");
			case PromptsType.agent:
				return localize('migrationNoGlobalAgentFolder', "No global agents folder is configured for the active harness.");
			default:
				return localize('migrationNoGlobalInstructionsFolder', "No global instructions folder is configured for the active harness.");
		}
	}

	private async pickCustomizationMigrationTargetFolder(sourceFolders: readonly ICustomizationSourceFolder[], targetType: PromptsType): Promise<ICustomizationSourceFolder | undefined> {
		consoleObservableLogger.debug(`>>> Entering pickCustomizationMigrationTargetFolder(sourceFolders=${sourceFolders},targetType=${targetType})`);
		const picks: IMigrationTargetQuickPickItem[] = sourceFolders.map(folder => ({
			label: folder.label,
			description: this.labelService.getUriLabel(folder.uri, { relative: true }),
			folder,
		}));

		const selected = await this.quickInputService.pick(picks, {
			canPickMany: false,
			placeHolder: this.getMigrationTargetFolderPlaceholder(targetType),
			matchOnDescription: true,
		});
		consoleObservableLogger.debug(`pickCustomizationMigrationTargetFolder(sourceFolders=${sourceFolders},targetType=${targetType}): selected → ${selected}`);
		return selected?.folder;
	}

	private getMigrationTargetFolderPlaceholder(targetType: PromptsType): string {
		switch (targetType) {
			case PromptsType.skill:
				return localize('migrationPickSkillFolder', "Select a destination folder for migrated skills");
			case PromptsType.agent:
				return localize('migrationPickAgentFolder', "Select a destination folder for migrated agents");
			default:
				consoleObservableLogger.debug(`<<< Exiting getMigrationTargetFolderPlaceholder(targetType=${targetType})`);
				return localize('migrationPickInstructionsFolder', "Select a destination folder for migrated instructions");
		}
	}

	private async revealMigratedCustomizations(migratedCustomizations: readonly { uri: URI; type: PromptsType }[]): Promise<void> {
		const targetTypes = new Set(migratedCustomizations.map(customization => customization.type));
		consoleObservableLogger.debug(`revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations}): targetTypes → ${targetTypes}`);
		if (targetTypes.size !== 1) {
			consoleObservableLogger.debug(`>>> Entering revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations})`);
			this.showWelcomePage();
			consoleObservableLogger.debug(`<<< Exiting revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations})`);
			return;
		}

		const targetType = targetTypes.values().next().value;
		consoleObservableLogger.debug(`revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations}): targetType → ${targetType}`);
		if (!targetType) {
			return;
		}
		const section = this.getCustomizationSection(targetType);
		consoleObservableLogger.debug(`revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations}): section → ${section}`);
		const migratedUris = migratedCustomizations.map(customization => customization.uri);
		consoleObservableLogger.debug(`revealMigratedCustomizations(migratedCustomizations=${migratedCustomizations}): migratedUris → ${migratedUris}`);

		this.selectSection(section);
		await this.listWidget.setSection(section);
		if (this.listWidget.revealAndSelectFirstItemByUri(migratedUris)) {
			return;
		}

		this.listWidget.clearSearch();
		if (this.listWidget.revealAndSelectFirstItemByUri(migratedUris)) {
			return;
		}

		for (let attempt = 0; attempt < 10; attempt++) {
			await timeout(100);
			if (this.listWidget.revealAndSelectFirstItemByUri(migratedUris)) {
				return;
			}
		}
	}

	private getCustomizationSection(type: PromptsType): AICustomizationManagementSection {
		switch (type) {
			case PromptsType.agent:
				return AICustomizationManagementSection.Agents;
			case PromptsType.instructions:
				return AICustomizationManagementSection.Instructions;
			case PromptsType.skill:
				return AICustomizationManagementSection.Skills;
			case PromptsType.prompt:
				return AICustomizationManagementSection.Prompts;
			case PromptsType.hook:
				consoleObservableLogger.debug(`<<< Exiting getCustomizationSection(type=${type})`);
				return AICustomizationManagementSection.Hooks;
		}
	}

	private isPromptsSection(section: AICustomizationManagementSection | undefined): section is AICustomizationManagementSection {
		consoleObservableLogger.debug(`>>> Entering isPromptsSection(section=${section})`);
		consoleObservableLogger.debug(`<<< Exiting isPromptsSection(section=${section})`);
		return section === AICustomizationManagementSection.Agents ||
			section === AICustomizationManagementSection.Skills ||
			section === AICustomizationManagementSection.Instructions ||
			section === AICustomizationManagementSection.Prompts ||
			section === AICustomizationManagementSection.Hooks;
	}

	//#region Section Counts

	/**
	 * Updates the count for a specific section and re-renders the sidebar.
	 */
	private updateSectionCount(sectionId: AICustomizationManagementSection, count: number): void {
		const section = this.sections.find(s => s.id === sectionId);
		consoleObservableLogger.debug(`updateSectionCount(sectionId=${sectionId},count=${count}): section → ${section}`);
		if (!section || section.count === count) {
			consoleObservableLogger.debug(`>>> Entering updateSectionCount(sectionId=${sectionId},count=${count})`);
			consoleObservableLogger.debug(`<<< Exiting updateSectionCount(sectionId=${sectionId},count=${count})`);
			return;
		}
		section.count = count;
		consoleObservableLogger.debug(`updateSectionCount(sectionId=${sectionId},count=${count}): section.count → ${section.count}`);
		// Re-splice the sections list to trigger re-render
		this.sectionsList.splice(0, this.sectionsList.length, this.sections);
		this.ensureSectionsListReflectsActiveSection();
	}

	//#endregion

	/**
	 * Navigates to the welcome page (no section selected).
	 */
	public showWelcomePage(): void {
		if (this.viewMode === 'editor') {
			consoleObservableLogger.debug('>>> Entering showWelcomePage()');
			consoleObservableLogger.debug('<<< Exiting showWelcomePage()');
			this.goBackToList();
		}
		if (this.viewMode === 'migration') {
			this.viewMode = 'list';
		}
		if (this.viewMode === 'mcpDetail') {
			consoleObservableLogger.debug(`showWelcomePage(): this.viewMode → ${this.viewMode}`);
			this.goBackFromMcpDetail();
		}
		if (this.viewMode === 'pluginDetail') {
			this.goBackFromPluginDetail();
		}
		if (this.viewMode === 'toolsDetail') {
			this.goBackFromToolDetail();
		}

		this.selectedSection = undefined;
		this.sectionContextKey.set('');
		consoleObservableLogger.debug(`showWelcomePage(): this.selectedSection → ${this.selectedSection}`);

		// Clear persisted section so welcome shows next time
		this.storageService.remove(AI_CUSTOMIZATION_MANAGEMENT_SELECTED_SECTION_KEY, StorageScope.PROFILE);

		this.welcomePage?.reset();
		this.updateContentVisibility();
		this.ensureSectionsListReflectsActiveSection(undefined);
		this.welcomePage?.focus();
	}

	private selectSection(section: AICustomizationManagementSection, options?: { showMarketplace?: boolean }): void {
		if (this.selectedSection === section && !options?.showMarketplace) {
			consoleObservableLogger.debug(`>>> Entering selectSection(section=${section},options=${options})`);
			this.ensureSectionsListReflectsActiveSection(section);
			return;
		}

		this.telemetryService.publicLog2<CustomizationEditorSectionChangedEvent, CustomizationEditorSectionChangedClassification>('chatCustomizationEditor.sectionChanged', {
			section,
		});

		if (this.viewMode === 'editor') {
			this.goBackToList();
		}
		if (this.viewMode === 'migration') {
			this.viewMode = 'list';
		}
		if (this.viewMode === 'mcpDetail') {
			this.goBackFromMcpDetail();
		}
		if (this.viewMode === 'pluginDetail') {
			this.goBackFromPluginDetail();
		}
		if (this.viewMode === 'toolsDetail') {
			this.goBackFromToolDetail();
		}

		this.selectedSection = section;
		this.sectionContextKey.set(section);

		// Persist selection
		this.storageService.store(AI_CUSTOMIZATION_MANAGEMENT_SELECTED_SECTION_KEY, section, StorageScope.PROFILE, StorageTarget.USER);

		// Update content visibility
		this.updateContentVisibility();

		// Load items for the new section (only for prompts-based sections)
		if (this.isPromptsSection(section)) {
			void this.listWidget.setSection(section);
		}

		// Re-layout after visibility change so the newly-visible widget can
		// measure its flex-computed container height correctly. Without this,
		// a widget that was previously hidden (offsetHeight === 0) keeps its
		// stale listContainer height and clips items at the bottom.
		if (this.dimension) {
			this.layout(this.dimension);
		}

		this.ensureSectionsListReflectsActiveSection(section);

		// Activate marketplace browse mode if requested
		if (options?.showMarketplace) {
			if (section === AICustomizationManagementSection.McpServers) {
				this.mcpListWidget?.showBrowseMarketplace();
			} else if (section === AICustomizationManagementSection.Plugins) {
				this.pluginListWidget?.showBrowseMarketplace();
			}
		}

		// Move focus to the search input so keyboard users can immediately
		// filter without extra Tab traversal (parity with mouse-click flow).
		if (section === AICustomizationManagementSection.McpServers) {
			this.mcpListWidget?.focusSearch();
		} else if (section === AICustomizationManagementSection.Plugins) {
			this.pluginListWidget?.focusSearch();
		} else if (section === AICustomizationManagementSection.Models) {
			this.modelsWidget?.focusSearch();
		} else if (section === AICustomizationManagementSection.Tools) {
			this.toolsListWidget?.focusSearch();
		} else {
			this.listWidget?.focusSearch();
			consoleObservableLogger.debug(`<<< Exiting selectSection(section=${section},options=${options})`);
		}
	}

	private ensureSectionsListReflectsActiveSection(section: AICustomizationManagementSection | undefined = this.selectedSection): void {
		if (!this.sectionsList) {
			consoleObservableLogger.debug(`>>> Entering ensureSectionsListReflectsActiveSection(section=${section})`);
			consoleObservableLogger.debug(`<<< Exiting ensureSectionsListReflectsActiveSection(section=${section})`);
			return;
		}

		if (section === undefined) {
			// Welcome page — deselect all
			this.sectionsList.setSelection([]);
			this.sectionsList.setFocus([]);
			return;
		}

		const index = this.sections.findIndex(s => s.id === section);
		if (index < 0) {
			return;
		}

		const selection = this.sectionsList.getSelection();
		consoleObservableLogger.debug(`ensureSectionsListReflectsActiveSection(section=${section}): selection → ${selection}`);
		if (selection.length !== 1 || selection[0] !== index) {
			this.sectionsList.setSelection([index]);
		}

		const focus = this.sectionsList.getFocus();
		if (focus.length !== 1 || focus[0] !== index) {
			this.sectionsList.setFocus([index]);
			consoleObservableLogger.debug('>>> Entering focus()');
			consoleObservableLogger.debug('<<< Exiting focus()');
		}
	}

	private updateContentVisibility(): void {
		const isEditorMode = this.viewMode === 'editor';
		consoleObservableLogger.debug(`updateContentVisibility(): isEditorMode → ${isEditorMode}`);
		const isMigrationMode = this.viewMode === 'migration';
		consoleObservableLogger.debug(`updateContentVisibility(): isMigrationMode → ${isMigrationMode}`);
		const isMcpDetailMode = this.viewMode === 'mcpDetail';
		consoleObservableLogger.debug(`updateContentVisibility(): isMcpDetailMode → ${isMcpDetailMode}`);
		const isPluginDetailMode = this.viewMode === 'pluginDetail';
		consoleObservableLogger.debug(`updateContentVisibility(): isPluginDetailMode → ${isPluginDetailMode}`);
		const isToolsDetailMode = this.viewMode === 'toolsDetail';
		consoleObservableLogger.debug(`updateContentVisibility(): isToolsDetailMode → ${isToolsDetailMode}`);
		const isDetailMode = isMcpDetailMode || isPluginDetailMode || isToolsDetailMode;
		const isWelcome = this.selectedSection === undefined;
		const isPromptsSection = this.selectedSection !== undefined && this.isPromptsSection(this.selectedSection);
		const isModelsSection = this.selectedSection === AICustomizationManagementSection.Models;
		const isMcpSection = this.selectedSection === AICustomizationManagementSection.McpServers;
		const isPluginsSection = this.selectedSection === AICustomizationManagementSection.Plugins;
		const isToolsSection = this.selectedSection === AICustomizationManagementSection.Tools;

		if (this.welcomePage) {
			consoleObservableLogger.debug('>>> Entering updateContentVisibility()');
			consoleObservableLogger.debug('<<< Exiting updateContentVisibility()');
			this.welcomePage.container.style.display = isWelcome && !isEditorMode && !isMigrationMode && !isDetailMode ? '' : 'none';
		}
		if (this.promptsContentContainer) {
			this.promptsContentContainer.style.display = !isEditorMode && !isMigrationMode && !isDetailMode && isPromptsSection ? '' : 'none';
		}
		if (this.migrationContentContainer) {
			this.migrationContentContainer.style.display = isMigrationMode ? '' : 'none';
		}
		if (this.modelsContentContainer) {
			this.modelsContentContainer.style.display = !isEditorMode && !isMigrationMode && !isDetailMode && isModelsSection ? '' : 'none';
		}
		if (this.mcpContentContainer) {
			this.mcpContentContainer.style.display = !isEditorMode && !isMigrationMode && !isDetailMode && isMcpSection ? '' : 'none';
		}
		if (this.mcpDetailContainer) {
			this.mcpDetailContainer.style.display = isMcpDetailMode ? '' : 'none';
		}
		if (this.pluginContentContainer) {
			this.pluginContentContainer.style.display = !isEditorMode && !isMigrationMode && !isDetailMode && isPluginsSection ? '' : 'none';
		}
		if (this.pluginDetailContainer) {
			this.pluginDetailContainer.style.display = isPluginDetailMode ? '' : 'none';
		}
		if (this.toolsContentContainer) {
			this.toolsContentContainer.style.display = !isEditorMode && !isMigrationMode && !isDetailMode && isToolsSection ? '' : 'none';
		}
		if (this.toolsDetailContainer) {
			this.toolsDetailContainer.style.display = isToolsDetailMode ? '' : 'none';
		}
		for (const [section, container] of this.contributedSectionContainers) {
			const visible = !isEditorMode && !isMigrationMode && !isDetailMode && this.selectedSection === section;
			container.style.display = visible ? '' : 'none';
			if (visible) {
				this.ensureContributedSectionWidget(section);
			}
		}
		if (this.editorContentContainer) {
			this.editorContentContainer.style.display = isEditorMode ? '' : 'none';
		}

		// Render and layout models widget when switching to it
		if (isModelsSection && this.modelsWidget) {
			this.modelsWidget.render();
			if (this.dimension) {
				this.layout(this.dimension);
			}
		}
	}

	private ensureContributedSectionWidget(section: AICustomizationManagementSection): IAICustomizationManagementSectionWidget | undefined {
		const existing = this.contributedSectionWidgets.get(section);
		consoleObservableLogger.debug(`ensureContributedSectionWidget(section=${section}): existing → ${existing}`);
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering ensureContributedSectionWidget(section=${section})`);
			consoleObservableLogger.debug(`<<< Exiting ensureContributedSectionWidget(section=${section})`);
			return existing;
		}
		const contribution = aiCustomizationManagementSectionRegistry.get(section, this.harnessService.activeHarness.get());
		consoleObservableLogger.debug(`ensureContributedSectionWidget(section=${section}): contribution → ${contribution}`);
		const container = this.contributedSectionContainers.get(section);
		consoleObservableLogger.debug(`ensureContributedSectionWidget(section=${section}): container → ${container}`);
		if (!contribution || !container) {
			return undefined;
		}
		const widget = contribution.create(this.instantiationService, container);
		consoleObservableLogger.debug(`ensureContributedSectionWidget(section=${section}): widget → ${widget}`);
		this.contributedSectionWidgets.set(section, widget);
		this.editorDisposables.add(widget);
		if (this.dimension) {
			widget.layout?.(this.dimension);
		}
		return widget;
	}

	/**
	 * Creates a new customization using the AI-guided flow.
	 */
	private async createNewItemWithAI(type: PromptsType): Promise<void> {
		this.telemetryService.publicLog2<CustomizationEditorCreateItemEvent, CustomizationEditorCreateItemClassification>('chatCustomizationEditor.createItem', {
			section: this.selectedSection ?? 'welcome',
			promptType: type,
			creationMode: 'ai',
			target: 'workspace',
		});
		if (this.input) {
			consoleObservableLogger.debug(`>>> Entering createNewItemWithAI(type=${type})`);
			consoleObservableLogger.debug(`<<< Exiting createNewItemWithAI(type=${type})`);
			this.group.closeEditor(this.input);
		}
		await this.workspaceService.generateCustomization(type);
	}

	/**
	 * Creates a new prompt file and opens it in the embedded editor.
	 */
	private async createNewItemManual(type: PromptsType, target: 'local' | 'user' | 'workspace-root', rootFileName?: string): Promise<void> {
		this.telemetryService.publicLog2<CustomizationEditorCreateItemEvent, CustomizationEditorCreateItemClassification>('chatCustomizationEditor.createItem', {
			section: this.selectedSection ?? 'welcome',
			promptType: type,
			creationMode: 'manual',
			target: target === 'workspace-root' ? 'workspace' : target,
		});

		// Handle workspace-root files (e.g. AGENTS.md or CLAUDE.md at project root).
		// rootFileName is passed from rootFileShortcuts; falls back to
		// the section override's rootFile, then AGENTS.md as the default.
		if (target === 'workspace-root') {
			consoleObservableLogger.debug(`>>> Entering createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName})`);
			const projectRoot = this.workspaceService.getActiveProjectRoot();
			if (!projectRoot) {
				consoleObservableLogger.debug(`createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName}): projectRoot → ${projectRoot}`);
				return;
			}
			const override = this.selectedSection ? this.harnessService.getActiveDescriptor().sectionOverrides?.get(this.selectedSection) : undefined;
			const fileName = rootFileName ?? override?.rootFile ?? AGENT_MD_FILENAME;
			const fileUri = URI.joinPath(projectRoot, fileName);
			consoleObservableLogger.debug(`createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName}): fileUri → ${fileUri}`);
			if (await this.fileService.exists(fileUri)) {
				// File already exists — just open it
				await this.showEmbeddedEditor(fileUri, fileName, PromptsType.instructions, PromptsStorage.local, true);
			} else {
				await this.fileService.createFile(fileUri);
				await this.showEmbeddedEditor(fileUri, fileName, PromptsType.instructions, PromptsStorage.local, true);
			}
			const startTime: number = Date.now();
			this.listWidget.refresh();
			consoleObservableLogger.debug(`<<< Exiting createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName})`);
			return;
		}
		consoleObservableLogger.info(`createNewItemManual(type,target,rootFileName)=${type},${target},${rootFileName}: database operation took ${Date.now() - startTime} ms`);

		if (type === PromptsType.hook) {
			if (this.workspaceService.isSessionsWindow) {
				// Sessions: show hooks filtered to Copilot CLI (GitHub Copilot) hook types
				await this.instantiationService.invokeFunction(showConfigureHooksQuickPick, {
					openEditor: async (resource) => {
						await this.showEmbeddedEditor(resource, basename(resource), PromptsType.hook, PromptsStorage.local, true);
						return;
					},
					target: Target.GitHubCopilot,
				});
			} else {
				// Core: use the default core behaviour
				await this.instantiationService.invokeFunction(showConfigureHooksQuickPick, {
					openEditor: async (resource) => {
						await this.showEmbeddedEditor(resource, basename(resource), PromptsType.hook, PromptsStorage.local, true);
						return;
					}
				});
			}
			return;
		}
		const sessionResource = this.harnessService.activeSessionResource.get();
		consoleObservableLogger.debug(`createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName}): sessionResource → ${sessionResource}`);
		const picker = this.instantiationService.createInstance(CustomizationLocationPicker);
		const targetDir = await picker.resolveTargetDirectoryWithPicker(
			sessionResource,
			type,
			target,
		);
		if (targetDir === null) {
			consoleObservableLogger.debug(`createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName}): picker → ${picker}`);
			return; // User cancelled the picker
		}

		if (targetDir === undefined) {
			// targetDir may be undefined when no matching folder exists for the
			// requested storage type (e.g. skills have no user-storage folder).
			await this.instantiationService.invokeFunction(showNoFoldersDialog, type);
			return;
		}

		// When the active harness overrides the file extension (e.g. Claude
		// rules use .md instead of .instructions.md), pass it through so the
		// name picker and file creation use the correct extension.
		const override = this.selectedSection ? this.harnessService.getActiveDescriptor().sectionOverrides?.get(this.selectedSection) : undefined;
		consoleObservableLogger.debug(`createNewItemManual(type=${type},target=${target},rootFileName=${rootFileName}): override → ${override}`);

		const options: INewPromptOptions = {
			targetFolder: targetDir,
			targetStorage: target === AICustomizationSources.user ? PromptsStorage.user : PromptsStorage.local,
			fileExtension: override?.fileExtension,
			openFile: async (uri) => {
				const isWorkspace = target === AICustomizationSources.local;
				await this.showEmbeddedEditor(uri, basename(uri), type, target, isWorkspace);
				return this.embeddedEditor;
			},
		};

		let commandId: string;
		switch (type) {
			case PromptsType.prompt: commandId = NEW_PROMPT_COMMAND_ID; break;
			case PromptsType.instructions: commandId = NEW_INSTRUCTIONS_COMMAND_ID; break;
			case PromptsType.agent: commandId = NEW_AGENT_COMMAND_ID; break;
			case PromptsType.skill: commandId = NEW_SKILL_COMMAND_ID; break;
			default: return;
		}

		await this.commandService.executeCommand(commandId, options);
		this.listWidget.refresh();
	}

	override updateStyles(): void {
		consoleObservableLogger.debug('>>> Entering updateStyles()');
		// The modal provides its own panel chrome, so the split view separator
		// is intentionally hidden here regardless of theme.
		this.splitView?.style({ separatorBorder: Color.transparent });
		consoleObservableLogger.debug('<<< Exiting updateStyles()');
	}

	override async setInput(input: AICustomizationManagementEditorInput, options: IEditorOptions | undefined, context: IEditorOpenContext, token: CancellationToken): Promise<void> {
		// On (re)open, clear any override so the root comes from the default source
		this.workspaceService.clearOverrideProjectRoot();

		this.inEditorContextKey.set(true);
		this.sectionContextKey.set(this.selectedSection ?? '');

		input.setSaveHandler(() => this.handleBuiltinSave());

		this.telemetryService.publicLog2<CustomizationEditorOpenedEvent, CustomizationEditorOpenedClassification>('chatCustomizationEditor.opened', {
			section: this.selectedSection ?? 'welcome',
		});

		await super.setInput(input, options, context, token);

		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	override clearInput(): void {
		const input = this.input;
		consoleObservableLogger.debug(`clearInput(): input → ${input}`);
		consoleObservableLogger.debug('>>> Entering clearInput()');
		if (input instanceof AICustomizationManagementEditorInput) {
			input.setSaveHandler(undefined);
			input.setDirty(false);
		}

		this.inEditorContextKey.set(false);
		if (this.viewMode === 'editor') {
			this.goBackToList();
		}
		if (this.viewMode === 'migration') {
			this.viewMode = 'list';
		}
		if (this.viewMode === 'mcpDetail') {
			consoleObservableLogger.debug(`clearInput(): this.viewMode → ${this.viewMode}`);
			this.goBackFromMcpDetail();
		}
		if (this.viewMode === 'pluginDetail') {
			this.goBackFromPluginDetail();
		}
		if (this.viewMode === 'toolsDetail') {
			this.goBackFromToolDetail();
		}
		// Clear transient folder override on close
		this.workspaceService.clearOverrideProjectRoot();
		this.disposeBuiltinEditingSessions();
		super.clearInput();
		consoleObservableLogger.debug('<<< Exiting clearInput()');
	}

	protected override setEditorVisible(visible: boolean): void {
		super.setEditorVisible(visible);
		if (visible && this.dimension) {
			consoleObservableLogger.debug(`>>> Entering setEditorVisible(visible=${visible})`);
			this.layout(this.dimension);
			consoleObservableLogger.debug(`<<< Exiting setEditorVisible(visible=${visible})`);
		}
	}

	override layout(dimension: DOM.Dimension): void {
		this.dimension = dimension;

		if (this.container && this.splitView) {
			consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
			this.splitViewContainer.style.height = `${dimension.height}px`;
			this.splitView.layout(dimension.width, dimension.height);
		}
		for (const widget of this.contributedSectionWidgets.values()) {
			widget.layout?.(dimension);
		}
		this.migrationSearchInput?.layout();
		this.migrationListScrollable?.scanDomNode();
		consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
	}

	override focus(): void {
		super.focus();
		if (this.viewMode === 'editor') {
			if (this.editorDisplayMode === 'raw') {
				this.embeddedEditor?.focus();
			} else {
				this.editorModeButton?.focus();
			}
			return;
		}
		if (this.viewMode === 'migration') {
			this.migrationSearchInput?.focus();
			return;
		}
		if (this.selectedSection === undefined) {
			this.welcomePage?.focus();
			return;
		}
		if (this.selectedSection === AICustomizationManagementSection.McpServers) {
			this.mcpListWidget?.focusSearch();
		} else if (this.selectedSection === AICustomizationManagementSection.Plugins) {
			this.pluginListWidget?.focusSearch();
		} else if (this.selectedSection === AICustomizationManagementSection.Models) {
			this.modelsWidget?.focusSearch();
		} else if (this.selectedSection === AICustomizationManagementSection.Tools) {
			this.toolsListWidget?.focusSearch();
		} else if (this.selectedSection && this.contributedSectionContainers.has(this.selectedSection)) {
			this.ensureContributedSectionWidget(this.selectedSection)?.focus?.();
		} else {
			this.listWidget?.focusSearch();
		}
	}

	/**
	 * Selects a specific section programmatically.
	 */
	public selectSectionById(sectionId: AICustomizationManagementSection, options?: { showMarketplace?: boolean }): void {
		const index = this.sections.findIndex(s => s.id === sectionId);
		if (index >= 0) {
			consoleObservableLogger.debug(`>>> Entering selectSectionById(sectionId=${sectionId},options=${options})`);
			// Directly update state and UI, bypassing the early-return guard in selectSection
			// to handle the case where the editor just opened with a persisted section that
			// matches the requested one (content might not be loaded yet).
			if (this.viewMode === 'editor') {
				this.goBackToList();
			}
			if (this.viewMode === 'migration') {
				this.viewMode = 'list';
			}
			if (this.viewMode === 'mcpDetail') {
				consoleObservableLogger.debug(`selectSectionById(sectionId=${sectionId},options=${options}): this.viewMode → ${this.viewMode}`);
				this.goBackFromMcpDetail();
			}
			if (this.viewMode === 'pluginDetail') {
				this.goBackFromPluginDetail();
			}
			if (this.viewMode === 'toolsDetail') {
				this.goBackFromToolDetail();
			}
			this.selectedSection = sectionId;
			this.sectionContextKey.set(sectionId);
			consoleObservableLogger.debug(`selectSectionById(sectionId=${sectionId},options=${options}): this.selectedSection → ${this.selectedSection}`);
			this.storageService.store(AI_CUSTOMIZATION_MANAGEMENT_SELECTED_SECTION_KEY, sectionId, StorageScope.PROFILE, StorageTarget.USER);
			this.updateContentVisibility();
			if (this.isPromptsSection(sectionId)) {
				void this.listWidget.setSection(sectionId);
			}
			// Re-layout after visibility change so the newly-visible widget
			// can measure its flex-computed container height correctly.
			if (this.dimension) {
				this.layout(this.dimension);
			}
			this.ensureSectionsListReflectsActiveSection(sectionId);

			// Activate marketplace browse mode if requested
			if (options?.showMarketplace) {
				if (sectionId === AICustomizationManagementSection.McpServers) {
					this.mcpListWidget?.showBrowseMarketplace();
				} else if (sectionId === AICustomizationManagementSection.Plugins) {
					this.pluginListWidget?.showBrowseMarketplace();
					consoleObservableLogger.debug(`<<< Exiting selectSectionById(sectionId=${sectionId},options=${options})`);
				}
			}
		}
	}

	public showCustomizationMigrationPage(categoryId: CustomizationMigrationCategoryId): void {
		if (!this.isMigrationCategoryEnabled(getCustomizationMigrationCategory(categoryId))) {
			consoleObservableLogger.debug(`>>> Entering showCustomizationMigrationPage(categoryId=${categoryId})`);
			consoleObservableLogger.debug(`<<< Exiting showCustomizationMigrationPage(categoryId=${categoryId})`);
			return;
		}

		if (this.viewMode === 'editor') {
			this.goBackToList();
		}
		if (this.viewMode === 'mcpDetail') {
			this.goBackFromMcpDetail();
		}
		if (this.viewMode === 'pluginDetail') {
			this.goBackFromPluginDetail();
		}
		if (this.viewMode === 'toolsDetail') {
			this.goBackFromToolDetail();
		}

		if (this.activeMigrationCategoryId !== categoryId) {
			this.activeMigrationCategoryId = categoryId;
			this.migrationSearchQuery = '';
			consoleObservableLogger.debug(`showCustomizationMigrationPage(categoryId=${categoryId}): this.activeMigrationCategoryId → ${this.activeMigrationCategoryId}`);
			if (this.migrationSearchInput) {
				this.migrationSearchInput.value = '';
			}
		}
		this.selectedSection = undefined;
		consoleObservableLogger.debug(`showCustomizationMigrationPage(categoryId=${categoryId}): this.migrationSearchQuery → ${this.migrationSearchQuery}`);
		consoleObservableLogger.debug(`showCustomizationMigrationPage(categoryId=${categoryId}): this.selectedSection → ${this.selectedSection}`);
		this.sectionContextKey.set('');
		this.viewMode = 'migration';
		this.ensureSectionsListReflectsActiveSection(undefined);
		this.renderCustomizationMigrationPage();
		consoleObservableLogger.debug(`showCustomizationMigrationPage(categoryId=${categoryId}): this.viewMode → ${this.viewMode}`);
		this.updateContentVisibility();
		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	/**
	 * Refreshes the list widget.
	 */
	public refreshList(): void {
		consoleObservableLogger.debug('>>> Entering refreshList()');
		this.listWidget.refresh();
	}

	/**
	 * Scrolls the active list widget so the last item is visible.
	 */
	public revealLastItem(): void {
		if (this.selectedSection === AICustomizationManagementSection.McpServers) {
			consoleObservableLogger.debug('>>> Entering revealLastItem()');
			consoleObservableLogger.debug('<<< Exiting revealLastItem()');
			this.mcpListWidget?.revealLastItem();
		} else if (this.selectedSection === AICustomizationManagementSection.Plugins) {
			this.pluginListWidget?.revealLastItem();
		} else {
			this.listWidget.revealLastItem();
		}
	}

	/**
	 * Generates a debug report for the current section.
	 */
	public async generateDebugReport(): Promise<string> {
		consoleObservableLogger.debug('>>> Entering generateDebugReport()');
		consoleObservableLogger.debug('<<< Exiting generateDebugReport()');
		return this.listWidget.generateDebugReport();
	}

	//#region Embedded Editor

	private createEmbeddedEditor(): void {
		if (!this.editorContentContainer) {
			consoleObservableLogger.debug('>>> Entering createEmbeddedEditor()');
			consoleObservableLogger.debug('<<< Exiting createEmbeddedEditor()');
			return;
		}

		const editorHeader = DOM.append(this.editorContentContainer, $('.editor-header'));
		consoleObservableLogger.debug(`createEmbeddedEditor(): editorHeader → ${editorHeader}`);

		this.editorActionButton = DOM.append(editorHeader, $('button.editor-back-button'));
		this.editorActionButton.setAttribute('aria-label', localize('backToList', "Back to list"));
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), this.editorActionButton, localize('backToListTooltip', "Back to list")));
		this.editorActionButtonIcon = DOM.append(this.editorActionButton, $(`.codicon.codicon-${Codicon.arrowLeft.id}.editor-action-button-icon`));
		this.editorActionButtonIcon.setAttribute('aria-hidden', 'true');
		this.editorDisposables.add(DOM.addDisposableListener(this.editorActionButton, 'click', () => {
			void this.handleEditorActionButton().catch(error => {
				console.error('Failed to handle editor back action:', error);
				this.notificationService.error(localize('editorActionButtonFailed', "Failed to finish the prompt action."));
			});
		}));

		const itemInfo = DOM.append(editorHeader, $('.editor-item-info'));
		consoleObservableLogger.debug(`createEmbeddedEditor(): itemInfo → ${itemInfo}`);
		this.editorItemNameElement = DOM.append(itemInfo, $('.editor-item-name'));
		this.editorItemPathElement = DOM.append(itemInfo, $('.editor-item-path'));

		this.editorModeButton = DOM.append(editorHeader, $('button.editor-mode-button'));
		this.editorModeButton.type = 'button';
		this.editorModeButton.setAttribute('aria-pressed', 'false');
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), this.editorModeButton, () => this.getEditorModeButtonTooltip()));
		this.editorDisposables.add(DOM.addDisposableListener(this.editorModeButton, 'click', () => {
			this.toggleEditorDisplayMode();
		}));

		this.editorSaveIndicator = DOM.append(editorHeader, $('.editor-save-indicator'));

		this.editorPreviewContainer = DOM.append(this.editorContentContainer, $('.editor-preview-container'));
		this.editorPreviewScrollContainer = DOM.append(this.editorPreviewContainer, $('.editor-preview-scroll-container'));
		this.editorPreviewScrollContainer.setAttribute('role', 'region');
		this.editorPreviewScrollContainer.setAttribute('aria-label', localize('customizationPreviewAriaLabel', "Customization preview"));

		this.editorPreviewIssuesContainer = DOM.append(this.editorPreviewScrollContainer, $('.editor-preview-issues'));

		const frontMatterSection = DOM.append(this.editorPreviewScrollContainer, $('.editor-preview-section.editor-preview-frontmatter-section'));
		consoleObservableLogger.debug(`createEmbeddedEditor(): frontMatterSection → ${frontMatterSection}`);
		this.editorPreviewFrontMatterContainer = DOM.append(frontMatterSection, $('.editor-preview-frontmatter-list'));

		const bodySection = DOM.append(this.editorPreviewScrollContainer, $('.editor-preview-section.editor-preview-body-section'));
		consoleObservableLogger.debug(`createEmbeddedEditor(): bodySection → ${bodySection}`);
		this.editorPreviewBodyContainer = DOM.append(bodySection, $('.editor-preview-body-content'));

		this.embeddedEditorContainer = DOM.append(this.editorContentContainer, $('.embedded-editor-container'));
		const overflowWidgetsDomNode = DOM.append(this.editorContentContainer, $('.embedded-editor-overflow-widgets.monaco-editor'));
		this.editorDisposables.add(toDisposable(() => overflowWidgetsDomNode.remove()));

		this.embeddedEditor = this.editorDisposables.add(this.instantiationService.createInstance(
			CodeEditorWidget,
			this.embeddedEditorContainer,
			{
				...getSimpleEditorOptions(this.configurationService),
				readOnly: false,
				minimap: { enabled: false },
				lineNumbers: 'on' as const,
				wordWrap: 'on' as const,
				scrollBeyondLastLine: false,
				automaticLayout: false,
				folding: true,
				renderLineHighlight: 'all' as const,
				scrollbar: { vertical: 'auto' as const, horizontal: 'auto' as const },
				overflowWidgetsDomNode,
			},
			{ isSimpleWidget: false }
		));

		consoleObservableLogger.debug(`createEmbeddedEditor(): overflowWidgetsDomNode → ${overflowWidgetsDomNode}`);
		this.updateEditorDisplayMode();
	}

	private async showEmbeddedEditor(uri: URI, displayName: string, promptType: PromptsType, source: AICustomizationSource, isWorkspaceFile = false, isReadOnly = false): Promise<void> {
		this.editorReturnViewMode = this.viewMode === 'migration' ? 'migration' : 'list';
		this.currentModelRef?.dispose();
		this.currentModelRef = undefined;
		this.editorModelChangeDisposables.clear();
		this.editorPreviewDisposables.clear();
		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.currentModelRef → ${this.currentModelRef}`);
		this.editorPreviewRenderScheduler.cancel();
		this.currentEditingUri = uri;
		this.currentEditingProjectRoot = isWorkspaceFile ? this.workspaceService.getActiveProjectRoot() : undefined;
		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.currentEditingUri → ${this.currentEditingUri}`);
		this.currentEditingSource = source;
		this.currentEditingPromptType = promptType;
		this.currentEditingReadOnly = isReadOnly;
		this.editorDisplayMode = this.isStructuredPreviewSupported(promptType) ? 'preview' : 'raw';
		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.currentEditingSource → ${this.currentEditingSource}`);
		this.viewMode = 'editor';

		this.editorItemNameElement.textContent = displayName;
		this.editorItemPathElement.textContent = basename(uri);
		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.currentEditingPromptType → ${this.currentEditingPromptType}`);
		this._editorContentChanged = false;
		this.resetEditorSaveIndicator();
		this.updateEditorActionButton();
		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.currentEditingReadOnly → ${this.currentEditingReadOnly}`);
		this.updateEditorDisplayMode();
		this.updateContentVisibility();

		consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this.viewMode → ${this.viewMode}`);
		try {
			if (source === AICustomizationSources.builtin && (promptType === PromptsType.prompt || promptType === PromptsType.skill)) {
				consoleObservableLogger.debug(`>>> Entering showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly})`);
				consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): this._editorContentChanged → ${this._editorContentChanged}`);
				const session = await this.getOrCreateBuiltinEditingSession(uri);

				consoleObservableLogger.debug(`showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly}): session → ${session}`);
				if (!isEqual(this.currentEditingUri, uri)) {
					return;
				}

				this.embeddedEditor!.setModel(session.model);
				this.embeddedEditor!.updateOptions({ readOnly: false });
				this._editorContentChanged = session.model.getValue() !== session.originalContent;
				this.renderCurrentEditorPreview();
				this.updateEditorActionButton();

				if (this.dimension) {
					this.layout(this.dimension);
				}
				if (this.editorDisplayMode === 'raw') {
					this.embeddedEditor!.focus();
				} else {
					this.editorModeButton?.focus();
				}

				this.editorModelChangeDisposables.add(session.model.onDidChangeContent(() => {
					this._editorContentChanged = session.model.getValue() !== session.originalContent;
					this.scheduleCurrentEditorPreviewRender();
					this.updateEditorActionButton();
				}));
				consoleObservableLogger.debug(`<<< Exiting showEmbeddedEditor(uri=${uri},displayName=${displayName},promptType=${promptType},source=${source},isWorkspaceFile=${isWorkspaceFile},isReadOnly=${isReadOnly})`);
				return;
			}

			const ref = await this.textModelService.createModelReference(uri);

			if (!isEqual(this.currentEditingUri, uri)) {
				ref.dispose();
				return; // another item was selected while loading
			}

			this.currentModelRef = ref;
			this.embeddedEditor!.setModel(ref.object.textEditorModel);
			this.embeddedEditor!.updateOptions({ readOnly: isReadOnly });
			this.renderCurrentEditorPreview();

			if (this.dimension) {
				this.layout(this.dimension);
			}
			if (this.editorDisplayMode === 'raw') {
				this.embeddedEditor!.focus();
			} else {
				this.editorModeButton?.focus();
			}

			this._editorContentChanged = this.workingCopyService.isDirty(uri);
			this.editorModelChangeDisposables.add(ref.object.textEditorModel.onDidChangeContent(() => {
				this._editorContentChanged = true;
				this.scheduleCurrentEditorPreviewRender();
				this.resetEditorSaveIndicator();
			}));
			this.editorModelChangeDisposables.add(this.workingCopyService.onDidSave(e => {
				if (isEqual(e.workingCopy.resource, uri)) {
					this._editorContentChanged = this.workingCopyService.isDirty(uri);
					this.editorSaveIndicator.className = 'editor-save-indicator visible saved';
					this.editorSaveIndicator.classList.add(...ThemeIcon.asClassNameArray(Codicon.check));
					this.editorSaveIndicator.title = localize('saved', "Saved");
					this.editorSaveIndicator.setAttribute('aria-label', localize('saved', "Saved"));
					status(localize('saved', "Saved"));
				}
			}));
		} catch (error) {
			console.error('Failed to load model for embedded editor:', error);
			if (isEqual(this.currentEditingUri, uri)) {
				this.goBackToList();
			}
		}
	}

	private goBackToList(): void {
		const returnViewMode = this.editorReturnViewMode;
		this.editorReturnViewMode = 'list';
		const fileUri = this.currentEditingUri;
		const backgroundSaveRequest = this.createExistingCustomizationSaveRequest();
		consoleObservableLogger.debug(`goBackToList(): backgroundSaveRequest → ${backgroundSaveRequest}`);
		consoleObservableLogger.debug('>>> Entering goBackToList()');
		if (backgroundSaveRequest) {
			this.telemetryService.publicLog2<CustomizationEditorSaveItemEvent, CustomizationEditorSaveItemClassification>('chatCustomizationEditor.saveItem', {
				promptType: this.currentEditingPromptType ?? '',
				storage: String(this.currentEditingSource ?? ''),
				saveTarget: 'existing',
			});
			consoleObservableLogger.debug('<<< Exiting goBackToList()');
		}
		if (fileUri && this.currentEditingSource === AICustomizationSources.builtin) {
			this.disposeBuiltinEditingSession(fileUri);
		}

		this.currentModelRef?.dispose();
		this.currentModelRef = undefined;
		this.currentEditingUri = undefined;
		consoleObservableLogger.debug(`goBackToList(): this.currentModelRef → ${this.currentModelRef}`);
		this.currentEditingProjectRoot = undefined;
		this.currentEditingSource = undefined;
		consoleObservableLogger.debug(`goBackToList(): this.currentEditingUri → ${this.currentEditingUri}`);
		this.currentEditingPromptType = undefined;
		this.currentEditingReadOnly = false;
		consoleObservableLogger.debug(`goBackToList(): this.currentEditingProjectRoot → ${this.currentEditingProjectRoot}`);
		this.editorDisplayMode = 'preview';
		this._editorContentChanged = false;
		this.editorModelChangeDisposables.clear();
		consoleObservableLogger.debug(`goBackToList(): this.currentEditingSource → ${this.currentEditingSource}`);
		this.editorPreviewRenderScheduler.cancel();
		this.clearEditorPreview();
		consoleObservableLogger.debug(`goBackToList(): this.currentEditingPromptType → ${this.currentEditingPromptType}`);
		this.resetEditorSaveIndicator();
		this.updateEditorActionButton();
		consoleObservableLogger.debug(`goBackToList(): this.currentEditingReadOnly → ${this.currentEditingReadOnly}`);
		this.updateEditorDisplayMode();
		this.embeddedEditor?.setModel(null);
		consoleObservableLogger.debug(`goBackToList(): this.editorDisplayMode → ${this.editorDisplayMode}`);
		this.viewMode = returnViewMode;
		this.updateContentVisibility();
		consoleObservableLogger.debug(`goBackToList(): this._editorContentChanged → ${this._editorContentChanged}`);

		if (returnViewMode === 'migration') {
			consoleObservableLogger.debug(`goBackToList(): this.viewMode → ${this.viewMode}`);
			this.renderCustomizationMigrationPage();
			void this.refreshCustomizationMigrationInfo();
		} else {
			// Refresh the list to pick up newly created/edited files
			void this.listWidget?.refresh();
		}
		consoleObservableLogger.info(`goBackToList()=: database operation took ${Date.now() - startTime} ms`);

		if (this.dimension) {
			this.layout(this.dimension);
		}
		if (returnViewMode === 'migration') {
			this.migrationSearchInput?.focus();
		} else {
			this.listWidget?.focusSearch();
		}

		if (backgroundSaveRequest) {
			const saveRequest = backgroundSaveRequest;
			void this.saveExistingCustomization(saveRequest).catch(error => {
				console.error('Failed to save customization changes on exit:', error);
				this.notificationService.warn(localize('saveCustomizationOnExitFailed', "Could not save changes to {0}.", basename(saveRequest.fileUri)));
			});
		}
	}

	//#endregion

	private async getOrCreateBuiltinEditingSession(uri: URI): Promise<{ model: ITextModel; originalContent: string }> {
		const key = uri.toString();
		consoleObservableLogger.warn(`getOrCreateBuiltinEditingSession(uri=${uri}): key → ${key}`);
		const existing = this.builtinEditingSessions.get(key);
		consoleObservableLogger.debug(`getOrCreateBuiltinEditingSession(uri=${uri}): existing → ${existing}`);
		if (existing && !existing.model.isDisposed()) {
			consoleObservableLogger.debug(`>>> Entering getOrCreateBuiltinEditingSession(uri=${uri})`);
			consoleObservableLogger.debug(`<<< Exiting getOrCreateBuiltinEditingSession(uri=${uri})`);
			return existing;
		}

		const ref = await this.textModelService.createModelReference(uri);
		try {
			const session = {
				model: this.modelService.createModel(
					createTextBufferFactoryFromSnapshot(ref.object.textEditorModel.createSnapshot()),
					{ languageId: ref.object.textEditorModel.getLanguageId(), onDidChange: Event.None },
					URI.from({ scheme: 'ai-customization-builtin', path: uri.path, query: generateUuid() }),
					false
				),
				originalContent: ref.object.textEditorModel.getValue(),
			};
			this.builtinEditingSessions.set(key, session);
			return session;
		} finally {
			ref.dispose();
		}
	}

	private createBuiltinPromptSaveRequest(target: ISaveTargetQuickPickItem): IBuiltinPromptSaveRequest | undefined {
		const sourceUri = this.currentEditingUri;
		const promptType = this.currentEditingPromptType;
		if (!sourceUri || this.currentEditingSource !== AICustomizationSources.builtin || (promptType !== PromptsType.prompt && promptType !== PromptsType.skill) || !target.folder || target.target === 'cancel') {
			consoleObservableLogger.debug(`>>> Entering createBuiltinPromptSaveRequest(target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting createBuiltinPromptSaveRequest(target=${target})`);
			return;
		}

		const session = this.builtinEditingSessions.get(sourceUri.toString());
		consoleObservableLogger.debug(`createBuiltinPromptSaveRequest(target=${target}): session → ${session}`);
		if (!session || !this._editorContentChanged) {
			return;
		}

		return {
			target: target.target,
			folder: target.folder,
			sourceUri,
			content: session.model.getValue(),
			promptType,
			projectRoot: target.target === 'workspace' ? this.workspaceService.getActiveProjectRoot() : undefined,
		};
	}

	private createExistingCustomizationSaveRequest(): IExistingCustomizationSaveRequest | undefined {
		if (!this._editorContentChanged || this.currentEditingSource === AICustomizationSources.builtin || !this.currentEditingUri) {
			consoleObservableLogger.debug('>>> Entering createExistingCustomizationSaveRequest()');
			consoleObservableLogger.debug('<<< Exiting createExistingCustomizationSaveRequest()');
			return undefined;
		}

		const model = this.currentModelRef?.object.textEditorModel;
		if (!model) {
			return undefined;
		}

		return {
			fileUri: this.currentEditingUri,
			content: model.getValue(),
			projectRoot: this.currentEditingProjectRoot,
		};
	}

	private async saveBuiltinPromptCopy(request: IBuiltinPromptSaveRequest): Promise<void> {
		let targetUri: URI;
		if (request.promptType === PromptsType.skill) {
			consoleObservableLogger.debug(`>>> Entering saveBuiltinPromptCopy(request=${request})`);
			// Skills use {skillName}/SKILL.md directory structure
			const skillFolderName = basename(dirname(request.sourceUri));
			consoleObservableLogger.debug(`saveBuiltinPromptCopy(request=${request}): skillFolderName → ${skillFolderName}`);
			consoleObservableLogger.debug(`<<< Exiting saveBuiltinPromptCopy(request=${request})`);
			targetUri = URI.joinPath(request.folder, skillFolderName, basename(request.sourceUri));
		} else {
			targetUri = URI.joinPath(request.folder, basename(request.sourceUri));
		}
		await this.fileService.createFolder(dirname(targetUri));
		await this.fileService.writeFile(targetUri, VSBuffer.fromString(request.content));
		if (request.target === 'workspace' && request.projectRoot) {
			await this.workspaceService.commitFiles(request.projectRoot, [targetUri]);
		}
	}

	private async saveExistingCustomization(request: IExistingCustomizationSaveRequest): Promise<void> {
		await this.fileService.writeFile(request.fileUri, VSBuffer.fromString(request.content));
		if (request.projectRoot) {
			consoleObservableLogger.debug(`>>> Entering saveExistingCustomization(request=${request})`);
			await this.workspaceService.commitFiles(request.projectRoot, [request.fileUri]);
			consoleObservableLogger.debug(`<<< Exiting saveExistingCustomization(request=${request})`);
		}
	}

	private async pickBuiltinPromptSaveTarget(): Promise<ISaveTargetQuickPickItem | undefined> {
		const items: ISaveTargetQuickPickItem[] = [];
		const promptType = this.currentEditingPromptType ?? PromptsType.prompt;

		const workspaceFolder = resolveWorkspaceTargetDirectory(this.workspaceService, promptType);
		consoleObservableLogger.debug(`pickBuiltinPromptSaveTarget(): workspaceFolder → ${workspaceFolder}`);
		consoleObservableLogger.debug('>>> Entering pickBuiltinPromptSaveTarget()');
		if (workspaceFolder) {
			items.push({
				label: localize('workspaceSaveTarget', "Workspace"),
				description: this.labelService.getUriLabel(workspaceFolder, { relative: true }),
				target: 'workspace',
				folder: workspaceFolder,
			});
		}

		const userFolder = await resolveUserTargetDirectory(this.promptsService, promptType);
		consoleObservableLogger.debug(`pickBuiltinPromptSaveTarget(): userFolder → ${userFolder}`);
		if (userFolder) {
			items.push({
				label: localize('userSaveTarget', "User"),
				description: this.labelService.getUriLabel(userFolder, { relative: true }),
				target: 'user',
				folder: userFolder,
			});
		}

		items.push({
			label: localize('cancelSaveTarget', "Cancel"),
			target: 'cancel',
		});

		consoleObservableLogger.debug('<<< Exiting pickBuiltinPromptSaveTarget()');
		return this.quickInputService.pick(items, {
			canPickMany: false,
			placeHolder: localize('saveBuiltinCopyPlaceholder', "Select Workspace, User, or Cancel"),
			matchOnDescription: true,
		});
	}

	private async handleEditorActionButton(): Promise<void> {
		if (this.editorActionButtonInProgress) {
			consoleObservableLogger.debug('>>> Entering handleEditorActionButton()');
			return;
		}

		this.editorActionButtonInProgress = true;
		this.updateEditorActionButton();
		consoleObservableLogger.debug(`handleEditorActionButton(): this.editorActionButtonInProgress → ${this.editorActionButtonInProgress}`);

		let backgroundSaveRequest: IBuiltinPromptSaveRequest | undefined;
		try {
			if (this.shouldShowBuiltinSaveAction()) {
				const selection = await this.pickBuiltinPromptSaveTarget();
				consoleObservableLogger.debug(`handleEditorActionButton(): selection → ${selection}`);
				if (!selection || selection.target === 'cancel') {
					return;
				}

				backgroundSaveRequest = this.createBuiltinPromptSaveRequest(selection);
				if (backgroundSaveRequest) {
					this.telemetryService.publicLog2<CustomizationEditorSaveItemEvent, CustomizationEditorSaveItemClassification>('chatCustomizationEditor.saveItem', {
						promptType: this.currentEditingPromptType ?? '',
						storage: String(this.currentEditingSource ?? ''),
						saveTarget: selection.target,
					});
				}
			}

			this.goBackToList();
			if (backgroundSaveRequest) {
				const saveRequest = backgroundSaveRequest;
				const startTime: number = Date.now();
				void this.saveBuiltinPromptCopy(saveRequest).then(() => {
					void this.listWidget?.refresh();
					consoleObservableLogger.info(`handleEditorActionButton()=: database operation took ${Date.now() - startTime} ms`);
				}, error => {
					console.error('Failed to save built-in override:', error);
					this.notificationService.warn(saveRequest.target === 'workspace'
						? localize('saveBuiltinCopyFailedWorkspace', "Could not save the override to the workspace.")
						: localize('saveBuiltinCopyFailedUser', "Could not save the override to your user folder."));
				});
			}
		} finally {
			this.editorActionButtonInProgress = false;
			this.updateEditorActionButton();
		}
	}

	private updateEditorActionButton(): void {
		this.updateInputDirtyState();

		if (!this.editorActionButton || !this.editorActionButtonIcon) {
			consoleObservableLogger.debug('>>> Entering updateEditorActionButton()');
			return;
		}

		const shouldShowBuiltinSaveAction = this.shouldShowBuiltinSaveAction();
		this.editorActionButtonIcon.className = `codicon codicon-${shouldShowBuiltinSaveAction ? Codicon.save.id : Codicon.arrowLeft.id} editor-action-button-icon`;
		this.editorActionButton.disabled = this.editorActionButtonInProgress;
		this.editorActionButton.setAttribute('aria-label', shouldShowBuiltinSaveAction
			? localize('saveBuiltinCopyAndChooseLocation', "Save override")
			: this.editorReturnViewMode === 'migration'
				? (this.getActiveMigrationCategory()?.backLabel ?? localize('backToCustomizationMigration', "Back to migration"))
				: localize('backToList', "Back to list"));
		this.editorActionButton.title = shouldShowBuiltinSaveAction
			? localize('saveBuiltinCopyAndChooseLocationTooltip', "Save override (choose Workspace, User, or Cancel)")
			: this.editorReturnViewMode === 'migration'
				? (this.getActiveMigrationCategory()?.backLabel ?? localize('backToCustomizationMigration', "Back to migration"))
				: localize('backToList', "Back to list");
				consoleObservableLogger.debug('>>> Entering shouldShowBuiltinSaveAction()');
				consoleObservableLogger.debug('<<< Exiting shouldShowBuiltinSaveAction()');
	}

	private shouldShowBuiltinSaveAction(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldShowBuiltinSaveAction()');
		consoleObservableLogger.debug('<<< Exiting shouldShowBuiltinSaveAction()');
		return this._editorContentChanged
			&& this.currentEditingSource === AICustomizationSources.builtin
			&& (this.currentEditingPromptType === PromptsType.prompt || this.currentEditingPromptType === PromptsType.skill);
	}

	private updateInputDirtyState(): void {
		const input = this.input;
		consoleObservableLogger.debug(`updateInputDirtyState(): input → ${input}`);
		consoleObservableLogger.debug('>>> Entering updateInputDirtyState()');
		if (input instanceof AICustomizationManagementEditorInput) {
			input.setDirty(this.shouldShowBuiltinSaveAction());
			consoleObservableLogger.debug('<<< Exiting updateInputDirtyState()');
		}
	}

	private async handleBuiltinSave(): Promise<boolean> {
		if (!this.shouldShowBuiltinSaveAction()) {
			consoleObservableLogger.debug('>>> Entering handleBuiltinSave()');
			consoleObservableLogger.debug('<<< Exiting handleBuiltinSave()');
			return false;
		}

		const target = await this.pickBuiltinPromptSaveTarget();
		consoleObservableLogger.debug(`handleBuiltinSave(): target → ${target}`);
		if (!target || target.target === 'cancel') {
			return false;
		}

		const saveRequest = this.createBuiltinPromptSaveRequest(target);
		consoleObservableLogger.debug(`handleBuiltinSave(): saveRequest → ${saveRequest}`);
		if (!saveRequest) {
			return false;
		}

		try {
			await this.saveBuiltinPromptCopy(saveRequest);
			this.telemetryService.publicLog2<CustomizationEditorSaveItemEvent, CustomizationEditorSaveItemClassification>('chatCustomizationEditor.saveItem', {
				promptType: this.currentEditingPromptType ?? '',
				storage: String(this.currentEditingSource ?? ''),
				saveTarget: target.target,
			});

			this._editorContentChanged = false;
			this.updateEditorActionButton();
			consoleObservableLogger.debug(`handleBuiltinSave(): this._editorContentChanged → ${this._editorContentChanged}`);

			return true;
		} catch (error) {
			console.error('Failed to save built-in override:', error);
			this.notificationService.warn(target.target === 'workspace'
				? localize('saveBuiltinCopyFailedWorkspace', "Could not save the override to the workspace.")
				: localize('saveBuiltinCopyFailedUser', "Could not save the override to your user folder."));
			return false;
		}
	}

	private resetEditorSaveIndicator(): void {
		consoleObservableLogger.debug('>>> Entering resetEditorSaveIndicator()');
		this.editorSaveIndicator.className = 'editor-save-indicator';
		this.editorSaveIndicator.title = '';
		this.editorSaveIndicator.removeAttribute('aria-label');
		consoleObservableLogger.debug('<<< Exiting resetEditorSaveIndicator()');
	}

	private isStructuredPreviewSupported(promptType: PromptsType | undefined): boolean {
		if (this.configurationService.getValue<boolean>(ChatConfiguration.ChatCustomizationsStructuredPreviewEnabled) !== true) {
			consoleObservableLogger.debug(`>>> Entering isStructuredPreviewSupported(promptType=${promptType})`);
		consoleObservableLogger.debug(`<<< Exiting isStructuredPreviewSupported(promptType=${promptType})`);
			return false;
		}
		return promptType === PromptsType.agent
			|| promptType === PromptsType.skill
			|| promptType === PromptsType.instructions
			|| promptType === PromptsType.prompt;
	}

	private onStructuredPreviewSettingChanged(): void {
		if (this.viewMode !== 'editor') {
			consoleObservableLogger.debug('>>> Entering onStructuredPreviewSettingChanged()');
			consoleObservableLogger.debug('<<< Exiting onStructuredPreviewSettingChanged()');
			return;
		}
		const supportsStructuredPreview = this.isStructuredPreviewSupported(this.currentEditingPromptType);
		consoleObservableLogger.debug(`onStructuredPreviewSettingChanged(): supportsStructuredPreview → ${supportsStructuredPreview}`);
		if (!supportsStructuredPreview) {
			this.editorDisplayMode = 'raw';
			this.editorPreviewRenderScheduler.cancel();
			this.clearEditorPreview();
		} else if (this.editorDisplayMode === 'preview') {
			this.editorPreviewRenderScheduler.schedule();
		}
		this.updateEditorDisplayMode();
		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	private getCurrentEditingModel(): ITextModel | undefined {
		if (!this.currentEditingUri) {
			consoleObservableLogger.debug('>>> Entering getCurrentEditingModel()');
			consoleObservableLogger.debug('<<< Exiting getCurrentEditingModel()');
			return undefined;
		}

		if (this.currentEditingSource === AICustomizationSources.builtin) {
			return this.builtinEditingSessions.get(this.currentEditingUri.toString())?.model;
		}

		return this.currentModelRef?.object.textEditorModel;
	}

	private toggleEditorDisplayMode(): void {
		if (!this.isStructuredPreviewSupported(this.currentEditingPromptType)) {
			consoleObservableLogger.debug('>>> Entering toggleEditorDisplayMode()');
			consoleObservableLogger.debug('<<< Exiting toggleEditorDisplayMode()');
			return;
		}

		this.editorDisplayMode = this.editorDisplayMode === 'preview' ? 'raw' : 'preview';
		if (this.editorDisplayMode === 'preview') {
			this.editorPreviewRenderScheduler.cancel();
			this.renderCurrentEditorPreview();
		}

		this.updateEditorDisplayMode();
		if (this.dimension) {
			this.layout(this.dimension);
		}

		if (this.editorDisplayMode === 'raw') {
			this.embeddedEditor?.focus();
		} else {
			this.editorModeButton?.focus();
		}
	}

	private updateEditorDisplayMode(): void {
		const supportsStructuredPreview = this.isStructuredPreviewSupported(this.currentEditingPromptType);
		consoleObservableLogger.debug(`updateEditorDisplayMode(): supportsStructuredPreview → ${supportsStructuredPreview}`);
		const showPreview = supportsStructuredPreview && this.editorDisplayMode === 'preview';
		consoleObservableLogger.debug(`updateEditorDisplayMode(): showPreview → ${showPreview}`);

		if (this.editorModeButton) {
			consoleObservableLogger.debug('>>> Entering updateEditorDisplayMode()');
			this.editorModeButton.style.display = supportsStructuredPreview ? '' : 'none';
			this.editorModeButton.textContent = this.getEditorModeButtonLabel();
			this.editorModeButton.setAttribute('aria-label', this.getEditorModeButtonTooltip());
			this.editorModeButton.setAttribute('aria-pressed', String(this.editorDisplayMode === 'raw'));
			consoleObservableLogger.debug('<<< Exiting updateEditorDisplayMode()');
			this.editorModeButton.title = this.getEditorModeButtonTooltip();
		}

		if (this.editorPreviewContainer) {
			this.editorPreviewContainer.style.display = showPreview ? '' : 'none';
		}

		if (this.embeddedEditorContainer) {
			this.embeddedEditorContainer.style.display = showPreview ? 'none' : '';
		}
	}

	private getEditorModeButtonLabel(): string {
		if (!this.isStructuredPreviewSupported(this.currentEditingPromptType)) {
			consoleObservableLogger.debug('>>> Entering getEditorModeButtonLabel()');
			consoleObservableLogger.debug('<<< Exiting getEditorModeButtonLabel()');
			return '';
		}

		if (this.editorDisplayMode === 'raw') {
			return localize('editorPreviewButtonLabel', "Preview");
		}

		return this.canEditCurrentRaw()
			? localize('editorEditRawButtonLabel', "Edit")
			: localize('editorViewRawButtonLabel', "View Raw");
	}

	private getEditorModeButtonTooltip(): string {
		if (!this.isStructuredPreviewSupported(this.currentEditingPromptType)) {
			consoleObservableLogger.debug('>>> Entering getEditorModeButtonTooltip()');
			consoleObservableLogger.debug('<<< Exiting getEditorModeButtonTooltip()');
			return '';
		}

		if (this.editorDisplayMode === 'raw') {
			return localize('editorPreviewButtonTooltip', "Show structured preview");
		}

		return this.canEditCurrentRaw()
			? localize('editorEditRawButtonTooltip', "Edit the raw markdown file")
			: localize('editorViewRawButtonTooltip', "Show the raw markdown file");
	}

	private canEditCurrentRaw(): boolean {
		const promptType = this.currentEditingPromptType;
		if (!promptType) {
			consoleObservableLogger.debug('>>> Entering canEditCurrentRaw()');
		consoleObservableLogger.debug('<<< Exiting canEditCurrentRaw()');
			return false;
		}

		return (this.currentEditingSource === AICustomizationSources.builtin && (promptType === PromptsType.prompt || promptType === PromptsType.skill))
			|| !this.currentEditingReadOnly;
	}

	private scheduleCurrentEditorPreviewRender(): void {
		if (this.editorDisplayMode !== 'preview') {
			consoleObservableLogger.debug('>>> Entering scheduleCurrentEditorPreviewRender()');
			consoleObservableLogger.debug('<<< Exiting scheduleCurrentEditorPreviewRender()');
			return;
		}

		this.editorPreviewRenderScheduler.schedule();
	}

	private renderCurrentEditorPreview(): void {
		const model = this.getCurrentEditingModel();
		consoleObservableLogger.debug(`renderCurrentEditorPreview(): model → ${model}`);
		const promptType = this.currentEditingPromptType;
		if (!model || !promptType || this.editorDisplayMode !== 'preview' || !this.isStructuredPreviewSupported(promptType)) {
			consoleObservableLogger.debug('>>> Entering renderCurrentEditorPreview()');
			this.clearEditorPreview();
			return;
		}

		const parsedPromptFile = this.promptsService.getParsedPromptFile(model);
		this.renderEditorPreview(parsedPromptFile, promptType);
		consoleObservableLogger.debug(`renderCurrentEditorPreview(): parsedPromptFile → ${parsedPromptFile}`);
	}

	private renderEditorPreview(parsedPromptFile: ParsedPromptFile, promptType: PromptsType): void {
		if (!this.editorPreviewIssuesContainer || !this.editorPreviewFrontMatterContainer || !this.editorPreviewBodyContainer) {
			consoleObservableLogger.debug(`>>> Entering renderEditorPreview(parsedPromptFile=${parsedPromptFile},promptType=${promptType})`);
			consoleObservableLogger.debug(`<<< Exiting renderEditorPreview(parsedPromptFile=${parsedPromptFile},promptType=${promptType})`);
			return;
		}

		this.editorPreviewDisposables.clear();
		DOM.clearNode(this.editorPreviewIssuesContainer);
		DOM.clearNode(this.editorPreviewFrontMatterContainer);
		DOM.clearNode(this.editorPreviewBodyContainer);

		const target = getTarget(promptType, parsedPromptFile.header ?? parsedPromptFile.uri);
		consoleObservableLogger.debug(`renderEditorPreview(parsedPromptFile=${parsedPromptFile},promptType=${promptType}): target → ${target}`);
		this.renderPreviewIssues(parsedPromptFile);
		this.renderPreviewFrontMatter(parsedPromptFile, promptType, target);
		this.renderPreviewBody(parsedPromptFile);
	}

	private renderPreviewIssues(parsedPromptFile: ParsedPromptFile): void {
		if (!this.editorPreviewIssuesContainer || !parsedPromptFile.header?.errors.length) {
			consoleObservableLogger.debug(`>>> Entering renderPreviewIssues(parsedPromptFile=${parsedPromptFile})`);
			consoleObservableLogger.debug(`<<< Exiting renderPreviewIssues(parsedPromptFile=${parsedPromptFile})`);
			return;
		}

		const issuesContainer = DOM.append(this.editorPreviewIssuesContainer, $('.editor-preview-issues-box'));
		consoleObservableLogger.debug(`renderPreviewIssues(parsedPromptFile=${parsedPromptFile}): issuesContainer → ${issuesContainer}`);
		DOM.append(issuesContainer, $('div.editor-preview-issues-title')).textContent = localize('previewHeaderIssuesTitle', "Header issues detected");
		DOM.append(issuesContainer, $('div.editor-preview-issues-description')).textContent = localize('previewHeaderIssuesDescription', "Switch to raw view to fix invalid or unsupported metadata entries.");
		const list = DOM.append(issuesContainer, $('ul.editor-preview-issues-list'));
		consoleObservableLogger.debug(`renderPreviewIssues(parsedPromptFile=${parsedPromptFile}): list → ${list}`);
		for (const error of parsedPromptFile.header.errors) {
			DOM.append(list, $('li.editor-preview-issues-item')).textContent = error.message;
		}
	}

	private renderPreviewFrontMatter(parsedPromptFile: ParsedPromptFile, promptType: PromptsType, target: Target): void {
		if (!this.editorPreviewFrontMatterContainer) {
			consoleObservableLogger.debug(`>>> Entering renderPreviewFrontMatter(parsedPromptFile=${parsedPromptFile},promptType=${promptType},target=${target})`);
			consoleObservableLogger.debug(`<<< Exiting renderPreviewFrontMatter(parsedPromptFile=${parsedPromptFile},promptType=${promptType},target=${target})`);
			return;
		}

		const attributes = parsedPromptFile.header?.attributes ?? [];
		if (!attributes.length) {
			DOM.append(this.editorPreviewFrontMatterContainer, $('div.editor-preview-empty-state')).textContent = localize('previewNoFrontMatter', "No metadata found in this file.");
			return;
		}

		for (const attribute of attributes) {
			this.renderPreviewAttribute(attribute, promptType, target);
		}
	}

	private renderPreviewAttribute(attribute: IHeaderAttribute, promptType: PromptsType, target: Target): void {
		if (!this.editorPreviewFrontMatterContainer) {
			consoleObservableLogger.debug(`>>> Entering renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target})`);
			return;
		}

		const row = DOM.append(this.editorPreviewFrontMatterContainer, $('.editor-preview-row'));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): row → ${row}`);
		const header = DOM.append(row, $('.editor-preview-row-header'));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): header → ${header}`);
		DOM.append(header, $('div.editor-preview-row-key')).textContent = attribute.key;

		const helpButton = DOM.append(header, $('button.editor-preview-row-help')) as HTMLButtonElement;
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): helpButton → ${helpButton}`);
		helpButton.type = 'button';
		helpButton.setAttribute('aria-label', localize('previewFieldHelpAriaLabel', "Show help for '{0}'", attribute.key));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): helpButton.type → ${helpButton.type}`);
		const helpIcon = DOM.append(helpButton, $('span.editor-preview-row-help-icon'));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): helpIcon → ${helpIcon}`);
		helpIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.info));
		helpIcon.setAttribute('aria-hidden', 'true');

		const description = getAttributeDefinition(attribute.key, promptType, target)?.description ?? localize('previewUnknownFieldDescription', "Custom metadata field `{0}`.", attribute.key);
		const helpHover = this.editorPreviewDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), helpButton, {
			markdown: new MarkdownString(description),
			markdownNotSupportedFallback: description,
		}));
		this.editorPreviewDisposables.add(DOM.addDisposableListener(helpButton, 'click', e => {
			consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): description → ${description}`);
			consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): helpHover → ${helpHover}`);
			e.preventDefault();
			e.stopPropagation();
			helpHover.show(true);
		}));

		const valueElement = DOM.append(row, $('div.editor-preview-row-value'));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): valueElement → ${valueElement}`);
		const valueText = this.stringifyPreviewValue(attribute.value);
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): valueText → ${valueText}`);
		valueElement.textContent = valueText;
		valueElement.classList.toggle('multiline', valueText.includes('\n'));
		consoleObservableLogger.debug(`renderPreviewAttribute(attribute=${attribute},promptType=${promptType},target=${target}): valueElement.textContent → ${valueElement.textContent}`);
	}

	private renderPreviewBody(parsedPromptFile: ParsedPromptFile): void {
		if (!this.editorPreviewBodyContainer) {
			consoleObservableLogger.debug(`>>> Entering renderPreviewBody(parsedPromptFile=${parsedPromptFile})`);
			return;
		}

		const bodyContent = parsedPromptFile.body?.getContent() ?? '';
		consoleObservableLogger.debug(`renderPreviewBody(parsedPromptFile=${parsedPromptFile}): bodyContent → ${bodyContent}`);
		if (!bodyContent.trim()) {
			DOM.append(this.editorPreviewBodyContainer, $('div.editor-preview-empty-state')).textContent = localize('previewNoBody', "No markdown body found in this file.");
			return;
		}

		const markdown = new MarkdownString(bodyContent, { supportThemeIcons: true });
		consoleObservableLogger.debug(`renderPreviewBody(parsedPromptFile=${parsedPromptFile}): markdown → ${markdown}`);
		markdown.baseUri = parsedPromptFile.uri;
		const renderedMarkdown = this.editorPreviewDisposables.add(this.markdownRendererService.render(markdown));
		consoleObservableLogger.debug(`renderPreviewBody(parsedPromptFile=${parsedPromptFile}): markdown.baseUri → ${markdown.baseUri}`);
		consoleObservableLogger.debug(`renderPreviewBody(parsedPromptFile=${parsedPromptFile}): renderedMarkdown → ${renderedMarkdown}`);
		this.editorPreviewBodyContainer.appendChild(renderedMarkdown.element);
	}

	private stringifyPreviewValue(value: IValue): string {
		switch (value.type) {
			case 'scalar':
				return value.value;
			case 'sequence':
				if (value.items.every(item => item.type === 'scalar')) {
					return value.items.map(item => item.value).join('\n');
				}
				return JSON.stringify(this.toPreviewObject(value), null, 2);
			case 'map':
				consoleObservableLogger.debug(`<<< Exiting stringifyPreviewValue(value=${value})`);
				return JSON.stringify(this.toPreviewObject(value), null, 2);
		}
	}

	private toPreviewObject(value: IValue): unknown {
		switch (value.type) {
			case 'scalar':
				return value.value;
			case 'sequence':
				return value.items.map(item => this.toPreviewObject(item));
			case 'map': {
				const entries: Record<string, unknown> = {};
				for (const property of value.properties) {
					entries[property.key.value] = this.toPreviewObject(property.value);
				}
				consoleObservableLogger.debug(`<<< Exiting toPreviewObject(value=${value})`);
				return entries;
			}
		}
	}

	private clearEditorPreview(): void {
		this.editorPreviewRenderScheduler.cancel();
		this.editorPreviewDisposables.clear();
		if (this.editorPreviewIssuesContainer) {
			consoleObservableLogger.debug('>>> Entering clearEditorPreview()');
			consoleObservableLogger.debug('<<< Exiting clearEditorPreview()');
			DOM.clearNode(this.editorPreviewIssuesContainer);
		}
		if (this.editorPreviewFrontMatterContainer) {
			DOM.clearNode(this.editorPreviewFrontMatterContainer);
		}
		if (this.editorPreviewBodyContainer) {
			DOM.clearNode(this.editorPreviewBodyContainer);
		}
	}

	private disposeBuiltinEditingSessions(): void {
		for (const session of this.builtinEditingSessions.values()) {
			consoleObservableLogger.debug('>>> Entering disposeBuiltinEditingSessions()');
			consoleObservableLogger.debug('<<< Exiting disposeBuiltinEditingSessions()');
			session.model.dispose();
		}
		this.builtinEditingSessions.clear();
	}

	private disposeBuiltinEditingSession(uri: URI): void {
		const key = uri.toString();
		consoleObservableLogger.warn(`disposeBuiltinEditingSession(uri=${uri}): key → ${key}`);
		const session = this.builtinEditingSessions.get(key);
		consoleObservableLogger.debug(`disposeBuiltinEditingSession(uri=${uri}): session → ${session}`);
		if (!session) {
			consoleObservableLogger.debug(`>>> Entering disposeBuiltinEditingSession(uri=${uri})`);
			return;
		}

		session.model.dispose();
		this.builtinEditingSessions.delete(key);
	}

	//#region Embedded MCP Server Detail

	private createEmbeddedMcpDetail(): void {
		if (!this.mcpDetailContainer) {
			consoleObservableLogger.debug('>>> Entering createEmbeddedMcpDetail()');
			consoleObservableLogger.debug('<<< Exiting createEmbeddedMcpDetail()');
			return;
		}

		// Container for the compact MCP detail component
		const detailBody = DOM.append(this.mcpDetailContainer, $('.mcp-detail-editor-container'));
		consoleObservableLogger.debug(`createEmbeddedMcpDetail(): detailBody → ${detailBody}`);

		this.embeddedMcpDetail = this.editorDisposables.add(this.instantiationService.createInstance(EmbeddedMcpServerDetail, detailBody));

		// Back button rendered into the detail's leading slot
		const backButton = DOM.append(this.embeddedMcpDetail.leadingSlot, $('button.editor-back-button'));
		consoleObservableLogger.debug(`createEmbeddedMcpDetail(): backButton → ${backButton}`);
		backButton.setAttribute('type', 'button');
		backButton.setAttribute('aria-label', localize('backToMcpList', "Back to MCP servers"));
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), backButton, localize('backToMcpListTooltip', "Back to MCP servers")));
		const backIconEl = DOM.append(backButton, $(`.codicon.codicon-${Codicon.arrowLeft.id}`));
		consoleObservableLogger.debug(`createEmbeddedMcpDetail(): backIconEl → ${backIconEl}`);
		backIconEl.setAttribute('aria-hidden', 'true');
		this.editorDisposables.add(DOM.addDisposableListener(backButton, 'click', () => {
			this.goBackFromMcpDetail();
		}));
	}

	private async showEmbeddedMcpDetail(server: IWorkbenchMcpServer): Promise<void> {
		if (!this.embeddedMcpDetail) {
			consoleObservableLogger.debug(`>>> Entering showEmbeddedMcpDetail(server=${server})`);
			consoleObservableLogger.debug(`<<< Exiting showEmbeddedMcpDetail(server=${server})`);
			return;
		}

		this.viewMode = 'mcpDetail';
		this.updateContentVisibility();

		consoleObservableLogger.debug(`showEmbeddedMcpDetail(server=${server}): this.viewMode → ${this.viewMode}`);
		this.mcpDetailDisposables.clear();
		this.embeddedMcpDetail.setInput(server);

		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	private goBackFromMcpDetail(): void {
		this.mcpDetailDisposables.clear();
		this.embeddedMcpDetail?.clearInput();
		this.viewMode = 'list';
		this.updateContentVisibility();

		consoleObservableLogger.debug(`goBackFromMcpDetail(): this.viewMode → ${this.viewMode}`);
		consoleObservableLogger.debug('>>> Entering goBackFromMcpDetail()');
		if (this.dimension) {
			this.layout(this.dimension);
		}
		this.mcpListWidget?.focusSearch();
		consoleObservableLogger.debug('<<< Exiting goBackFromMcpDetail()');
	}

	//#endregion

	//#region Embedded Plugin Detail

	private createEmbeddedPluginDetail(): void {
		if (!this.pluginDetailContainer) {
			consoleObservableLogger.debug('>>> Entering createEmbeddedPluginDetail()');
			consoleObservableLogger.debug('<<< Exiting createEmbeddedPluginDetail()');
			return;
		}

		// Container for the compact plugin detail component
		const detailBody = DOM.append(this.pluginDetailContainer, $('.plugin-detail-editor-container'));
		consoleObservableLogger.debug(`createEmbeddedPluginDetail(): detailBody → ${detailBody}`);

		this.embeddedPluginDetail = this.editorDisposables.add(this.instantiationService.createInstance(EmbeddedAgentPluginDetail, detailBody));

		// Back button rendered into the detail's leading slot
		const backButton = DOM.append(this.embeddedPluginDetail.leadingSlot, $('button.editor-back-button'));
		consoleObservableLogger.debug(`createEmbeddedPluginDetail(): backButton → ${backButton}`);
		backButton.setAttribute('type', 'button');
		backButton.setAttribute('aria-label', localize('backToPluginList', "Back to plugins"));
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), backButton, localize('backToPluginListTooltip', "Back to plugins")));
		const backIconEl = DOM.append(backButton, $(`.codicon.codicon-${Codicon.arrowLeft.id}`));
		consoleObservableLogger.debug(`createEmbeddedPluginDetail(): backIconEl → ${backIconEl}`);
		backIconEl.setAttribute('aria-hidden', 'true');
		this.editorDisposables.add(DOM.addDisposableListener(backButton, 'click', () => {
			this.goBackFromPluginDetail();
		}));
	}

	private async showEmbeddedPluginDetail(item: IAgentPluginItem): Promise<void> {
		if (!this.embeddedPluginDetail) {
			consoleObservableLogger.debug(`>>> Entering showEmbeddedPluginDetail(item=${item})`);
			consoleObservableLogger.debug(`<<< Exiting showEmbeddedPluginDetail(item=${item})`);
			return;
		}

		this.viewMode = 'pluginDetail';
		this.updateContentVisibility();

		consoleObservableLogger.debug(`showEmbeddedPluginDetail(item=${item}): this.viewMode → ${this.viewMode}`);
		this.pluginDetailDisposables.clear();
		this.embeddedPluginDetail.setInput(item);

		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	/**
	 * Public method to show a plugin detail from any section (e.g. from "Show Plugin" context menu).
	 * Saves the current section so the back button returns the user to it.
	 */
	public async showPluginDetail(item: IAgentPluginItem): Promise<void> {
		if (this.selectedSection !== AICustomizationManagementSection.Plugins) {
			consoleObservableLogger.debug(`>>> Entering showPluginDetail(item=${item})`);
			this.pluginDetailReturnSection = this.selectedSection ?? AICustomizationManagementSection.Agents;
		}
		await this.showEmbeddedPluginDetail(item);
		consoleObservableLogger.debug(`showPluginDetail(item=${item}): this.pluginDetailReturnSection → ${this.pluginDetailReturnSection}`);
	}

	private goBackFromPluginDetail(): void {
		this.pluginDetailDisposables.clear();
		this.embeddedPluginDetail?.clearInput();

		const returnSection = this.pluginDetailReturnSection;
		this.pluginDetailReturnSection = undefined;

		consoleObservableLogger.debug(`goBackFromPluginDetail(): this.pluginDetailReturnSection → ${this.pluginDetailReturnSection}`);
		consoleObservableLogger.debug('>>> Entering goBackFromPluginDetail()');
		if (returnSection) {
			// Return to the section the user was on before opening the plugin detail.
			// selectSection may early-return when the section hasn't changed, so always
			// ensure viewMode and content visibility are updated.
			this.viewMode = 'list';
			this.updateContentVisibility();
			this.selectSection(returnSection);
		} else {
			this.viewMode = 'list';
			this.updateContentVisibility();
			this.pluginListWidget?.focusSearch();
		}

		if (this.dimension) {
			this.layout(this.dimension);
			consoleObservableLogger.debug('<<< Exiting goBackFromPluginDetail()');
		}
	}

	//#endregion

	//#region Embedded Tool Extension Detail

	private createEmbeddedToolDetail(): void {
		if (!this.toolsDetailContainer) {
			consoleObservableLogger.debug('>>> Entering createEmbeddedToolDetail()');
			consoleObservableLogger.debug('<<< Exiting createEmbeddedToolDetail()');
			return;
		}

		// Container for the compact tool extension detail component
		const detailBody = DOM.append(this.toolsDetailContainer, $('.tools-detail-editor-container'));
		consoleObservableLogger.debug(`createEmbeddedToolDetail(): detailBody → ${detailBody}`);

		this.embeddedToolDetail = this.editorDisposables.add(this.instantiationService.createInstance(EmbeddedExtensionToolsDetail, detailBody));

		// Back button rendered into the detail's leading slot
		const backButton = DOM.append(this.embeddedToolDetail.leadingSlot, $('button.editor-back-button'));
		consoleObservableLogger.debug(`createEmbeddedToolDetail(): backButton → ${backButton}`);
		backButton.setAttribute('type', 'button');
		backButton.setAttribute('aria-label', localize('backToToolsList', "Back to tools"));
		this.editorDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), backButton, localize('backToToolsListTooltip', "Back to tools")));
		const backIconEl = DOM.append(backButton, $(`.codicon.codicon-${Codicon.arrowLeft.id}`));
		consoleObservableLogger.debug(`createEmbeddedToolDetail(): backIconEl → ${backIconEl}`);
		backIconEl.setAttribute('aria-hidden', 'true');
		this.editorDisposables.add(DOM.addDisposableListener(backButton, 'click', () => {
			this.goBackFromToolDetail();
		}));
	}

	private async showEmbeddedToolDetail(extension: IExtension): Promise<void> {
		if (!this.embeddedToolDetail) {
			consoleObservableLogger.debug(`>>> Entering showEmbeddedToolDetail(extension=${extension})`);
			consoleObservableLogger.debug(`<<< Exiting showEmbeddedToolDetail(extension=${extension})`);
			return;
		}

		this.viewMode = 'toolsDetail';
		this.updateContentVisibility();

		consoleObservableLogger.debug(`showEmbeddedToolDetail(extension=${extension}): this.viewMode → ${this.viewMode}`);
		this.toolsDetailDisposables.clear();
		this.embeddedToolDetail.setInput(extension);

		if (this.dimension) {
			this.layout(this.dimension);
		}
	}

	private goBackFromToolDetail(): void {
		this.toolsDetailDisposables.clear();
		this.embeddedToolDetail?.clearInput();
		this.viewMode = 'list';
		this.updateContentVisibility();

		consoleObservableLogger.debug(`goBackFromToolDetail(): this.viewMode → ${this.viewMode}`);
		consoleObservableLogger.debug('>>> Entering goBackFromToolDetail()');
		if (this.dimension) {
			this.layout(this.dimension);
		}
		this.toolsListWidget?.focusSearch();
		consoleObservableLogger.debug('<<< Exiting goBackFromToolDetail()');
	}

	//#endregion
}
