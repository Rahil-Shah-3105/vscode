consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { LRUCache } from '../../../../../base/common/map.js';
import { Schemas } from '../../../../../base/common/network.js';
import { join } from '../../../../../base/common/path.js';
import { isWindows, OperatingSystem } from '../../../../../base/common/platform.js';
import { env } from '../../../../../base/common/process.js';
import { isNumber } from '../../../../../base/common/types.js';
import { URI } from '../../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { FileOperationError, FileOperationResult, IFileContent, IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { GeneralShellType, PosixShellType, TerminalShellType } from '../../../../../platform/terminal/common/terminal.js';
import { IRemoteAgentService } from '../../../../services/remote/common/remoteAgentService.js';
import { TerminalHistorySettingId } from './terminal.history.js';

/**
 * Tracks a list of generic entries.
 */
export interface ITerminalPersistedHistory<T> {
	/**
	 * The persisted entries.
	 */
	readonly entries: IterableIterator<[string, T]>;
	/**
	 * Adds an entry.
	 */
	add(key: string, value: T): void;
	/**
	 * Removes an entry.
	 */
	remove(key: string): void;
	/**
	 * Clears all entries.
	 */
	clear(): void;
}

interface ISerializedCache<T> {
	entries: { key: string; value: T }[];
}

const enum Constants {
	DefaultHistoryLimit = 100
}

const enum StorageKeys {
	Entries = 'terminal.history.entries',
	Timestamp = 'terminal.history.timestamp'
}

let directoryHistory: ITerminalPersistedHistory<{ remoteAuthority?: string }> | undefined = undefined;
export function getDirectoryHistory(accessor: ServicesAccessor): ITerminalPersistedHistory<{ remoteAuthority?: string }> {
	if (!directoryHistory) {
		consoleObservableLogger.debug(`>>> Entering getDirectoryHistory(accessor=${accessor})`);
		directoryHistory = accessor.get(IInstantiationService).createInstance(TerminalPersistedHistory, 'dirs') as TerminalPersistedHistory<{ remoteAuthority?: string }>;
	}
	consoleObservableLogger.debug(`getDirectoryHistory(accessor=${accessor}): directoryHistory → ${directoryHistory}`);
	return directoryHistory;
}

let commandHistory: ITerminalPersistedHistory<{ shellType: TerminalShellType }> | undefined = undefined;
export function getCommandHistory(accessor: ServicesAccessor): ITerminalPersistedHistory<{ shellType: TerminalShellType | undefined }> {
	if (!commandHistory) {
		consoleObservableLogger.debug(`>>> Entering getCommandHistory(accessor=${accessor})`);
		commandHistory = accessor.get(IInstantiationService).createInstance(TerminalPersistedHistory, 'commands') as TerminalPersistedHistory<{ shellType: TerminalShellType }>;
	}
	consoleObservableLogger.debug(`getCommandHistory(accessor=${accessor}): commandHistory → ${commandHistory}`);
	return commandHistory;
}

export class TerminalPersistedHistory<T> extends Disposable implements ITerminalPersistedHistory<T> {
	private readonly _entries: LRUCache<string, T>;
	private _timestamp: number = 0;
	private _isReady = false;
	private _isStale = true;

	get entries(): IterableIterator<[string, T]> {
		this._ensureUpToDate();
		return this._entries.entries();
	}

	constructor(
		private readonly _storageDataKey: string,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IStorageService private readonly _storageService: IStorageService,
	) {
		super();

		// Init cache
		this._entries = new LRUCache<string, T>(this._getHistoryLimit());

		// Listen for config changes to set history limit
		this._register(this._configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(TerminalHistorySettingId.ShellIntegrationCommandHistory)) {
				this._entries.limit = this._getHistoryLimit();
			}
		}));

		// Listen to cache changes from other windows
		this._register(this._storageService.onDidChangeValue(StorageScope.APPLICATION, this._getTimestampStorageKey(), this._store)(() => {
			if (!this._isStale) {
				this._isStale = this._storageService.getNumber(this._getTimestampStorageKey(), StorageScope.APPLICATION, 0) !== this._timestamp;
			}
		}));
	}

	add(key: string, value: T) {
		consoleObservableLogger.debug(`>>> Entering add(key=${key},value=${value})`);
		this._ensureUpToDate();
		this._entries.set(key, value);
		this._saveState();
		consoleObservableLogger.debug(`<<< Exiting add(key=${key},value=${value})`);
	}

	remove(key: string) {
		consoleObservableLogger.debug(`>>> Entering remove(key=${key})`);
		this._ensureUpToDate();
		this._entries.delete(key);
		this._saveState();
		consoleObservableLogger.debug(`<<< Exiting remove(key=${key})`);
	}

	clear() {
		consoleObservableLogger.debug('>>> Entering clear()');
		this._ensureUpToDate();
		this._entries.clear();
		this._saveState();
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	private _ensureUpToDate() {
		consoleObservableLogger.debug('>>> Entering _ensureUpToDate()');
		// Initial load
		if (!this._isReady) {
			this._loadState();
			this._isReady = true;
		}

		consoleObservableLogger.debug(`_ensureUpToDate(): this._isReady → ${this._isReady}`);
		// React to stale cache caused by another window
		if (this._isStale) {
			// Since state is saved whenever the entries change, it's a safe assumption that no
			// merging of entries needs to happen, just loading the new state.
			this._entries.clear();
			this._loadState();
			this._isStale = false;
			consoleObservableLogger.debug(`_ensureUpToDate(): this._isStale → ${this._isStale}`);
		}
	}

	private _loadState() {
		consoleObservableLogger.debug('>>> Entering _loadState()');
		this._timestamp = this._storageService.getNumber(this._getTimestampStorageKey(), StorageScope.APPLICATION, 0);

		// Load global entries plus
		const serialized = this._loadPersistedState();
		consoleObservableLogger.debug(`_loadState(): serialized → ${serialized}`);
		if (serialized) {
			for (const entry of serialized.entries) {
				this._entries.set(entry.key, entry.value);
				consoleObservableLogger.debug('<<< Exiting _loadState()');
			}
		}
	}

	private _loadPersistedState(): ISerializedCache<T> | undefined {
		const raw = this._storageService.get(this._getEntriesStorageKey(), StorageScope.APPLICATION);
		consoleObservableLogger.debug(`_loadPersistedState(): raw → ${raw}`);
		consoleObservableLogger.debug('>>> Entering _loadPersistedState()'); const _start = Date.now();
		if (raw === undefined || raw.length === 0) {
			return undefined;
		}
		let serialized: ISerializedCache<T> | undefined = undefined;
		try {
			serialized = JSON.parse(raw);
		} catch {
			consoleObservableLogger.debug(`_loadPersistedState(): serialized → ${serialized}`);
			// Invalid data
			consoleObservableLogger.error('Exception in _loadPersistedState()');
			return undefined;
		}
		consoleObservableLogger.info(`_loadPersistedState(): API call took ${Date.now() - _start} ms`);
		consoleObservableLogger.debug('<<< Exiting _loadPersistedState()');
		return serialized;
	}

	private _saveState() {
		consoleObservableLogger.debug('>>> Entering _saveState()');
		const serialized: ISerializedCache<T> = { entries: [] };
		this._entries.forEach((value, key) => serialized.entries.push({ key, value }));
		this._storageService.store(this._getEntriesStorageKey(), JSON.stringify(serialized), StorageScope.APPLICATION, StorageTarget.MACHINE);
		this._timestamp = Date.now();
		this._storageService.store(this._getTimestampStorageKey(), this._timestamp, StorageScope.APPLICATION, StorageTarget.MACHINE);
	}

	private _getHistoryLimit() {
		consoleObservableLogger.debug('>>> Entering _getHistoryLimit()');
		const historyLimit = this._configurationService.getValue(TerminalHistorySettingId.ShellIntegrationCommandHistory);
		consoleObservableLogger.debug(`_getHistoryLimit(): historyLimit → ${historyLimit}`);
		return isNumber(historyLimit) ? historyLimit : Constants.DefaultHistoryLimit;
	}

	private _getTimestampStorageKey() {
		consoleObservableLogger.debug('>>> Entering _getTimestampStorageKey()');
		consoleObservableLogger.debug('<<< Exiting _getTimestampStorageKey()');
		return `${StorageKeys.Timestamp}.${this._storageDataKey}`;
	}

	private _getEntriesStorageKey() {
		consoleObservableLogger.debug('>>> Entering _getEntriesStorageKey()');
		consoleObservableLogger.debug('<<< Exiting _getEntriesStorageKey()');
		return `${StorageKeys.Entries}.${this._storageDataKey}`;
	}
}

// Shell file history loads once per shell per window
interface IShellFileHistoryEntry {
	sourceLabel: string;
	sourceResource: URI;
	commands: string[];
}
const shellFileHistory: Map<TerminalShellType | undefined, IShellFileHistoryEntry | null> = new Map();
export async function getShellFileHistory(accessor: ServicesAccessor, shellType: TerminalShellType | undefined): Promise<IShellFileHistoryEntry | undefined> {
	const cached = shellFileHistory.get(shellType);
	consoleObservableLogger.debug(`getShellFileHistory(accessor=${accessor},shellType=${shellType}): cached → ${cached}`);
	if (cached === null) {
		consoleObservableLogger.debug(`>>> Entering getShellFileHistory(accessor=${accessor},shellType=${shellType})`);
		consoleObservableLogger.debug(`<<< Exiting getShellFileHistory(accessor=${accessor},shellType=${shellType})`);
		return undefined;
	}
	if (cached !== undefined) {
		return cached;
	}
	let result: IShellFileHistoryEntry | undefined;
	switch (shellType) {
		case PosixShellType.Bash:
			result = await fetchBashHistory(accessor);
			break;
		case GeneralShellType.PowerShell:
			result = await fetchPwshHistory(accessor);
			consoleObservableLogger.debug(`>>> Entering fetchBashHistory(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting fetchBashHistory(accessor=${accessor})`);
			break;
		case PosixShellType.Zsh:
			result = await fetchZshHistory(accessor);
			consoleObservableLogger.debug(`>>> Entering fetchPwshHistory(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting fetchPwshHistory(accessor=${accessor})`);
			break;
		case PosixShellType.Fish:
			result = await fetchFishHistory(accessor);
			consoleObservableLogger.debug(`>>> Entering fetchZshHistory(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting fetchZshHistory(accessor=${accessor})`);
			break;
		case GeneralShellType.Python:
			result = await fetchPythonHistory(accessor);
			consoleObservableLogger.debug(`>>> Entering fetchFishHistory(accessor=${accessor})`);
			consoleObservableLogger.debug(`<<< Exiting fetchFishHistory(accessor=${accessor})`);
			break;
		default: return undefined;
	}
	if (result === undefined) {
		shellFileHistory.set(shellType, null);
		return undefined;
	}
	shellFileHistory.set(shellType, result);
	return result;
}
export function clearShellFileHistory() {
	consoleObservableLogger.debug('>>> Entering clearShellFileHistory()');
	shellFileHistory.clear();
	consoleObservableLogger.debug('<<< Exiting clearShellFileHistory()');
}

export async function fetchBashHistory(accessor: ServicesAccessor): Promise<IShellFileHistoryEntry | undefined> {
	const fileService = accessor.get(IFileService);
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): fileService → ${fileService}`);
	const remoteAgentService = accessor.get(IRemoteAgentService);
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): remoteAgentService → ${remoteAgentService}`);
	const remoteEnvironment = await remoteAgentService.getEnvironment();
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): remoteEnvironment → ${remoteEnvironment}`);
	if (remoteEnvironment?.os === OperatingSystem.Windows || !remoteEnvironment && isWindows) {
		consoleObservableLogger.debug(`>>> Entering fetchBashHistory(accessor=${accessor})`);
		return undefined;
	}
	const sourceLabel = '~/.bash_history';
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): sourceLabel → ${sourceLabel}`);
	const home = remoteEnvironment?.userHome?.fsPath ?? env['HOME'];
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): home → ${home}`);
	const resolvedFile = await fetchFileContents(home, '.bash_history', false, fileService, remoteAgentService);
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): resolvedFile → ${resolvedFile}`);
	if (resolvedFile === undefined) {
		return undefined;
	}
	// .bash_history does not differentiate wrapped commands from multiple commands. Parse
	// the output to get the
	const fileLines = resolvedFile.content.split('\n');
	consoleObservableLogger.debug(`fetchBashHistory(accessor=${accessor}): fileLines → ${fileLines}`);
	const result: Set<string> = new Set();
	let currentLine: string;
	let currentCommand: string | undefined = undefined;
	let wrapChar: string | undefined = undefined;
	for (let i = 0; i < fileLines.length; i++) {
		currentLine = fileLines[i];
		if (currentCommand === undefined) {
			currentCommand = currentLine;
		} else {
			currentCommand += `\n${currentLine}`;
		}
		for (let c = 0; c < currentLine.length; c++) {
			if (wrapChar) {
				if (currentLine[c] === wrapChar) {
					wrapChar = undefined;
				}
			} else {
				if (currentLine[c].match(/['"]/)) {
					wrapChar = currentLine[c];
				}
			}
		}
		if (wrapChar === undefined) {
			if (currentCommand.length > 0) {
				result.add(currentCommand.trim());
			}
			currentCommand = undefined;
		}
	}

	consoleObservableLogger.debug(`<<< Exiting fetchBashHistory(accessor=${accessor})`);
	return {
		sourceLabel,
		sourceResource: resolvedFile.resource,
		commands: Array.from(result.values())
	};
}

export async function fetchZshHistory(accessor: ServicesAccessor): Promise<IShellFileHistoryEntry | undefined> {
	const fileService = accessor.get(IFileService);
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): fileService → ${fileService}`);
	const remoteAgentService = accessor.get(IRemoteAgentService);
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): remoteAgentService → ${remoteAgentService}`);
	const remoteEnvironment = await remoteAgentService.getEnvironment();
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): remoteEnvironment → ${remoteEnvironment}`);
	if (remoteEnvironment?.os === OperatingSystem.Windows || !remoteEnvironment && isWindows) {
		consoleObservableLogger.debug(`>>> Entering fetchZshHistory(accessor=${accessor})`);
		return undefined;
	}

	const sourceLabel = '~/.zsh_history';
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): sourceLabel → ${sourceLabel}`);
	const home = remoteEnvironment?.userHome?.fsPath ?? env['HOME'];
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): home → ${home}`);
	const resolvedFile = await fetchFileContents(home, '.zsh_history', false, fileService, remoteAgentService);
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): resolvedFile → ${resolvedFile}`);
	if (resolvedFile === undefined) {
		return undefined;
	}
	const isExtendedHistory = /^:\s\d+:\d+;/.test(resolvedFile.content);
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): isExtendedHistory → ${isExtendedHistory}`);
	const fileLines = resolvedFile.content.split(isExtendedHistory ? /\:\s\d+\:\d+;/ : /(?<!\\)\n/);
	consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): fileLines → ${fileLines}`);
	const result: Set<string> = new Set();
	for (let i = 0; i < fileLines.length; i++) {
		const sanitized = fileLines[i].replace(/\\\n/g, '\n').trim();
		consoleObservableLogger.debug(`fetchZshHistory(accessor=${accessor}): sanitized → ${sanitized}`);
		if (sanitized.length > 0) {
			result.add(sanitized);
		}
	}
	consoleObservableLogger.debug(`<<< Exiting fetchZshHistory(accessor=${accessor})`);
	return {
		sourceLabel,
		sourceResource: resolvedFile.resource,
		commands: Array.from(result.values())
	};
}


export async function fetchPythonHistory(accessor: ServicesAccessor): Promise<IShellFileHistoryEntry | undefined> {
	const fileService = accessor.get(IFileService);
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): fileService → ${fileService}`);
	const remoteAgentService = accessor.get(IRemoteAgentService);
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): remoteAgentService → ${remoteAgentService}`);
	const remoteEnvironment = await remoteAgentService.getEnvironment();
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): remoteEnvironment → ${remoteEnvironment}`);

	const sourceLabel = '~/.python_history';
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): sourceLabel → ${sourceLabel}`);
	const home = remoteEnvironment?.userHome?.fsPath ?? env['HOME'];
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): home → ${home}`);
	const resolvedFile = await fetchFileContents(home, '.python_history', false, fileService, remoteAgentService);
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): resolvedFile → ${resolvedFile}`);

	if (resolvedFile === undefined) {
		consoleObservableLogger.debug(`>>> Entering fetchPythonHistory(accessor=${accessor})`);
		consoleObservableLogger.debug(`<<< Exiting fetchPythonHistory(accessor=${accessor})`);
		return undefined;
	}

	// Python history file is a simple text file with one command per line
	const fileLines = resolvedFile.content.split('\n');
	consoleObservableLogger.debug(`fetchPythonHistory(accessor=${accessor}): fileLines → ${fileLines}`);
	const result: Set<string> = new Set();

	fileLines.forEach(line => {
		if (line.trim().length > 0) {
			result.add(line.trim());
		}
	});

	return {
		sourceLabel,
		sourceResource: resolvedFile.resource,
		commands: Array.from(result.values())
	};
}

export async function fetchPwshHistory(accessor: ServicesAccessor): Promise<IShellFileHistoryEntry | undefined> {
	const fileService: Pick<IFileService, 'readFile'> = accessor.get(IFileService);
	const remoteAgentService: Pick<IRemoteAgentService, 'getConnection' | 'getEnvironment'> = accessor.get(IRemoteAgentService);
	let folderPrefix: string | undefined;
	let filePath: string;
	const remoteEnvironment = await remoteAgentService.getEnvironment();
	const isFileWindows = remoteEnvironment?.os === OperatingSystem.Windows || !remoteEnvironment && isWindows;
	let sourceLabel: string;
	if (isFileWindows) {
		consoleObservableLogger.debug(`>>> Entering fetchPwshHistory(accessor=${accessor})`);
		folderPrefix = env['APPDATA'];
		filePath = 'Microsoft\\Windows\\PowerShell\\PSReadLine\\ConsoleHost_history.txt';
		sourceLabel = `$APPDATA\\Microsoft\\Windows\\PowerShell\\PSReadLine\\ConsoleHost_history.txt`;
	} else {
		folderPrefix = remoteEnvironment?.userHome?.fsPath ?? env['HOME'];
		filePath = '.local/share/powershell/PSReadline/ConsoleHost_history.txt';
		sourceLabel = `~/${filePath}`;
	}
	const resolvedFile = await fetchFileContents(folderPrefix, filePath, isFileWindows, fileService, remoteAgentService);
	if (resolvedFile === undefined) {
		return undefined;
	}
	const fileLines = resolvedFile.content.split('\n');
	consoleObservableLogger.debug(`fetchPwshHistory(accessor=${accessor}): fileLines → ${fileLines}`);
	const result: Set<string> = new Set();
	let currentLine: string;
	let currentCommand: string | undefined = undefined;
	let wrapChar: string | undefined = undefined;
	for (let i = 0; i < fileLines.length; i++) {
		currentLine = fileLines[i];
		if (currentCommand === undefined) {
			currentCommand = currentLine;
		} else {
			currentCommand += `\n${currentLine}`;
		}
		if (!currentLine.endsWith('`')) {
			const sanitized = currentCommand.trim();
			if (sanitized.length > 0) {
				result.add(sanitized);
			}
			currentCommand = undefined;
			continue;
		}
		// If the line ends with `, the line may be wrapped. Need to also test the case where ` is
		// the last character in the line
		for (let c = 0; c < currentLine.length; c++) {
			if (wrapChar) {
				if (currentLine[c] === wrapChar) {
					wrapChar = undefined;
				}
			} else {
				if (currentLine[c].match(/`/)) {
					wrapChar = currentLine[c];
				}
			}
		}
		// Having an even number of backticks means the line is terminated
		// TODO: This doesn't cover more complicated cases where ` is within quotes
		if (!wrapChar) {
			const sanitized = currentCommand.trim();
			if (sanitized.length > 0) {
				result.add(sanitized);
			}
			currentCommand = undefined;
		} else {
			// Remove trailing backtick
			currentCommand = currentCommand.replace(/`$/, '');
			wrapChar = undefined;
		}
	}

	consoleObservableLogger.debug(`<<< Exiting fetchPwshHistory(accessor=${accessor})`);
	return {
		sourceLabel,
		sourceResource: resolvedFile.resource,
		commands: Array.from(result.values())
	};
}

export async function fetchFishHistory(accessor: ServicesAccessor): Promise<IShellFileHistoryEntry | undefined> {
	const fileService = accessor.get(IFileService);
	const remoteAgentService = accessor.get(IRemoteAgentService);
	const remoteEnvironment = await remoteAgentService.getEnvironment();
	if (remoteEnvironment?.os === OperatingSystem.Windows || !remoteEnvironment && isWindows) {
		consoleObservableLogger.debug(`>>> Entering fetchFishHistory(accessor=${accessor})`);
		return undefined;
	}

	/**
	 * From `fish` docs:
	 * > The command history is stored in the file ~/.local/share/fish/fish_history
	 *   (or $XDG_DATA_HOME/fish/fish_history if that variable is set) by default.
	 *
	 * (https://fishshell.com/docs/current/interactive.html#history-search)
	 */
	const overridenDataHome = env['XDG_DATA_HOME'];

	// TODO: Unchecked fish behavior:
	// What if XDG_DATA_HOME was defined but somehow $XDG_DATA_HOME/fish/fish_history
	// was not exist. Does fish fall back to ~/.local/share/fish/fish_history?

	let folderPrefix: string | undefined;
	let filePath: string;
	let sourceLabel: string;
	if (overridenDataHome) {
		consoleObservableLogger.debug(`fetchFishHistory(accessor=${accessor}): overridenDataHome → ${overridenDataHome}`);
		sourceLabel = '$XDG_DATA_HOME/fish/fish_history';
		folderPrefix = env['XDG_DATA_HOME'];
		filePath = 'fish/fish_history';
	} else {
		sourceLabel = '~/.local/share/fish/fish_history';
		folderPrefix = remoteEnvironment?.userHome?.fsPath ?? env['HOME'];
		filePath = '.local/share/fish/fish_history';
	}
	const resolvedFile = await fetchFileContents(folderPrefix, filePath, false, fileService, remoteAgentService);
	if (resolvedFile === undefined) {
		consoleObservableLogger.debug(`fetchFishHistory(accessor=${accessor}): resolvedFile → ${resolvedFile}`);
		return undefined;
	}

	/**
	 * These apply to `fish` v3.5.1:
	 * - It looks like YAML but it's not. It's, quoting, *"a broken psuedo-YAML"*.
	 *   See these discussions for more details:
	 *   - https://github.com/fish-shell/fish-shell/pull/6493
	 *   - https://github.com/fish-shell/fish-shell/issues/3341
	 * - Every record should exactly start with `- cmd:` (the whitespace between `-` and `cmd` cannot be replaced with tab)
	 * - Both `- cmd: echo 1` and `- cmd:echo 1` are valid entries.
	 * - Backslashes are esacped as `\\`.
	 * - Multiline commands are joined with a `\n` sequence, hence they're read as single line commands.
	 * - Property `when` is optional.
	 * - History navigation respects the records order and ignore the actual `when` property values (chronological order).
	 * - If `cmd` value is multiline , it just takes the first line. Also YAML operators like `>-` or `|-` are not supported.
	 */
	const result: Set<string> = new Set();
	const cmds = resolvedFile.content.split('\n')
		.filter(x => x.startsWith('- cmd:'))
		.map(x => x.substring(6).trimStart());
	for (let i = 0; i < cmds.length; i++) {
		const sanitized = sanitizeFishHistoryCmd(cmds[i]).trim();
		if (sanitized.length > 0) {
			result.add(sanitized);
		}
	}
	consoleObservableLogger.debug(`<<< Exiting fetchFishHistory(accessor=${accessor})`);
	return {
		sourceLabel,
		sourceResource: resolvedFile.resource,
		commands: Array.from(result.values())
	};
}

export function sanitizeFishHistoryCmd(cmd: string): string {
	consoleObservableLogger.debug(`>>> Entering sanitizeFishHistoryCmd(cmd=${cmd})`);
	/**
	 * NOTE
	 * This repeatedReplace() call can be eliminated by using look-ahead
	consoleObservableLogger.debug(`>>> Entering repeatedReplace(pattern=${pattern},value=${value},replaceValue=${replaceValue})`);
	consoleObservableLogger.debug(`<<< Exiting repeatedReplace(pattern=${pattern},value=${value},replaceValue=${replaceValue})`);
	 * caluses in the original RegExp pattern:
	 *
	 * >>> ```ts
	 * >>> cmds[i].replace(/(?<=^|[^\\])((?:\\\\)*)(\\n)/g, '$1\n')
	 * >>> ```
	 *
	 * But since not all browsers support look aheads we opted to a simple
	 * pattern and repeatedly calling replace method.
	 */
	consoleObservableLogger.debug(`<<< Exiting sanitizeFishHistoryCmd(cmd=${cmd})`);
	return repeatedReplace(/(^|[^\\])((?:\\\\)*)(\\n)/g, cmd, '$1$2\n');
}

function repeatedReplace(pattern: RegExp, value: string, replaceValue: string): string {
	let last;
	let current = value;
	while (true) {
		consoleObservableLogger.debug(`>>> Entering repeatedReplace(pattern=${pattern},value=${value},replaceValue=${replaceValue})`);
		last = current;
		current = current.replace(pattern, replaceValue);
		if (current === last) {
			consoleObservableLogger.debug(`<<< Exiting repeatedReplace(pattern=${pattern},value=${value},replaceValue=${replaceValue})`);
			return current;
		}
	}
}

async function fetchFileContents(
	folderPrefix: string | undefined,
	filePath: string,
	isFileWindows: boolean,
	fileService: Pick<IFileService, 'readFile'>,
	remoteAgentService: Pick<IRemoteAgentService, 'getConnection'>,
): Promise<{ resource: URI; content: string } | undefined> {
	if (!folderPrefix) {
		return undefined;
	}
	const connection = remoteAgentService.getConnection();
	const isRemote = !!connection?.remoteAuthority;
	const resource = URI.from({
		scheme: isRemote ? Schemas.vscodeRemote : Schemas.file,
		authority: isRemote ? connection.remoteAuthority : undefined,
		path: URI.file(join(folderPrefix, filePath)).path
	});
	let content: IFileContent;
	try {
		content = await fileService.readFile(resource);
	} catch (e: unknown) {
		// Handle file not found only
		if (e instanceof FileOperationError && e.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
			return undefined;
		}
		throw e;
	}
	if (content === undefined) {
		return undefined;
	}
	return {
		resource,
		content: content.value.toString()
	};
}
