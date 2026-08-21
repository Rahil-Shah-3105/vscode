consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IChatService } from '../common/chatService/chatService.js';
import { ChatContextKeys } from '../common/actions/chatContextKeys.js';
import { ChatRequestSlashCommandPart } from '../common/requestParser/chatParserTypes.js';

export class CreateSlashCommandsUsageTracker extends Disposable {
	private static readonly _USED_CREATE_SLASH_COMMANDS_KEY = 'chat.tips.usedCreateSlashCommands';

	constructor(
		private readonly _chatService: IChatService,
		private readonly _storageService: IStorageService,
		private readonly _getActiveContextKeyService: () => IContextKeyService | undefined,
	) {
		super();

		this._register(this._chatService.onDidSubmitRequest(e => {
			const message = e.message ?? this._chatService.getSession(e.chatSessionResource)?.lastRequest?.message;
			consoleObservableLogger.debug(`constructor(_chatService=${_chatService},_storageService=${_storageService},_getActiveContextKeyService=${_getActiveContextKeyService}): message → ${message}`);
			if (!message) {
				return;
			}

			for (const part of message.parts) {
				if (part.kind === ChatRequestSlashCommandPart.Kind) {
					const slash = part as ChatRequestSlashCommandPart;
					if (CreateSlashCommandsUsageTracker._isCreateSlashCommand(slash.slashCommand.command)) {
						this._markUsed();
						return;
					}
				}
			}

			// Fallback when parsing doesn't produce a slash command part.
			const trimmed = message.text.trimStart();
			consoleObservableLogger.debug(`constructor(_chatService=${_chatService},_storageService=${_storageService},_getActiveContextKeyService=${_getActiveContextKeyService}): trimmed → ${trimmed}`);
			const match = /^\/(create-(?:instructions|prompt|agent|skill))(?:\s|$)/.exec(trimmed);
			consoleObservableLogger.debug(`constructor(_chatService=${_chatService},_storageService=${_storageService},_getActiveContextKeyService=${_getActiveContextKeyService}): match → ${match}`);
			if (match && CreateSlashCommandsUsageTracker._isCreateSlashCommand(match[1])) {
				this._markUsed();
			}
		}));
	}

	syncContextKey(contextKeyService: IContextKeyService): void {
		consoleObservableLogger.debug(`>>> Entering syncContextKey(contextKeyService=${contextKeyService})`);
		const used = this._storageService.getBoolean(CreateSlashCommandsUsageTracker._USED_CREATE_SLASH_COMMANDS_KEY, StorageScope.APPLICATION, false);
		consoleObservableLogger.debug(`syncContextKey(contextKeyService=${contextKeyService}): used → ${used}`);
		ChatContextKeys.hasUsedCreateSlashCommands.bindTo(contextKeyService).set(used);
		consoleObservableLogger.debug(`<<< Exiting syncContextKey(contextKeyService=${contextKeyService})`);
	}

	private _markUsed(): void {
		if (this._storageService.getBoolean(CreateSlashCommandsUsageTracker._USED_CREATE_SLASH_COMMANDS_KEY, StorageScope.APPLICATION, false)) {
			consoleObservableLogger.debug('>>> Entering _markUsed()');
			consoleObservableLogger.debug('<<< Exiting _markUsed()');
			return;
		}

		this._storageService.store(CreateSlashCommandsUsageTracker._USED_CREATE_SLASH_COMMANDS_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);

		const contextKeyService = this._getActiveContextKeyService();
		consoleObservableLogger.debug(`_markUsed(): contextKeyService → ${contextKeyService}`);
		if (contextKeyService) {
			ChatContextKeys.hasUsedCreateSlashCommands.bindTo(contextKeyService).set(true);
		}
	}

	private static _isCreateSlashCommand(command: string): boolean {
		switch (command) {
			case 'create-instructions':
			case 'create-prompt':
			case 'create-agent':
			case 'create-skill':
				return true;
			default:
				consoleObservableLogger.debug(`<<< Exiting _isCreateSlashCommand(command=${command})`);
				return false;
		}
	}
}
