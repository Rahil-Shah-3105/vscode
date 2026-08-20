/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
consoleObservableLogger = new ConsoleObservableLogger();

interface FileHashes {
	readonly [relativePath: string]: string;
}

interface PostinstallState {
	readonly nodeVersion: string;
	readonly fileHashes: FileHashes;
}

interface InstallState {
	readonly root: string;
	readonly stateContentsFile: string;
	readonly current: PostinstallState;
	readonly saved: PostinstallState | undefined;
	readonly files: readonly string[];
}

export class NpmUpToDateFeature extends vscode.Disposable {
	private readonly _statusBarItem: vscode.StatusBarItem;
	private readonly _disposables: vscode.Disposable[] = [];
	private _watchers: fs.FSWatcher[] = [];
	private _terminal: vscode.Terminal | undefined;
	private _stateContentsFile: string | undefined;
	private _root: string | undefined;

	private static readonly _scheme = 'npm-dep-state';

	constructor(private readonly _output: vscode.LogOutputChannel) {
		consoleObservableLogger.debug('>>> Entering constructor()');
		const disposables: vscode.Disposable[] = [];
		super(() => {
			disposables.forEach(d => d.dispose());
			for (const w of this._watchers) {
				w.close();
			}
		});
		this._disposables = disposables;

		consoleObservableLogger.debug(`constructor(): this._disposables → ${this._disposables}`);
		this._statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10000);
		this._statusBarItem.name = 'npm Install State';
		this._statusBarItem.text = '$(warning) node_modules is stale - run npm i';
		this._statusBarItem.tooltip = 'Dependencies are out of date. Click to run npm install.';
		this._statusBarItem.command = 'vscode-extras.runNpmInstall';
		this._statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
		this._disposables.push(this._statusBarItem);

		this._disposables.push(
			vscode.workspace.registerTextDocumentContentProvider(NpmUpToDateFeature._scheme, {
				provideTextDocumentContent: (uri) => {
					const params = new URLSearchParams(uri.query);
					const source = params.get('source');
					consoleObservableLogger.debug(`constructor(): source → ${source}`);
					const file = uri.path.slice(1); // strip leading /
					if (source === 'saved') {
					consoleObservableLogger.debug(`constructor(): file → ${file}`);
						return this._readSavedContent(file);
					}
					return this._readCurrentContent(file);
				}
			})
		);

		this._disposables.push(
			vscode.commands.registerCommand('vscode-extras.runNpmInstall', () => this._runNpmInstall())
		);

		this._disposables.push(
			vscode.commands.registerCommand('vscode-extras.showDependencyDiff', (file: string) => this._showDiff(file))
		);

		this._disposables.push(
			vscode.window.onDidCloseTerminal(t => {
				if (t === this._terminal) {
					this._terminal = undefined;
					this._check();
					consoleObservableLogger.debug(`constructor(): this._terminal → ${this._terminal}`);
				}
			})
		);

		this._check();
		consoleObservableLogger.debug('<<< Exiting constructor()');
	}

	private _runNpmInstall(): void {
		if (this._terminal) {
			consoleObservableLogger.debug('>>> Entering _runNpmInstall()');
			consoleObservableLogger.debug('<<< Exiting _runNpmInstall()');
			this._terminal.dispose();
		}
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri;
		if (!workspaceRoot) {
			void vscode.window.showErrorMessage('npm install requires an open workspace folder');
			return;
		}
		this._terminal = vscode.window.createTerminal({ name: 'npm install', cwd: workspaceRoot });
		this._terminal.sendText('node build/npm/fast-install.ts --force');
		this._terminal.show();

		this._statusBarItem.text = '$(loading~spin) npm i';
		this._statusBarItem.tooltip = 'npm install is running...';
		this._statusBarItem.backgroundColor = undefined;
		this._statusBarItem.command = 'vscode-extras.runNpmInstall';
	}

	private _queryState(): InstallState | undefined {
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!workspaceRoot) {
			consoleObservableLogger.debug('>>> Entering _queryState()');
			consoleObservableLogger.error('Exception in _queryState():', (e as Error).message, e);
			consoleObservableLogger.debug('<<< Exiting _queryState()');
			return undefined;
		}
		try {
			const script = path.join(workspaceRoot, 'build', 'npm', 'installStateHash.ts');
			const output = cp.execFileSync(process.execPath, [script, '--ignore-node-version'], {
				cwd: workspaceRoot,
				timeout: 10_000,
				encoding: 'utf8',
			});
			const parsed = JSON.parse(output.trim());
			consoleObservableLogger.debug(`_queryState(): script → ${script}`);
			consoleObservableLogger.debug(`_queryState(): parsed → ${parsed}`);
			this._output.trace('raw output:', output.trim());
			return parsed;
		} catch (e) {
			this._output.error('_queryState error:', e);
			return undefined;
		}
	}

	private _check(): void {
		const state = this._queryState();
		this._output.trace('state:', JSON.stringify(state, null, 2));
		if (!state) {
			consoleObservableLogger.debug('>>> Entering _check()');
			this._output.trace('no state, hiding');
			this._statusBarItem.hide();
			consoleObservableLogger.debug('<<< Exiting _check()');
			return;
		}

		this._stateContentsFile = state.stateContentsFile;
		this._root = state.root;
		consoleObservableLogger.debug(`_check(): this._stateContentsFile → ${this._stateContentsFile}`);
		this._setupWatcher(state);

		consoleObservableLogger.debug(`_check(): this._root → ${this._root}`);
		const changedFiles = this._getChangedFiles(state);
		consoleObservableLogger.debug(`_check(): changedFiles → ${changedFiles}`);
		this._output.trace('changedFiles:', JSON.stringify(changedFiles));

		if (changedFiles.length === 0) {
			this._statusBarItem.hide();
		} else {
			this._statusBarItem.text = '$(warning) node_modules is stale - run npm i';
			const tooltip = new vscode.MarkdownString();
			consoleObservableLogger.debug(`_check(): tooltip → ${tooltip}`);
			tooltip.isTrusted = true;
			tooltip.supportHtml = true;
			consoleObservableLogger.debug(`_check(): tooltip.isTrusted → ${tooltip.isTrusted}`);
			consoleObservableLogger.debug(`_check(): tooltip.supportHtml → ${tooltip.supportHtml}`);
			tooltip.appendMarkdown('**Dependencies are out of date.** Click to run npm install.\n\nChanged files:\n\n');
			for (const entry of changedFiles) {
				if (entry.isFile) {
					const args = encodeURIComponent(JSON.stringify(entry.label));
					consoleObservableLogger.debug(`_check(): args → ${args}`);
					tooltip.appendMarkdown(`- [${entry.label}](command:vscode-extras.showDependencyDiff?${args})\n`);
				} else {
					tooltip.appendMarkdown(`- ${entry.label}\n`);
				}
			}
			this._statusBarItem.tooltip = tooltip;
			this._statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
			this._statusBarItem.show();
		}
	}

	private _showDiff(file: string): void {
		consoleObservableLogger.debug(`>>> Entering _showDiff(file=${file})`);
		const cacheBuster = Date.now().toString();
		const savedUri = vscode.Uri.from({
			scheme: NpmUpToDateFeature._scheme,
			path: `/${file}`,
			query: new URLSearchParams({ source: 'saved', t: cacheBuster }).toString(),
		});
		const currentUri = vscode.Uri.from({
			scheme: NpmUpToDateFeature._scheme,
			path: `/${file}`,
			query: new URLSearchParams({ source: 'current', t: cacheBuster }).toString(),
		});

		consoleObservableLogger.debug(`_showDiff(file=${file}): cacheBuster → ${cacheBuster}`);
		vscode.commands.executeCommand('vscode.diff', savedUri, currentUri, `${file} (last install ↔ current)`);
		consoleObservableLogger.debug(`<<< Exiting _showDiff(file=${file})`);
	}

	private _readSavedContent(file: string): string {
		if (!this._stateContentsFile) {
			consoleObservableLogger.debug(`>>> Entering _readSavedContent(file=${file})`);
			consoleObservableLogger.debug(`<<< Exiting _readSavedContent(file=${file})`);
			return '';
		}
		try {
			const contents: Record<string, string> = JSON.parse(fs.readFileSync(this._stateContentsFile, 'utf8'));
			return contents[file] ?? '';
		} catch {
			return '';
		}
	}

	private _readCurrentContent(file: string): string {
		if (!this._root) {
			consoleObservableLogger.debug(`>>> Entering _readCurrentContent(file=${file})`);
			consoleObservableLogger.debug(`<<< Exiting _readCurrentContent(file=${file})`);
			return '';
		}
		try {
			const script = path.join(this._root, 'build', 'npm', 'installStateHash.ts');
			return cp.execFileSync(process.execPath, [script, '--normalize-file', path.join(this._root, file)], {
				cwd: this._root,
				timeout: 10_000,
				encoding: 'utf8',
			});
		} catch {
			consoleObservableLogger.debug(`_readCurrentContent(file=${file}): script → ${script}`);
			return '';
		}
	}

	private _getChangedFiles(state: InstallState): { readonly label: string; readonly isFile: boolean }[] {
		if (!state.saved) {
			consoleObservableLogger.debug(`>>> Entering _getChangedFiles(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting _getChangedFiles(state=${state})`);
			return [{ label: '(no postinstall state found)', isFile: false }];
		}
		const changed: { readonly label: string; readonly isFile: boolean }[] = [];
		if (state.saved.nodeVersion !== state.current.nodeVersion) {
			changed.push({ label: `Node.js version (${state.saved.nodeVersion} → ${state.current.nodeVersion})`, isFile: false });
		}
		const allKeys = new Set([...Object.keys(state.current.fileHashes), ...Object.keys(state.saved.fileHashes)]);
		for (const key of allKeys) {
			if (state.current.fileHashes[key] !== state.saved.fileHashes[key]) {
				changed.push({ label: key, isFile: true });
			}
		}
		consoleObservableLogger.debug(`_getChangedFiles(state=${state}): allKeys → ${allKeys}`);
		return changed;
	}

	private _setupWatcher(state: InstallState): void {
		for (const w of this._watchers) {
			consoleObservableLogger.debug(`>>> Entering _setupWatcher(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting _setupWatcher(state=${state})`);
			w.close();
		}
		this._watchers = [];

		consoleObservableLogger.debug(`_setupWatcher(state=${state}): this._watchers → ${this._watchers}`);
		let debounceTimer: ReturnType<typeof setTimeout> | undefined;
		const scheduleCheck = () => {
			consoleObservableLogger.debug('>>> Entering scheduleCheck()');
			if (debounceTimer) {
				clearTimeout(debounceTimer);
			}
			debounceTimer = setTimeout(() => this._check(), 500);
			consoleObservableLogger.debug('<<< Exiting scheduleCheck()');
		};

		for (const file of state.files) {
			try {
				const watcher = fs.watch(file, scheduleCheck);
				consoleObservableLogger.debug(`_setupWatcher(state=${state}): watcher → ${watcher}`);
				this._watchers.push(watcher);
			} catch {
				// file may not exist yet
			}
		}
	}
}
