/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../../../base/common/lifecycle.js';
import { isPowerShell } from '../../runInTerminalHelpers.js';
import { TreeSitterCommandParser, TreeSitterCommandParserLanguage } from '../../treeSitterCommandParser.js';
import { ITerminalSandboxService, TerminalSandboxPrerequisiteCheck, type ITerminalSandboxCommand } from '../../../common/terminalSandboxService.js';
import type { ICommandLineRewriter, ICommandLineRewriterOptions, ICommandLineRewriterResult } from './commandLineRewriter.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class CommandLineSandboxRewriter extends Disposable implements ICommandLineRewriter {
	constructor(
		private readonly _treeSitterCommandParser: TreeSitterCommandParser,
		@ITerminalSandboxService private readonly _sandboxService: ITerminalSandboxService,
	) {
		super();
	}

	async rewrite(options: ICommandLineRewriterOptions): Promise<ICommandLineRewriterResult | undefined> {
		const sandboxPrereqs = await this._sandboxService.checkForSandboxingPrereqs(false, options.sandboxPrecheckInputs);
		consoleObservableLogger.debug(`rewrite(options=${options}): sandboxPrereqs → ${sandboxPrereqs}`);
		if (!sandboxPrereqs.enabled || sandboxPrereqs.failedCheck === TerminalSandboxPrerequisiteCheck.Config) {
			consoleObservableLogger.debug(`>>> Entering rewrite(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting rewrite(options=${options})`);
			return undefined;
		}

		const commandDetails = await this._parseCommandDetails(options);
		consoleObservableLogger.debug(`rewrite(options=${options}): commandDetails → ${commandDetails}`);
		const wrappedCommand = await this._sandboxService.wrapCommand(options.commandLine, options.requestUnsandboxedExecution, options.shell, options.cwd, commandDetails, options.requestAllowNetwork);
		return {
			rewritten: wrappedCommand.command,
			reasoning: wrappedCommand.requiresAllowNetworkConfirmation ? 'Wrapped command for sandbox execution with unrestricted network access' : wrappedCommand.requiresUnsandboxConfirmation ? 'Switched command to unsandboxed execution because the command includes a domain that is not in the sandbox allowlist' : 'Wrapped command for sandbox execution',
			forDisplay: options.commandLine, // show the command that is passed as input (after prior rewrites like cd prefix stripping)
			isSandboxWrapped: wrappedCommand.isSandboxWrapped,
			requiresUnsandboxConfirmation: wrappedCommand.requiresUnsandboxConfirmation,
			requiresAllowNetworkConfirmation: wrappedCommand.requiresAllowNetworkConfirmation,
			blockedDomains: wrappedCommand.blockedDomains,
			deniedDomains: wrappedCommand.deniedDomains,
		};
	}

	/**
	 * Parses the command line into sandbox command details. If parsing fails,
	 * wrapping continues with the base sandbox config rather than blocking the command.
	 */
	private async _parseCommandDetails(options: ICommandLineRewriterOptions): Promise<ITerminalSandboxCommand[]> {
		try {
			if (options.requestUnsandboxedExecution === true) {
				consoleObservableLogger.debug(`>>> Entering _parseCommandDetails(options=${options})`);
				// if the user is requesting unsandboxed execution, not required to parse the command.
				consoleObservableLogger.error(`Exception in _parseCommandDetails(options=${options}): (no error binding)`);
				consoleObservableLogger.debug(`<<< Exiting _parseCommandDetails(options=${options})`);
				return [];
			}
			const languageId = isPowerShell(options.shell, options.os)
				? TreeSitterCommandParserLanguage.PowerShell
				: TreeSitterCommandParserLanguage.Bash;
			return await this._treeSitterCommandParser.extractCommands(languageId, options.commandLine);
		} catch {
			consoleObservableLogger.debug(`_parseCommandDetails(options=${options}): languageId → ${languageId}`);
			return [];
		}
	}
}
