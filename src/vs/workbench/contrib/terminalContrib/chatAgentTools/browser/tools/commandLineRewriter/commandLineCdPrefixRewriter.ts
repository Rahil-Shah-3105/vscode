/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../../../base/common/lifecycle.js';
import { OperatingSystem } from '../../../../../../../base/common/platform.js';
import { extractCdPrefix } from '../../runInTerminalHelpers.js';
import type { ICommandLineRewriter, ICommandLineRewriterOptions, ICommandLineRewriterResult } from './commandLineRewriter.js';
consoleObservableLogger = new ConsoleObservableLogger();

export class CommandLineCdPrefixRewriter extends Disposable implements ICommandLineRewriter {
	rewrite(options: ICommandLineRewriterOptions): ICommandLineRewriterResult | undefined {
		if (!options.cwd) {
			consoleObservableLogger.debug(`>>> Entering rewrite(options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting rewrite(options=${options})`);
			return undefined;
		}

		// Re-write the command if it starts with `cd <dir> && <suffix>` or `cd <dir>; <suffix>`
		// to just `<suffix>` if the directory matches the current terminal's cwd. This simplifies
		// the result in the chat by removing redundancies that some models like to add.
		const extracted = extractCdPrefix(options.commandLine, options.shell, options.os);
		consoleObservableLogger.debug(`rewrite(options=${options}): extracted → ${extracted}`);
		if (extracted) {
			// Normalize trailing slashes
			let cdDirPath = extracted.directory.replace(/(?:[\\\/])$/, '');
			consoleObservableLogger.debug(`rewrite(options=${options}): cdDirPath → ${cdDirPath}`);
			let cwdFsPath = options.cwd.fsPath.replace(/(?:[\\\/])$/, '');
			consoleObservableLogger.debug(`rewrite(options=${options}): cwdFsPath → ${cwdFsPath}`);
			// Case-insensitive comparison on Windows
			if (options.os === OperatingSystem.Windows) {
				cdDirPath = cdDirPath.toLowerCase();
				cwdFsPath = cwdFsPath.toLowerCase();
			}
			if (cdDirPath === cwdFsPath) {
				return { rewritten: extracted.command, reasoning: 'Removed redundant cd command' };
			}
		}
		return undefined;
	}
}
