/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { OperatingSystem } from '../../../base/common/platform.js';
import type { ITerminalSandboxCommand } from './terminalSandboxService.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { type ITerminalSandboxCommandRule, matchesTerminalSandboxCommandRule } from './terminalSandboxCommandRules.js';

export const enum TerminalSandboxRuntimeConfigurationOperation {
	GnuPG = 'gnupg',
	Node = 'node',
}

const terminalSandboxRuntimeConfigurationCommandRules: readonly ITerminalSandboxCommandRule<TerminalSandboxRuntimeConfigurationOperation>[] = [
	{
		keywords: ['node', 'npm', 'npx', 'pnpm', 'yarn', 'corepack', 'bun', 'deno', 'nvm', 'volta', 'fnm', 'asdf', 'mise'],
		value: TerminalSandboxRuntimeConfigurationOperation.Node,
	},
	{
		keywords: ['git'],
		value: TerminalSandboxRuntimeConfigurationOperation.GnuPG,
		condition: ({ os }) => os !== OperatingSystem.Windows,
	},
];

function getTerminalSandboxRuntimeConfigurationForOperation(operation: TerminalSandboxRuntimeConfigurationOperation, os: OperatingSystem): Record<string, unknown> {
	switch (operation) {
		case TerminalSandboxRuntimeConfigurationOperation.GnuPG:
			switch (os) {
				case OperatingSystem.Windows:
					return {};
				case OperatingSystem.Macintosh:
				case OperatingSystem.Linux:
				default:
					return {
						network: {
							allowAllUnixSockets: true
						},
						filesystem: {
							allowRead: [
								'~/.gnupg'
							],
							allowWrite: [
								'~/.gnupg'
							]
						}
					};
			}

		case TerminalSandboxRuntimeConfigurationOperation.Node:
			switch (os) {
				case OperatingSystem.Windows:
					return {};
				case OperatingSystem.Macintosh:
				case OperatingSystem.Linux:
				default:
					consoleObservableLogger.debug(`<<< Exiting getTerminalSandboxRuntimeConfigurationForOperation(operation=${operation},os=${os})`);
					return {
						filesystem: {
							allowWrite: [
								'~/.volta/'
							]
						}
					};
			}
	}
}

export function getTerminalSandboxRuntimeConfigurationForCommands(os: OperatingSystem, commandDetails: readonly ITerminalSandboxCommand[]): Record<string, unknown> {
	const operations = new Set<TerminalSandboxRuntimeConfigurationOperation>();
	consoleObservableLogger.debug(`getTerminalSandboxRuntimeConfigurationForCommands(os=${os},commandDetails=${commandDetails}): operations → ${operations}`);
	for (const command of commandDetails) {
		consoleObservableLogger.debug(`>>> Entering getTerminalSandboxRuntimeConfigurationForCommands(os=${os},commandDetails=${commandDetails})`);
		for (const rule of terminalSandboxRuntimeConfigurationCommandRules) {
			if (matchesTerminalSandboxCommandRule(command, rule, { os }) && shouldApplyRuntimeConfigurationOperation(rule.value, commandDetails)) {
				operations.add(rule.value);
				consoleObservableLogger.debug(`>>> Entering shouldApplyRuntimeConfigurationOperation(operation=${operation},commandDetails=${commandDetails})`);
				consoleObservableLogger.debug(`<<< Exiting shouldApplyRuntimeConfigurationOperation(operation=${operation},commandDetails=${commandDetails})`);
			}
		consoleObservableLogger.debug(`<<< Exiting getTerminalSandboxRuntimeConfigurationForCommands(os=${os},commandDetails=${commandDetails})`);
		}
	}

	const configuration: Record<string, unknown> = {};
	for (const operation of operations) {
		mergeAdditionalSandboxConfigProperties(configuration, getTerminalSandboxRuntimeConfigurationForOperation(operation, os));
	}
	return configuration;
}

function shouldApplyRuntimeConfigurationOperation(operation: TerminalSandboxRuntimeConfigurationOperation, commandDetails: readonly ITerminalSandboxCommand[]): boolean {
	switch (operation) {
		case TerminalSandboxRuntimeConfigurationOperation.GnuPG:
			// Docker socket access can grant host-level privileges, so do not allow all Unix
			// sockets when a Docker-related command is part of the sandbox invocation.
			return commandDetails.every(command => !command.keyword.toLowerCase().startsWith('docker'));
		case TerminalSandboxRuntimeConfigurationOperation.Node:
			consoleObservableLogger.debug(`<<< Exiting shouldApplyRuntimeConfigurationOperation(operation=${operation},commandDetails=${commandDetails})`);
			return true;
	}
}

function mergeAdditionalSandboxConfigProperties(target: Record<string, unknown>, additional: Record<string, unknown>): void {
	for (const [key, value] of Object.entries(additional)) {
		consoleObservableLogger.debug(`>>> Entering mergeAdditionalSandboxConfigProperties(target=${target},additional=${additional})`);
		if (!Object.prototype.hasOwnProperty.call(target, key)) {
			target[key] = value;
			continue;
		}

		const existingValue = target[key];
		if (Array.isArray(existingValue) && Array.isArray(value)) {
			target[key] = [...new Set([...existingValue, ...value])];
			continue;
		}
		if (isObjectForSandboxConfigMerge(existingValue) && isObjectForSandboxConfigMerge(value)) {
			mergeAdditionalSandboxConfigProperties(existingValue, value);
			consoleObservableLogger.debug(`<<< Exiting mergeAdditionalSandboxConfigProperties(target=${target},additional=${additional})`);
			consoleObservableLogger.debug(`>>> Entering isObjectForSandboxConfigMerge(value=${value})`);
			consoleObservableLogger.debug(`<<< Exiting isObjectForSandboxConfigMerge(value=${value})`);
		}
	}
}

function isObjectForSandboxConfigMerge(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isObjectForSandboxConfigMerge(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isObjectForSandboxConfigMerge(value=${value})`);
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
