consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken, CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ConfirmationOptionKind } from '../../../../platform/agentHost/common/state/protocol/channels-chat/state.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../workbench/common/contributions.js';
import { ChatContextKeys } from '../../../../workbench/contrib/chat/common/actions/chatContextKeys.js';
import { AutomationInterval, AutomationTarget, AutomationWorkspaceIsolation, IAutomationDescriptor, IAutomationRun, IAutomationSchedule } from '../../../../workbench/contrib/chat/common/automations/automation.js';
import { IAutomationRunDispatch, IAutomationRunner } from '../../../../workbench/contrib/chat/common/automations/automationRunner.js';
import { type AutomationMutationGuard, ConfigureAutomationToolReferenceName, IAutomationService, ICreateAutomationOptions, IUpdateAutomationOptions, serializeAutomationEditableState } from '../../../../workbench/contrib/chat/common/automations/automationService.js';
import { ChatAutomationsEnabledContext, CHAT_AUTOMATIONS_ENABLED_SETTING } from '../../../../workbench/contrib/chat/common/automations/automationsEnabled.js';
import { IChatAutomationConfiguredData } from '../../../../workbench/contrib/chat/common/chatService/chatService.js';
import { ChatModeKind, ChatPermissionLevel } from '../../../../workbench/contrib/chat/common/constants.js';
import { CountTokensCallback, ILanguageModelToolsService, IPreparedToolInvocation, IToolData, IToolImpl, IToolInvocation, IToolInvocationPreparationContext, IToolResult, ToolDataSource, ToolProgress } from '../../../../workbench/contrib/chat/common/tools/languageModelToolsService.js';
import { ISession } from '../../../services/sessions/common/session.js';
import { IProviderSessionType, ISessionsManagementService } from '../../../services/sessions/common/sessionsManagement.js';

export const ListAutomationsToolId = 'vscode_listAutomations';
export const ConfigureAutomationToolId = 'vscode_configureAutomation';
export const RunAutomationToolId = 'vscode_runAutomation';
export const DeleteAutomationToolId = 'vscode_deleteAutomation';

const automationToolWhen = ContextKeyExpr.and(ChatContextKeys.enabled, ChatAutomationsEnabledContext);
const deleteAutomationConfirmationId = 'delete';
const manualRunLeaderWindowId = 0;
const automationIntervals: readonly AutomationInterval[] = ['manual', 'hourly', 'daily', 'weekly'];
const automationIsolationKinds: readonly AutomationWorkspaceIsolation['kind'][] = ['default', 'folder', 'worktree'];
const chatModes: readonly ChatModeKind[] = [ChatModeKind.Agent, ChatModeKind.Ask, ChatModeKind.Edit];
const chatPermissionLevels: readonly ChatPermissionLevel[] = [ChatPermissionLevel.Default, ChatPermissionLevel.Assisted, ChatPermissionLevel.AutoApprove, ChatPermissionLevel.Autopilot];

interface IAutomationToolOutput {
	readonly id: string;
	readonly name: string;
	readonly prompt: string;
	readonly schedule: IAutomationSchedule;
	readonly target:
	| {
		readonly kind: 'workspace';
		readonly folderUri: string;
		readonly providerId: string | null;
		readonly sessionTypeId: string | null;
		readonly isolation: AutomationWorkspaceIsolation;
	}
	| {
		readonly kind: 'quickChat';
		readonly providerId: string;
		readonly sessionTypeId: string;
	};
	readonly modelId: string | null;
	readonly mode: string | null;
	readonly permissionLevel: string | null;
	readonly enabled: boolean;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly lastRunAt: string | null;
	readonly nextRunAt: string | null;
}

type IAutomationProposal =
	| {
		readonly kind: 'create';
		readonly existing: undefined;
		readonly initialValues: ICreateAutomationOptions;
		readonly validateTargetAvailability: boolean;
	}
	| {
		readonly kind: 'update';
		readonly existing: IAutomationDescriptor;
		readonly initialValues: IUpdateAutomationOptions;
		readonly validateTargetAvailability: boolean;
	};

class AutomationToolInputError extends Error { }

class AutomationToolMutationBlockedError extends Error {
	constructor(readonly result: IToolResult) {
		super('Automation mutation blocked');
		consoleObservableLogger.debug(`>>> Entering constructor(IToolResult=${IToolResult})`);
		consoleObservableLogger.debug(`<<< Exiting constructor(IToolResult=${IToolResult})`);
	}
}

export class ListAutomationsTool implements IToolImpl {

	constructor(
		@IAutomationService private readonly automationService: IAutomationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) { }

	getToolData(): IToolData {
		consoleObservableLogger.debug('>>> Entering getToolData()');
		consoleObservableLogger.debug('<<< Exiting getToolData()');
		return {
			id: ListAutomationsToolId,
			toolReferenceName: 'listAutomations',
			canBeReferencedInPrompt: false,
			icon: Codicon.watch,
			displayName: localize('automation.tool.list.displayName', "List Automations"),
			userDescription: localize('automation.tool.list.userDescription', "List scheduled agent automations"),
			modelDescription: 'List all configured scheduled automations and their stable IDs, editable fields, targets, and timing metadata. Use this before configureAutomation, runAutomation, or deleteAutomation when acting on an existing automation. This tool never changes automation state.',
			source: ToolDataSource.Internal,
			when: automationToolWhen,
			runsInWorkspace: false,
			inputSchema: {
				type: 'object',
				properties: {},
				additionalProperties: false,
			},
		};
	}

	async prepareToolInvocation(_context: IToolInvocationPreparationContext, _token: CancellationToken): Promise<IPreparedToolInvocation> {
		return {
			invocationMessage: localize('automation.tool.list.invocationMessage', "Reading automations"),
			pastTenseMessage: localize('automation.tool.list.pastTenseMessage', "Read automations"),
		};
	}

	async invoke(_invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, _token: CancellationToken): Promise<IToolResult> {
		if (!isAutomationsEnabled(this.configurationService)) {
			return automationToolError('Automations are disabled.');
		}

		const automations = this.automationService.automations.get().map(toAutomationToolOutput);
		const result = automationToolResult(JSON.stringify({ automations }, undefined, 2));
		result.toolResultMessage = automations.length === 1
			? localize('automation.tool.list.result.singular', "Listed 1 automation")
			: localize('automation.tool.list.result.plural', "Listed {0} automations", automations.length);
		return result;
	}
}

export class RunAutomationTool implements IToolImpl {

	constructor(
		@IAutomationService private readonly automationService: IAutomationService,
		@IAutomationRunner private readonly automationRunner: IAutomationRunner,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) { }

	getToolData(): IToolData {
		return {
			id: RunAutomationToolId,
			toolReferenceName: 'runAutomation',
			canBeReferencedInPrompt: false,
			icon: Codicon.play,
			displayName: localize('automation.tool.run.displayName', "Run Automation"),
			userDescription: localize('automation.tool.run.userDescription', "Run a configured agent automation now"),
			modelDescription: 'Run a configured automation immediately by stable ID. Call listAutomations first to obtain the current ID. This starts a fresh agent session in the background using the saved prompt, target, model, mode, and permission level, even when scheduled runs are disabled. The tool returns after session dispatch commits; do not run it again unless the user asks.',
			source: ToolDataSource.Internal,
			when: automationToolWhen,
			runsInWorkspace: false,
			inputSchema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					automationId: {
						type: 'string',
						description: 'Stable automation ID from listAutomations.',
					},
				},
				required: ['automationId'],
			},
		};
	}

	async prepareToolInvocation(context: IToolInvocationPreparationContext, _token: CancellationToken): Promise<IPreparedToolInvocation> {
		if (!isAutomationsEnabled(this.configurationService)) {
			throw new AutomationToolInputError('Automations are disabled.');
		}
		const automation = resolveAutomationInput(this.automationService, context.parameters, 'runAutomation');
		const activeRun = this.automationService.getActiveRunFor(automation.id);
		if (activeRun) {
			return {
				invocationMessage: localize('automation.tool.run.alreadyRunning', "Automation {0} is already running", automation.name),
				pastTenseMessage: localize('automation.tool.run.wasAlreadyRunning', "Automation {0} was already running", automation.name),
			};
		}
		return {
			invocationMessage: localize('automation.tool.run.invocationMessage', "Running automation {0}", automation.name),
			pastTenseMessage: localize('automation.tool.run.pastTenseMessage', "Started automation {0}", automation.name),
			confirmationMessages: {
				title: localize('automation.tool.run.confirmationTitle', "Run Automation?"),
				message: new MarkdownString(localize(
					'automation.tool.run.confirmationMessage',
					"Run **{0}** (`{1}`) now? This starts a new agent session using the automation's configured prompt and permissions.",
					automation.name,
					automation.id,
				)),
			},
		};
	}

	async invoke(invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		if (!isAutomationsEnabled(this.configurationService)) {
			return automationToolError('Automations are disabled.');
		}
		if (token.isCancellationRequested) {
			return automationRunCancelled();
		}

		let automation: IAutomationDescriptor;
		try {
			automation = resolveAutomationInput(this.automationService, invocation.parameters, 'runAutomation');
		} catch (error) {
			if (error instanceof AutomationToolInputError) {
				return automationToolError(error.message);
			}
			throw error;
		}

		const dispatchCancellation = new CancellationTokenSource(token);
		const operation = this.automationRunner.runOnce(automation, 'manual', manualRunLeaderWindowId, dispatchCancellation.token);
		let dispatch: IAutomationRunDispatch;
		try {
			dispatch = await operation.whenDispatched;
		} finally {
			dispatchCancellation.dispose();
		}

		if (dispatch.kind === 'alreadyRunning') {
			return automationAlreadyRunning(automation, dispatch.activeRun);
		}
		if (dispatch.kind === 'notStarted') {
			return automationNotStarted(automation, dispatch);
		}

		const result = automationToolResult(JSON.stringify({
			status: 'started',
			automation: { id: automation.id, name: automation.name },
			run: {
				id: dispatch.run.id,
				status: dispatch.run.status,
				sessionResource: dispatch.sessionResource.toString(),
			},
		}, undefined, 2));
		result.toolResultMessage = localize('automation.tool.run.started', "Started automation {0}", automation.name);
		consoleObservableLogger.debug(`>>> Entering automationToolResult(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting automationToolResult(value=${value})`);
		return result;
	}
}

export class DeleteAutomationTool implements IToolImpl {

	constructor(
		@IAutomationService private readonly automationService: IAutomationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) { }

	getToolData(): IToolData {
		return {
			id: DeleteAutomationToolId,
			toolReferenceName: 'deleteAutomation',
			canBeReferencedInPrompt: false,
			icon: Codicon.trash,
			displayName: localize('automation.tool.delete.displayName', "Delete Automation"),
			userDescription: localize('automation.tool.delete.userDescription', "Delete a scheduled agent automation"),
			modelDescription: 'Delete an automation by stable ID. Call listAutomations first to obtain the current ID. The current approval policy may approve the action automatically; otherwise the user is shown a Delete/Cancel confirmation.',
			source: ToolDataSource.Internal,
			when: automationToolWhen,
			runsInWorkspace: false,
			inputSchema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					automationId: {
						type: 'string',
						description: 'Stable automation ID from listAutomations.',
					},
				},
				required: ['automationId'],
			},
		};
	}

	async prepareToolInvocation(context: IToolInvocationPreparationContext, _token: CancellationToken): Promise<IPreparedToolInvocation> {
		if (!isAutomationsEnabled(this.configurationService)) {
			throw new AutomationToolInputError('Automations are disabled.');
		}
		const automation = resolveAutomationInput(this.automationService, context.parameters, 'deleteAutomation');
		return {
			invocationMessage: localize('automation.tool.delete.invocationMessage', "Deleting automation {0}", automation.name),
			pastTenseMessage: localize('automation.tool.delete.pastTenseMessage', "Deleted automation {0}", automation.name),
			confirmationMessages: {
				title: localize('automation.tool.delete.confirmationTitle', "Delete Automation?"),
				message: new MarkdownString(localize(
					'automation.tool.delete.confirmationMessage',
					"Delete **{0}** (`{1}`)? Its saved configuration and run history will be permanently removed. Runs already in flight will continue.",
					automation.name,
					automation.id,
				)),
				customOptions: [
					{ id: deleteAutomationConfirmationId, label: localize('automation.tool.delete.confirm', "Delete"), kind: ConfirmationOptionKind.Approve },
					{ id: 'cancel', label: localize('automation.tool.delete.cancel', "Cancel"), kind: ConfirmationOptionKind.Deny },
				],
			},
		};
	}

	async invoke(invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		if (!isAutomationsEnabled(this.configurationService)) {
			return automationToolError('Automations are disabled.');
		}
		if (token.isCancellationRequested) {
			return automationDeleteCancelled();
		}

		let automation: IAutomationDescriptor;
		try {
			automation = resolveAutomationInput(this.automationService, invocation.parameters, 'deleteAutomation');
		} catch (error) {
			if (error instanceof AutomationToolInputError) {
				return automationToolError(error.message);
			}
			throw error;
		}

		if (invocation.selectedCustomButton !== undefined && invocation.selectedCustomButton !== deleteAutomationConfirmationId) {
			return automationDeleteCancelled();
		}

		try {
			await this.automationService.deleteAutomation(automation.id, this.createMutationGuard(token));
		} catch (error) {
			if (error instanceof AutomationToolMutationBlockedError) {
				return error.result;
			}
			throw error;
		}
		const result = automationToolResult(JSON.stringify({
			status: 'deleted',
			automation: { id: automation.id, name: automation.name },
		}));
		result.toolResultMessage = localize('automation.tool.delete.deleted', "Deleted automation {0}", automation.name);
		return result;
	}

	private createMutationGuard(token: CancellationToken): AutomationMutationGuard {
		return () => {
			if (!isAutomationsEnabled(this.configurationService)) {
				throw new AutomationToolMutationBlockedError(automationToolError('Automations are disabled.'));
			}
			if (token.isCancellationRequested) {
				consoleObservableLogger.debug(`<<< Exiting createMutationGuard(token=<redacted>)`);
				throw new AutomationToolMutationBlockedError(automationDeleteCancelled());
			}
		};
	}

}

export class ConfigureAutomationTool implements IToolImpl {

	constructor(
		@IAutomationService private readonly automationService: IAutomationService,
		@ISessionsManagementService private readonly sessionsManagementService: ISessionsManagementService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) { }

	getToolData(): IToolData {
		return {
			id: ConfigureAutomationToolId,
			toolReferenceName: ConfigureAutomationToolReferenceName,
			canBeReferencedInPrompt: false,
			icon: Codicon.watch,
			displayName: localize('automation.tool.configure.displayName', "Configure Automation"),
			userDescription: localize('automation.tool.configure.userDescription', "Create or update an automation"),
			modelDescription: `Create or update a scheduled automation.

Omit "automationId" to create an automation; "name", "prompt", and "schedule.interval" are then required. If "target" is omitted, the automation targets the current Agents window session.
Include "automationId" to update an existing automation, and only provide fields that should change. Call listAutomations first to obtain the stable ID and current values.
The change uses the current tool-approval policy. When approval is required, the user sees a normal tool confirmation. If the user cancels or denies the request, do not retry unless they ask you to.`,
			source: ToolDataSource.Internal,
			when: automationToolWhen,
			runsInWorkspace: false,
			inputSchema: {
				type: 'object',
				additionalProperties: false,
				properties: {
					automationId: {
						type: 'string',
						description: 'Stable automation ID from listAutomations. Omit to create a new automation.',
					},
					name: {
						type: 'string',
						description: 'Automation name. Required when creating.',
					},
					prompt: {
						type: 'string',
						description: 'Prompt sent when the automation runs. Required when creating.',
					},
					schedule: {
						type: 'object',
						additionalProperties: false,
						description: 'Schedule proposal. Required when creating. Omitted fields preserve existing values when updating; create defaults are 09:00 Monday.',
						properties: {
							interval: {
								type: 'string',
								enum: [...automationIntervals],
								description: 'manual, hourly, daily, or weekly.',
							},
							scheduleHour: {
								type: 'integer',
								minimum: 0,
								maximum: 23,
								description: 'Local hour, used for daily and weekly schedules.',
							},
							scheduleMinute: {
								type: 'integer',
								minimum: 0,
								maximum: 59,
								description: 'Local minute, used for daily and weekly schedules.',
							},
							scheduleDay: {
								type: 'integer',
								minimum: 0,
								maximum: 6,
								description: 'Day of week for weekly schedules: 0 is Sunday and 6 is Saturday.',
							},
						},
					},
					target: {
						type: 'object',
						additionalProperties: false,
						description: 'Run target. Omit when creating to use the current session, or omit when updating to preserve the existing target.',
						properties: {
							kind: {
								type: 'string',
								enum: ['currentSession', 'workspace', 'quickChat'],
							},
							folderUri: {
								type: 'string',
								description: 'Full workspace URI for a workspace target.',
							},
							providerId: {
								type: 'string',
								description: 'Sessions provider ID.',
							},
							sessionTypeId: {
								type: 'string',
								description: 'Sessions provider session-type ID.',
							},
							isolation: {
								type: 'string',
								enum: [...automationIsolationKinds],
								description: 'Workspace isolation: default, folder, or worktree.',
							},
							branch: {
								type: 'string',
								description: 'Base branch, required for worktree isolation.',
							},
						},
						required: ['kind'],
					},
					modelId: {
						type: ['string', 'null'],
						description: 'Language model ID, or null to use the provider default.',
					},
					mode: {
						enum: [...chatModes, null],
						description: 'Chat mode, or null to use the provider default.',
					},
					permissionLevel: {
						enum: [...chatPermissionLevels, null],
						description: 'Permission level, or null to use the provider default.',
					},
					enabled: {
						type: 'boolean',
						description: 'Whether scheduled runs are enabled. Defaults to true when creating.',
					},
				},
			},
		};
	}

	async prepareToolInvocation(context: IToolInvocationPreparationContext, _token: CancellationToken): Promise<IPreparedToolInvocation> {
		if (!isAutomationsEnabled(this.configurationService)) {
			throw new AutomationToolInputError('Automations are disabled.');
		}
		const proposal = this.parseProposal(context.parameters, context.chatSessionResource);
		const isUpdate = proposal.kind === 'update';
		return {
			invocationMessage: isUpdate
				? localize('automation.tool.configure.update.invocationMessage', "Configuring automation")
				: localize('automation.tool.configure.create.invocationMessage', "Configuring a new automation"),
			pastTenseMessage: isUpdate
				? localize('automation.tool.configure.update.pastTenseMessage', "Configured automation")
				: localize('automation.tool.configure.create.pastTenseMessage', "Configured a new automation"),
			confirmationMessages: {
				title: isUpdate
					? localize('automation.tool.configure.update.confirmationTitle', "Update Automation?")
					: localize('automation.tool.configure.create.confirmationTitle', "Create Automation?"),
				message: isUpdate
					? new MarkdownString(localize(
						'automation.tool.configure.update.confirmationMessage',
						"Apply the proposed changes to **{0}** (`{1}`)?",
						proposal.existing.name,
						proposal.existing.id,
					))
					: new MarkdownString(localize(
						'automation.tool.configure.create.confirmationMessage',
						"Create the automation **{0}**?",
						proposal.initialValues.name,
					)),
			},
			toolSpecificData: proposal.kind === 'update'
				? {
					kind: 'automationConfiguration',
					expectedAutomationId: proposal.existing.id,
					expectedEditableState: serializeAutomationEditableState(proposal.existing),
				}
				: undefined,
		};
	}

	async invoke(invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		if (!isAutomationsEnabled(this.configurationService)) {
			return automationToolError('Automations are disabled.');
		}
		if (token.isCancellationRequested) {
			return automationToolCancelled();
		}

		let proposal: IAutomationProposal;
		try {
			proposal = this.parseProposal(invocation.parameters, invocation.context?.sessionResource);
		} catch (error) {
			if (error instanceof AutomationToolInputError) {
				return automationToolError(error.message);
			}
			throw error;
		}

		try {
			if (proposal.kind === 'create') {
				const target = proposal.validateTargetAvailability
					? this.resolveAvailableTarget(proposal.initialValues.target)
					: proposal.initialValues.target;
				return await this.applyCreate({ ...proposal.initialValues, target }, token);
			}

			const target = proposal.initialValues.target
				? proposal.validateTargetAvailability
					? this.resolveAvailableTarget(proposal.initialValues.target)
					: proposal.initialValues.target
				: undefined;
			const patch = target ? { ...proposal.initialValues, target } : proposal.initialValues;
			const prepared = invocation.toolSpecificData?.kind === 'automationConfiguration'
				? invocation.toolSpecificData
				: undefined;
			if (prepared && (prepared.expectedAutomationId !== proposal.existing.id || prepared.expectedEditableState !== serializeAutomationEditableState(proposal.existing))) {
				return automationToolError(`Automation "${proposal.existing.id}" changed before the update was applied. Call listAutomations to refresh it before proposing new changes. No changes were made.`);
			}
			return await this.applyUpdate(proposal.existing, patch, token);
		} catch (error) {
			if (error instanceof AutomationToolMutationBlockedError) {
				return error.result;
			}
			if (error instanceof AutomationToolInputError) {
				return automationToolError(error.message);
			}
			throw error;
		}
	}

	private async applyCreate(options: ICreateAutomationOptions, token: CancellationToken): Promise<IToolResult> {
		const blocked = this.getMutationBlockedResult(token);
		if (blocked) {
			return blocked;
		}
		const created = await this.automationService.createAutomation(options, this.createMutationGuard(token));
		const result = automationToolResult(JSON.stringify({ status: 'created', automation: toAutomationToolOutput(created) }, undefined, 2));
		result.toolSpecificData = toAutomationConfiguredData(created, 'created');
		result.toolResultMessage = localize('automation.tool.configure.created', "Created automation {0}", created.name);
		return result;
	}

	private async applyUpdate(existing: IAutomationDescriptor, patch: IUpdateAutomationOptions, token: CancellationToken): Promise<IToolResult> {
		const blocked = this.getMutationBlockedResult(token);
		if (blocked) {
			return blocked;
		}
		const updateResult = await this.automationService.updateAutomationIfUnchanged(existing.id, patch, existing, this.createMutationGuard(token));
		if (updateResult.kind === 'conflict' && !updateResult.current) {
			return automationToolError(`Automation "${existing.id}" was deleted before the update was applied. No changes were made.`);
		}
		if (updateResult.kind === 'conflict') {
			return automationToolError(`Automation "${existing.id}" changed before the update was applied. Call listAutomations to refresh it before proposing new changes. No changes were made.`);
		}
		const updated = updateResult.automation;
		const result = automationToolResult(JSON.stringify({ status: 'updated', automation: toAutomationToolOutput(updated) }, undefined, 2));
		result.toolSpecificData = toAutomationConfiguredData(updated, 'updated');
		result.toolResultMessage = localize('automation.tool.configure.updated', "Updated automation {0}", updated.name);
		return result;
	}

	private createMutationGuard(token: CancellationToken): AutomationMutationGuard {
		return () => {
			const blocked = this.getMutationBlockedResult(token);
			if (blocked) {
				throw new AutomationToolMutationBlockedError(blocked);
			}
		};
	}

	private getMutationBlockedResult(token: CancellationToken): IToolResult | undefined {
		if (!isAutomationsEnabled(this.configurationService)) {
			return automationToolError('Automations are disabled.');
		}
		if (token.isCancellationRequested) {
			return automationToolCancelled();
		}
		return undefined;
	}

	private resolveAvailableTarget(target: AutomationTarget): AutomationTarget {
		const candidates = target.kind === 'quickChat'
			? this.sessionsManagementService.getQuickChatSessionTypes()
			: this.sessionsManagementService.getSessionTypesForFolder(target.folderUri);
		const candidate = findSessionType(candidates, target.providerId, target.sessionTypeId);
		consoleObservableLogger.debug(`resolveAvailableTarget(target=${target}): candidates → ${candidates}`);
		consoleObservableLogger.debug(`resolveAvailableTarget(target=${target}): candidate → ${candidate}`);
		if (!candidate) {
			consoleObservableLogger.debug(`>>> Entering resolveAvailableTarget(target=${target})`);
			throw new AutomationToolInputError(target.kind === 'quickChat'
				? `The quick-chat target "${target.providerId}/${target.sessionTypeId}" is not available.`
				: 'The proposed workspace target is not available for the selected provider and session type.');
		}
		if (target.kind === 'workspace' && target.isolation.kind === 'worktree' && !candidate.sessionType.supportsWorktreeConfiguration) {
			throw new AutomationToolInputError(`Session type "${candidate.sessionType.id}" does not support worktree isolation.`);
		}
		return {
			...target,
			providerId: candidate.providerId,
			sessionTypeId: candidate.sessionType.id,
		};
	}

	private parseProposal(parameters: unknown, sessionResource: URI | undefined): IAutomationProposal {
		const rawInput = parameters;
		if (!isRecord(rawInput)) {
			consoleObservableLogger.debug(`>>> Entering parseProposal(parameters=${parameters},sessionResource=${sessionResource})`);
			consoleObservableLogger.debug(`<<< Exiting parseProposal(parameters=${parameters},sessionResource=${sessionResource})`);
			throw new AutomationToolInputError('configureAutomation input must be an object.');
		}
		const input = rawInput;
		assertKnownProperties(input, ['automationId', 'name', 'prompt', 'schedule', 'target', 'modelId', 'mode', 'permissionLevel', 'enabled'], 'configureAutomation input');

		const automationId = readOptionalNonEmptyString(input, 'automationId');
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): automationId → ${automationId}`);
		const existing = automationId ? this.automationService.getAutomation(automationId) : undefined;
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): existing → ${existing}`);
		if (automationId && !existing) {
			throw new AutomationToolInputError(`Automation "${automationId}" does not exist. Call listAutomations to refresh the available IDs.`);
		}

		const name = readOptionalRequiredText(input, 'name');
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): name → ${name}`);
		const prompt = readOptionalRequiredText(input, 'prompt');
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): prompt → ${prompt}`);
		if (!existing && name === undefined) {
			throw new AutomationToolInputError('"name" is required when creating an automation.');
		}
		if (!existing && prompt === undefined) {
			throw new AutomationToolInputError('"prompt" is required when creating an automation.');
		}

		const schedule = parseSchedule(input, existing?.schedule, !existing);
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): schedule → ${schedule}`);
		const currentTarget = this.getCurrentSessionTarget(sessionResource);
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): currentTarget → ${currentTarget}`);
		const target = parseTarget(input, existing, currentTarget);
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): target → ${target}`);
		const modelId = readOptionalNullableNonEmptyString(input, 'modelId');
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): modelId → ${modelId}`);
		const mode = readOptionalNullableEnum(input, 'mode', chatModes);
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): mode → ${mode}`);
		const permissionLevel = readOptionalNullableEnum(input, 'permissionLevel', chatPermissionLevels);
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): permissionLevel → ${permissionLevel}`);
		const enabled = readOptionalBoolean(input, 'enabled');
		consoleObservableLogger.debug(`parseProposal(parameters=${parameters},sessionResource=${sessionResource}): enabled → ${enabled}`);

		const proposedValues: IUpdateAutomationOptions = {
			...(name !== undefined ? { name } : {}),
			...(prompt !== undefined ? { prompt } : {}),
			...(schedule ? { schedule } : {}),
			...(target ? { target } : {}),
			...(modelId !== undefined ? { modelId } : {}),
			...(mode !== undefined ? { mode } : {}),
			...(permissionLevel !== undefined ? { permissionLevel } : {}),
			...(enabled !== undefined ? { enabled } : {}),
		};
		const validateTargetAvailability = input.target !== undefined
			&& !(isRecord(input.target) && input.target.kind === 'currentSession');
		if (existing) {
			return { kind: 'update', existing, initialValues: proposedValues, validateTargetAvailability };
		}
		if (!schedule) {
			throw new AutomationToolInputError('"schedule" is required when creating an automation.');
		}
		if (!target) {
			throw new AutomationToolInputError('A target could not be derived from the current session. Provide an explicit "target".');
		}
		const startTime: number = Date.now();
		if (name === undefined || prompt === undefined) {
			throw new Error('Automation create proposal is missing required values.');
		}
		return {
			kind: 'create',
			existing: undefined,
			initialValues: {
				name,
				prompt,
				schedule,
				target,
				...(modelId ? { modelId } : {}),
				...(mode ? { mode } : {}),
				...(permissionLevel ? { permissionLevel } : {}),
				...(enabled !== undefined ? { enabled } : {}),
			},
			validateTargetAvailability,
		};
	}

	private getCurrentSessionTarget(resource: URI | undefined): AutomationTarget | undefined {
		if (!resource) {
			consoleObservableLogger.debug(`>>> Entering getCurrentSessionTarget(resource=${resource})`);
			consoleObservableLogger.debug(`<<< Exiting getCurrentSessionTarget(resource=${resource})`);
			return undefined;
		}
		const session = this.sessionsManagementService.getSession(resource)
			?? this.sessionsManagementService.getSessionForChatResource(resource)?.session;
		consoleObservableLogger.debug(`getCurrentSessionTarget(resource=${resource}): session → ${session}`);
		return session ? automationTargetFromSession(session) : undefined;
	}
}

export class AutomationToolsContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'sessions.contrib.automationTools';

	constructor(
		@ILanguageModelToolsService toolsService: ILanguageModelToolsService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(toolsService=${toolsService},instantiationService=${instantiationService})`);

		const listTool = instantiationService.createInstance(ListAutomationsTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService}): listTool → ${listTool}`);
		const configureTool = instantiationService.createInstance(ConfigureAutomationTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService}): configureTool → ${configureTool}`);
		const runTool = instantiationService.createInstance(RunAutomationTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService}): runTool → ${runTool}`);
		const deleteTool = instantiationService.createInstance(DeleteAutomationTool);
		consoleObservableLogger.debug(`constructor(toolsService=${toolsService},instantiationService=${instantiationService}): deleteTool → ${deleteTool}`);
		this._register(toolsService.registerTool(listTool.getToolData(), listTool));
		this._register(toolsService.registerTool(configureTool.getToolData(), configureTool));
		this._register(toolsService.registerTool(runTool.getToolData(), runTool));
		this._register(toolsService.registerTool(deleteTool.getToolData(), deleteTool));
		consoleObservableLogger.debug(`<<< Exiting constructor(toolsService=${toolsService},instantiationService=${instantiationService})`);
	}
}

function isAutomationsEnabled(configurationService: IConfigurationService): boolean {
	consoleObservableLogger.debug(`>>> Entering isAutomationsEnabled(configurationService=${configurationService})`);
	consoleObservableLogger.debug(`<<< Exiting isAutomationsEnabled(configurationService=${configurationService})`);
	return configurationService.getValue<boolean>(CHAT_AUTOMATIONS_ENABLED_SETTING) === true;
}

function findSessionType(candidates: readonly IProviderSessionType[], providerId: string | undefined, sessionTypeId: string | undefined): IProviderSessionType | undefined {
	consoleObservableLogger.debug(`>>> Entering findSessionType(candidates=${candidates},providerId=${providerId},sessionTypeId=${sessionTypeId})`);
	consoleObservableLogger.debug(`<<< Exiting findSessionType(candidates=${candidates},providerId=${providerId},sessionTypeId=${sessionTypeId})`);
	return candidates.find(candidate =>
		(providerId === undefined || candidate.providerId === providerId)
		&& (sessionTypeId === undefined || candidate.sessionType.id === sessionTypeId));
}

function automationTargetFromSession(session: ISession): AutomationTarget | undefined {
	if (session.isQuickChat?.get() === true) {
		consoleObservableLogger.debug(`>>> Entering automationTargetFromSession(session=${session})`);
		return {
			kind: 'quickChat',
			providerId: session.providerId,
			sessionTypeId: session.sessionType,
		};
	}
	const workspace = session.workspace.get();
	consoleObservableLogger.debug(`automationTargetFromSession(session=${session}): workspace → ${workspace}`);
	return workspace ? {
		kind: 'workspace',
		folderUri: workspace.uri,
		providerId: session.providerId,
		sessionTypeId: session.sessionType,
		isolation: { kind: 'default' },
	} : undefined;
}

function parseSchedule(input: Record<string, unknown>, existing: IAutomationSchedule | undefined, required: boolean): IAutomationSchedule | undefined {
	const value = readOptionalObject(input, 'schedule');
	consoleObservableLogger.debug(`parseSchedule(input=${input},existing=${existing},required=${required}): value → ${value}`);
	if (!value) {
		consoleObservableLogger.debug(`>>> Entering parseSchedule(input=${input},existing=${existing},required=${required})`);
		if (required) {
			throw new AutomationToolInputError('"schedule" is required when creating an automation.');
		}
		consoleObservableLogger.debug(`<<< Exiting parseSchedule(input=${input},existing=${existing},required=${required})`);
		return undefined;
	}

	assertKnownProperties(value, ['interval', 'scheduleHour', 'scheduleMinute', 'scheduleDay'], '"schedule"');
	const interval = readOptionalEnum(value, 'interval', automationIntervals) ?? existing?.interval;
	consoleObservableLogger.debug(`parseSchedule(input=${input},existing=${existing},required=${required}): interval → ${interval}`);
	if (!interval) {
		throw new AutomationToolInputError('"schedule.interval" is required when creating an automation.');
	}
	const scheduleHour = readOptionalInteger(value, 'scheduleHour', 0, 23) ?? existing?.scheduleHour ?? 9;
	consoleObservableLogger.debug(`parseSchedule(input=${input},existing=${existing},required=${required}): scheduleHour → ${scheduleHour}`);
	const scheduleMinute = readOptionalInteger(value, 'scheduleMinute', 0, 59) ?? existing?.scheduleMinute ?? 0;
	consoleObservableLogger.debug(`parseSchedule(input=${input},existing=${existing},required=${required}): scheduleMinute → ${scheduleMinute}`);
	const scheduleDay = readOptionalInteger(value, 'scheduleDay', 0, 6) ?? existing?.scheduleDay ?? 1;
	consoleObservableLogger.debug(`parseSchedule(input=${input},existing=${existing},required=${required}): scheduleDay → ${scheduleDay}`);

	return { interval, scheduleHour, scheduleMinute, scheduleDay };
}

function parseTarget(input: Record<string, unknown>, existing: IAutomationDescriptor | undefined, currentTarget: AutomationTarget | undefined): AutomationTarget | undefined {
	const value = readOptionalObject(input, 'target');
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): value → ${value}`);
	if (!value) {
		consoleObservableLogger.debug(`>>> Entering parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget})`);
		return existing ? undefined : currentTarget;
	}

	assertKnownProperties(value, ['kind', 'folderUri', 'providerId', 'sessionTypeId', 'isolation', 'branch'], '"target"');
	const kind = readRequiredEnum(value, 'kind', ['currentSession', 'workspace', 'quickChat'] as const);
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): kind → ${kind}`);
	if (kind === 'currentSession') {
		assertPropertiesAbsent(value, ['folderUri', 'providerId', 'sessionTypeId', 'isolation', 'branch'], 'A currentSession target');
		if (!currentTarget) {
			throw new AutomationToolInputError('The current session does not have a resolved automation target.');
		}
		return currentTarget;
	}

	if (kind === 'quickChat') {
		assertPropertiesAbsent(value, ['folderUri', 'isolation', 'branch'], 'A quickChat target');
		const existingTarget = existing?.target.kind === 'quickChat' ? existing.target : undefined;
		const providerId = readOptionalNonEmptyString(value, 'providerId') ?? existingTarget?.providerId ?? currentTarget?.providerId;
		const sessionTypeId = readOptionalNonEmptyString(value, 'sessionTypeId') ?? existingTarget?.sessionTypeId ?? currentTarget?.sessionTypeId;
		if (!providerId || !sessionTypeId) {
			throw new AutomationToolInputError('A quickChat target requires "providerId" and "sessionTypeId".');
		}
		return { kind: 'quickChat', providerId, sessionTypeId };
	}

	const existingTarget = existing?.target.kind === 'workspace' ? existing.target : undefined;
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): existingTarget → ${existingTarget}`);
	const sessionTarget = currentTarget?.kind === 'workspace' ? currentTarget : undefined;
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): sessionTarget → ${sessionTarget}`);
	const baseTarget = existingTarget ?? sessionTarget;
	const folderUriValue = readOptionalNonEmptyString(value, 'folderUri');
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): folderUriValue → ${folderUriValue}`);
	const folderUri = folderUriValue ? parseUri(folderUriValue, 'target.folderUri') : baseTarget?.folderUri;
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): folderUri → ${folderUri}`);
	if (!folderUri) {
		throw new AutomationToolInputError('A workspace target requires "folderUri".');
	}
	const providerId = readOptionalNonEmptyString(value, 'providerId') ?? baseTarget?.providerId;
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): providerId → ${providerId}`);
	const sessionTypeId = readOptionalNonEmptyString(value, 'sessionTypeId') ?? baseTarget?.sessionTypeId;
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): sessionTypeId → ${sessionTypeId}`);
	const isolationKind = readOptionalEnum(value, 'isolation', automationIsolationKinds) ?? baseTarget?.isolation.kind ?? 'default';
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): isolationKind → ${isolationKind}`);
	const branch = readOptionalNonEmptyString(value, 'branch')
		?? (baseTarget?.isolation.kind === 'worktree' ? baseTarget.isolation.branch : undefined);
	if (isolationKind !== 'worktree' && readOptionalNonEmptyString(value, 'branch') !== undefined) {
		consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): branch → ${branch}`);
		consoleObservableLogger.debug(`>>> Entering readOptionalNonEmptyString(value=${value},property=${property})`);
		throw new AutomationToolInputError('"target.branch" is only valid with worktree isolation.');
	}
	let isolation: AutomationWorkspaceIsolation;
	if (isolationKind === 'worktree') {
		if (!branch) {
			throw new AutomationToolInputError('A workspace target with worktree isolation requires "branch".');
		}
		isolation = { kind: 'worktree', branch };
	} else {
		isolation = { kind: isolationKind };
	}
	consoleObservableLogger.debug(`parseTarget(input=${input},existing=${existing},currentTarget=${currentTarget}): isolation → ${isolation}`);
	return { kind: 'workspace', folderUri, providerId, sessionTypeId, isolation };
}

function parseUri(value: string, field: string): URI {
	try {
		const uri = URI.parse(value, true);
		if (!uri.scheme) {
			consoleObservableLogger.debug(`>>> Entering parseUri(value=${value},field=${field})`);
		consoleObservableLogger.debug(`<<< Exiting parseUri(value=${value},field=${field})`);
			throw new Error('URI has no scheme.');
		}
		return uri;
	} catch {
		throw new AutomationToolInputError(`"${field}" must be a valid absolute URI.`);
	}
}

function toAutomationToolOutput(automation: IAutomationDescriptor): IAutomationToolOutput {
	consoleObservableLogger.debug(`>>> Entering toAutomationToolOutput(automation=${automation})`);
	const target: IAutomationToolOutput['target'] = automation.target.kind === 'workspace'
		? {
			kind: 'workspace',
			folderUri: automation.target.folderUri.toString(),
			providerId: automation.target.providerId ?? null,
			sessionTypeId: automation.target.sessionTypeId ?? null,
			isolation: automation.target.isolation,
		}
		: {
			kind: 'quickChat',
			providerId: automation.target.providerId,
			sessionTypeId: automation.target.sessionTypeId,
		};
	consoleObservableLogger.debug(`<<< Exiting toAutomationToolOutput(automation=${automation})`);
	return {
		id: automation.id,
		name: automation.name,
		prompt: automation.prompt,
		schedule: automation.schedule,
		target,
		modelId: automation.modelId ?? null,
		mode: automation.mode ?? null,
		permissionLevel: automation.permissionLevel ?? null,
		enabled: automation.enabled,
		createdAt: automation.createdAt,
		updatedAt: automation.updatedAt,
		lastRunAt: automation.lastRunAt ?? null,
		nextRunAt: automation.nextRunAt ?? null,
	};
}

function toAutomationConfiguredData(automation: IAutomationDescriptor, operation: IChatAutomationConfiguredData['operation']): IChatAutomationConfiguredData {
	consoleObservableLogger.debug(`>>> Entering toAutomationConfiguredData(automation=${automation},operation=${operation})`);
	consoleObservableLogger.debug(`<<< Exiting toAutomationConfiguredData(automation=${automation},operation=${operation})`);
	return {
		kind: 'automationConfigured',
		automationId: automation.id,
		automationName: automation.name,
		operation,
	};
}

function automationToolResult(value: string): IToolResult {
	return { content: [{ kind: 'text', value }] };
}

function automationToolError(message: string): IToolResult {
	consoleObservableLogger.debug(`>>> Entering automationToolError(message=${message})`);
	consoleObservableLogger.debug(`<<< Exiting automationToolError(message=${message})`);
	return {
		content: [{ kind: 'text', value: message }],
		toolResultError: message,
		toolResultMessage: localize('automation.tool.error', "Automation request failed"),
	};
}

function automationToolCancelled(): IToolResult {
	consoleObservableLogger.debug('>>> Entering automationToolCancelled()');
	const result = automationToolResult(JSON.stringify({
		status: 'cancelled',
		message: 'The automation change was cancelled. No changes were made.',
	}));
	result.toolResultMessage = localize('automation.tool.cancelled', "Automation change cancelled");
	consoleObservableLogger.debug(`automationToolCancelled(): result → ${result}`);
	consoleObservableLogger.debug('<<< Exiting automationToolCancelled()');
	return result;
}

function automationDeleteCancelled(): IToolResult {
	consoleObservableLogger.debug('>>> Entering automationDeleteCancelled()');
	const result = automationToolResult(JSON.stringify({
		status: 'cancelled',
		message: 'The automation was not deleted.',
	}));
	result.toolResultMessage = localize('automation.tool.delete.cancelled', "Automation deletion cancelled");
	consoleObservableLogger.debug(`automationDeleteCancelled(): result → ${result}`);
	consoleObservableLogger.debug('<<< Exiting automationDeleteCancelled()');
	return result;
}

function automationRunCancelled(): IToolResult {
	consoleObservableLogger.debug('>>> Entering automationRunCancelled()');
	const result = automationToolResult(JSON.stringify({
		status: 'cancelled',
		message: 'The automation was not started.',
	}));
	result.toolResultMessage = localize('automation.tool.run.cancelled', "Automation run cancelled");
	consoleObservableLogger.debug(`automationRunCancelled(): result → ${result}`);
	consoleObservableLogger.debug('<<< Exiting automationRunCancelled()');
	return result;
}

function automationAlreadyRunning(automation: IAutomationDescriptor, run: IAutomationRun): IToolResult {
	consoleObservableLogger.debug(`>>> Entering automationAlreadyRunning(automation=${automation},run=${run})`);
	const result = automationToolResult(JSON.stringify({
		status: 'already_running',
		automation: { id: automation.id, name: automation.name },
		run: {
			id: run.id,
			status: run.status,
			sessionResource: run.sessionResource?.toString() ?? null,
		},
	}, undefined, 2));
	result.toolResultMessage = localize('automation.tool.run.alreadyRunningResult', "Automation {0} is already running", automation.name);
	consoleObservableLogger.debug(`<<< Exiting automationAlreadyRunning(automation=${automation},run=${run})`);
	return result;
}

/** Turns a dispatch that never produced a session into an actionable agent-facing message. */
function automationNotStarted(automation: IAutomationDescriptor, dispatch: IAutomationRunDispatch & { kind: 'notStarted' }): IToolResult {
	if (dispatch.reason === 'cancelled') {
		consoleObservableLogger.debug(`>>> Entering automationNotStarted(automation=${automation},dispatch=${dispatch})`);
		consoleObservableLogger.debug(`<<< Exiting automationNotStarted(automation=${automation},dispatch=${dispatch})`);
		return automationRunCancelled();
	}
	if (dispatch.reason === 'deleted') {
		return automationToolError(`Automation "${automation.id}" no longer exists.`);
	}
	if (dispatch.reason === 'targetUnavailable') {
		return automationToolError(`Automation "${automation.id}" did not start. Its configured agent is unavailable.`);
	}
	return automationToolError(dispatch.run?.errorMessage
		? `Automation "${automation.id}" failed to start: ${dispatch.run.errorMessage}`
		: `Automation "${automation.id}" failed to start.`);
}

function resolveAutomationInput(automationService: IAutomationService, rawInput: unknown, toolName: 'runAutomation' | 'deleteAutomation'): IAutomationDescriptor {
	if (!isRecord(rawInput)) {
		consoleObservableLogger.debug(`>>> Entering resolveAutomationInput(automationService=${automationService},rawInput=${rawInput},toolName=${toolName})`);
		throw new AutomationToolInputError(`${toolName} input must be an object.`);
	}
	assertKnownProperties(rawInput, ['automationId'], `${toolName} input`);
	const automationId = readOptionalNonEmptyString(rawInput, 'automationId');
	consoleObservableLogger.debug(`resolveAutomationInput(automationService=${automationService},rawInput=${rawInput},toolName=${toolName}): automationId → ${automationId}`);
	if (!automationId) {
		throw new AutomationToolInputError('"automationId" is required.');
	}
	const automation = automationService.getAutomation(automationId);
	if (!automation) {
	consoleObservableLogger.debug(`resolveAutomationInput(automationService=${automationService},rawInput=${rawInput},toolName=${toolName}): automation → ${automation}`);
		throw new AutomationToolInputError(`Automation "${automationId}" does not exist. Call listAutomations to refresh the available IDs.`);
	}
	return automation;
}

function assertKnownProperties(value: Record<string, unknown>, properties: readonly string[], field: string): void {
	const known = new Set(properties);
	consoleObservableLogger.debug(`assertKnownProperties(value=${value},properties=${properties},field=${field}): known → ${known}`);
	const unexpected = Object.keys(value).find(key => !known.has(key));
	consoleObservableLogger.debug(`assertKnownProperties(value=${value},properties=${properties},field=${field}): unexpected → ${unexpected}`);
	if (unexpected) {
		consoleObservableLogger.debug(`>>> Entering assertKnownProperties(value=${value},properties=${properties},field=${field})`);
		consoleObservableLogger.debug(`<<< Exiting assertKnownProperties(value=${value},properties=${properties},field=${field})`);
		throw new AutomationToolInputError(`${field} has an unsupported "${unexpected}" property.`);
	}
}

function assertPropertiesAbsent(value: Record<string, unknown>, properties: readonly string[], field: string): void {
	const present = properties.find(property => value[property] !== undefined);
	consoleObservableLogger.debug(`assertPropertiesAbsent(value=${value},properties=${properties},field=${field}): present → ${present}`);
	if (present) {
		consoleObservableLogger.debug(`>>> Entering assertPropertiesAbsent(value=${value},properties=${properties},field=${field})`);
		consoleObservableLogger.debug(`<<< Exiting assertPropertiesAbsent(value=${value},properties=${properties},field=${field})`);
		throw new AutomationToolInputError(`${field} cannot include "${present}".`);
	}
}

function readOptionalObject(value: Record<string, unknown>, property: string): Record<string, unknown> | undefined {
	const candidate = value[property];
	if (candidate === undefined) {
		consoleObservableLogger.debug(`>>> Entering readOptionalObject(value=${value},property=${property})`);
		consoleObservableLogger.debug(`<<< Exiting readOptionalObject(value=${value},property=${property})`);
		return undefined;
	}
	if (!isRecord(candidate)) {
		throw new AutomationToolInputError(`"${property}" must be an object.`);
	}
	return candidate;
}

function readOptionalRequiredText(value: Record<string, unknown>, property: string): string | undefined {
	const candidate = value[property];
	if (candidate === undefined) {
		consoleObservableLogger.debug(`>>> Entering readOptionalRequiredText(value=${value},property=${property})`);
		consoleObservableLogger.debug(`<<< Exiting readOptionalRequiredText(value=${value},property=${property})`);
		return undefined;
	}
	if (typeof candidate !== 'string' || candidate.trim() === '') {
		throw new AutomationToolInputError(`"${property}" must be a non-empty string.`);
	}
	return candidate;
}

function readOptionalNonEmptyString(value: Record<string, unknown>, property: string): string | undefined {
	consoleObservableLogger.debug(`>>> Entering readOptionalNonEmptyString(value=${value},property=${property})`);
	const candidate = readOptionalRequiredText(value, property);
	consoleObservableLogger.debug(`readOptionalNonEmptyString(value=${value},property=${property}): candidate → ${candidate}`);
	return candidate?.trim();
}

function readOptionalNullableNonEmptyString(value: Record<string, unknown>, property: string): string | null | undefined {
	const candidate = value[property];
	if (candidate === undefined || candidate === null) {
		consoleObservableLogger.debug(`>>> Entering readOptionalNullableNonEmptyString(value=${value},property=${property})`);
		consoleObservableLogger.debug(`<<< Exiting readOptionalNullableNonEmptyString(value=${value},property=${property})`);
		return candidate;
	}
	if (typeof candidate !== 'string' || candidate.trim() === '') {
		throw new AutomationToolInputError(`"${property}" must be a non-empty string or null.`);
	}
	return candidate.trim();
}

function readOptionalBoolean(value: Record<string, unknown>, property: string): boolean | undefined {
	const candidate = value[property];
	if (candidate === undefined) {
		consoleObservableLogger.debug(`>>> Entering readOptionalBoolean(value=${value},property=${property})`);
		consoleObservableLogger.debug(`<<< Exiting readOptionalBoolean(value=${value},property=${property})`);
		return undefined;
	}
	if (typeof candidate !== 'boolean') {
		throw new AutomationToolInputError(`"${property}" must be a boolean.`);
	}
	return candidate;
}

function readOptionalInteger(value: Record<string, unknown>, property: string, minimum: number, maximum: number): number | undefined {
	const candidate = value[property];
	if (candidate === undefined) {
		consoleObservableLogger.debug(`>>> Entering readOptionalInteger(value=${value},property=${property},minimum=${minimum},maximum=${maximum})`);
		consoleObservableLogger.debug(`<<< Exiting readOptionalInteger(value=${value},property=${property},minimum=${minimum},maximum=${maximum})`);
		return undefined;
	}
	if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < minimum || candidate > maximum) {
		throw new AutomationToolInputError(`"${property}" must be an integer from ${minimum} through ${maximum}.`);
	}
	return candidate;
}

function readRequiredEnum<const T extends string>(value: Record<string, unknown>, property: string, allowed: readonly T[]): T {
	const candidate = readOptionalEnum(value, property, allowed);
	if (candidate === undefined) {
		throw new AutomationToolInputError(`"${property}" is required.`);
	}
	return candidate;
}

function readOptionalEnum<const T extends string>(value: Record<string, unknown>, property: string, allowed: readonly T[]): T | undefined {
	const candidate = value[property];
	if (candidate === undefined) {
		return undefined;
	}
	if (!isAllowedString(candidate, allowed)) {
		throw new AutomationToolInputError(`"${property}" must be one of: ${allowed.join(', ')}.`);
	}
	return candidate;
}

function readOptionalNullableEnum<const T extends string>(value: Record<string, unknown>, property: string, allowed: readonly T[]): T | null | undefined {
	const candidate = value[property];
	if (candidate === undefined || candidate === null) {
		return candidate;
	}
	if (!isAllowedString(candidate, allowed)) {
		throw new AutomationToolInputError(`"${property}" must be null or one of: ${allowed.join(', ')}.`);
	}
	return candidate;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isRecord(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isRecord(value=${value})`);
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isAllowedString<const T extends string>(value: unknown, allowed: readonly T[]): value is T {
	return typeof value === 'string' && allowed.some(candidate => candidate === value);
}
