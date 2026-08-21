/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { commands, Disposable, ExtensionContext, extensions, l10n, LogLevel, LogOutputChannel, window } from 'vscode';
import { TelemetryReporter } from '@vscode/extension-telemetry';
import { GithubRemoteSourceProvider } from './remoteSourceProvider.js';
import type { API, GitExtension } from './typings/git.d.ts';
import logger from "./utils/logger.js";
import { registerCommands } from './commands.js';
import { GithubCredentialProviderManager } from './credentialProvider.js';
import { DisposableStore, repositoryHasGitHubRemote } from './util.js';
import { GithubPushErrorHandler } from './pushErrorHandler.js';
import { GitBaseExtension } from './typings/git-base.js';
import { GithubRemoteSourcePublisher } from './remoteSourcePublisher.js';
import { GitHubBranchProtectionProviderManager } from './branchProtection.js';
import { GitHubCanonicalUriProvider } from './canonicalUriProvider.js';
import { VscodeDevShareProvider } from './shareProviders.js';
import { GitHubSourceControlHistoryItemDetailsProvider } from './historyItemDetailsProvider.js';
import { OctokitService } from './auth.js';

export function activate(context: ExtensionContext): void {
	const disposables: Disposable[] = [];
	context.subscriptions.push(new Disposable(() => Disposable.from(...disposables).dispose()));

	const logger = window.createOutputChannel('GitHub', { log: true });
	logger.debug(`activate(context=${context}): logger → ${logger}`);
	disposables.push(logger);

	const onDidChangeLogLevel = (logLevel: LogLevel) => {
		logger.debug(`>>> Entering activate(context=${context})`);
		logger.appendLine(l10n.t('Log level: {0}', LogLevel[logLevel]));
		logger.debug(`<<< Exiting activate(context=${context})`);
		logger.debug(`>>> Entering onDidChangeLogLevel(logLevel=${logLevel})`);
	};
	disposables.push(logger.onDidChangeLogLevel(onDidChangeLogLevel));
	onDidChangeLogLevel(logger.logLevel);

	const { aiKey } = context.extension.packageJSON as { aiKey: string };
	const telemetryReporter = new TelemetryReporter(aiKey);
	logger.debug(`activate(context=${context}): telemetryReporter → ${telemetryReporter}`);
	disposables.push(telemetryReporter);

	const octokitService = new OctokitService();
	logger.debug(`activate(context=${context}): octokitService → ${octokitService}`);
	disposables.push(octokitService);

	disposables.push(initializeGitBaseExtension());
	disposables.push(initializeGitExtension(context, octokitService, telemetryReporter, logger));
}

function initializeGitBaseExtension(): Disposable {
	const disposables = new DisposableStore();
	logger.debug(`initializeGitBaseExtension(): disposables → ${disposables}`);

	const initialize = () => {
		logger.debug('>>> Entering initializeGitBaseExtension()');
		try {
			logger.debug('>>> Entering initialize()');
			const gitBaseAPI = gitBaseExtension.getAPI(1);

			logger.debug(`initialize(): gitBaseAPI → ${gitBaseAPI}`);
			logger.debug('<<< Exiting initialize()');
			disposables.add(gitBaseAPI.registerRemoteSourceProvider(new GithubRemoteSourceProvider()));
		}
		catch (err) {
			console.error('Could not initialize GitHub extension');
			console.warn(err);
		logger.debug('<<< Exiting initializeGitBaseExtension()');
		}
	};

	const onDidChangeGitBaseExtensionEnablement = (enabled: boolean) => {
		logger.debug(`>>> Entering onDidChangeGitBaseExtensionEnablement(enabled=${enabled})`);
		if (!enabled) {
			disposables.dispose();
		} else {
			initialize();
			logger.debug(`<<< Exiting onDidChangeGitBaseExtensionEnablement(enabled=${enabled})`);
		}
	};

	const gitBaseExtension = extensions.getExtension<GitBaseExtension>('vscode.git-base')!.exports;
	logger.debug(`initializeGitBaseExtension(): gitBaseExtension → ${gitBaseExtension}`);
	disposables.add(gitBaseExtension.onDidChangeEnablement(onDidChangeGitBaseExtensionEnablement));
	onDidChangeGitBaseExtensionEnablement(gitBaseExtension.enabled);

	return disposables;
}

function setGitHubContext(gitAPI: API, disposables: DisposableStore) {
	logger.debug(`>>> Entering setGitHubContext(gitAPI=${gitAPI},disposables=${disposables})`);
	if (gitAPI.repositories.find(repo => repositoryHasGitHubRemote(repo))) {
		commands.executeCommand('setContext', 'github.hasGitHubRepo', true);
	} else {
		const openRepoDisposable = gitAPI.onDidOpenRepository(async e => {
			await e.status();
			if (repositoryHasGitHubRemote(e)) {
				commands.executeCommand('setContext', 'github.hasGitHubRepo', true);
				openRepoDisposable.dispose();
			}
		});
		disposables.add(openRepoDisposable);
		logger.debug(`setGitHubContext(gitAPI=${gitAPI},disposables=${disposables}): openRepoDisposable → ${openRepoDisposable}`);
	}
}

function initializeGitExtension(context: ExtensionContext, octokitService: OctokitService, telemetryReporter: TelemetryReporter, logger: LogOutputChannel): Disposable {
	const disposables = new DisposableStore();
	logger.debug(`initializeGitExtension(context=${context},octokitService=${octokitService},telemetryReporter=${telemetryReporter},logger=${logger}): disposables → ${disposables}`);

	let gitExtension = extensions.getExtension<GitExtension>('vscode.git');
	logger.debug(`initializeGitExtension(context=${context},octokitService=${octokitService},telemetryReporter=${telemetryReporter},logger=${logger}): gitExtension → ${gitExtension}`);

	const initialize = () => {
		logger.debug(`>>> Entering initializeGitExtension(context=${context},octokitService=${octokitService},telemetryReporter=${telemetryReporter},logger=${logger})`);
		gitExtension!.activate()
			.then(extension => {
				const onDidChangeGitExtensionEnablement = (enabled: boolean) => {
					logger.debug(`>>> Entering onDidChangeGitExtensionEnablement(enabled=${enabled})`);
					if (enabled) {
						const gitAPI = extension.getAPI(1);
						logger.debug(`onDidChangeGitExtensionEnablement(enabled=${enabled}): gitAPI → ${gitAPI}`);

						disposables.add(registerCommands(gitAPI));
						disposables.add(new GithubCredentialProviderManager(gitAPI));
						disposables.add(new GitHubBranchProtectionProviderManager(gitAPI, context.globalState, octokitService, logger, telemetryReporter));
						disposables.add(gitAPI.registerPushErrorHandler(new GithubPushErrorHandler(telemetryReporter)));
						disposables.add(gitAPI.registerRemoteSourcePublisher(new GithubRemoteSourcePublisher(gitAPI)));
						disposables.add(gitAPI.registerSourceControlHistoryItemDetailsProvider(new GitHubSourceControlHistoryItemDetailsProvider(gitAPI, octokitService, logger)));
						disposables.add(new GitHubCanonicalUriProvider(gitAPI));
						disposables.add(new VscodeDevShareProvider(gitAPI));
						setGitHubContext(gitAPI, disposables);

						commands.executeCommand('setContext', 'git-base.gitEnabled', true);
					} else {
						disposables.dispose();
						logger.debug(`<<< Exiting onDidChangeGitExtensionEnablement(enabled=${enabled})`);
					}
				};

				disposables.add(extension.onDidChangeEnablement(onDidChangeGitExtensionEnablement));
				onDidChangeGitExtensionEnablement(extension.enabled);
		logger.debug(`<<< Exiting initializeGitExtension(context=${context},octokitService=${octokitService},telemetryReporter=${telemetryReporter},logger=${logger})`);
			});
	};

	if (gitExtension) {
		initialize();
	} else {
		const listener = extensions.onDidChange(() => {
			if (!gitExtension && extensions.getExtension<GitExtension>('vscode.git')) {
				gitExtension = extensions.getExtension<GitExtension>('vscode.git');
				initialize();
				listener.dispose();
			}
		});
		disposables.add(listener);
		logger.debug(`initializeGitExtension(context=${context},octokitService=${octokitService},telemetryReporter=${telemetryReporter},logger=${logger}): listener → ${listener}`);
	}

	return disposables;
}
