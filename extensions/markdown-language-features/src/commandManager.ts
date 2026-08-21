/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
const logger = new VsCodeOutputLogger();

export interface Command {
	readonly id: string;

	execute(...args: any[]): void;
}

export class CommandManager {
	readonly #commands = new Map<string, vscode.Disposable>();

	public dispose() {
		logger.debug('>>> Entering dispose()');
		for (const registration of this.#commands.values()) {
			registration.dispose();
		}
		this.#commands.clear();
		logger.debug('<<< Exiting dispose()');
	}

	public register<T extends Command>(command: T): vscode.Disposable {
		this.#registerCommand(command.id, command.execute, command);
		return new vscode.Disposable(() => {
		logger.debug(`>>> Entering register(command=${command})`);
			this.#commands.delete(command.id);
		logger.debug(`<<< Exiting register(command=${command})`);
		});
	}

	#registerCommand(id: string, impl: (...args: any[]) => void, thisArg?: any) {
		if (this.#commands.has(id)) {
			return;
		}

		this.#commands.set(id, vscode.commands.registerCommand(id, impl, thisArg));
	}
}
