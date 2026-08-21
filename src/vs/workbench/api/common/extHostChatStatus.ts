/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as vscode from 'vscode';
import * as extHostProtocol from './extHost.protocol.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ExtensionIdentifier, IExtensionDescription } from '../../../platform/extensions/common/extensions.js';

export class ExtHostChatStatus {

	private readonly _proxy: extHostProtocol.MainThreadChatStatusShape;

	private readonly _items = new Map<string, vscode.ChatStatusItem>();

	constructor(
		mainContext: extHostProtocol.IMainContext
	) {
		this._proxy = mainContext.getProxy(extHostProtocol.MainContext.MainThreadChatStatus);
	}

	createChatStatusItem(extension: IExtensionDescription, id: string): vscode.ChatStatusItem {
		const internalId = asChatItemIdentifier(extension.identifier, id);
		consoleObservableLogger.debug(`createChatStatusItem(extension=${extension},id=${id}): internalId → ${internalId}`);
		if (this._items.has(internalId)) {
			consoleObservableLogger.debug(`>>> Entering createChatStatusItem(extension=${extension},id=${id})`);
			consoleObservableLogger.debug(`<<< Exiting createChatStatusItem(extension=${extension},id=${id})`);
			throw new Error(`Chat status item '${id}' already exists`);
		}

		const state: extHostProtocol.ChatStatusItemDto = {
			id: internalId,
			title: '',
			description: '',
			detail: '',
			tooltip: undefined,
		};

		let disposed = false;
		consoleObservableLogger.debug(`createChatStatusItem(extension=${extension},id=${id}): disposed → ${disposed}`);
		let visible = false;
		consoleObservableLogger.debug(`createChatStatusItem(extension=${extension},id=${id}): visible → ${visible}`);
		const syncState = () => {
			consoleObservableLogger.debug('>>> Entering syncState()');
			if (disposed) {
				throw new Error('Chat status item is disposed');
			}

			if (!visible) {
				return;
			}

			this._proxy.$setEntry(id, state);
			consoleObservableLogger.debug('<<< Exiting syncState()');
		};

		const item = Object.freeze<vscode.ChatStatusItem>({
			id: id,

			get title(): string | { label: string; link: string; helpText?: string } {
				consoleObservableLogger.debug(`>>> Entering title(value=${value})`);
				return state.title;
			},
			set title(value: string | { label: string; link: string; helpText?: string }) {
				state.title = value;
				syncState();
			},

			get description(): string {
				consoleObservableLogger.debug(`>>> Entering description(value=${value})`);
				return state.description;
			},
			set description(value: string) {
				state.description = value;
				syncState();
			},

			get detail(): string | undefined {
				consoleObservableLogger.debug(`>>> Entering detail(value=${value})`);
				return state.detail;
			},
			set detail(value: string | undefined) {
				state.detail = value;
				syncState();
			},

			get tooltip(): string | undefined {
				consoleObservableLogger.debug(`>>> Entering tooltip(value=${value})`);
				return state.tooltip;
			},
			set tooltip(value: string | undefined) {
				state.tooltip = value;
				syncState();
			},

			show: () => {
				visible = true;
				consoleObservableLogger.debug(`createChatStatusItem(extension=${extension},id=${id}): state.tooltip → ${state.tooltip}`);
				syncState();
			},
			hide: () => {
				visible = false;
				this._proxy.$disposeEntry(id);
			},
			dispose: () => {
				disposed = true;
				this._proxy.$disposeEntry(id);
				this._items.delete(internalId);
			},
		});

		this._items.set(internalId, item);
		return item;
	}
}

function asChatItemIdentifier(extension: ExtensionIdentifier, id: string): string {
	consoleObservableLogger.debug(`>>> Entering asChatItemIdentifier(extension=${extension},id=${id})`);
	consoleObservableLogger.debug(`<<< Exiting asChatItemIdentifier(extension=${extension},id=${id})`);
	return `${ExtensionIdentifier.toKey(extension)}.${id}`;
}

