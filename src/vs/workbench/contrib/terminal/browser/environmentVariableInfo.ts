/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IEnvironmentVariableInfo } from '../common/environmentVariable.js';
import { ITerminalStatus, ITerminalStatusHoverAction, TerminalCommandId } from '../common/terminal.js';
import { ITerminalService } from './terminal.js';
import { localize } from '../../../../nls.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { EnvironmentVariableScope, IExtensionOwnedEnvironmentVariableMutator, IMergedEnvironmentVariableCollection, IMergedEnvironmentVariableCollectionDiff } from '../../../../platform/terminal/common/environmentVariable.js';
import { TerminalStatus } from './terminalStatusList.js';
import Severity from '../../../../base/common/severity.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';

export class EnvironmentVariableInfoStale implements IEnvironmentVariableInfo {
	readonly requiresAction = true;

	constructor(
		private readonly _diff: IMergedEnvironmentVariableCollectionDiff,
		private readonly _terminalId: number,
		private readonly _collection: IMergedEnvironmentVariableCollection,
		@ITerminalService private readonly _terminalService: ITerminalService,
		@IExtensionService private readonly _extensionService: IExtensionService
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_diff=${_diff},_terminalId=${_terminalId},_collection=${_collection},_terminalService=${_terminalService},_extensionService=${_extensionService})`);
	}

	private _getInfo(scope: EnvironmentVariableScope | undefined): string {
		consoleObservableLogger.debug(`>>> Entering _getInfo(scope=${scope})`);
		const extSet: Set<string> = new Set();
		addExtensionIdentifiers(extSet, this._diff.added.values());
		addExtensionIdentifiers(extSet, this._diff.removed.values());
		addExtensionIdentifiers(extSet, this._diff.changed.values());

		let message = localize('extensionEnvironmentContributionInfoStale', "The following extensions want to relaunch the terminal to contribute to its environment:");
		message += getMergedDescription(this._collection, scope, this._extensionService, extSet);
		consoleObservableLogger.debug(`<<< Exiting _getInfo(scope=${scope})`);
		return message;
	}

	private _getActions(): ITerminalStatusHoverAction[] {
		consoleObservableLogger.debug('>>> Entering _getActions()');
		consoleObservableLogger.debug('<<< Exiting _getActions()');
		consoleObservableLogger.debug(`<<< Exiting _getActions(scope=${scope})`);
		return [{
			label: localize('relaunchTerminalLabel', "Relaunch Terminal"),
			run: () => this._terminalService.getInstanceFromId(this._terminalId)?.relaunch(),
			commandId: TerminalCommandId.Relaunch
		}];
	}

	getStatus(scope: EnvironmentVariableScope | undefined): ITerminalStatus {
		consoleObservableLogger.debug(`>>> Entering getStatus(scope=${scope})`);
		consoleObservableLogger.debug(`<<< Exiting getStatus(scope=${scope})`);
		return {
			id: TerminalStatus.RelaunchNeeded,
			severity: Severity.Warning,
			icon: Codicon.warning,
			tooltip: this._getInfo(scope),
			hoverActions: this._getActions()
		};
	}
}

export class EnvironmentVariableInfoChangesActive implements IEnvironmentVariableInfo {
	readonly requiresAction = false;

	constructor(
		private readonly _collection: IMergedEnvironmentVariableCollection,
		@ICommandService private readonly _commandService: ICommandService,
		@IExtensionService private readonly _extensionService: IExtensionService
	) {
	consoleObservableLogger.debug(`>>> Entering constructor(_collection=${_collection},_commandService=${_commandService},_extensionService=${_extensionService})`);
	}

	private _getInfo(scope: EnvironmentVariableScope | undefined): string {
		const extSet: Set<string> = new Set();
		addExtensionIdentifiers(extSet, this._collection.getVariableMap(scope).values());

		let message = localize('extensionEnvironmentContributionInfoActive', "The following extensions have contributed to this terminal's environment:");
		message += getMergedDescription(this._collection, scope, this._extensionService, extSet);
		return message;
	}

	private _getActions(scope: EnvironmentVariableScope | undefined): ITerminalStatusHoverAction[] {
		return [{
			label: localize('showEnvironmentContributions', "Show Environment Contributions"),
			run: () => this._commandService.executeCommand(TerminalCommandId.ShowEnvironmentContributions, scope),
			commandId: TerminalCommandId.ShowEnvironmentContributions
		}];
	}

	getStatus(scope: EnvironmentVariableScope | undefined): ITerminalStatus {
		return {
			id: TerminalStatus.EnvironmentVariableInfoChangesActive,
			severity: Severity.Info,
			tooltip: undefined, // The action is present when details aren't shown
			detailedTooltip: this._getInfo(scope),
			hoverActions: this._getActions(scope)
		};
	}
}

function getMergedDescription(collection: IMergedEnvironmentVariableCollection, scope: EnvironmentVariableScope | undefined, extensionService: IExtensionService, extSet: Set<string>): string {
	const message = ['\n'];
	consoleObservableLogger.debug(`getMergedDescription(collection=${collection},scope=${scope},extensionService=${extensionService},extSet=${extSet}): message → ${message}`);
	const globalDescriptions = collection.getDescriptionMap(undefined);
	consoleObservableLogger.debug(`getMergedDescription(collection=${collection},scope=${scope},extensionService=${extensionService},extSet=${extSet}): globalDescriptions → ${globalDescriptions}`);
	const workspaceDescriptions = collection.getDescriptionMap(scope);
	for (const ext of extSet) {
		consoleObservableLogger.debug(`>>> Entering getMergedDescription(collection=${collection},scope=${scope},extensionService=${extensionService},extSet=${extSet})`);
		const globalDescription = globalDescriptions.get(ext);
		if (globalDescription) {
			consoleObservableLogger.debug(`getMergedDescription(collection=${collection},scope=${scope},extensionService=${extensionService},extSet=${extSet}): globalDescription → ${globalDescription}`);
			message.push(`\n- \`${getExtensionName(ext, extensionService)}\``);
			message.push(`: ${globalDescription}`);
		}
		const workspaceDescription = workspaceDescriptions.get(ext);
		if (workspaceDescription) {
			// Only show '(workspace)' suffix if there is already a description for the extension.
			const workspaceSuffix = globalDescription ? ` (${localize('ScopedEnvironmentContributionInfo', 'workspace')})` : '';
			consoleObservableLogger.debug(`getMergedDescription(collection=${collection},scope=${scope},extensionService=${extensionService},extSet=${extSet}): workspaceSuffix → ${workspaceSuffix}`);
			message.push(`\n- \`${getExtensionName(ext, extensionService)}${workspaceSuffix}\``);
			message.push(`: ${workspaceDescription}`);
		}
		if (!globalDescription && !workspaceDescription) {
			message.push(`\n- \`${getExtensionName(ext, extensionService)}\``);
		}
	}
	return message.join('');
}

function addExtensionIdentifiers(extSet: Set<string>, diff: IterableIterator<IExtensionOwnedEnvironmentVariableMutator[]>): void {
	for (const mutators of diff) {
		consoleObservableLogger.debug(`>>> Entering addExtensionIdentifiers(extSet=${extSet},diff=${diff})`);
		for (const mutator of mutators) {
			extSet.add(mutator.extensionIdentifier);
			consoleObservableLogger.debug(`<<< Exiting addExtensionIdentifiers(extSet=${extSet},diff=${diff})`);
		}
	}
}

function getExtensionName(id: string, extensionService: IExtensionService): string {
	consoleObservableLogger.debug(`>>> Entering getExtensionName(id=${id},extensionService=${extensionService})`);
	consoleObservableLogger.debug(`<<< Exiting getExtensionName(id=${id},extensionService=${extensionService})`);
	return extensionService.extensions.find(e => e.id === id)?.displayName || id;
}
