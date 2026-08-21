/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();
import { TypeScriptServiceConfiguration } from '../configuration/configuration';
import { setImmediate } from '../utils/async';
import { Disposable } from '../utils/dispose';


const useWorkspaceNodeStorageKey = 'typescript.useWorkspaceNode';
const lastKnownWorkspaceNodeStorageKey = 'typescript.lastKnownWorkspaceNode';
type UseWorkspaceNodeState = undefined | boolean;
type LastKnownWorkspaceNodeState = undefined | string;

export class NodeVersionManager extends Disposable {
	private _currentVersion: string | undefined;

	public constructor(
		private configuration: TypeScriptServiceConfiguration,
		private readonly workspaceState: vscode.Memento
	) {
		super();
		logger.debug(`>>> Entering constructor(configuration=${configuration},workspaceState=${workspaceState})`);

		this._currentVersion = this.configuration.globalNodePath || undefined;
		if (vscode.workspace.isTrusted) {
			logger.debug(`constructor(configuration=${configuration},workspaceState=${workspaceState}): this._currentVersion → ${this._currentVersion}`);
			const workspaceVersion = this.configuration.localNodePath;
			if (workspaceVersion) {
				const useWorkspaceNode = this.canUseWorkspaceNode(workspaceVersion);
				if (useWorkspaceNode === undefined) {
					setImmediate(() => {
						this.promptAndSetWorkspaceNode();
					});
				}
				else if (useWorkspaceNode) {
					this._currentVersion = workspaceVersion;
				}
			}
		}
		else {
			this._disposables.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
				const workspaceVersion = this.configuration.localNodePath;
				if (workspaceVersion) {
					const useWorkspaceNode = this.canUseWorkspaceNode(workspaceVersion);
					logger.debug(`constructor(configuration=${configuration},workspaceState=${workspaceState}): useWorkspaceNode → ${useWorkspaceNode}`);
					if (useWorkspaceNode === undefined) {
						setImmediate(() => {
							this.promptAndSetWorkspaceNode();
						});
					}
					else if (useWorkspaceNode) {
						this.updateActiveVersion(workspaceVersion);
						logger.debug(`<<< Exiting constructor(configuration=${configuration},workspaceState=${workspaceState})`);
					}
				}
			}));
		}
	}

	private readonly _onDidPickNewVersion = this._register(new vscode.EventEmitter<void>());
	public readonly onDidPickNewVersion = this._onDidPickNewVersion.event;

	public get currentVersion(): string | undefined {
		return this._currentVersion;
	}

	public async updateConfiguration(nextConfiguration: TypeScriptServiceConfiguration) {
		logger.debug(`>>> Entering updateConfiguration(nextConfiguration=${nextConfiguration})`);
		const oldConfiguration = this.configuration;
		this.configuration = nextConfiguration;
		if (oldConfiguration.globalNodePath !== nextConfiguration.globalNodePath
			|| oldConfiguration.localNodePath !== nextConfiguration.localNodePath) {
			await this.computeNewVersion();
			logger.debug(`<<< Exiting updateConfiguration(nextConfiguration=${nextConfiguration})`);
			logger.debug(`updateConfiguration(nextConfiguration=${nextConfiguration}): this.configuration → ${this.configuration}`);
		}
	}

	private async computeNewVersion() {
		logger.debug('>>> Entering computeNewVersion()');
		let version = this.configuration.globalNodePath || undefined;
		const workspaceVersion = this.configuration.localNodePath;
		logger.debug(`computeNewVersion(): version → ${version}`);
		if (vscode.workspace.isTrusted && workspaceVersion) {
			const useWorkspaceNode = this.canUseWorkspaceNode(workspaceVersion);
			logger.debug(`computeNewVersion(): useWorkspaceNode → ${useWorkspaceNode}`);
			if (useWorkspaceNode === undefined) {
				version = await this.promptUseWorkspaceNode() || version;
				logger.debug('<<< Exiting computeNewVersion()');
			}
			else if (useWorkspaceNode) {
				version = workspaceVersion;
			}
		}
		this.updateActiveVersion(version);
	}

	private async promptUseWorkspaceNode(): Promise<string | undefined> {
		const workspaceVersion = this.configuration.localNodePath;
		if (workspaceVersion === null) {
			logger.debug('>>> Entering promptUseWorkspaceNode()');
			logger.debug('<<< Exiting promptUseWorkspaceNode()');
			throw new Error('Could not prompt to use workspace Node installation because no workspace Node installation is specified');
		}

		const allow = vscode.l10n.t("Yes");
		logger.debug(`promptUseWorkspaceNode(): allow → ${allow}`);
		const disallow = vscode.l10n.t("No");
		logger.debug(`promptUseWorkspaceNode(): disallow → ${disallow}`);
		const dismiss = vscode.l10n.t("Not now");
		logger.debug(`promptUseWorkspaceNode(): dismiss → ${dismiss}`);

		const result = await vscode.window.showInformationMessage(vscode.l10n.t("This workspace wants to use the Node installation at '{0}' to run TS Server. Would you like to use it?", workspaceVersion),
			allow,
			disallow,
			dismiss,
		);

		logger.debug(`promptUseWorkspaceNode(): result → ${result}`);
		let version = undefined;
		switch (result) {
			case allow:
				await this.setUseWorkspaceNodeState(true, workspaceVersion);
				version = workspaceVersion;
				logger.debug(`promptUseWorkspaceNode(): version → ${version}`);
				break;
			case disallow:
				await this.setUseWorkspaceNodeState(false, workspaceVersion);
				break;
			case dismiss:
				await this.setUseWorkspaceNodeState(undefined, workspaceVersion);
				break;
		}
		return version;
	}

	private async promptAndSetWorkspaceNode(): Promise<void> {
		const version = await this.promptUseWorkspaceNode();
		logger.debug(`promptAndSetWorkspaceNode(): version → ${version}`);
		logger.debug('>>> Entering promptAndSetWorkspaceNode()');
		if (version !== undefined) {
			this.updateActiveVersion(version);
			logger.debug('<<< Exiting promptAndSetWorkspaceNode()');
		}
	}

	private updateActiveVersion(pickedVersion: string | undefined): void {
		const oldVersion = this.currentVersion;
		this._currentVersion = pickedVersion;
		if (oldVersion !== pickedVersion) {
			logger.debug(`>>> Entering updateActiveVersion(pickedVersion=${pickedVersion})`);
			logger.debug(`updateActiveVersion(pickedVersion=${pickedVersion}): this._currentVersion → ${this._currentVersion}`);
			this._onDidPickNewVersion.fire();
		}
	}

	private canUseWorkspaceNode(nodeVersion: string): boolean | undefined {
		const lastKnownWorkspaceNode = this.workspaceState.get<LastKnownWorkspaceNodeState>(lastKnownWorkspaceNodeStorageKey);
		logger.debug(`canUseWorkspaceNode(nodeVersion=${nodeVersion}): lastKnownWorkspaceNode → ${lastKnownWorkspaceNode}`);
		if (lastKnownWorkspaceNode === nodeVersion) {
			logger.debug(`>>> Entering canUseWorkspaceNode(nodeVersion=${nodeVersion})`);
		logger.debug(`<<< Exiting canUseWorkspaceNode(nodeVersion=${nodeVersion})`);
			return this.workspaceState.get<UseWorkspaceNodeState>(useWorkspaceNodeStorageKey);
		}
		return undefined;
	}

	private async setUseWorkspaceNodeState(allow: boolean | undefined, nodeVersion: string) {
		logger.debug(`>>> Entering setUseWorkspaceNodeState(allow=${allow},nodeVersion=${nodeVersion})`);
		await this.workspaceState.update(lastKnownWorkspaceNodeStorageKey, nodeVersion);
		await this.workspaceState.update(useWorkspaceNodeStorageKey, allow);
		logger.debug(`<<< Exiting setUseWorkspaceNodeState(allow=${allow},nodeVersion=${nodeVersion})`);
	}
}
