/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as path from 'path';
import * as vscode from 'vscode';
import logger from "./utils/logger.js";
import { RefType } from './api/git.constants';
import { Model } from './model';

export class GitEditSessionIdentityProvider implements vscode.EditSessionIdentityProvider, vscode.Disposable {

	private providerRegistration: vscode.Disposable;

	constructor(private model: Model) {
		logger.debug(`>>> Entering constructor(Model=${Model})`);
		this.providerRegistration = vscode.Disposable.from(
			vscode.workspace.registerEditSessionIdentityProvider('file', this),
			vscode.workspace.onWillCreateEditSessionIdentity((e) => {
				e.waitUntil(
					this._onWillCreateEditSessionIdentity(e.workspaceFolder).catch(err => {
						if (err instanceof vscode.CancellationError) {
							logger.error(`Exception in constructor(Model=${Model}): (no error binding)`);
							logger.debug(`<<< Exiting constructor(Model=${Model})`);
							throw err;
						}
					})
				);
			})
		);
	}

	dispose() {
		logger.debug('>>> Entering dispose()');
		this.providerRegistration.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	async provideEditSessionIdentity(workspaceFolder: vscode.WorkspaceFolder, token: vscode.CancellationToken): Promise<string | undefined> {
		await this.model.openRepository(path.dirname(workspaceFolder.uri.fsPath));

		const repository = this.model.getRepository(workspaceFolder.uri);
		await repository?.status();

		if (!repository || !repository?.HEAD?.upstream) {
			return undefined;
		}

		const remoteUrl = repository.remotes.find((remote) => remote.name === repository.HEAD?.upstream?.remote)?.pushUrl?.replace(/^(git@[^\/:]+)(:)/i, 'ssh://$1/');
		const remote = remoteUrl ? await vscode.workspace.getCanonicalUri(vscode.Uri.parse(remoteUrl), { targetScheme: 'https' }, token) : null;

		return JSON.stringify({
			remote: remote?.toString() ?? remoteUrl,
			ref: repository.HEAD?.upstream?.name ?? null,
			sha: repository.HEAD?.commit ?? null,
		});
	}

	provideEditSessionIdentityMatch(identity1: string, identity2: string): vscode.EditSessionIdentityMatch {
		try {
			const normalizedIdentity1 = normalizeEditSessionIdentity(identity1);
			logger.debug(`provideEditSessionIdentityMatch(identity1=${identity1},identity2=${identity2}): normalizedIdentity1 → ${normalizedIdentity1}`);
			const normalizedIdentity2 = normalizeEditSessionIdentity(identity2);
			logger.debug(`provideEditSessionIdentityMatch(identity1=${identity1},identity2=${identity2}): normalizedIdentity2 → ${normalizedIdentity2}`);

			if (normalizedIdentity1.remote === normalizedIdentity2.remote &&
				normalizedIdentity1.ref === normalizedIdentity2.ref &&
				normalizedIdentity1.sha === normalizedIdentity2.sha) {
				logger.debug(`>>> Entering provideEditSessionIdentityMatch(identity1=${identity1},identity2=${identity2})`);
				// This is a perfect match
				logger.debug(`<<< Exiting provideEditSessionIdentityMatch(identity1=${identity1},identity2=${identity2})`);
				return vscode.EditSessionIdentityMatch.Complete;
			} else if (normalizedIdentity1.remote === normalizedIdentity2.remote &&
				normalizedIdentity1.ref === normalizedIdentity2.ref &&
				normalizedIdentity1.sha !== normalizedIdentity2.sha) {
				// Same branch and remote but different SHA
				return vscode.EditSessionIdentityMatch.Partial;
			} else {
				return vscode.EditSessionIdentityMatch.None;
			}
		} catch (ex) {
			return vscode.EditSessionIdentityMatch.Partial;
		}
	}

	private async _onWillCreateEditSessionIdentity(workspaceFolder: vscode.WorkspaceFolder): Promise<void> {
		logger.debug(`>>> Entering _onWillCreateEditSessionIdentity(workspaceFolder=${workspaceFolder})`);
		await this._doPublish(workspaceFolder);
		logger.debug(`<<< Exiting _onWillCreateEditSessionIdentity(workspaceFolder=${workspaceFolder})`);
	}

	private async _doPublish(workspaceFolder: vscode.WorkspaceFolder) {
		logger.debug(`>>> Entering _doPublish(workspaceFolder=${workspaceFolder})`);
		await this.model.openRepository(path.dirname(workspaceFolder.uri.fsPath));

		const repository = this.model.getRepository(workspaceFolder.uri);
		logger.debug(`_doPublish(workspaceFolder=${workspaceFolder}): repository → ${repository}`);
		if (!repository) {
			return;
		}
		const startTime: number = Date.now();

		await repository.status();
		logger.info(`_doPublish(workspaceFolder)=${workspaceFolder}: database operation took ${Date.now() - startTime} ms`);

		if (!repository.HEAD?.commit) {
			// Handle publishing empty repository with no commits

			const yes = vscode.l10n.t('Yes');
			const selection = await vscode.window.showInformationMessage(
				vscode.l10n.t('Would you like to publish this repository to continue working on it elsewhere?'),
				{ modal: true },
				yes
			);
			if (selection !== yes) {
				logger.debug(`_doPublish(workspaceFolder=${workspaceFolder}): yes → ${yes}`);
				throw new vscode.CancellationError();
			}
			await repository.commit('Initial commit', { all: true });
			await vscode.commands.executeCommand('git.publish');
		} else if (!repository.HEAD?.upstream && repository.HEAD?.type === RefType.Head) {
			// If this branch hasn't been published to the remote yet,
			// ensure that it is published before Continue On is invoked

			const publishBranch = vscode.l10n.t('Publish Branch');
			const selection = await vscode.window.showInformationMessage(
				vscode.l10n.t('The current branch is not published to the remote. Would you like to publish it to access your changes elsewhere?'),
				{ modal: true },
				publishBranch
			);
			if (selection !== publishBranch) {
				logger.debug(`_doPublish(workspaceFolder=${workspaceFolder}): publishBranch → ${publishBranch}`);
				throw new vscode.CancellationError();
			}

			await vscode.commands.executeCommand('git.publish');
		}
		logger.debug(`<<< Exiting _doPublish(workspaceFolder=${workspaceFolder})`);
	}
}

function normalizeEditSessionIdentity(identity: string) {
	logger.debug(`>>> Entering normalizeEditSessionIdentity(identity=${identity})`);
	let { remote, ref, sha } = JSON.parse(identity);

	if (typeof remote === 'string' && remote.endsWith('.git')) {
		remote = remote.slice(0, remote.length - 4);
	}

	logger.debug(`<<< Exiting normalizeEditSessionIdentity(identity=${identity})`);
	return {
		remote,
		ref,
		sha
	};
}
