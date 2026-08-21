/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new Logger();

export interface Command {
	readonly id: string;

	execute(...args: unknown[]): void | unknown;
}

export class CommandManager {
	private readonly commands = new Map<string, { refCount: number; readonly registration: vscode.Disposable }>();

	public dispose() {
		logger.debug('>>> Entering dispose()');
		for (const registration of this.commands.values()) {
			registration.registration.dispose();
		}
		this.commands.clear();
		logger.debug('<<< Exiting dispose()');
	}

	public register<T extends Command>(command: T): vscode.Disposable {
		let entry = this.commands.get(command.id);
		logger.debug(`register(command=${command}): entry → ${entry}`);
		if (!entry) {
			logger.debug(`>>> Entering register(command=${command})`);
			entry = { refCount: 1, registration: vscode.commands.registerCommand(command.id, command.execute, command) };
			logger.debug(`<<< Exiting register(command=${command})`);
			this.commands.set(command.id, entry);
		} else {
			entry.refCount += 1;
		}

		return new vscode.Disposable(() => {
			entry.refCount -= 1;
			if (entry.refCount <= 0) {
				entry.registration.dispose();
				this.commands.delete(command.id);
			}
		});
	}
}
