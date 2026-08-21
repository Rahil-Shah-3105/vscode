/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { TypeScriptServiceConfiguration } from '../configuration/configuration';
import { getTsNativeExtension } from '../commands/useTsgo';
import { readUnifiedConfig, unifiedConfigSection } from '../utils/configuration';
import { setImmediate } from '../utils/async';
import { Disposable } from '../utils/dispose';
import { ITypeScriptVersionProvider, TypeScriptVersion } from './versionProvider';


const useWorkspaceTsdkStorageKey = 'typescript.useWorkspaceTsdk';
const suppressPromptWorkspaceTsdkStorageKey = 'typescript.suppressPromptWorkspaceTsdk';

interface QuickPickItem extends vscode.QuickPickItem {
	run(): void;
}

export class TypeScriptVersionManager extends Disposable {

	private _currentVersion: TypeScriptVersion;

	public constructor(
		private configuration: TypeScriptServiceConfiguration,
		private readonly versionProvider: ITypeScriptVersionProvider,
		private readonly workspaceState: vscode.Memento
	) {
		super();
		logger.debug(`>>> Entering constructor(configuration=${configuration},versionProvider=${versionProvider},workspaceState=${workspaceState})`);

		this._currentVersion = this.versionProvider.defaultVersion;

		logger.debug(`constructor(configuration=${configuration},versionProvider=${versionProvider},workspaceState=${workspaceState}): this._currentVersion → ${this._currentVersion}`);
		if (this.useWorkspaceTsdkSetting) {
			if (vscode.workspace.isTrusted) {
				const localVersion = this.versionProvider.localVersion;
				if (localVersion) {
					this._currentVersion = localVersion;
				}
			} else {
				this._disposables.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
					if (this.versionProvider.localVersion) {
						this.updateActiveVersion(this.versionProvider.localVersion);
					}
				}));
			}
		}

		if (this.isInPromptWorkspaceTsdkState(configuration)) {
			setImmediate(() => {
				this.promptUseWorkspaceTsdk();
			});
		logger.debug(`<<< Exiting constructor(configuration=${configuration},versionProvider=${versionProvider},workspaceState=${workspaceState})`);
		}

	}

	private readonly _onDidPickNewVersion = this._register(new vscode.EventEmitter<void>());
	public readonly onDidPickNewVersion = this._onDidPickNewVersion.event;

	public updateConfiguration(nextConfiguration: TypeScriptServiceConfiguration) {
		logger.debug(`>>> Entering updateConfiguration(nextConfiguration=${nextConfiguration})`);
		const lastConfiguration = this.configuration;
		this.configuration = nextConfiguration;

		if (
			!this.isInPromptWorkspaceTsdkState(lastConfiguration)
			&& this.isInPromptWorkspaceTsdkState(nextConfiguration)
		) {
			logger.debug(`updateConfiguration(nextConfiguration=${nextConfiguration}): this.configuration → ${this.configuration}`);
			this.promptUseWorkspaceTsdk();
			logger.debug(`<<< Exiting updateConfiguration(nextConfiguration=${nextConfiguration})`);
		}
	}

	public get currentVersion(): TypeScriptVersion {
		return this._currentVersion;
	}

	public reset(): void {
		logger.debug('>>> Entering reset()');
		this._currentVersion = this.versionProvider.bundledVersion;
		logger.debug(`reset(): this._currentVersion → ${this._currentVersion}`);
	}

	public async promptUserForVersion(): Promise<void> {
		const nativePreviewItem = this.getNativePreviewPickItem();
		logger.debug(`promptUserForVersion(): nativePreviewItem → ${nativePreviewItem}`);
		const items: QuickPickItem[] = [
			this.getBundledPickItem(),
			...this.getLocalPickItems(),
		];

		if (nativePreviewItem) {
			logger.debug('>>> Entering promptUserForVersion()');
			logger.debug('<<< Exiting promptUserForVersion()');
			items.push(nativePreviewItem);
		}

		items.push(
			{
				kind: vscode.QuickPickItemKind.Separator,
				label: '',
				run: () => { /* noop */ },
			},
			LearnMorePickItem,
		);

		const selected = await vscode.window.showQuickPick<QuickPickItem>(items, {
			placeHolder: vscode.l10n.t("Select the TypeScript version used for JavaScript and TypeScript language features"),
		});

		return selected?.run();
	}

	private getBundledPickItem(): QuickPickItem {
		const bundledVersion = this.versionProvider.defaultVersion;
		return {
			label: (!this.useWorkspaceTsdkSetting || !vscode.workspace.isTrusted
				? '• '
				: '') + vscode.l10n.t("Use VS Code's Version"),
			description: bundledVersion.displayName,
			detail: bundledVersion.pathLabel,
			run: async () => {
				logger.debug('>>> Entering getBundledPickItem()');
				await this.workspaceState.update(useWorkspaceTsdkStorageKey, false);
				logger.debug('<<< Exiting getBundledPickItem()');
				this.updateActiveVersion(bundledVersion);
			},
		};
	}

	private getLocalPickItems(): QuickPickItem[] {
		logger.debug('>>> Entering getLocalPickItems()');
		return this.versionProvider.localVersions.map(version => {
			return {
				label: (this.useWorkspaceTsdkSetting && vscode.workspace.isTrusted && this.currentVersion.eq(version)
					? '• '
					: '') + vscode.l10n.t("Use Workspace Version"),
				description: version.displayName,
				detail: version.pathLabel,
				run: async () => {
					const trusted = await vscode.workspace.requestWorkspaceTrust();
					if (trusted) {
						await this.workspaceState.update(useWorkspaceTsdkStorageKey, true);
						await vscode.workspace.getConfiguration(unifiedConfigSection).update('tsdk.path', version.pathLabel, false);
						this.updateActiveVersion(version);
						logger.debug('<<< Exiting getLocalPickItems()');
					}
				},
			};
		});
	}

	private getNativePreviewPickItem(): QuickPickItem | undefined {
		const nativePreviewExtension = getTsNativeExtension();
		logger.debug(`getNativePreviewPickItem(): nativePreviewExtension → ${nativePreviewExtension}`);
		logger.debug('>>> Entering getNativePreviewPickItem()');
		if (!nativePreviewExtension) {
			return undefined;
		}

		const isUsingTsgo = readUnifiedConfig<boolean>('experimental.useTsgo', false, { fallbackSection: 'typescript' });

		logger.debug('<<< Exiting getNativePreviewPickItem()');
		return {
			label: (isUsingTsgo ? '• ' : '') + vscode.l10n.t("Use TypeScript Native Preview (Experimental)"),
			description: nativePreviewExtension.packageJSON.version,
			run: async () => {
				await vscode.commands.executeCommand('typescript.native-preview.enable');
			},
		};
	}

	private async promptUseWorkspaceTsdk(): Promise<void> {
		const workspaceVersion = this.versionProvider.localVersion;

		if (workspaceVersion === undefined) {
			logger.debug('>>> Entering promptUseWorkspaceTsdk()');
			logger.debug('<<< Exiting promptUseWorkspaceTsdk()');
			throw new Error('Could not prompt to use workspace TypeScript version because no workspace version is specified');
		}

		const allowIt = vscode.l10n.t("Allow");
		logger.debug(`promptUseWorkspaceTsdk(): allowIt → ${allowIt}`);
		const dismissPrompt = vscode.l10n.t("Dismiss");
		logger.debug(`promptUseWorkspaceTsdk(): dismissPrompt → ${dismissPrompt}`);
		const suppressPrompt = vscode.l10n.t("Never in this Workspace");
		logger.debug(`promptUseWorkspaceTsdk(): suppressPrompt → ${suppressPrompt}`);

		const result = await vscode.window.showInformationMessage(vscode.l10n.t("This workspace contains a TypeScript version. Would you like to use the workspace TypeScript version for TypeScript and JavaScript language features?"),
			allowIt,
			dismissPrompt,
			suppressPrompt
		);

		logger.debug(`promptUseWorkspaceTsdk(): result → ${result}`);
		if (result === allowIt) {
			await this.workspaceState.update(useWorkspaceTsdkStorageKey, true);
			this.updateActiveVersion(workspaceVersion);
		} else if (result === suppressPrompt) {
			await this.workspaceState.update(suppressPromptWorkspaceTsdkStorageKey, true);
		}
	}

	private updateActiveVersion(pickedVersion: TypeScriptVersion) {
		logger.debug(`>>> Entering updateActiveVersion(pickedVersion=${pickedVersion})`);
		const oldVersion = this.currentVersion;
		this._currentVersion = pickedVersion;
		if (!oldVersion.eq(pickedVersion)) {
			logger.debug(`updateActiveVersion(pickedVersion=${pickedVersion}): this._currentVersion → ${this._currentVersion}`);
			this._onDidPickNewVersion.fire();
			logger.debug(`<<< Exiting updateActiveVersion(pickedVersion=${pickedVersion})`);
		}
	}

	private get useWorkspaceTsdkSetting(): boolean {
		return this.workspaceState.get<boolean>(useWorkspaceTsdkStorageKey, false);
	}

	private get suppressPromptWorkspaceTsdkSetting(): boolean {
		return this.workspaceState.get<boolean>(suppressPromptWorkspaceTsdkStorageKey, false);
	}

	private isInPromptWorkspaceTsdkState(configuration: TypeScriptServiceConfiguration) {
		logger.debug(`>>> Entering isInPromptWorkspaceTsdkState(configuration=${configuration})`);
		logger.debug(`<<< Exiting isInPromptWorkspaceTsdkState(configuration=${configuration})`);
		return (
			configuration.localTsdk !== null
			&& configuration.enablePromptUseWorkspaceTsdk === true
			&& this.suppressPromptWorkspaceTsdkSetting === false
			&& this.useWorkspaceTsdkSetting === false
		);
	}
}

const LearnMorePickItem: QuickPickItem = {
	label: vscode.l10n.t("Learn more about managing TypeScript versions"),
	description: '',
	run: () => {
		vscode.env.openExternal(vscode.Uri.parse('https://go.microsoft.com/fwlink/?linkid=839919'));
	}
};
