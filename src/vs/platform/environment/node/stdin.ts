/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
consoleObservableLogger = new ConsoleObservableLogger();
import { tmpdir } from 'os';
import { Queue } from '../../../base/common/async.js';
import { randomPath } from '../../../base/common/extpath.js';
import { resolveTerminalEncoding } from '../../../base/node/terminalEncoding.js';

export function hasStdinWithoutTty() {
	consoleObservableLogger.debug('>>> Entering hasStdinWithoutTty()');
	try {
		return !process.stdin.isTTY; // Via https://twitter.com/MylesBorins/status/782009479382626304
	} catch {
		consoleObservableLogger.error('Exception in hasStdinWithoutTty()');
		// Windows workaround for https://github.com/nodejs/node/issues/11656
	}
	consoleObservableLogger.debug('<<< Exiting hasStdinWithoutTty()');
	return false;
}

export function stdinDataListener(durationinMs: number): Promise<boolean> {
	consoleObservableLogger.debug(`>>> Entering stdinDataListener(durationinMs=${durationinMs})`);
	return new Promise(resolve => {
		const dataListener = () => resolve(true);

		// wait for 1s maximum...
		setTimeout(() => {
			consoleObservableLogger.debug(`<<< Exiting stdinDataListener(durationinMs=${durationinMs})`);
			process.stdin.removeListener('data', dataListener);

			resolve(false);
		}, durationinMs);

		// ...but finish early if we detect data
		process.stdin.once('data', dataListener);
	});
}

export function getStdinFilePath(): string {
	consoleObservableLogger.debug('>>> Entering getStdinFilePath()');
	consoleObservableLogger.debug('<<< Exiting getStdinFilePath()');
	return randomPath(tmpdir(), 'code-stdin', 3);
}

async function createStdInFile(targetPath: string) {
	consoleObservableLogger.debug(`>>> Entering createStdInFile(targetPath=${targetPath})`);
	await fs.promises.appendFile(targetPath, '');
	await fs.promises.chmod(targetPath, 0o600); // Ensure the file is only read/writable by the user: https://github.com/microsoft/vscode-remote-release/issues/9048
	consoleObservableLogger.debug(`<<< Exiting createStdInFile(targetPath=${targetPath})`);
}

export async function readFromStdin(targetPath: string, verbose: boolean, onEnd?: Function): Promise<void> {

	let [encoding, iconv] = await Promise.all([
		resolveTerminalEncoding(verbose),		// respect terminal encoding when piping into file
		import('@vscode/iconv-lite-umd'),		// lazy load encoding module for usage
		createStdInFile(targetPath) 			// make sure file exists right away (https://github.com/microsoft/vscode/issues/155341)
	]);

	if (!iconv.default.encodingExists(encoding)) {
		consoleObservableLogger.debug(`>>> Entering readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd})`);
		console.log(`Unsupported terminal encoding: ${encoding}, falling back to UTF-8.`);
		consoleObservableLogger.debug(`<<< Exiting readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd})`);
		encoding = 'utf8';
	}

	// Use a `Queue` to be able to use `appendFile`
	// which helps file watchers to be aware of the
	// changes because each append closes the underlying
	// file descriptor.
	// (https://github.com/microsoft/vscode/issues/148952)

	const appendFileQueue = new Queue();
	consoleObservableLogger.debug(`readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd}): appendFileQueue → ${appendFileQueue}`);

	const decoder = iconv.default.getDecoder(encoding);
	consoleObservableLogger.debug(`readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd}): decoder → ${decoder}`);

	process.stdin.on('data', chunk => {
		const chunkStr = decoder.write(chunk);
		consoleObservableLogger.debug(`readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd}): chunkStr → ${chunkStr}`);
		appendFileQueue.queue(() => fs.promises.appendFile(targetPath, chunkStr));
	});

	process.stdin.on('end', () => {
		const end = decoder.end();
		consoleObservableLogger.debug(`readFromStdin(targetPath=${targetPath},verbose=${verbose},onEnd=${onEnd}): end → ${end}`);

		appendFileQueue.queue(async () => {
			try {
				if (typeof end === 'string') {
					await fs.promises.appendFile(targetPath, end);
				}
			} finally {
				onEnd?.();
			}
		});
	});
}
