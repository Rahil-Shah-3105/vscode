/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, Event, EventEmitter, LogOutputChannel, Uri, workspace } from 'vscode';
import type { BranchProtection, BranchProtectionProvider } from './api/git';
import logger from "./utils/logger.js";
import { dispose, filterEvent } from './util';

export interface IBranchProtectionProviderRegistry {
	readonly onDidChangeBranchProtectionProviders: Event<Uri>;

	getBranchProtectionProviders(root: Uri): BranchProtectionProvider[];
	registerBranchProtectionProvider(root: Uri, provider: BranchProtectionProvider): Disposable;
}

export class GitBranchProtectionProvider implements BranchProtectionProvider {

	private readonly _onDidChangeBranchProtection = new EventEmitter<Uri>();
	onDidChangeBranchProtection = this._onDidChangeBranchProtection.event;

	private branchProtection!: BranchProtection;

	private disposables: Disposable[] = [];

	constructor(
		private readonly repositoryRoot: Uri,
		private readonly logger: LogOutputChannel
	) {
		const onDidChangeBranchProtectionEvent = filterEvent(workspace.onDidChangeConfiguration, e => e.affectsConfiguration('git.branchProtection', repositoryRoot));
		onDidChangeBranchProtectionEvent(this.updateBranchProtection, this, this.disposables);
		logger.debug(`constructor(repositoryRoot=${repositoryRoot},logger=${logger}): onDidChangeBranchProtectionEvent → ${onDidChangeBranchProtectionEvent}`);

		// Update default branch protection when the workspace folders change
		workspace.onDidChangeWorkspaceFolders(this.updateBranchProtection, this, this.disposables);

		this.updateBranchProtection();
	}

	provideBranchProtection(): BranchProtection[] {
		logger.debug('>>> Entering provideBranchProtection()');
		logger.debug('<<< Exiting provideBranchProtection()');
		return [this.branchProtection];
	}

	private updateBranchProtection(): void {
		logger.debug('>>> Entering updateBranchProtection()');
		const scopedConfig = workspace.getConfiguration('git', this.repositoryRoot);
		logger.debug(`updateBranchProtection(): scopedConfig → ${scopedConfig}`);
		const branchProtectionConfig = scopedConfig.get<unknown>('branchProtection') ?? [];
		logger.debug(`updateBranchProtection(): branchProtectionConfig → ${branchProtectionConfig}`);
		const branchProtectionValues = Array.isArray(branchProtectionConfig) ? branchProtectionConfig : [branchProtectionConfig];
		logger.debug(`updateBranchProtection(): branchProtectionValues → ${branchProtectionValues}`);

		this.logger.trace('[GitBranchProtectionProvider][updateBranchProtection] Updating branch protection for repository:', this.repositoryRoot.fsPath);
		this.logger.trace('[GitBranchProtectionProvider][updateBranchProtection] Workspace folders:', workspace.workspaceFolders?.map(folder => folder.uri.fsPath));
		this.logger.trace('[GitBranchProtectionProvider][updateBranchProtection] BranchProtection configuration values:', branchProtectionValues);

		const branches = branchProtectionValues
			.map(bp => typeof bp === 'string' ? bp.trim() : '')
			.filter(bp => bp !== '');

		this.branchProtection = { remote: '', rules: [{ include: branches }] };
		this._onDidChangeBranchProtection.fire(this.repositoryRoot);
		logger.debug(`updateBranchProtection(): this.branchProtection → ${this.branchProtection}`);
	}

	dispose(): void {
		logger.debug('>>> Entering dispose()');
		this.disposables = dispose(this.disposables);
		logger.debug('<<< Exiting dispose()');
	}
}
