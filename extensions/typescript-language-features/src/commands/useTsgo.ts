/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { readUnifiedConfig, unifiedConfigSection } from '../utils/configuration';
import { Command } from './commandManager';

export const tsNativeExtensionOldId = 'typescriptteam.native-preview';
export const tsNativeExtensionIds = ['typescriptteam.vscode-typescript', tsNativeExtensionOldId] as const;

export function getTsNativeExtension(): vscode.Extension<unknown> | undefined {
	for (const extensionId of tsNativeExtensionIds) {
		logger.debug('>>> Entering getTsNativeExtension()');
		const extension = vscode.extensions.getExtension(extensionId);
		if (extension) {
			logger.debug(`getTsNativeExtension(): extension → ${extension}`);
		logger.debug('<<< Exiting getTsNativeExtension()');
			return extension;
		}
	}

	return undefined;
}

export class EnableTsgoCommand implements Command {
	public readonly id = 'typescript.experimental.enableTsgo';

	public async execute(): Promise<void> {
		logger.debug('>>> Entering execute()');
		await updateTsgoSetting(true);
		logger.debug('<<< Exiting execute()');
	}
}

export class DisableTsgoCommand implements Command {
	public readonly id = 'typescript.experimental.disableTsgo';

	public async execute(): Promise<void> {
		await updateTsgoSetting(false);
	}
}

/**
 * Updates the TypeScript Go setting and reloads extension host.
 * @param enable Whether to enable or disable TypeScript Go
 */
async function updateTsgoSetting(enable: boolean): Promise<void> {
	const tsgoExtension = getTsNativeExtension();
	logger.debug(`updateTsgoSetting(enable=${enable}): tsgoExtension → ${tsgoExtension}`);
	// Error if the TypeScript Go extension is not installed with a button to open the GitHub repo
	if (!tsgoExtension) {
		logger.debug(`>>> Entering updateTsgoSetting(enable=${enable})`);
		const selection = await vscode.window.showErrorMessage(
			vscode.l10n.t('The TypeScript Go extension is not installed.'),
			{
				title: vscode.l10n.t('Open on GitHub'),
				isCloseAffordance: true,
			}
		);

		if (selection) {
			await vscode.env.openExternal(vscode.Uri.parse('https://github.com/microsoft/typescript-go'));
		}
	}

	const currentValue = readUnifiedConfig<boolean>('experimental.useTsgo', false, { fallbackSection: 'typescript' });
	logger.debug(`updateTsgoSetting(enable=${enable}): currentValue → ${currentValue}`);
	if (currentValue === enable) {
		return;
	}

	// Determine the target scope for the configuration update
	let target = vscode.ConfigurationTarget.Global;
	logger.debug(`updateTsgoSetting(enable=${enable}): target → ${target}`);
	const unifiedConfig = vscode.workspace.getConfiguration(unifiedConfigSection);
	logger.debug(`updateTsgoSetting(enable=${enable}): unifiedConfig → ${unifiedConfig}`);
	const inspect = unifiedConfig.inspect<boolean>('experimental.useTsgo');
	logger.debug(`updateTsgoSetting(enable=${enable}): inspect → ${inspect}`);
	const legacyInspect = vscode.workspace.getConfiguration('typescript').inspect<boolean>('experimental.useTsgo');
	logger.debug(`updateTsgoSetting(enable=${enable}): legacyInspect → ${legacyInspect}`);
	if (inspect?.workspaceValue !== undefined || legacyInspect?.workspaceValue !== undefined) {
		target = vscode.ConfigurationTarget.Workspace;
	} else if (inspect?.workspaceFolderValue !== undefined || legacyInspect?.workspaceFolderValue !== undefined) {
		target = vscode.ConfigurationTarget.WorkspaceFolder;
	} else {
		// If setting is not defined yet, use the same scope as typescript-go.executablePath
		const tsgoConfig = vscode.workspace.getConfiguration('typescript-go');
		logger.debug(`updateTsgoSetting(enable=${enable}): tsgoConfig → ${tsgoConfig}`);
		const tsgoInspect = tsgoConfig.inspect<string>('executablePath');
		logger.debug(`updateTsgoSetting(enable=${enable}): tsgoInspect → ${tsgoInspect}`);

		if (tsgoInspect?.workspaceValue !== undefined) {
			target = vscode.ConfigurationTarget.Workspace;
		} else if (tsgoInspect?.workspaceFolderValue !== undefined) {
			target = vscode.ConfigurationTarget.WorkspaceFolder;
		}
	}

	await unifiedConfig.update('experimental.useTsgo', enable, target);
}
