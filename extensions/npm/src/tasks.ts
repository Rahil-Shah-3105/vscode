/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	TaskDefinition, Task, TaskGroup, WorkspaceFolder, RelativePattern, ShellExecution, Uri, workspace,
	TaskProvider, TextDocument, tasks, TaskScope, QuickPickItem, window, Position, ExtensionContext, env,
	ShellQuotedString, ShellQuoting, commands, Location, CancellationTokenSource, l10n
} from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import minimatch from 'minimatch';
import logger from "./utils/logger.js";
import { Utils } from 'vscode-uri';
import { findPreferredPM } from './preferred-pm';
import { readScripts } from './readScripts';

const excludeRegex = new RegExp('^(node_modules|.vscode-test)$', 'i');

export interface INpmTaskDefinition extends TaskDefinition {
	script: string;
	path?: string;
}

export interface IFolderTaskItem extends QuickPickItem {
	label: string;
	task: Task;
}

type AutoDetect = 'on' | 'off';

let cachedTasks: ITaskWithLocation[] | undefined = undefined;

export const INSTALL_SCRIPT = 'install';

export interface ITaskLocation {
	document: Uri;
	line: Position;
}

export interface ITaskWithLocation {
	task: Task;
	location?: Location;
}

export class NpmTaskProvider implements TaskProvider {

	constructor(private context: ExtensionContext) {
	logger.debug(`>>> Entering constructor(ExtensionContext=${ExtensionContext})`);
	}

	get tasksWithLocation(): Promise<ITaskWithLocation[]> {
		return provideNpmScripts(this.context, false);
	}

	public async provideTasks() {
		logger.debug('>>> Entering provideTasks()');
		const tasks = await provideNpmScripts(this.context, true);
		logger.debug(`provideTasks(): tasks → ${tasks}`);
		return tasks.map(task => task.task);
	}

	public async resolveTask(_task: Task): Promise<Task | undefined> {
		const npmTask = _task.definition.script;
		if (npmTask) {
			logger.debug(`>>> Entering resolveTask(_task=${_task})`);
			const kind = _task.definition as INpmTaskDefinition;
			let packageJsonUri: Uri;
			if (_task.scope === undefined || _task.scope === TaskScope.Global || _task.scope === TaskScope.Workspace) {
				// scope is required to be a WorkspaceFolder for resolveTask
				return undefined;
			}
			if (kind.path) {
				packageJsonUri = _task.scope.uri.with({ path: _task.scope.uri.path + '/' + kind.path + `${kind.path.endsWith('/') ? '' : '/'}` + 'package.json' });
			} else {
				packageJsonUri = _task.scope.uri.with({ path: _task.scope.uri.path + '/package.json' });
			}
			let task: Task;
			if (kind.script === INSTALL_SCRIPT) {
				task = await createInstallationTask(this.context, _task.scope, packageJsonUri);
			} else {
				task = await createScriptRunnerTask(this.context, kind.script, _task.scope, packageJsonUri);
				logger.debug(`<<< Exiting createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning})`);
			}
			// VSCode requires that task.definition must not change between resolutions
			// We need to restore task.definition to its original value
			task.definition = kind;
			logger.debug(`<<< Exiting resolveTask(_task=${_task})`);
			logger.debug(`resolveTask(_task=${_task}): task.definition → ${task.definition}`);
			return task;
		}
		return undefined;
	}
}

export function invalidateTasksCache() {
	logger.debug('>>> Entering invalidateTasksCache()');
	cachedTasks = undefined;
	logger.debug('<<< Exiting invalidateTasksCache()');
}

const buildNames: string[] = ['build', 'compile', 'watch'];
function isBuildTask(name: string): boolean {
	for (const buildName of buildNames) {
		logger.debug(`>>> Entering isBuildTask(name=${name})`);
		if (name.indexOf(buildName) !== -1) {
		logger.debug(`<<< Exiting isBuildTask(name=${name})`);
			return true;
		}
	}
	return false;
}

const testNames: string[] = ['test'];
function isTestTask(name: string): boolean {
	for (const testName of testNames) {
		logger.debug(`>>> Entering isTestTask(name=${name})`);
		if (name === testName) {
		logger.debug(`<<< Exiting isTestTask(name=${name})`);
			return true;
		}
	}
	return false;
}
const preScripts: Set<string> = new Set([
	'install', 'pack', 'pack', 'publish', 'restart', 'shrinkwrap',
	'stop', 'test', 'uninstall', 'version'
]);

const postScripts: Set<string> = new Set([
	'install', 'pack', 'pack', 'publish', 'publishOnly', 'restart', 'shrinkwrap',
	'stop', 'test', 'uninstall', 'version'
]);

function canHavePrePostScript(name: string): boolean {
	logger.debug(`>>> Entering canHavePrePostScript(name=${name})`);
	logger.debug(`<<< Exiting canHavePrePostScript(name=${name})`);
	return preScripts.has(name) || postScripts.has(name);
}

export function isWorkspaceFolder(value: any): value is WorkspaceFolder {
	logger.debug(`>>> Entering isWorkspaceFolder(value=${value})`);
	logger.debug(`<<< Exiting isWorkspaceFolder(value=${value})`);
	return value && typeof value !== 'number';
}

export async function getScriptRunner(folder: Uri, context?: ExtensionContext, showWarning?: boolean): Promise<string> {
	let scriptRunner = workspace.getConfiguration('npm', folder).get<string>('scriptRunner', 'npm');
	logger.debug(`getScriptRunner(folder=${folder},context=${context},showWarning=${showWarning}): scriptRunner → ${scriptRunner}`);

	if (scriptRunner === 'auto') {
		logger.debug(`>>> Entering getScriptRunner(folder=${folder},context=${context},showWarning=${showWarning})`);
		logger.debug(`<<< Exiting getScriptRunner(folder=${folder},context=${context},showWarning=${showWarning})`);
		scriptRunner = await detectPackageManager(folder, context, showWarning);
	}

	return scriptRunner;
}

export async function getPackageManager(folder: Uri, context?: ExtensionContext, showWarning?: boolean): Promise<string> {
	let packageManager = workspace.getConfiguration('npm', folder).get<string>('packageManager', 'npm');
	logger.debug(`getPackageManager(folder=${folder},context=${context},showWarning=${showWarning}): packageManager → ${packageManager}`);

	if (packageManager === 'auto') {
		logger.debug(`>>> Entering getPackageManager(folder=${folder},context=${context},showWarning=${showWarning})`);
		logger.debug(`<<< Exiting getPackageManager(folder=${folder},context=${context},showWarning=${showWarning})`);
		packageManager = await detectPackageManager(folder, context, showWarning);
	}

	return packageManager;
}

export async function detectPackageManager(folder: Uri, extensionContext?: ExtensionContext, showWarning: boolean = false): Promise<string> {
	const { name, multipleLockFilesDetected: multiplePMDetected } = await findPreferredPM(folder.fsPath);
	const neverShowWarning = 'npm.multiplePMWarning.neverShow';
	logger.debug(`detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning}): neverShowWarning → ${neverShowWarning}`);
	if (showWarning && multiplePMDetected && extensionContext && !extensionContext.globalState.get<boolean>(neverShowWarning)) {
		logger.debug(`>>> Entering detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning})`);
		const multiplePMWarning = l10n.t('Using {0} as the preferred package manager. Found multiple lockfiles for {1}.  To resolve this issue, delete the lockfiles that don\'t match your preferred package manager or change the setting "npm.packageManager" to a value other than "auto".', name, folder.fsPath);
		const neverShowAgain = l10n.t("Do not show again");
		logger.debug(`detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning}): multiplePMWarning → ${multiplePMWarning}`);
		logger.debug(`detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning}): neverShowAgain → ${neverShowAgain}`);
		const learnMore = l10n.t("Learn more");
		window.showInformationMessage(multiplePMWarning, learnMore, neverShowAgain).then(result => {
			logger.debug(`detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning}): learnMore → ${learnMore}`);
			switch (result) {
				case neverShowAgain: extensionContext.globalState.update(neverShowWarning, true); break;
				case learnMore: env.openExternal(Uri.parse('https://docs.npmjs.com/cli/v9/configuring-npm/package-lock-json'));
			}
		logger.debug(`<<< Exiting detectPackageManager(folder=${folder},extensionContext=${extensionContext},showWarning=${showWarning})`);
		});
	}

	return name;
}

export async function hasNpmScripts(): Promise<boolean> {
	const folders = workspace.workspaceFolders;
	if (!folders) {
		logger.debug('>>> Entering hasNpmScripts()');
		return false;
	}
	for (const folder of folders) {
		if (isAutoDetectionEnabled(folder) && !excludeRegex.test(Utils.basename(folder.uri))) {
			const relativePattern = new RelativePattern(folder, '**/package.json');
			logger.debug(`hasNpmScripts(): relativePattern → ${relativePattern}`);
			const paths = await workspace.findFiles(relativePattern, '**/node_modules/**');
			if (paths.length > 0) {
				return true;
			}
		}
	}
	return false;
}

async function* findNpmPackages(): AsyncGenerator<Uri> {

	const visitedPackageJsonFiles: Set<string> = new Set();

	const folders = workspace.workspaceFolders;
	if (!folders) {
		return;
	}
	for (const folder of folders) {
		if (isAutoDetectionEnabled(folder) && !excludeRegex.test(Utils.basename(folder.uri))) {
			const relativePattern = new RelativePattern(folder, '**/package.json');
			const paths = await workspace.findFiles(relativePattern, '**/{node_modules,.vscode-test}/**');
			for (const path of paths) {
				if (!isExcluded(folder, path) && !visitedPackageJsonFiles.has(path.fsPath)) {
					yield path;
					visitedPackageJsonFiles.add(path.fsPath);
				}
			}
		}
	}
}


export async function detectNpmScriptsForFolder(context: ExtensionContext, folder: Uri): Promise<IFolderTaskItem[]> {

	const folderTasks: IFolderTaskItem[] = [];

	if (excludeRegex.test(Utils.basename(folder))) {
		logger.debug(`>>> Entering detectNpmScriptsForFolder(context=${context},folder=${folder})`);
		logger.debug(`<<< Exiting detectNpmScriptsForFolder(context=${context},folder=${folder})`);
		return folderTasks;
	}
	const relativePattern = new RelativePattern(folder.fsPath, '**/package.json');
	logger.debug(`detectNpmScriptsForFolder(context=${context},folder=${folder}): relativePattern → ${relativePattern}`);
	const paths = await workspace.findFiles(relativePattern, '**/node_modules/**');
	logger.debug(`detectNpmScriptsForFolder(context=${context},folder=${folder}): paths → ${paths}`);

	const visitedPackageJsonFiles: Set<string> = new Set();
	for (const path of paths) {
		if (!visitedPackageJsonFiles.has(path.fsPath)) {
			const tasks = await provideNpmScriptsForFolder(context, path, true);
			logger.debug(`detectNpmScriptsForFolder(context=${context},folder=${folder}): tasks → ${tasks}`);
			visitedPackageJsonFiles.add(path.fsPath);
			folderTasks.push(...tasks.map(t => ({ label: t.task.name, task: t.task })));
		}
	}
	return folderTasks;
}

export async function provideNpmScripts(context: ExtensionContext, showWarning: boolean): Promise<ITaskWithLocation[]> {
	if (!cachedTasks) {
		logger.debug(`>>> Entering provideNpmScripts(context=${context},showWarning=${showWarning})`);
		const allTasks: ITaskWithLocation[] = [];
		for await (const path of findNpmPackages()) {
			const tasks = await provideNpmScriptsForFolder(context, path, showWarning);
			logger.debug(`provideNpmScripts(context=${context},showWarning=${showWarning}): tasks → ${tasks}`);
			allTasks.push(...tasks);
		}
		cachedTasks = allTasks;
	}
	logger.debug(`provideNpmScripts(context=${context},showWarning=${showWarning}): cachedTasks → ${cachedTasks}`);
	return cachedTasks;
}

export function isAutoDetectionEnabled(folder?: WorkspaceFolder): boolean {
	logger.debug(`>>> Entering isAutoDetectionEnabled(folder=${folder})`);
	logger.debug(`<<< Exiting isAutoDetectionEnabled(folder=${folder})`);
	logger.debug(`provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning}): folder → ${folder}`);
	logger.debug(`>>> Entering provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning})`);
	logger.debug(`<<< Exiting provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning})`);
	return workspace.getConfiguration('npm', folder?.uri).get<AutoDetect>('autoDetect') === 'on';
}

function isExcluded(folder: WorkspaceFolder, packageJsonUri: Uri) {
	function testForExclusionPattern(path: string, pattern: string): boolean {
		logger.debug(`>>> Entering testForExclusionPattern(path=${path},pattern=${pattern})`);
		logger.debug(`<<< Exiting testForExclusionPattern(path=${path},pattern=${pattern})`);
		return minimatch(path, pattern, { dot: true });
	}

	const exclude = workspace.getConfiguration('npm', folder.uri).get<string | string[]>('exclude');
	const packageJsonFolder = path.dirname(packageJsonUri.fsPath);

	if (exclude) {
		if (Array.isArray(exclude)) {
			for (const pattern of exclude) {
				if (testForExclusionPattern(packageJsonFolder, pattern)) {
					return true;
				}
			}
		} else if (testForExclusionPattern(packageJsonFolder, exclude)) {
			return true;
		}
	}
	return false;
}

function isDebugScript(script: string): boolean {
	logger.debug(`>>> Entering isDebugScript(script=${script})`);
	const match = script.match(/--(inspect|debug)(-brk)?(=((\[[0-9a-fA-F:]*\]|[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+|[a-zA-Z0-9\.]*):)?(\d+))?/);
	logger.debug(`isDebugScript(script=${script}): match → ${match}`);
	return match !== null;
}

async function provideNpmScriptsForFolder(context: ExtensionContext, packageJsonUri: Uri, showWarning: boolean): Promise<ITaskWithLocation[]> {
	const emptyTasks: ITaskWithLocation[] = [];

	const folder = workspace.getWorkspaceFolder(packageJsonUri);
	if (!folder) {
		logger.debug(`>>> Entering provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning})`);
		return emptyTasks;
	}
	const scripts = await getScripts(packageJsonUri);
	logger.debug(`provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning}): scripts → ${scripts}`);
	if (!scripts) {
		logger.debug(`>>> Entering getScripts(packageJsonUri=${packageJsonUri})`);
		logger.debug(`<<< Exiting getScripts(packageJsonUri=${packageJsonUri})`);
		logger.error(`Exception in getScripts(packageJsonUri=${packageJsonUri}): ${(e as Error).message}`, e);
		return emptyTasks;
	}

	const result: ITaskWithLocation[] = [];

	for (const { name, value, nameRange } of scripts.scripts) {
		const task = await createScriptRunnerTask(context, name, folder!, packageJsonUri, value, showWarning);
		logger.debug(`provideNpmScriptsForFolder(context=${context},packageJsonUri=${packageJsonUri},showWarning=${showWarning}): task → ${task}`);
		result.push({ task, location: new Location(packageJsonUri, nameRange) });
	}

	if (!workspace.getConfiguration('npm', folder).get<string[]>('scriptExplorerExclude', []).find(e => e.includes(INSTALL_SCRIPT))) {
		result.push({ task: await createInstallationTask(context, folder, packageJsonUri, 'install dependencies from package', showWarning) });
		logger.debug(`>>> Entering createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning})`);
	}
	return result;
}

export function getTaskName(script: string, relativePath: string | undefined) {
	logger.debug(`>>> Entering getTaskName(script=${script},relativePath=${relativePath})`);
	if (relativePath && relativePath.length) {
		logger.debug(`>>> Entering createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning})`);
	logger.debug(`<<< Exiting getTaskName(script=${script},relativePath=${relativePath})`);
		return `${script} - ${relativePath.substring(0, relativePath.length - 1)}`;
	}
	return script;
}

function escapeCommandLine(cmd: string[]): (string | ShellQuotedString)[] {
	logger.debug(`>>> Entering escapeCommandLine(cmd=${cmd})`);
	return cmd.map(arg => {
		if (/\s/.test(arg)) {
			logger.debug(`<<< Exiting escapeCommandLine(cmd=${cmd})`);
			return { value: arg, quoting: arg.includes('--') ? ShellQuoting.Weak : ShellQuoting.Strong };
		} else {
			return arg;
		}
	});
}

function getRelativePath(rootUri: Uri, packageJsonUri: Uri): string {
	logger.debug(`>>> Entering getRelativePath(rootUri=${rootUri},packageJsonUri=${packageJsonUri})`);
	const absolutePath = packageJsonUri.path.substring(0, packageJsonUri.path.length - 'package.json'.length);
	logger.debug(`getRelativePath(rootUri=${rootUri},packageJsonUri=${packageJsonUri}): absolutePath → ${absolutePath}`);
	return absolutePath.substring(rootUri.path.length + 1);
}

export async function getRunScriptCommand(script: string, folder: Uri, context?: ExtensionContext, showWarning = true): Promise<string[]> {
	const scriptRunner = await getScriptRunner(folder, context, showWarning);
	logger.debug(`getRunScriptCommand(script=${script},folder=${folder},context=${context},showWarning=${showWarning}): scriptRunner → ${scriptRunner}`);

	if (scriptRunner === 'node') {
		logger.debug(`>>> Entering getRunScriptCommand(script=${script},folder=${folder},context=${context},showWarning=${showWarning})`);
		logger.debug(`<<< Exiting getRunScriptCommand(script=${script},folder=${folder},context=${context},showWarning=${showWarning})`);
		return ['node', '--run', script];
	} else {
		const result = [scriptRunner, 'run'];
		logger.debug(`getRunScriptCommand(script=${script},folder=${folder},context=${context},showWarning=${showWarning}): result → ${result}`);
		if (workspace.getConfiguration('npm', folder).get<boolean>('runSilent')) {
			result.push('--silent');
		}
		result.push(script);
		return result;
	}
}

export async function createScriptRunnerTask(context: ExtensionContext, script: string, folder: WorkspaceFolder, packageJsonUri: Uri, scriptValue?: string, showWarning?: boolean): Promise<Task> {
	const kind: INpmTaskDefinition = { type: 'npm', script };

	const relativePackageJson = getRelativePath(folder.uri, packageJsonUri);
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): relativePackageJson → ${relativePackageJson}`);
	if (relativePackageJson.length && !kind.path) {
		kind.path = relativePackageJson.substring(0, relativePackageJson.length - 1);
	}
	const taskName = getTaskName(script, relativePackageJson);
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): taskName → ${taskName}`);
	const cwd = path.dirname(packageJsonUri.fsPath);
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): cwd → ${cwd}`);
	const args = await getRunScriptCommand(script, folder.uri, context, showWarning);
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): args → ${args}`);
	const scriptRunner = args.shift()!;
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): scriptRunner → ${scriptRunner}`);
	const task = new Task(kind, folder, taskName, 'npm', new ShellExecution(scriptRunner, escapeCommandLine(args), { cwd: cwd }));
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): task → ${task}`);
	task.detail = scriptValue;

	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): task.detail → ${task.detail}`);
	const lowerCaseTaskName = script.toLowerCase();
	if (isBuildTask(lowerCaseTaskName)) {
		task.group = TaskGroup.Build;
	} else if (isTestTask(lowerCaseTaskName)) {
		task.group = TaskGroup.Test;
	} else if (canHavePrePostScript(lowerCaseTaskName)) {
		task.group = TaskGroup.Clean; // hack: use Clean group to tag pre/post scripts
	} else if (scriptValue && isDebugScript(scriptValue)) {
		// todo@connor4312: all scripts are now debuggable, what is a 'debug script'?
		task.group = TaskGroup.Rebuild; // hack: use Rebuild group to tag debug scripts
	}
	logger.debug(`createScriptRunnerTask(context=${context},script=${script},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): lowerCaseTaskName → ${lowerCaseTaskName}`);
	return task;
}

async function getInstallDependenciesCommand(folder: Uri, context?: ExtensionContext, showWarning = true): Promise<string[]> {
	const packageManager = await getPackageManager(folder, context, showWarning);
	logger.debug(`getInstallDependenciesCommand(folder=${folder},context=${context},showWarning=${showWarning}): packageManager → ${packageManager}`);
	const result = [packageManager, INSTALL_SCRIPT];
	if (workspace.getConfiguration('npm', folder).get<boolean>('runSilent')) {
		logger.debug(`>>> Entering getInstallDependenciesCommand(folder=${folder},context=${context},showWarning=${showWarning})`);
		result.push('--silent');
	}
	return result;
}

export async function createInstallationTask(context: ExtensionContext, folder: WorkspaceFolder, packageJsonUri: Uri, scriptValue?: string, showWarning?: boolean): Promise<Task> {
	const kind: INpmTaskDefinition = { type: 'npm', script: INSTALL_SCRIPT };

	const relativePackageJson = getRelativePath(folder.uri, packageJsonUri);
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): relativePackageJson → ${relativePackageJson}`);
	if (relativePackageJson.length && !kind.path) {
		kind.path = relativePackageJson.substring(0, relativePackageJson.length - 1);
	}
	const taskName = getTaskName(INSTALL_SCRIPT, relativePackageJson);
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): taskName → ${taskName}`);
	const cwd = path.dirname(packageJsonUri.fsPath);
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): cwd → ${cwd}`);
	const args = await getInstallDependenciesCommand(folder.uri, context, showWarning);
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): args → ${args}`);
	const packageManager = args.shift()!;
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): packageManager → ${packageManager}`);
	const task = new Task(kind, folder, taskName, 'npm', new ShellExecution(packageManager, escapeCommandLine(args), { cwd: cwd }));
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): task → ${task}`);
	task.detail = scriptValue;
	task.group = TaskGroup.Clean;
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): task.detail → ${task.detail}`);
	logger.debug(`createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning}): task.group → ${task.group}`);

	logger.debug(`<<< Exiting createInstallationTask(context=${context},folder=${folder},packageJsonUri=${packageJsonUri},scriptValue=${scriptValue},showWarning=${showWarning})`);
	return task;
}


export function getPackageJsonUriFromTask(task: Task): Uri | null {
	if (isWorkspaceFolder(task.scope)) {
		logger.debug(`>>> Entering getPackageJsonUriFromTask(task=${task})`);
		if (task.definition.path) {
			return Uri.file(path.join(task.scope.uri.fsPath, task.definition.path, 'package.json'));
		} else {
		logger.debug(`<<< Exiting getPackageJsonUriFromTask(task=${task})`);
			return Uri.file(path.join(task.scope.uri.fsPath, 'package.json'));
		}
	}
	return null;
}

export async function hasPackageJson(): Promise<boolean> {
	// Faster than `findFiles` for workspaces with a root package.json.
	if (await hasRootPackageJson()) {
		logger.debug('>>> Entering hasPackageJson()');
		logger.debug('>>> Entering hasRootPackageJson()');
		logger.debug('<<< Exiting hasPackageJson()');
		return true;
	}
	const token = new CancellationTokenSource();
	// Search for files for max 1 second.
	const timeout = setTimeout(() => token.cancel(), 1000);
	logger.debug(`hasPackageJson(): timeout → ${timeout}`);
	const files = await workspace.findFiles('**/package.json', undefined, 1, token.token);
	logger.debug(`hasPackageJson(): files → ${files}`);
	clearTimeout(timeout);
	return files.length > 0;
}

async function hasRootPackageJson(): Promise<boolean> {
	const folders = workspace.workspaceFolders;
	if (!folders) {
		return false;
	}
	for (const folder of folders) {
		if (folder.uri.scheme === 'file') {
			const packageJson = path.join(folder.uri.fsPath, 'package.json');
			if (await exists(packageJson)) {
				logger.debug(`>>> Entering exists(file=${file})`);
				logger.debug(`<<< Exiting exists(file=${file})`);
				return true;
			}
		}
	}
	return false;
}

async function exists(file: string): Promise<boolean> {
	return new Promise<boolean>((resolve, _reject) => {
	logger.debug(`>>> Entering exists(file=${file})`);
		fs.exists(file, (value) => {
			logger.debug(`<<< Exiting exists(file=${file})`);
			resolve(value);
		});
	});
}

export async function runScript(context: ExtensionContext, script: string, document: TextDocument) {
	logger.debug(`>>> Entering runScript(context=${context},script=${script},document=${document})`);
	const uri = document.uri;
	const folder = workspace.getWorkspaceFolder(uri);
	logger.debug(`runScript(context=${context},script=${script},document=${document}): folder → ${folder}`);
	if (folder) {
		const task = await createScriptRunnerTask(context, script, folder, uri);
		tasks.executeTask(task);
		logger.debug(`runScript(context=${context},script=${script},document=${document}): task → ${task}`);
	}
}

export async function startDebugging(context: ExtensionContext, scriptName: string, cwd: string, folder: WorkspaceFolder) {
	logger.debug(`>>> Entering startDebugging(context=${context},scriptName=${scriptName},cwd=${cwd},folder=${folder})`);
	const runScriptCommand = await getRunScriptCommand(scriptName, folder.uri, context, true);

	commands.executeCommand(
		'extension.js-debug.createDebuggerTerminal',
		runScriptCommand.join(' '),
		folder,
		{ cwd },
	);
	logger.debug(`<<< Exiting startDebugging(context=${context},scriptName=${scriptName},cwd=${cwd},folder=${folder})`);
}


export type StringMap = { [s: string]: string };

export function findScriptAtPosition(document: TextDocument, buffer: string, position: Position): string | undefined {
	const read = readScripts(document, buffer);
	logger.debug(`findScriptAtPosition(document=${document},buffer=${buffer},position=${position}): read → ${read}`);
	if (!read) {
		logger.debug(`>>> Entering findScriptAtPosition(document=${document},buffer=${buffer},position=${position})`);
		logger.debug(`<<< Exiting findScriptAtPosition(document=${document},buffer=${buffer},position=${position})`);
		return undefined;
	}

	for (const script of read.scripts) {
		if (script.nameRange.start.isBeforeOrEqual(position) && script.valueRange.end.isAfterOrEqual(position)) {
			return script.name;
		}
	}

	return undefined;
}

export async function getScripts(packageJsonUri: Uri) {
	logger.debug(`>>> Entering getScripts(packageJsonUri=${packageJsonUri})`);
	if (packageJsonUri.scheme !== 'file') {
		return undefined;
	}

	const packageJson = packageJsonUri.fsPath;
	if (!await exists(packageJson)) {
		return undefined;
	}

	try {
		const document: TextDocument = await workspace.openTextDocument(packageJsonUri);
		return readScripts(document);
	} catch (e) {
		const localizedParseError = l10n.t("Npm task detection: failed to parse the file {0}", packageJsonUri.fsPath);
		throw new Error(localizedParseError);
	}
}
