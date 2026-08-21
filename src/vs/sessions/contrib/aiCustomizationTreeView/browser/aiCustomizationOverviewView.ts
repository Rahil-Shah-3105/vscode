/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCustomizationManagement.css';
import * as DOM from '../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { autorun } from '../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { localize } from '../../../../nls.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IViewPaneOptions, ViewPane } from '../../../../workbench/browser/parts/views/viewPane.js';
import { IViewDescriptorService } from '../../../../workbench/common/views.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { ResourceSet } from '../../../../base/common/map.js';
import { IPromptsService } from '../../../../workbench/contrib/chat/common/promptSyntax/service/promptsService.js';
import { PromptsType } from '../../../../workbench/contrib/chat/common/promptSyntax/promptTypes.js';
import { AICustomizationManagementSection, AI_CUSTOMIZATION_MANAGEMENT_EDITOR_ID } from '../../../../workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagement.js';
import { AICustomizationManagementEditorInput } from '../../../../workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagementEditorInput.js';
import { agentIcon, instructionsIcon, mcpServerIcon, pluginIcon, skillIcon, toolsIcon } from '../../../../workbench/contrib/chat/browser/aiCustomization/aiCustomizationIcons.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IAICustomizationWorkspaceService } from '../../../../workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import { IEditorService } from '../../../../workbench/services/editor/common/editorService.js';
import { IMcpService } from '../../../../workbench/contrib/mcp/common/mcpTypes.js';
import { IAgentPluginService } from '../../../../workbench/contrib/chat/common/plugins/agentPluginService.js';
import { ILanguageModelToolsService } from '../../../../workbench/contrib/chat/common/tools/languageModelToolsService.js';
import { AGENT_HOST_COPILOT_CLI_SESSION_TYPE, countEnabledCustomizationTools, IAgentHostToolSetEnablementService } from '../../../../workbench/contrib/chat/browser/agentSessions/agentHost/agentHostToolSetEnablementService.js';

const $ = DOM.$;

export const AI_CUSTOMIZATION_OVERVIEW_VIEW_ID = 'workbench.view.aiCustomizationOverview';

function isWelcomePageEditor(editor: unknown): editor is { showWelcomePage(): void } {
	consoleObservableLogger.debug(`>>> Entering isWelcomePageEditor(editor=${editor})`);
	consoleObservableLogger.debug(`<<< Exiting isWelcomePageEditor(editor=${editor})`);
	return typeof (editor as { showWelcomePage?: unknown })?.showWelcomePage === 'function';
}

interface ISectionSummary {
	readonly id: AICustomizationManagementSection;
	readonly label: string;
	readonly icon: ThemeIcon;
	count: number;
}

/**
 * A compact overview view that shows a snapshot of AI customizations
 * and provides deep-links to the management editor sections.
 */
export class AICustomizationOverviewView extends ViewPane {

	private bodyElement!: HTMLElement;
	private container!: HTMLElement;
	private sectionsContainer!: HTMLElement;
	private readonly sections: ISectionSummary[] = [];
	private readonly countElements = new Map<AICustomizationManagementSection, HTMLElement>();
	private readonly sectionElements = new Map<AICustomizationManagementSection, HTMLElement>();

	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IEditorService private readonly editorService: IEditorService,
		@IPromptsService private readonly promptsService: IPromptsService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IAICustomizationWorkspaceService private readonly workspaceService: IAICustomizationWorkspaceService,
		@IMcpService private readonly mcpService: IMcpService,
		@IAgentPluginService private readonly agentPluginService: IAgentPluginService,
		@ILanguageModelToolsService private readonly languageModelToolsService: ILanguageModelToolsService,
		@IAgentHostToolSetEnablementService private readonly toolEnablementService: IAgentHostToolSetEnablementService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);

		// Initialize sections
		this.sections.push(
			{ id: AICustomizationManagementSection.Agents, label: localize('agents', "Agents"), icon: agentIcon, count: 0 },
			{ id: AICustomizationManagementSection.Skills, label: localize('skills', "Skills"), icon: skillIcon, count: 0 },
			{ id: AICustomizationManagementSection.Instructions, label: localize('instructions', "Instructions"), icon: instructionsIcon, count: 0 },
		);
		this.sections.push(
			{ id: AICustomizationManagementSection.McpServers, label: localize('mcpServers', "MCP Servers"), icon: mcpServerIcon, count: 0 },
			{ id: AICustomizationManagementSection.Plugins, label: localize('plugins', "Plugins"), icon: pluginIcon, count: 0 },
			{ id: AICustomizationManagementSection.Tools, label: localize('tools', "Tools"), icon: toolsIcon, count: 0 },
		);

		// Listen to changes
		this._register(this.promptsService.onDidChangeCustomAgents(() => this.loadCounts()));
		this._register(this.promptsService.onDidChangeSlashCommands(() => this.loadCounts()));

		// Listen to workspace folder changes to update counts
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(() => this.loadCounts()));
		this._register(autorun(reader => {
			this.workspaceService.activeProjectRoot.read(reader);
			this.loadCounts();
		}));

	}

	protected override renderBody(container: HTMLElement): void {
		consoleObservableLogger.debug(`>>> Entering renderBody(container=${container})`);
		super.renderBody(container);

		this.bodyElement = container;
		this.container = DOM.append(container, $('.ai-customization-overview'));
		consoleObservableLogger.debug(`renderBody(container=${container}): this.bodyElement → ${this.bodyElement}`);
		this.sectionsContainer = DOM.append(this.container, $('.overview-sections'));

		this.renderSections();
		void this.loadCounts();

		// Force initial layout
		this.layoutBody(this.bodyElement.offsetHeight, this.bodyElement.offsetWidth);
		consoleObservableLogger.debug(`<<< Exiting renderBody(container=${container})`);
	}

	private renderSections(): void {
		DOM.clearNode(this.sectionsContainer);
		this.countElements.clear();
		this.sectionElements.clear();

		for (const section of this.sections) {
			consoleObservableLogger.debug('>>> Entering renderSections()');
			const sectionElement = DOM.append(this.sectionsContainer, $('.overview-section'));
			sectionElement.tabIndex = 0;
			consoleObservableLogger.debug(`renderSections(): sectionElement → ${sectionElement}`);
			consoleObservableLogger.debug(`renderSections(): sectionElement.tabIndex → ${sectionElement.tabIndex}`);
			sectionElement.setAttribute('role', 'button');
			sectionElement.setAttribute('aria-label', this.getSectionAriaLabel(section));
			this.sectionElements.set(section.id, sectionElement);

			const iconElement = DOM.append(sectionElement, $('.section-icon'));
			consoleObservableLogger.debug(`renderSections(): iconElement → ${iconElement}`);
			iconElement.classList.add(...ThemeIcon.asClassNameArray(section.icon));

			const textContainer = DOM.append(sectionElement, $('.section-text'));
			consoleObservableLogger.debug(`renderSections(): textContainer → ${textContainer}`);
			const labelElement = DOM.append(textContainer, $('.section-label'));
			consoleObservableLogger.debug(`renderSections(): labelElement → ${labelElement}`);
			labelElement.textContent = section.label;

			consoleObservableLogger.debug(`renderSections(): labelElement.textContent → ${labelElement.textContent}`);
			const countElement = DOM.append(sectionElement, $('.section-count'));
			consoleObservableLogger.debug(`renderSections(): countElement → ${countElement}`);
			countElement.textContent = `${section.count}`;
			this.countElements.set(section.id, countElement);
			consoleObservableLogger.debug(`renderSections(): countElement.textContent → ${countElement.textContent}`);

			// Click handler to open the management editor overview
			this._register(DOM.addDisposableListener(sectionElement, 'click', () => {
				this.openOverview();
			}));

			// Keyboard support
			this._register(DOM.addDisposableListener(sectionElement, 'keydown', (e: KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					this.openOverview();
				}
			}));

			consoleObservableLogger.debug('<<< Exiting renderSections()');
			// Hover tooltip
			this._register(this.hoverService.setupDelayedHoverAtMouse(sectionElement, () => ({
				content: localize('openOverview', "Open Chat Customizations editor"),
				appearance: { compact: true, skipFadeInAnimation: true }
			})));
		}
	}

	private async loadCounts(): Promise<void> {
		const sectionPromptTypes: Array<{ section: AICustomizationManagementSection; type: PromptsType }> = [
			{ section: AICustomizationManagementSection.Agents, type: PromptsType.agent },
			{ section: AICustomizationManagementSection.Skills, type: PromptsType.skill },
			{ section: AICustomizationManagementSection.Instructions, type: PromptsType.instructions },
		];

		await Promise.all(sectionPromptTypes.map(async ({ section, type }) => {
			consoleObservableLogger.debug('>>> Entering loadCounts()');
			let count = 0;
			if (type === PromptsType.skill) {
				consoleObservableLogger.debug(`loadCounts(): count → ${count}`);
				const skills = await this.promptsService.findAgentSkills(CancellationToken.None);
				consoleObservableLogger.debug(`loadCounts(): skills → ${skills}`);
				if (skills) {
					count = skills.length;
				}
			} else {
				const allItems = await this.promptsService.listPromptFiles(type, CancellationToken.None);
				consoleObservableLogger.debug(`loadCounts(): allItems → ${allItems}`);
				count = allItems.length;

				// For instructions, also count agent instructions (AGENTS.md, copilot-instructions.md, CLAUDE.md, etc.)
				if (type === PromptsType.instructions) {
					const existingUris = new ResourceSet(allItems.map(item => item.uri));
					consoleObservableLogger.debug(`loadCounts(): existingUris → ${existingUris}`);
					const agentInstructions = await this.promptsService.listAgentInstructions(CancellationToken.None);
					consoleObservableLogger.debug(`loadCounts(): agentInstructions → ${agentInstructions}`);
					for (const file of agentInstructions) {
						if (!existingUris.has(file.uri)) {
							count++;
						}
					}
				}
			}

			const sectionData = this.sections.find(s => s.id === section);
			consoleObservableLogger.debug(`loadCounts(): sectionData → ${sectionData}`);
			if (sectionData) {
				sectionData.count = count;
				consoleObservableLogger.debug(`loadCounts(): sectionData.count → ${sectionData.count}`);
			consoleObservableLogger.debug('<<< Exiting loadCounts()');
			}
		}));

		// Update MCP server count reactively
		const mcpSection = this.sections.find(s => s.id === AICustomizationManagementSection.McpServers);
		consoleObservableLogger.debug(`loadCounts(): mcpSection → ${mcpSection}`);
		if (mcpSection) {
			this._register(autorun(reader => {
				const servers = this.mcpService.servers.read(reader);
				consoleObservableLogger.debug(`loadCounts(): servers → ${servers}`);
				mcpSection.count = servers.length;
				this.updateCountElements();
			}));
		}

		consoleObservableLogger.debug(`loadCounts(): mcpSection.count → ${mcpSection.count}`);
		// Update plugin count reactively
		const pluginSection = this.sections.find(s => s.id === AICustomizationManagementSection.Plugins);
		consoleObservableLogger.debug(`loadCounts(): pluginSection → ${pluginSection}`);
		if (pluginSection) {
			this._register(autorun(reader => {
				const plugins = this.agentPluginService.plugins.read(reader);
				consoleObservableLogger.debug(`loadCounts(): plugins → ${plugins}`);
				pluginSection.count = plugins.length;
				this.updateCountElements();
			}));
		}

		consoleObservableLogger.debug(`loadCounts(): pluginSection.count → ${pluginSection.count}`);
		// Update tools count reactively
		const toolsSection = this.sections.find(s => s.id === AICustomizationManagementSection.Tools);
		consoleObservableLogger.debug(`loadCounts(): toolsSection → ${toolsSection}`);
		if (toolsSection) {
			this._register(autorun(reader => {
				const state = this.toolEnablementService.observe(AGENT_HOST_COPILOT_CLI_SESSION_TYPE).read(reader);
				const toolSets = this.languageModelToolsService.toolSets.read(reader);
				consoleObservableLogger.debug(`loadCounts(): toolSets → ${toolSets}`);
				toolsSection.count = countEnabledCustomizationTools(toolSets, state, reader);
				this.updateCountElements();
			}));
		}

		this.updateCountElements();
	}

	private getSectionAriaLabel(section: ISectionSummary): string {
		consoleObservableLogger.debug(`>>> Entering getSectionAriaLabel(section=${section})`);
		consoleObservableLogger.debug(`<<< Exiting getSectionAriaLabel(section=${section})`);
		return localize('overviewSectionAriaLabelWithCount', "{0}, {1} items", section.label, section.count);
	}

	private updateCountElements(): void {
		for (const section of this.sections) {
			consoleObservableLogger.debug('>>> Entering updateCountElements()');
			const countElement = this.countElements.get(section.id);
			if (countElement) {
				consoleObservableLogger.debug(`updateCountElements(): countElement → ${countElement}`);
				consoleObservableLogger.debug(`updateCountElements(): countElement.textContent → ${countElement.textContent}`);
				countElement.textContent = `${section.count}`;
			}
			const sectionElement = this.sectionElements.get(section.id);
			consoleObservableLogger.debug(`updateCountElements(): sectionElement → ${sectionElement}`);
			if (sectionElement) {
				sectionElement.setAttribute('aria-label', this.getSectionAriaLabel(section));
				consoleObservableLogger.debug('<<< Exiting updateCountElements()');
			}
		}
	}

	private async openOverview(): Promise<void> {
		const input = AICustomizationManagementEditorInput.getOrCreate();
		consoleObservableLogger.debug(`openOverview(): input → ${input}`);
		const editor = await this.editorService.openEditor(input, { pinned: true });
		consoleObservableLogger.debug(`openOverview(): editor → ${editor}`);

		// Always reset to the welcome page when opening from the sidebar,
		// so we don't restore the previously selected section.
		if (editor?.getId() === AI_CUSTOMIZATION_MANAGEMENT_EDITOR_ID && isWelcomePageEditor(editor)) {
			consoleObservableLogger.debug('>>> Entering openOverview()');
			editor.showWelcomePage();
			consoleObservableLogger.debug('<<< Exiting openOverview()');
		}
	}

	protected override layoutBody(height: number, width: number): void {
		consoleObservableLogger.debug(`>>> Entering layoutBody(height=${height},width=${width})`);
		super.layoutBody(height, width);
		this.container.style.height = `${height}px`;
		consoleObservableLogger.debug(`<<< Exiting layoutBody(height=${height},width=${width})`);
	}
}
