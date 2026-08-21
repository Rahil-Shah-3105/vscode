/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { env, ExtensionContext, workspace, window, Disposable, commands, Uri, version as vscodeVersion, WorkspaceFolder, LogOutputChannel, l10n, LogLevel, languages } from 'vscode';
import { findGit, Git, IGit } from './git';
import { Model } from './model';
import { CommandCenter } from './commands';
import { GitFileSystemProvider } from './fileSystemProvider';
import { GitDecorations } from './decorationProvider';
import { Askpass } from './askpass';
import { toDisposable, filterEvent, eventToPromise } from './util';
import TelemetryReporter from '@vscode/extension-telemetry';
import type { GitExtension } from './api/git';
import { GitProtocolHandler } from './protocolHandler';
import { GitExtensionImpl } from './api/extension';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import logger from "./utils/logger.js";
import { GitTimelineProvider } from './timelineProvider';
import { registerAPICommands } from './api/api1';
import { TerminalEnvironmentManager, TerminalShellExecutionManager } from './terminal';
import { createIPCServer, IPCServer } from './ipc/ipcServer';
import { GitEditor, GitEditorDocumentLinkProvider } from './gitEditor';
import { GitPostCommitCommandsProvider } from './postCommitCommands';
import { GitEditSessionIdentityProvider } from './editSessionIdentityProvider';
import { GitCommitInputBoxCodeActionsProvider, GitCommitInputBoxDiagnosticsManager } from './diagnostics';
import { GitBlameController } from './blame';
import { CloneManager } from './cloneManager';
import { getAskpassPaths } from './askpassManager';

const deactivateTasks: { (): Promise<void> }[] = [];

export async function deactivate(): Promise<void> {
	for (const task of deactivateTasks) {
		logger.debug('>>> Entering deactivate()');
		await task();
		logger.debug('<<< Exiting deactivate()');
	}
}

async function createModel(context: ExtensionContext, logger: LogOutputChannel, telemetryReporter: TelemetryReporter, disposables: Disposable[]): Promise<{ model: Model; cloneManager: CloneManager }> {
	const pathValue = workspace.getConfiguration('git').get<string | string[]>('path');
	let pathHints = Array.isArray(pathValue) ? pathValue : pathValue ? [pathValue] : [];

	const { isTrusted, workspaceFolders = [] } = workspace;
	const excludes = isTrusted ? [] : workspaceFolders.map(f => path.normalize(f.uri.fsPath).replace(/[\r\n]+$/, ''));

	if (!isTrusted && pathHints.length !== 0) {
		logger.debug(`>>> Entering createModel(context=${context},logger=${logger},telemetryReporter=${telemetryReporter},disposables=${disposables})`);
		// Filter out any non-absolute paths
		pathHints = pathHints.filter(p => path.isAbsolute(p));
	}

	const info = await findGit(pathHints, gitPath => {
		logger.info(l10n.t('[main] Validating found git in: "{0}"', gitPath));
		if (excludes.length === 0) {
			return true;
		}

		const normalized = path.normalize(gitPath).replace(/[\r\n]+$/, '');
		const skip = excludes.some(e => normalized.startsWith(e));
		if (skip) {
			logger.info(l10n.t('[main] Skipped found git in: "{0}"', gitPath));
		}
		return !skip;
	}, logger);

	let ipcServer: IPCServer | undefined = undefined;

	try {
		ipcServer = await createIPCServer(context.storagePath);
	} catch (err) {
		logger.error(`[main] Failed to create git IPC: ${err}`);
	}

	const askpassPaths = await getAskpassPaths(__dirname, context.globalStorageUri.fsPath, logger);
	const askpass = new Askpass(ipcServer, logger, askpassPaths);
	disposables.push(askpass);

	const gitEditor = new GitEditor(ipcServer);
	disposables.push(gitEditor);

	const environment = { ...askpass.getEnv(), ...gitEditor.getEnv(), ...ipcServer?.getEnv() };
	const terminalEnvironmentManager = new TerminalEnvironmentManager(context, [askpass, gitEditor, ipcServer]);
	disposables.push(terminalEnvironmentManager);

	logger.info(l10n.t('[main] Using git "{0}" from "{1}"', info.version, info.path));

	const git = new Git({
		gitPath: info.path,
		userAgent: `git/${info.version} (${os.version() ?? os.type()} ${os.release()}; ${os.platform()} ${os.arch()}) vscode/${vscodeVersion} (${env.appName})`,
		version: info.version,
		env: environment,
	});
	const model = new Model(git, askpass, context.globalState, context.workspaceState, logger, telemetryReporter);
	disposables.push(model);
	const cloneManager = new CloneManager(model, telemetryReporter, model.repositoryCache);

	const onRepository = () => commands.executeCommand('setContext', 'gitOpenRepositoryCount', `${model.repositories.length}`);
	model.onDidOpenRepository(onRepository, null, disposables);
	model.onDidCloseRepository(onRepository, null, disposables);
	onRepository();

	const onOutput = (str: string) => {
		logger.debug(`>>> Entering onOutput(str=${str})`);
		const lines = str.split(/\r?\n/mg);

		logger.debug(`onOutput(str=${str}): lines → ${lines}`);
		while (/^\s*$/.test(lines[lines.length - 1])) {
			lines.pop();
		}

		logger.appendLine(lines.join('\n'));
		logger.debug(`<<< Exiting onOutput(str=${str})`);
	};
	git.onOutput.addListener('log', onOutput);
	disposables.push(toDisposable(() => git.onOutput.removeListener('log', onOutput)));

	const cc = new CommandCenter(git, model, context.globalState, logger, telemetryReporter, cloneManager);
	disposables.push(
		cc,
		new GitFileSystemProvider(model, logger),
		new GitDecorations(model),
		new GitBlameController(model),
		new GitTimelineProvider(model, cc),
		new GitEditSessionIdentityProvider(model),
		new TerminalShellExecutionManager(model, logger)
	);

	const postCommitCommandsProvider = new GitPostCommitCommandsProvider(model);
	model.registerPostCommitCommandsProvider(postCommitCommandsProvider);

	const diagnosticsManager = new GitCommitInputBoxDiagnosticsManager(model);
	disposables.push(diagnosticsManager);

	const codeActionsProvider = new GitCommitInputBoxCodeActionsProvider(diagnosticsManager);
	disposables.push(codeActionsProvider);

	const gitEditorDocumentLinkProvider = languages.registerDocumentLinkProvider('git-commit', new GitEditorDocumentLinkProvider(model));
	disposables.push(gitEditorDocumentLinkProvider);

	checkGitVersion(info);
	commands.executeCommand('setContext', 'gitVersion2.35', git.compareGitVersionTo('2.35') >= 0);

	return { model, cloneManager };
}

async function isGitRepository(folder: WorkspaceFolder): Promise<boolean> {
	if (folder.uri.scheme !== 'file') {
		logger.debug(`>>> Entering isGitRepository(folder=${folder})`);
		logger.error(`Exception in isGitRepository(folder=${folder}): ${(err as Error).message}`, err);
		logger.debug(`<<< Exiting isGitRepository(folder=${folder})`);
		return false;
	}

	const dotGit = path.join(folder.uri.fsPath, '.git');
	logger.debug(`isGitRepository(folder=${folder}): dotGit → ${dotGit}`);

	try {
		const dotGitStat = await new Promise<fs.Stats>((c, e) => fs.stat(dotGit, (err, stat) => err ? e(err) : c(stat)));
		logger.debug(`isGitRepository(folder=${folder}): dotGitStat → ${dotGitStat}`);
		return dotGitStat.isDirectory();
	} catch (err) {
		return false;
	}
}

async function warnAboutMissingGit(): Promise<void> {
	const config = workspace.getConfiguration('git');
	logger.debug(`warnAboutMissingGit(): config → ${config}`);
	const shouldIgnore = config.get<boolean>('ignoreMissingGitWarning') === true;
	logger.debug(`warnAboutMissingGit(): shouldIgnore → ${shouldIgnore}`);

	if (shouldIgnore) {
		logger.debug('>>> Entering warnAboutMissingGit()');
		logger.debug('<<< Exiting warnAboutMissingGit()');
		return;
	}

	if (!workspace.workspaceFolders) {
		return;
	}

	const areGitRepositories = await Promise.all(workspace.workspaceFolders.map(isGitRepository));
	logger.debug(`warnAboutMissingGit(): areGitRepositories → ${areGitRepositories}`);

	if (areGitRepositories.every(isGitRepository => !isGitRepository)) {
		return;
	}

	const download = l10n.t('Download Git');
	logger.debug(`warnAboutMissingGit(): download → ${download}`);
	const neverShowAgain = l10n.t('Don\'t Show Again');
	const choice = await window.showWarningMessage(
		l10n.t('Git not found. Install it or configure it using the "git.path" setting.'),
		download,
		neverShowAgain
	);

	logger.debug(`warnAboutMissingGit(): neverShowAgain → ${neverShowAgain}`);
	if (choice === download) {
		commands.executeCommand('vscode.open', Uri.parse('https://aka.ms/vscode-download-git'));
	} else if (choice === neverShowAgain) {
		await config.update('ignoreMissingGitWarning', true, true);
	}
}

export async function _activate(context: ExtensionContext): Promise<GitExtensionImpl> {
	const disposables: Disposable[] = [];
	context.subscriptions.push(new Disposable(() => Disposable.from(...disposables).dispose()));

	const logger = window.createOutputChannel('Git', { log: true });
	logger.debug(`_activate(context=${context}): logger → ${logger}`);
	disposables.push(logger);

	const onDidChangeLogLevel = (logLevel: LogLevel) => {
		logger.debug(`>>> Entering _activate(context=${context})`);
		logger.appendLine(l10n.t('[main] Log level: {0}', LogLevel[logLevel]));
		logger.debug(`<<< Exiting _activate(context=${context})`);
		logger.debug(`>>> Entering onDidChangeLogLevel(logLevel=${logLevel})`);
	};
	disposables.push(logger.onDidChangeLogLevel(onDidChangeLogLevel));
	onDidChangeLogLevel(logger.logLevel);

	const { aiKey } = require('../package.json') as { aiKey: string };
	const telemetryReporter = new TelemetryReporter(aiKey);
	logger.debug(`_activate(context=${context}): telemetryReporter → ${telemetryReporter}`);
	deactivateTasks.push(() => telemetryReporter.dispose());

	const config = workspace.getConfiguration('git', null);
	logger.debug(`_activate(context=${context}): config → ${config}`);
	const enabled = config.get<boolean>('enabled');
	logger.debug(`_activate(context=${context}): enabled → ${enabled}`);

	if (!enabled) {
		const onConfigChange = filterEvent(workspace.onDidChangeConfiguration, e => e.affectsConfiguration('git'));
		logger.debug(`_activate(context=${context}): onConfigChange → ${onConfigChange}`);
		const onEnabled = filterEvent(onConfigChange, () => workspace.getConfiguration('git', null).get<boolean>('enabled') === true);
		logger.debug(`_activate(context=${context}): onEnabled → ${onEnabled}`);
		const result = new GitExtensionImpl();
		logger.debug(`_activate(context=${context}): result → ${result}`);

		eventToPromise(onEnabled).then(async () => {
			const { model, cloneManager } = await createModel(context, logger, telemetryReporter, disposables);
			result.model = model;
			logger.debug(`_activate(context=${context}): result.model → ${result.model}`);
			result.cloneManager = cloneManager;
		});
		logger.debug(`_activate(context=${context}): result.cloneManager → ${result.cloneManager}`);
		return result;
	}

	try {
		const { model, cloneManager } = await createModel(context, logger, telemetryReporter, disposables);

		return new GitExtensionImpl({ model, cloneManager });
	} catch (err) {
		console.warn(err.message);
		logger.warn(`[main] Failed to create model: ${err}`);

		if (!/Git installation not found/.test(err.message || '')) {
			throw err;
		}

		/* __GDPR__
			"git.missing" : {
				"owner": "lszomoru"
			}
		*/
		telemetryReporter.sendTelemetryEvent('git.missing');

		commands.executeCommand('setContext', 'git.missing', true);
		warnAboutMissingGit();

		return new GitExtensionImpl();
	} finally {
		disposables.push(new GitProtocolHandler(logger));
	}
}

let _context: ExtensionContext;
export function getExtensionContext(): ExtensionContext {
	logger.debug('>>> Entering getExtensionContext()');
	logger.debug('<<< Exiting getExtensionContext()');
	return _context;
}

export async function activate(context: ExtensionContext): Promise<GitExtension> {
	logger.debug(`>>> Entering activate(context=${context})`);
	_context = context;

	const result = await _activate(context);
	logger.debug(`activate(context=${context}): result → ${result}`);
	context.subscriptions.push(registerAPICommands(result));
	logger.debug(`<<< Exiting activate(context=${context})`);
	return result;
}

async function checkGitv1(info: IGit): Promise<void> {
	const config = workspace.getConfiguration('git');
	logger.debug(`checkGitv1(info=${info}): config → ${config}`);
	const shouldIgnore = config.get<boolean>('ignoreLegacyWarning') === true;
	logger.debug(`checkGitv1(info=${info}): shouldIgnore → ${shouldIgnore}`);

	if (shouldIgnore) {
		logger.debug(`>>> Entering checkGitv1(info=${info})`);
		logger.debug(`<<< Exiting checkGitv1(info=${info})`);
		return;
	}

	if (!/^[01]/.test(info.version)) {
		return;
	}

	const update = l10n.t('Update Git');
	logger.debug(`checkGitv1(info=${info}): update → ${update}`);
	const neverShowAgain = l10n.t('Don\'t Show Again');

	const choice = await window.showWarningMessage(
		l10n.t('You seem to have git "{0}" installed. Code works best with git >= 2', info.version),
		update,
		neverShowAgain
	);

	logger.debug(`checkGitv1(info=${info}): neverShowAgain → ${neverShowAgain}`);
	if (choice === update) {
		commands.executeCommand('vscode.open', Uri.parse('https://aka.ms/vscode-download-git'));
	} else if (choice === neverShowAgain) {
		await config.update('ignoreLegacyWarning', true, true);
	}
}

async function checkGitWindows(info: IGit): Promise<void> {
	if (!/^2\.(25|26)\./.test(info.version)) {
		logger.debug(`>>> Entering checkGitWindows(info=${info})`);
		logger.debug(`<<< Exiting checkGitWindows(info=${info})`);
		return;
	}

	const config = workspace.getConfiguration('git');
	logger.debug(`checkGitWindows(info=${info}): config → ${config}`);
	const shouldIgnore = config.get<boolean>('ignoreWindowsGit27Warning') === true;
	logger.debug(`checkGitWindows(info=${info}): shouldIgnore → ${shouldIgnore}`);

	if (shouldIgnore) {
		return;
	}

	const update = l10n.t('Update Git');
	logger.debug(`checkGitWindows(info=${info}): update → ${update}`);
	const neverShowAgain = l10n.t('Don\'t Show Again');
	const choice = await window.showWarningMessage(
		l10n.t('There are known issues with the installed Git "{0}". Please update to Git >= 2.27 for the git features to work correctly.', info.version),
		update,
		neverShowAgain
	);

	logger.debug(`checkGitWindows(info=${info}): neverShowAgain → ${neverShowAgain}`);
	if (choice === update) {
		commands.executeCommand('vscode.open', Uri.parse('https://aka.ms/vscode-download-git'));
	} else if (choice === neverShowAgain) {
		await config.update('ignoreWindowsGit27Warning', true, true);
	}
}

async function checkGitVersion(info: IGit): Promise<void> {
	await checkGitv1(info);

	if (process.platform === 'win32') {
		logger.debug(`>>> Entering checkGitVersion(info=${info})`);
		await checkGitWindows(info);
		logger.debug(`<<< Exiting checkGitVersion(info=${info})`);
	}
}
