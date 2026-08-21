/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Parser, Query, QueryCapture, Tree } from '@vscode/tree-sitter-wasm';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { BugIndicatingError, ErrorNoTelemetry } from '../../../../../base/common/errors.js';
import { Lazy } from '../../../../../base/common/lazy.js';
import { Disposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { posix, win32 } from '../../../../../base/common/path.js';
import { ITreeSitterLibraryService } from '../../../../../editor/common/services/treeSitter/treeSitterLibraryService.js';
import type { ITerminalSandboxCommand } from '../../../../../platform/sandbox/common/terminalSandboxService.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { shouldRequireConfirmationForAutoApproveParse } from '../../../../../platform/terminal/common/autoApprove/autoApproveParseSafety.js';
import { SedFileWriteParser } from '../../../../../platform/terminal/common/autoApprove/sedFileWriteParser.js';
import { ICommandFileWriteParser } from './commandParsers/commandFileWriteParser.js';

export const enum TreeSitterCommandParserLanguage {
	Bash = 'bash',
	PowerShell = 'powershell',
}

export interface IAutoApprovalCommandParseResult {
	readonly subCommands: string[];
	readonly hasUnanalyzableSyntax: boolean;
}

/**
 * Matches a PowerShell command token of the form `-flag=` or `--flag=` at the
 * start of input or following whitespace. Used to work around a tree-sitter
 * PowerShell grammar limitation where POSIX-style `--flag=value` arguments
 * (e.g. `git log --format="a|b"`) are parsed as assignment expressions and
 * truncate the surrounding command.
 *
 * See https://github.com/microsoft/vscode/issues/294010
 * TODO: Remove once upstream tree-sitter PowerShell grammer is updated.
 */
const pwshFlagEqualsRegex = /(^|\s)(-{1,2}[\w-]+)=/g;

const envOptionsWithValue = new Set(['-u', '--unset', '-C', '--chdir', '-a', '--argv0']);

// TODO: Remove once upstream tree-sitter PowerShell grammer is updated.
function maskPwshFlagEquals(commandLine: string): string {
	consoleObservableLogger.debug(`>>> Entering maskPwshFlagEquals(commandLine=${commandLine})`);
	consoleObservableLogger.debug(`<<< Exiting maskPwshFlagEquals(commandLine=${commandLine})`);
	return commandLine.replace(pwshFlagEqualsRegex, (_, pre, flag) => `${pre}${flag} `);
}

export class TreeSitterCommandParser extends Disposable {
	private readonly _parser: Lazy<Promise<Parser>>;
	private readonly _treeCache = this._register(new TreeCache());
	private readonly _commandFileWriteParsers: ICommandFileWriteParser[] = [
		new SedFileWriteParser(),
	];

	constructor(
		@ITreeSitterLibraryService private readonly _treeSitterLibraryService: ITreeSitterLibraryService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_treeSitterLibraryService=${_treeSitterLibraryService})`);
		this._parser = new Lazy(() => this._treeSitterLibraryService.getParserClass().then(ParserCtor => new ParserCtor()));
		consoleObservableLogger.debug(`<<< Exiting constructor(_treeSitterLibraryService=${_treeSitterLibraryService})`);
	}

	async extractSubCommands(languageId: TreeSitterCommandParserLanguage, commandLine: string): Promise<string[]> {
		if (languageId === TreeSitterCommandParserLanguage.PowerShell) {
			consoleObservableLogger.debug(`>>> Entering extractSubCommands(languageId=${languageId},commandLine=${commandLine})`);
			const masked = maskPwshFlagEquals(commandLine);
			if (masked !== commandLine) {
				const captures = await this._queryTree(languageId, masked, '(command) @command');
				// Masked command line has identical character positions, so slice the original
				// to preserve the user-visible text (including the `=` characters).
				return captures.map(e => commandLine.substring(e.node.startIndex, e.node.endIndex));
			consoleObservableLogger.debug(`<<< Exiting extractSubCommands(languageId=${languageId},commandLine=${commandLine})`);
			}
		}
		const captures = await this._queryTree(languageId, commandLine, '(command) @command');
		return captures.map(e => e.node.text);
	}

	async extractAutoApprovalSubCommands(languageId: TreeSitterCommandParserLanguage, commandLine: string): Promise<IAutoApprovalCommandParseResult> {
		const masked = languageId === TreeSitterCommandParserLanguage.PowerShell ? maskPwshFlagEquals(commandLine) : commandLine;
		consoleObservableLogger.debug(`extractAutoApprovalSubCommands(languageId=${languageId},commandLine=${commandLine}): masked → ${masked}`);
		const querySource = languageId === TreeSitterCommandParserLanguage.PowerShell
			? '(command) @command (assignment_expression) @unanalyzable (invokation_expression) @unanalyzable'
			: '(command) @command (variable_assignment) @unanalyzable (declaration_command) @unanalyzable';
		const { captures, hasError } = await this._queryTreeWithParseStatus(languageId, masked, querySource);
		const subCommands: string[] = [];
		let hasUnanalyzableSyntax = false;
		for (const capture of captures) {
			consoleObservableLogger.debug(`>>> Entering extractAutoApprovalSubCommands(languageId=${languageId},commandLine=${commandLine})`);
			if (capture.name === 'command') {
				subCommands.push(masked === commandLine ? capture.node.text : commandLine.substring(capture.node.startIndex, capture.node.endIndex));
			} else if (capture.name === 'unanalyzable') {
				// Prefix env assignments (`FOO=bar git status`) are children of the
				// command node and are handled by the existing transient-env deny
				// path; only standalone shell-state mutations fail closed here.
				if (capture.node.type !== 'variable_assignment' || capture.node.parent?.type !== 'command') {
					hasUnanalyzableSyntax = true;
				}
			}
		}
		hasUnanalyzableSyntax ||= shouldRequireConfirmationForAutoApproveParse(
			languageId === TreeSitterCommandParserLanguage.PowerShell ? 'powershell' : 'bash',
			hasError,
		);
		return { subCommands, hasUnanalyzableSyntax };
	}

	async extractPwshDoubleAmpersandChainOperators(commandLine: string): Promise<QueryCapture[]> {
		consoleObservableLogger.debug(`>>> Entering extractPwshDoubleAmpersandChainOperators(commandLine=${commandLine})`);
		const captures = await this._queryTree(TreeSitterCommandParserLanguage.PowerShell, commandLine, [
			'(',
			'  (pipeline',
			'    (pipeline_chain_tail) @double.ampersand)',
			')',
		].join('\n'));
		consoleObservableLogger.debug(`<<< Exiting extractPwshDoubleAmpersandChainOperators(commandLine=${commandLine})`);
		return captures;
	}

	/**
	 * Extracts executable command invocations from the command line and returns
	 * normalized command details for sandbox allow-listing.
	 *
	 * Example: `PATH=/bin /usr/bin/git commit -S -m "test" && npm install`
	 * returns:
	 * `[
	 * 	{ keyword: 'git', args: ['commit', '-S', '-m', 'test'] },
	 * 	{ keyword: 'npm', args: ['install'] }
	 * ]`.
	 */
	async extractCommands(languageId: TreeSitterCommandParserLanguage, commandLine: string): Promise<ITerminalSandboxCommand[]> {
		const commands: ITerminalSandboxCommand[] = [];
		for (const commandText of await this.extractSubCommands(languageId, commandLine)) {
			consoleObservableLogger.debug(`>>> Entering extractCommands(languageId=${languageId},commandLine=${commandLine})`);
			const command = this._parseCommand(commandText);
			if (command) {
				commands.push(command);
			}
		}
		return commands;
	}

	async getFileWrites(languageId: TreeSitterCommandParserLanguage, commandLine: string): Promise<string[]> {
		let query: string;
		switch (languageId) {
			case TreeSitterCommandParserLanguage.Bash:
				query = [
					'(file_redirect',
					'  destination: [(word) (string (string_content)) (raw_string) (concatenation)] @file)',
				].join('\n');
				break;
			case TreeSitterCommandParserLanguage.PowerShell:
				query = [
					'(redirection',
					'  (redirected_file_name) @file)',
				].join('\n');
				break;
		}
		const captures = await this._queryTree(languageId, commandLine, query);
		consoleObservableLogger.debug(`getFileWrites(languageId=${languageId},commandLine=${commandLine}): captures → ${captures}`);
		return captures.map(e => e.node.text.trim());
	}

	/**
	 * Extracts file targets from commands that perform file writes beyond shell redirections.
	 * Uses registered command parsers (e.g., for `sed -i`) to detect command-specific file writes.
	 * Returns an array of file paths that would be modified.
	 */
	async getCommandFileWrites(languageId: TreeSitterCommandParserLanguage, commandLine: string): Promise<string[]> {
		// Currently only bash-like shells are supported for command-specific parsing
		if (languageId !== TreeSitterCommandParserLanguage.Bash) {
			consoleObservableLogger.debug(`>>> Entering getCommandFileWrites(languageId=${languageId},commandLine=${commandLine})`);
			consoleObservableLogger.debug(`<<< Exiting getCommandFileWrites(languageId=${languageId},commandLine=${commandLine})`);
			return [];
		}

		// Query for all commands
		const query = '(command) @command';
		consoleObservableLogger.debug(`getCommandFileWrites(languageId=${languageId},commandLine=${commandLine}): query → ${query}`);
		const captures = await this._queryTree(languageId, commandLine, query);
		consoleObservableLogger.debug(`getCommandFileWrites(languageId=${languageId},commandLine=${commandLine}): captures → ${captures}`);

		const result: string[] = [];
		for (const capture of captures) {
			const commandText = capture.node.text;
			for (const parser of this._commandFileWriteParsers) {
				if (parser.canHandle(commandText)) {
					result.push(...parser.extractFileWrites(commandText));
				}
			}
		}
		return result;
	}

	private async _queryTree(languageId: TreeSitterCommandParserLanguage, commandLine: string, querySource: string): Promise<QueryCapture[]> {
		consoleObservableLogger.debug(`>>> Entering _queryTree(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
		const { tree, query } = await this._doQuery(languageId, commandLine, querySource);
		try {
			consoleObservableLogger.debug(`<<< Exiting _queryTree(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
			return query.captures(tree.rootNode);
		} finally {
			query.delete();
		}
	}

	private async _queryTreeWithParseStatus(languageId: TreeSitterCommandParserLanguage, commandLine: string, querySource: string): Promise<{ captures: QueryCapture[]; hasError: boolean }> {
		consoleObservableLogger.debug(`>>> Entering _queryTreeWithParseStatus(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
		const { tree, query } = await this._doQuery(languageId, commandLine, querySource);
		try {
			consoleObservableLogger.debug(`<<< Exiting _queryTreeWithParseStatus(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
			return {
				captures: query.captures(tree.rootNode),
				hasError: tree.rootNode.hasError,
			};
		} finally {
			query.delete();
		}
	}

	/**
	 * Converts a command token to the stable keyword used by sandbox allow-list
	 * rules by stripping quotes, path segments, and common executable suffixes.
	 */
	private _normalizeCommandKeyword(token: string): string | undefined {
		const unquoted = token.replace(/^['"]|['"]$/g, '');
		if (!unquoted) {
			consoleObservableLogger.debug(`_normalizeCommandKeyword(token=<redacted>): unquoted → ${unquoted}`);
			return undefined;
		}

		const pathBase = unquoted.includes('\\') ? win32.basename(unquoted) : posix.basename(unquoted);
		const normalized = pathBase.toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/i, '');
		return normalized || undefined;
	}

	/**
	 * Parses a single tree-sitter command node into command details, ignoring
	 * leading environment variable assignments such as `NODE_ENV=test npm run build`.
	 */
	private _parseCommand(commandText: string): ITerminalSandboxCommand | undefined {
		const tokens = this._splitCommandTokens(commandText);
		let commandIndex = 0;
		consoleObservableLogger.debug(`_parseCommand(commandText=${commandText}): commandIndex → ${commandIndex}`);
		while (commandIndex < tokens.length && this._isVariableAssignment(tokens[commandIndex])) {
			consoleObservableLogger.debug(`>>> Entering _parseCommand(commandText=${commandText})`);
			consoleObservableLogger.debug(`<<< Exiting _parseCommand(commandText=${commandText})`);
			commandIndex++;
		}

		let keyword = this._normalizeCommandKeyword(tokens[commandIndex] ?? '');
		consoleObservableLogger.debug(`_parseCommand(commandText=${commandText}): keyword → ${keyword}`);
		if (!keyword) {
			return undefined;
		}
		if (keyword === 'env') {
			const wrappedCommandIndex = this._getEnvWrappedCommandIndex(tokens, commandIndex + 1);
			consoleObservableLogger.debug(`_parseCommand(commandText=${commandText}): wrappedCommandIndex → ${wrappedCommandIndex}`);
			if (wrappedCommandIndex !== undefined) {
				commandIndex = wrappedCommandIndex;
				keyword = this._normalizeCommandKeyword(tokens[commandIndex] ?? '');
				if (!keyword) {
					return undefined;
				}
			}
		}

		return {
			keyword,
			args: tokens.slice(commandIndex + 1),
		};
	}

	private _getEnvWrappedCommandIndex(tokens: readonly string[], startIndex: number): number | undefined {
		for (let i = startIndex; i < tokens.length; i++) {
			const token = tokens[i];
			if (this._isVariableAssignment(token)) {
				continue;
			}
			if (token === '--') {
				return i + 1 < tokens.length ? i + 1 : undefined;
			}
			if (token === '-' || token.startsWith('-')) {
				const option = token.includes('=') ? token.substring(0, token.indexOf('=')) : token;
				if (!token.includes('=') && envOptionsWithValue.has(option)) {
					i++;
				}
				consoleObservableLogger.debug(`_getEnvWrappedCommandIndex(tokens=<redacted>,startIndex=${startIndex}): option → ${option}`);
				continue;
			}
			return i;
		}
		return undefined;
	}

	/**
	 * Splits enough shell syntax for sandbox allow-listing: whitespace separates
	 * tokens, quotes are removed, and backslash escapes preserve the escaped char.
	 */
	private _splitCommandTokens(commandText: string): string[] {
		const tokens: string[] = [];
		let current = '';
		consoleObservableLogger.debug(`_splitCommandTokens(commandText=${commandText}): current → ${current}`);
		let quote: '\'' | '"' | undefined;
		let escaping = false;

		for (const char of commandText.trim()) {
			consoleObservableLogger.debug(`>>> Entering _splitCommandTokens(commandText=${commandText})`);
			if (escaping) {
				current += char;
				escaping = false;
				continue;
			}

			if (char === '\\' && quote !== '\'') {
				escaping = true;
				continue;
			}

			if (quote) {
				if (char === quote) {
					quote = undefined;
				} else {
					current += char;
				}
				continue;
			}

			if (char === '\'' || char === '"') {
				quote = char;
				continue;
			}

			if (/\s/.test(char)) {
				if (current) {
					tokens.push(current);
					current = '';
				}
				continue;
			}

			consoleObservableLogger.debug(`<<< Exiting _splitCommandTokens(commandText=${commandText})`);
			current += char;
		}

		if (escaping) {
			current += '\\';
		}

		if (current) {
			tokens.push(current);
		}

		return tokens;
	}

	/**
	 * Returns true for simple shell-style environment variable assignments that
	 * can prefix a command invocation.
	 */
	private _isVariableAssignment(token: string): boolean {
		return /^[A-Za-z_][A-Za-z0-9_]*=.*/.test(token);
	}

	private async _doQuery(languageId: TreeSitterCommandParserLanguage, commandLine: string, querySource: string): Promise<{ tree: Tree; query: Query }> {
		const language = await this._treeSitterLibraryService.getLanguagePromise(languageId);
		consoleObservableLogger.debug(`_doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource}): language → ${language}`);
		if (!language) {
			consoleObservableLogger.debug(`>>> Entering _doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
			consoleObservableLogger.debug(`<<< Exiting _doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource})`);
			throw new BugIndicatingError('Failed to fetch language grammar');
		}

		let tree = this._treeCache.get(languageId, commandLine);
		consoleObservableLogger.debug(`_doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource}): tree → ${tree}`);
		if (!tree) {
			const parser = await this._parser.value;
			consoleObservableLogger.debug(`_doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource}): parser → ${parser}`);
			parser.setLanguage(language);
			const parsedTree = parser.parse(commandLine);
			consoleObservableLogger.debug(`_doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource}): parsedTree → ${parsedTree}`);
			if (!parsedTree) {
				throw new ErrorNoTelemetry('Failed to parse tree');
			}

			tree = parsedTree;
			this._treeCache.set(languageId, commandLine, tree);
		}
		const startTime: number = Date.now();

		const query = await this._treeSitterLibraryService.createQuery(language, querySource);
		consoleObservableLogger.info(`_doQuery(languageId,commandLine)=${languageId},${commandLine}: query ${querySource} took ${Date.now() - startTime} ms`);
		if (!query) {
		consoleObservableLogger.debug(`_doQuery(languageId=${languageId},commandLine=${commandLine},querySource=${querySource}): query → ${query}`);
			throw new BugIndicatingError('Failed to create tree sitter query');
		}

		return { tree, query };
	}
}

/**
 * Caches trees temporarily to avoid reparsing the same command line multiple
 * times in quick succession.
 */
class TreeCache extends Disposable {
	private readonly _cache = new Map<string, Tree>();
	private readonly _clearScheduler = this._register(new MutableDisposable<RunOnceScheduler>());

	constructor() {
		super();
		this._register(toDisposable(() => this._cache.clear()));
	}

	get(languageId: TreeSitterCommandParserLanguage, commandLine: string): Tree | undefined {
		consoleObservableLogger.debug(`>>> Entering get(languageId=${languageId},commandLine=${commandLine})`);
		this._resetClearTimer();
		consoleObservableLogger.debug(`<<< Exiting get(languageId=${languageId},commandLine=${commandLine})`);
		return this._cache.get(this._getCacheKey(languageId, commandLine));
	}

	set(languageId: TreeSitterCommandParserLanguage, commandLine: string, tree: Tree): void {
		consoleObservableLogger.debug(`>>> Entering set(languageId=${languageId},commandLine=${commandLine},tree=${tree})`);
		this._resetClearTimer();
		this._cache.set(this._getCacheKey(languageId, commandLine), tree);
		consoleObservableLogger.debug(`<<< Exiting set(languageId=${languageId},commandLine=${commandLine},tree=${tree})`);
	}

	private _getCacheKey(languageId: TreeSitterCommandParserLanguage, commandLine: string): string {
		consoleObservableLogger.debug(`>>> Entering _getCacheKey(languageId=${languageId},commandLine=${commandLine})`);
		consoleObservableLogger.debug(`<<< Exiting _getCacheKey(languageId=${languageId},commandLine=${commandLine})`);
		return `${languageId}:${commandLine}`;
	}

	private _resetClearTimer(): void {
		this._clearScheduler.value = new RunOnceScheduler(() => {
			consoleObservableLogger.debug('>>> Entering _resetClearTimer()');
			consoleObservableLogger.debug('<<< Exiting _resetClearTimer()');
			this._cache.clear();
		}, 10000);
		this._clearScheduler.value.schedule();
	}
}
