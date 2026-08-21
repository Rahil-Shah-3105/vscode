/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../base/common/async.js';
import { MarkdownString, isMarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable, DisposableMap, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import * as nls from '../../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { IAgentHostService } from '../../../../platform/agentHost/common/agentService.js';
import { SessionConfigKey } from '../../../../platform/agentHost/common/sessionConfigKeys.js';
import { ActionType } from '../../../../platform/agentHost/common/state/protocol/actions.js';
import { StateComponents } from '../../../../platform/agentHost/common/state/sessionState.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { IChatAgentService } from '../common/participants/chatAgents.js';
import { ChatContextKeys } from '../common/actions/chatContextKeys.js';
import { IChatSlashCommandService } from '../common/participants/chatSlashCommands.js';
import { IChatService } from '../common/chatService/chatService.js';
import { IChatSessionsService, IChatSessionProviderOptionGroup, IChatSessionProviderOptionItem, SessionType } from '../common/chatSessionsService.js';
import { ChatAgentLocation, ChatConfiguration, ChatModeKind, ChatPermissionLevel } from '../common/constants.js';
import { getChatSessionType, isUntitledChatSession } from '../common/model/chatUri.js';
import { ACTION_ID_NEW_CHAT } from './actions/chatActions.js';
import { ChatSubmitAction, OpenModePickerAction, OpenModelPickerAction } from './actions/chatExecuteActions.js';
import { ManagePluginsAction } from './actions/chatPluginActions.js';
import { ConfigureToolsAction } from './actions/chatToolActions.js';
import { IAgentSessionsService } from './agentSessions/agentSessionsService.js';
import { IAgentHostSessionWorkingDirectoryResolver } from './agentSessions/agentHost/agentHostSessionWorkingDirectoryResolver.js';
import { toAgentHostBackendSessionUri } from './agentSessions/agentHost/agentHostSessionUri.js';
import { IAgentHostUntitledProvisionalSessionService } from './agentSessions/agentHost/agentHostUntitledProvisionalSessionService.js';
import { CONFIGURE_INSTRUCTIONS_ACTION_ID } from './promptSyntax/attachInstructionsAction.js';
import { showConfigureHooksQuickPick } from './promptSyntax/hookActions.js';
import { CONFIGURE_PROMPTS_ACTION_ID } from './promptSyntax/runPromptAction.js';
import { CONFIGURE_SKILLS_ACTION_ID } from './promptSyntax/skillActions.js';
import { IChatWidgetService } from './chat.js';
import { agentSlashCommandToMarkdown, agentToMarkdown } from './widget/chatContentParts/chatMarkdownDecorationsRenderer.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { AICustomizationManagementCommands, AICustomizationManagementSection } from './aiCustomization/aiCustomizationManagement.js';
import { IChatPetService } from './chatPetService.js';
import { ChatSessionArchiveActionWording, ChatSessionArchiveActionWordingSettingId, getChatSessionArchiveActionWording } from '../../../../platform/chat/common/sessionArchiveActions.js';

export class ChatSlashCommandsContribution extends Disposable {

	static readonly ID = 'workbench.contrib.chatSlashCommands';

	constructor(
		@IChatSlashCommandService slashCommandService: IChatSlashCommandService,
		@ICommandService commandService: ICommandService,
		@IChatAgentService chatAgentService: IChatAgentService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IAgentSessionsService agentSessionsService: IAgentSessionsService,
		@IChatService chatService: IChatService,
		@IConfigurationService configurationService: IConfigurationService,
		@IChatWidgetService chatWidgetService: IChatWidgetService,
		@IAgentHostService agentHostService: IAgentHostService,
		@IAgentHostUntitledProvisionalSessionService agentHostProvisionalService: IAgentHostUntitledProvisionalSessionService,
		@IAgentHostSessionWorkingDirectoryResolver agentHostWorkingDirectoryResolver: IAgentHostSessionWorkingDirectoryResolver,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
		@IChatPetService chatPetService: IChatPetService,
		@IWorkbenchEnvironmentService private readonly environmentService: IWorkbenchEnvironmentService,
	) {
		super();

		this._store.add(slashCommandService.registerSlashCommand({
			command: 'vscode-pet',
			detail: nls.localize('vscodePet', "Toggle an interactive VS Code pet (Experimental)"),
			sortText: 'z3_vscodePet',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat]
		}, async () => {
			chatPetService.toggle();
		}));
		const clearCommandRegistration = this._register(new MutableDisposable());
		consoleObservableLogger.debug(`constructor(slashCommandService=${slashCommandService},commandService=${commandService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},agentSessionsService=${agentSessionsService},chatService=${chatService},configurationService=${configurationService},chatWidgetService=${chatWidgetService},agentHostService=${agentHostService},agentHostProvisionalService=${agentHostProvisionalService},agentHostWorkingDirectoryResolver=${agentHostWorkingDirectoryResolver},workspaceContextService=${workspaceContextService},chatPetService=${chatPetService},environmentService=${environmentService}): clearCommandRegistration → ${clearCommandRegistration}`);
		const registerClearCommand = () => {
			consoleObservableLogger.debug('>>> Entering registerClearCommand()');
			const wording = getChatSessionArchiveActionWording(configurationService);
			clearCommandRegistration.clear();
			clearCommandRegistration.value = slashCommandService.registerSlashCommand({
				command: 'clear',
				detail: wording === ChatSessionArchiveActionWording.MarkAsDone
					? nls.localize('clear.markDone', "Start a new chat and mark the current one as done")
					: nls.localize('clear.archive', "Start a new chat and archive the current one"),
				sortText: 'z2_clear',
				executeImmediately: true,
				locations: [ChatAgentLocation.Chat]
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				agentSessionsService.getSession(sessionResource)?.setArchived(true);
				consoleObservableLogger.debug(`registerClearCommand(): wording → ${wording}`);
				commandService.executeCommand(ACTION_ID_NEW_CHAT);
			});
			consoleObservableLogger.debug('<<< Exiting registerClearCommand()');
		};
		registerClearCommand();
		this._register(configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(ChatSessionArchiveActionWordingSettingId)) {
				registerClearCommand();
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'hooks',
			detail: nls.localize('hooks', "Configure hooks"),
			sortText: 'z3_hooks',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local, SessionType.AgentHostCopilot],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			if (getChatSessionType(sessionResource) === SessionType.AgentHostCopilot) {
				await commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Hooks);
			} else {
				await instantiationService.invokeFunction(showConfigureHooksQuickPick);
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'models',
			detail: nls.localize('models', "Open the model picker"),
			sortText: 'z3_models',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
		}, async (_promp) => {
			await commandService.executeCommand(OpenModelPickerAction.ID);
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'tools',
			detail: nls.localize('tools', "Configure tools"),
			sortText: 'z3_tools',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local],
		}, async () => {
			await commandService.executeCommand(ConfigureToolsAction.ID);
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'plugins',
			detail: nls.localize('plugins', "Manage plugins"),
			sortText: 'z3_plugins',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local],
		}, async () => {
			await commandService.executeCommand(ManagePluginsAction.ID);
		}));
		if (!this.environmentService.isSessionsWindow) {
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'debug',
				detail: nls.localize('debug', "Show Chat Debug View"),
				sortText: 'z3_debug',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
			}, async () => {
				await commandService.executeCommand('github.copilot.debug.showChatLogView');
			}));
		}
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'agents',
			detail: nls.localize('agents', "Configure custom agents"),
			sortText: 'z3_agents',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local, SessionType.AgentHostCopilot],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			if (getChatSessionType(sessionResource) === SessionType.AgentHostCopilot) {
				await commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Agents);
			} else {
				await commandService.executeCommand(OpenModePickerAction.ID);
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'skills',
			detail: nls.localize('skills', "Configure skills"),
			sortText: 'z3_skills',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local, SessionType.AgentHostCopilot],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			if (getChatSessionType(sessionResource) === SessionType.AgentHostCopilot) {
				await commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Skills);
			} else {
				await commandService.executeCommand(CONFIGURE_SKILLS_ACTION_ID);
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'instructions',
			detail: nls.localize('instructions', "Configure instructions"),
			sortText: 'z3_instructions',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local, SessionType.AgentHostCopilot],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			if (getChatSessionType(sessionResource) === SessionType.AgentHostCopilot) {
				await commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Instructions);
			} else {
				await commandService.executeCommand(CONFIGURE_INSTRUCTIONS_ACTION_ID);
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'prompts',
			detail: nls.localize('prompts', "Configure prompt files"),
			sortText: 'z3_prompts',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local, SessionType.AgentHostCopilot],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			if (getChatSessionType(sessionResource) === SessionType.AgentHostCopilot) {
				await commandService.executeCommand(AICustomizationManagementCommands.OpenEditor, AICustomizationManagementSection.Prompts);
			} else {
				await commandService.executeCommand(CONFIGURE_PROMPTS_ACTION_ID);
			}
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'fork',
			detail: nls.localize('fork', "Fork conversation into a new chat session"),
			sortText: 'z2_fork',
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			when: ContextKeyExpr.or(
				ChatContextKeys.lockedToCodingAgent.negate(),
				ChatContextKeys.chatSessionSupportsFork
			),
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			await commandService.executeCommand('workbench.action.chat.forkConversation', sessionResource);
		}));
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'rename',
			detail: nls.localize('rename', "Rename this chat"),
			sortText: 'z2_rename',
			executeImmediately: false,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [SessionType.Local],
		}, async (prompt, _progress, _history, _location, sessionResource) => {
			const title = prompt.trim();
			consoleObservableLogger.debug(`constructor(slashCommandService=${slashCommandService},commandService=${commandService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},agentSessionsService=${agentSessionsService},chatService=${chatService},configurationService=${configurationService},chatWidgetService=${chatWidgetService},agentHostService=${agentHostService},agentHostProvisionalService=${agentHostProvisionalService},agentHostWorkingDirectoryResolver=${agentHostWorkingDirectoryResolver},workspaceContextService=${workspaceContextService},chatPetService=${chatPetService},environmentService=${environmentService}): title → ${title}`);
			if (title) {
				chatService.setChatSessionTitle(sessionResource, title);
			}
		}));
		const getAgentHostWorkingDirectory = (sessionResource: URI): URI | undefined => {
			consoleObservableLogger.debug(`>>> Entering getAgentHostWorkingDirectory(sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting getAgentHostWorkingDirectory(sessionResource=${sessionResource})`);
			return agentHostWorkingDirectoryResolver.resolve(sessionResource)
				?? workspaceContextService.getWorkspace().folders[0]?.uri;
		};
		const readAgentHostConfigValues = (backendSession: URI): Record<string, unknown> | undefined => {
			consoleObservableLogger.debug(`>>> Entering readAgentHostConfigValues(backendSession=${backendSession})`);
			const state = agentHostService.getSubscriptionUnmanaged(StateComponents.Session, backendSession)?.value;
			consoleObservableLogger.debug(`<<< Exiting readAgentHostConfigValues(backendSession=${backendSession})`);
			return state && !(state instanceof Error) ? state.config?.values : undefined;
		};
		const setPermissionLevelForSession = async (sessionResource: URI, level: ChatPermissionLevel) => {
			consoleObservableLogger.debug(`>>> Entering setPermissionLevelForSession(sessionResource=${sessionResource},level=${level})`);
			const backendSession = toAgentHostBackendSessionUri(sessionResource);
			if (backendSession) {
				const permittedLevel = configurationService.inspect<boolean>(ChatConfiguration.GlobalAutoApprove).policyValue === false
					? ChatPermissionLevel.Default
					: level;
				const partial = { [SessionConfigKey.AutoApprove]: permittedLevel };
				consoleObservableLogger.debug(`setPermissionLevelForSession(sessionResource=${sessionResource},level=${level}): backendSession → ${backendSession}`);
				consoleObservableLogger.debug(`setPermissionLevelForSession(sessionResource=${sessionResource},level=${level}): permittedLevel → ${permittedLevel}`);
				const workingDirectory = getAgentHostWorkingDirectory(sessionResource);
				if (isUntitledChatSession(sessionResource)) {
					consoleObservableLogger.debug(`setPermissionLevelForSession(sessionResource=${sessionResource},level=${level}): workingDirectory → ${workingDirectory}`);
					await agentHostProvisionalService.applyConfigChange(sessionResource, backendSession.scheme, workingDirectory, partial);
					return;
				}

				agentHostService.dispatch(backendSession.toString(), {
					type: ActionType.SessionConfigChanged,
					config: partial,
				});
				const nextConfig = { ...(readAgentHostConfigValues(backendSession) ?? {}), ...partial };
				consoleObservableLogger.debug(`setPermissionLevelForSession(sessionResource=${sessionResource},level=${level}): nextConfig → ${nextConfig}`);
				void agentHostProvisionalService.refreshResolvedConfig(sessionResource, backendSession.scheme, workingDirectory, nextConfig);
				return;
			}

			const widget = chatWidgetService.getWidgetBySessionResource(sessionResource) ?? chatWidgetService.lastFocusedWidget;
			consoleObservableLogger.debug(`setPermissionLevelForSession(sessionResource=${sessionResource},level=${level}): widget → ${widget}`);
			if (widget) {
				widget.input.setPermissionLevel(level);
			}
			consoleObservableLogger.debug(`<<< Exiting setPermissionLevelForSession(sessionResource=${sessionResource},level=${level})`);
		};
		const autoApprovePolicyValue = configurationService.inspect<boolean>(ChatConfiguration.GlobalAutoApprove).policyValue;
		consoleObservableLogger.debug(`constructor(slashCommandService=${slashCommandService},commandService=${commandService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},agentSessionsService=${agentSessionsService},chatService=${chatService},configurationService=${configurationService},chatWidgetService=${chatWidgetService},agentHostService=${agentHostService},agentHostProvisionalService=${agentHostProvisionalService},agentHostWorkingDirectoryResolver=${agentHostWorkingDirectoryResolver},workspaceContextService=${workspaceContextService},chatPetService=${chatPetService},environmentService=${environmentService}): autoApprovePolicyValue → ${autoApprovePolicyValue}`);
		if (autoApprovePolicyValue !== false) {
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'autoApprove',
				detail: nls.localize('autoApprove', "Set permissions to bypass approvals"),
				sortText: 'z1_autoApprove',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.AutoApprove);
			}));
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'disableAutoApprove',
				detail: nls.localize('disableAutoApprove', "Set permissions back to default"),
				sortText: 'z1_disableAutoApprove',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.Default);
			}));
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'yolo',
				detail: nls.localize('yolo', "Set permissions to bypass approvals"),
				sortText: 'z1_yolo',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.AutoApprove);
			}));
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'disableYolo',
				detail: nls.localize('disableYolo', "Set permissions back to default"),
				sortText: 'z1_disableYolo',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.Default);
			}));
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'autopilot',
				detail: nls.localize('autopilot', "Set permissions to autopilot mode"),
				sortText: 'z1_autopilot',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.Autopilot);
			}));
			this._store.add(slashCommandService.registerSlashCommand({
				command: 'exitAutopilot',
				detail: nls.localize('exitAutopilot', "Set permissions back to default"),
				sortText: 'z1_exitAutopilot',
				executeImmediately: true,
				silent: true,
				locations: [ChatAgentLocation.Chat],
				sessionTypes: [SessionType.Local, SessionType.CopilotCLI],
			}, async (_prompt, _progress, _history, _location, sessionResource) => {
				await setPermissionLevelForSession(sessionResource, ChatPermissionLevel.Default);
			}));
		}
		this._store.add(slashCommandService.registerSlashCommand({
			command: 'help',
			detail: '',
			sortText: 'z1_help',
			executeImmediately: true,
			locations: [ChatAgentLocation.Chat],
			modes: [ChatModeKind.Ask],
			sessionTypes: [SessionType.Local],
		}, async (prompt, progress, _history, _location, sessionResource) => {
			const defaultAgent = chatAgentService.getDefaultAgent(ChatAgentLocation.Chat);
			consoleObservableLogger.debug(`constructor(slashCommandService=${slashCommandService},commandService=${commandService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},agentSessionsService=${agentSessionsService},chatService=${chatService},configurationService=${configurationService},chatWidgetService=${chatWidgetService},agentHostService=${agentHostService},agentHostProvisionalService=${agentHostProvisionalService},agentHostWorkingDirectoryResolver=${agentHostWorkingDirectoryResolver},workspaceContextService=${workspaceContextService},chatPetService=${chatPetService},environmentService=${environmentService}): defaultAgent → ${defaultAgent}`);
			const agents = chatAgentService.getAgents();
			consoleObservableLogger.debug(`constructor(slashCommandService=${slashCommandService},commandService=${commandService},chatAgentService=${chatAgentService},instantiationService=${instantiationService},agentSessionsService=${agentSessionsService},chatService=${chatService},configurationService=${configurationService},chatWidgetService=${chatWidgetService},agentHostService=${agentHostService},agentHostProvisionalService=${agentHostProvisionalService},agentHostWorkingDirectoryResolver=${agentHostWorkingDirectoryResolver},workspaceContextService=${workspaceContextService},chatPetService=${chatPetService},environmentService=${environmentService}): agents → ${agents}`);

			// Report prefix
			if (defaultAgent?.metadata.helpTextPrefix) {
				if (isMarkdownString(defaultAgent.metadata.helpTextPrefix)) {
					progress.report({ content: defaultAgent.metadata.helpTextPrefix, kind: 'markdownContent' });
				} else {
					progress.report({ content: new MarkdownString(defaultAgent.metadata.helpTextPrefix), kind: 'markdownContent' });
				}
				progress.report({ content: new MarkdownString('\n\n'), kind: 'markdownContent' });
			}

			// Report agent list
			const agentText = (await Promise.all(agents
				.filter(a => !a.isDefault && !a.isCore)
				.filter(a => a.locations.includes(ChatAgentLocation.Chat))
				.map(async a => {
					const description = a.description ? `- ${a.description}` : '';
					const agentMarkdown = instantiationService.invokeFunction(accessor => agentToMarkdown(a, sessionResource, true, accessor));
					const agentLine = `- ${agentMarkdown} ${description}`;
					const commandText = a.slashCommands.map(c => {
						const description = c.description ? `- ${c.description}` : '';
						return `\t* ${agentSlashCommandToMarkdown(a, c, sessionResource)} ${description}`;
					}).join('\n');

					return (agentLine + '\n' + commandText).trim();
				}))).join('\n');
			progress.report({ content: new MarkdownString(agentText, { isTrusted: { enabledCommands: [ChatSubmitAction.ID] } }), kind: 'markdownContent' });

			// Report help text ending
			if (defaultAgent?.metadata.helpTextPostfix) {
				progress.report({ content: new MarkdownString('\n\n'), kind: 'markdownContent' });
				if (isMarkdownString(defaultAgent.metadata.helpTextPostfix)) {
					progress.report({ content: defaultAgent.metadata.helpTextPostfix, kind: 'markdownContent' });
				} else {
					progress.report({ content: new MarkdownString(defaultAgent.metadata.helpTextPostfix), kind: 'markdownContent' });
				}
			}

			// Without this, the response will be done before it renders and so it will not stream. This ensures that if the response starts
			// rendering during the next 200ms, then it will be streamed. Once it starts streaming, the whole response streams even after
			// it has received all response data has been received.
			await timeout(200);
		}));
	}
}

/**
 * Registers slash commands declared by chat session providers via
 * {@link IChatSessionProviderOptionItem.slashCommand}. Each slash command is
 * scoped to its contributing session type via a `chatSessionType == X` `when`
 * clause, executes immediately, and updates the session option corresponding
 * to its declaring item — so e.g. `/yolo` switches the active permission mode
 * without sending a chat request.
 */
export class ChatSessionOptionSlashCommandsContribution extends Disposable {

	static readonly ID = 'workbench.contrib.chatSessionOptionSlashCommands';

	private readonly _registrationsByType = this._register(new DisposableMap<string>());

	constructor(
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IChatSlashCommandService private readonly slashCommandService: IChatSlashCommandService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(chatSessionsService=${chatSessionsService},slashCommandService=${slashCommandService},logService=${logService})`);

		this._register(this.chatSessionsService.onDidChangeOptionGroups(chatSessionType => {
			this.refreshForSessionType(chatSessionType);
			consoleObservableLogger.debug(`<<< Exiting constructor(chatSessionsService=${chatSessionsService},slashCommandService=${slashCommandService},logService=${logService})`);
		}));
	}

	private refreshForSessionType(chatSessionType: string): void {
		// Always tear down the previous registrations for this type before re-adding,
		// so renames / removals are honored.
		this._registrationsByType.deleteAndDispose(chatSessionType);

		const groups = this.chatSessionsService.getOptionGroupsForSessionType(chatSessionType);
		consoleObservableLogger.debug(`refreshForSessionType(chatSessionType=${chatSessionType}): groups → ${groups}`);
		if (!groups || groups.length === 0) {
			consoleObservableLogger.debug(`>>> Entering refreshForSessionType(chatSessionType=${chatSessionType})`);
			consoleObservableLogger.debug(`<<< Exiting refreshForSessionType(chatSessionType=${chatSessionType})`);
			return;
		}

		const store = new DisposableStore();
		consoleObservableLogger.debug(`refreshForSessionType(chatSessionType=${chatSessionType}): store → ${store}`);
		const seen = new Set<string>();
		consoleObservableLogger.debug(`refreshForSessionType(chatSessionType=${chatSessionType}): seen → ${seen}`);

		for (const group of groups) {
			for (const item of group.items) {
				const name = item.slashCommand?.trim();
				consoleObservableLogger.debug(`refreshForSessionType(chatSessionType=${chatSessionType}): name → ${name}`);
				if (!name) {
					continue;
				}
				if (seen.has(name)) {
					this.logService.warn(`[ChatSessionOptionSlashCommands] Skipping duplicate slash command '${name}' contributed by session type '${chatSessionType}'.`);
					continue;
				}
				if (this.slashCommandService.hasCommand(name, chatSessionType)) {
					this.logService.warn(`[ChatSessionOptionSlashCommands] Slash command '${name}' contributed by session type '${chatSessionType}' is already registered; skipping.`);
					continue;
				}
				seen.add(name);
				store.add(this.registerOne(chatSessionType, group, item, name));
			}
		}

		if (store.isDisposed || seen.size === 0) {
			store.dispose();
			return;
		}
		this._registrationsByType.set(chatSessionType, store);
	}

	private registerOne(
		chatSessionType: string,
		group: IChatSessionProviderOptionGroup,
		item: IChatSessionProviderOptionItem,
		name: string
	) {
		consoleObservableLogger.debug(`>>> Entering registerOne(chatSessionType=${chatSessionType},group=${group},item=${item},name=${name})`);
		return this.slashCommandService.registerSlashCommand({
			command: name,
			detail: item.description ?? nls.localize('chatSessionOption.slashCommand.detail', "Switch to '{0}'", item.name),
			sortText: `z1_${name}`,
			executeImmediately: true,
			silent: true,
			locations: [ChatAgentLocation.Chat],
			sessionTypes: [chatSessionType],
		}, async (_prompt, _progress, _history, _location, sessionResource) => {
			consoleObservableLogger.debug(`<<< Exiting registerOne(chatSessionType=${chatSessionType},group=${group},item=${item},name=${name})`);
			if (!sessionResource) {
				return;
			}
			this.chatSessionsService.setSessionOption(sessionResource, group.id, item);
		});
	}
}
