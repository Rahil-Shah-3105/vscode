/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import * as extHostProtocol from './extHost.protocol.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ExtensionIdentifier, IExtensionDescription } from '../../../platform/extensions/common/extensions.js';

export class ExtHostChatInputNotification {

	private readonly _proxy: extHostProtocol.MainThreadChatInputNotificationShape;

	private readonly _items = new Map<string, vscode.ChatInputNotification>();

	constructor(
		mainContext: extHostProtocol.IMainContext
	) {
		this._proxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadChatInputNotification);
	}

	createInputNotification(extension: IExtensionDescription, id: string): vscode.ChatInputNotification {
		const internalId = asNotificationIdentifier(extension.identifier, id);
		consoleObservableLogger.debug(`createInputNotification(extension=${extension},id=${id}): internalId → ${internalId}`);
		if (this._items.has(internalId)) {
			consoleObservableLogger.debug(`>>> Entering createInputNotification(extension=${extension},id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting createInputNotification(extension=${extension},id=${id})`);
			throw new Error(`Chat input notification '${id}' already exists`);
		}

		const state: extHostProtocol.ChatInputNotificationDto = {
			id: internalId,
			severity: extHostProtocol.ChatInputNotificationSeverityDto.Info,
			message: '',
			description: undefined,
			actions: [],
			dismissible: true,
			autoDismissOnMessage: false,
			sessionTypes: undefined,
		};

		let disposed = false;
		consoleObservableLogger.debug(`createInputNotification(extension=${extension},id=${id}): disposed → ${disposed}`);
		let visible = false;
		consoleObservableLogger.debug(`createInputNotification(extension=${extension},id=${id}): visible → ${visible}`);
		const syncState = () => {
			consoleObservableLogger.debug('>>> Entering syncState()');
			if (disposed) {
				throw new Error('Chat input notification is disposed');
			}

			if (!visible) {
				return;
			}

			this._proxy.$setNotification({ ...state });
			consoleObservableLogger.debug('<<< Exiting syncState()');
		};

		const item = Object.freeze<vscode.ChatInputNotification>({
			id,

			get severity(): vscode.ChatInputNotificationSeverity {
				consoleObservableLogger.debug(`>>> Entering severity(value=${value})`);
				return state.severity as number as vscode.ChatInputNotificationSeverity;
			},
			set severity(value: vscode.ChatInputNotificationSeverity) {
				state.severity = value as number as extHostProtocol.ChatInputNotificationSeverityDto;
				syncState();
			},

			get message(): string {
				consoleObservableLogger.debug(`>>> Entering message(value=${value})`);
				return state.message;
			},
			set message(value: string) {
				state.message = value;
				syncState();
			},

			get description(): string | undefined {
				consoleObservableLogger.debug(`>>> Entering description(value=${value})`);
				return state.description;
			},
			set description(value: string | undefined) {
				state.description = value;
				syncState();
			},

			get actions(): vscode.ChatInputNotificationAction[] {
				consoleObservableLogger.debug(`>>> Entering actions(value=${value})`);
				consoleObservableLogger.debug(`<<< Exiting actions(value=${value})`);
				return state.actions;
			},
			set actions(value: vscode.ChatInputNotificationAction[]) {
				state.actions = value.map(a => ({ label: a.label, commandId: a.commandId, commandArgs: a.commandArgs }));
				syncState();
			},

			get dismissible(): boolean {
				consoleObservableLogger.debug(`>>> Entering dismissible(value=${value})`);
				return state.dismissible;
			},
			set dismissible(value: boolean) {
				state.dismissible = value;
				syncState();
			},

			get autoDismissOnMessage(): boolean {
				consoleObservableLogger.debug(`>>> Entering autoDismissOnMessage(value=${value})`);
				return state.autoDismissOnMessage;
			},
			set autoDismissOnMessage(value: boolean) {
				state.autoDismissOnMessage = value;
				syncState();
			},

			get sessionTypes(): readonly string[] | undefined {
				consoleObservableLogger.debug(`>>> Entering sessionTypes(value=${value})`);
				return state.sessionTypes;
			},
			set sessionTypes(value: readonly string[] | undefined) {
				state.sessionTypes = value;
				syncState();
			},

			show: () => {
				visible = true;
				consoleObservableLogger.debug(`createInputNotification(extension=${extension},id=${id}): state.sessionTypes → ${state.sessionTypes}`);
				syncState();
			},
			hide: () => {
				if (disposed) {
					return;
				}
				visible = false;
				this._proxy.$disposeNotification(internalId);
			},
			dispose: () => {
				if (disposed) {
					return;
				}
				disposed = true;
				visible = false;
				this._proxy.$disposeNotification(internalId);
				this._items.delete(internalId);
			},
		});

		this._items.set(internalId, item);
		return item;
	}
}

function asNotificationIdentifier(extension: ExtensionIdentifier, id: string): string {
	consoleObservableLogger.debug(`>>> Entering asNotificationIdentifier(extension=${extension},id=${id})`);
	consoleObservableLogger.debug(`<<< Exiting asNotificationIdentifier(extension=${extension},id=${id})`);
	return `${ExtensionIdentifier.toKey(extension)}.${id}`;
}
