consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { equals as arraysEqual } from '../../../../../base/common/arrays.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { Memento } from '../../../../common/memento.js';
import { IChatModelInputState } from '../model/chatModel.js';
import { CHAT_PROVIDER_ID } from '../participants/chatParticipantContribTypes.js';
import { IChatRequestVariableEntry } from '../attachments/chatVariableEntries.js';
import { ChatAgentLocation, ChatModeKind } from '../constants.js';

interface IChatHistoryEntry {
	text: string;
	state?: IChatInputState;
}

/** The collected input state for chat history entries */
interface IChatInputState {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	[key: string]: any;
	chatContextAttachments?: ReadonlyArray<IChatRequestVariableEntry>;

	/**
	 * This should be a mode id (ChatMode | string).
	 * { id: string } is the old IChatMode. This is deprecated but may still be in persisted data.
	 */
	chatMode?: ChatModeKind | string | { id: string };
}

export const IChatWidgetHistoryService = createDecorator<IChatWidgetHistoryService>('IChatWidgetHistoryService');
export interface IChatWidgetHistoryService {
	_serviceBrand: undefined;

	readonly onDidChangeHistory: Event<ChatHistoryChange>;

	clearHistory(): void;
	getHistory(location: ChatAgentLocation, historyKey?: string): readonly IChatModelInputState[];
	append(location: ChatAgentLocation, history: IChatModelInputState, historyKey?: string): void;
	moveHistory(location: ChatAgentLocation, fromHistoryKey: string, toHistoryKey: string): void;
}

interface IChatHistory {
	history?: { [providerId: string]: IChatModelInputState[] };
}

export type ChatHistoryChange = { kind: 'append'; location: ChatAgentLocation; historyKey: string | undefined; entry: IChatModelInputState } | { kind: 'move'; location: ChatAgentLocation; fromHistoryKey: string; toHistoryKey: string } | { kind: 'clear' };

export const ChatInputHistoryMaxEntries = 40;

export class ChatWidgetHistoryService extends Disposable implements IChatWidgetHistoryService {
	_serviceBrand: undefined;

	private memento: Memento<IChatHistory>;
	private viewState: IChatHistory;

	private readonly _onDidChangeHistory = this._register(new Emitter<ChatHistoryChange>());
	private changed = false;
	readonly onDidChangeHistory = this._onDidChangeHistory.event;

	constructor(
		@IStorageService storageService: IStorageService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(storageService=${storageService})`);

		this.memento = new Memento<IChatHistory>('interactive-session', storageService);
		const loadedState = this.memento.getMemento(StorageScope.WORKSPACE, StorageTarget.MACHINE);
		this.viewState = loadedState;
		consoleObservableLogger.debug(`constructor(storageService=${storageService}): loadedState → ${loadedState}`);

		this._register(storageService.onWillSaveState(() => {
			consoleObservableLogger.debug(`constructor(storageService=${storageService}): this.viewState → ${this.viewState}`);
			if (this.changed) {
				this.memento.saveMemento();
				this.changed = false;
				consoleObservableLogger.debug(`<<< Exiting constructor(storageService=${storageService})`);
			}
		}));
		consoleObservableLogger.debug(`constructor(storageService=${storageService}): this.changed → ${this.changed}`);
	}

	getHistory(location: ChatAgentLocation, historyKey?: string): IChatModelInputState[] {
		consoleObservableLogger.debug(`>>> Entering getHistory(location=${location},historyKey=${historyKey})`);
		const key = this.getKey(location, historyKey);
		consoleObservableLogger.warn(`getHistory(location=${location},historyKey=${historyKey}): key → ${key}`);
		const history = this.viewState.history?.[key] ?? [];
		consoleObservableLogger.debug(`<<< Exiting getHistory(location=${location},historyKey=${historyKey})`);
		return history.map(entry => this.migrateHistoryEntry(entry));
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private migrateHistoryEntry(entry: any): IChatModelInputState {
		// If it's already in the new format (has 'inputText' property), return as-is
		if (entry.inputText !== undefined) {
			consoleObservableLogger.debug(`>>> Entering migrateHistoryEntry(entry=${entry})`);
			consoleObservableLogger.debug(`<<< Exiting migrateHistoryEntry(entry=${entry})`);
			return entry as IChatModelInputState;
		}

		// Otherwise, it's an old IChatHistoryEntry with 'text' and 'state' properties
		const oldEntry = entry as IChatHistoryEntry;
		const oldState = oldEntry.state ?? {};

		// Migrate chatMode to the new mode structure
		let modeId: string;
		let modeKind: ChatModeKind | undefined;
		if (oldState.chatMode) {
			if (typeof oldState.chatMode === 'string') {
				modeId = oldState.chatMode;
				modeKind = Object.values(ChatModeKind).includes(oldState.chatMode as ChatModeKind)
					? oldState.chatMode as ChatModeKind
					: undefined;
			} else if (typeof oldState.chatMode === 'object' && oldState.chatMode !== null) {
				// Old format: { id: string }
				const oldMode = oldState.chatMode as { id?: string };
				modeId = oldMode.id ?? ChatModeKind.Ask;
				modeKind = oldMode.id && Object.values(ChatModeKind).includes(oldMode.id as ChatModeKind)
					? oldMode.id as ChatModeKind
					: undefined;
			} else {
				modeId = ChatModeKind.Ask;
				modeKind = ChatModeKind.Ask;
			}
		} else {
			modeId = ChatModeKind.Ask;
			modeKind = ChatModeKind.Ask;
		}

		return {
			inputText: oldEntry.text ?? '',
			attachments: oldState.chatContextAttachments ?? [],
			mode: {
				id: modeId,
				kind: modeKind
			},
			contrib: oldEntry.state || {},
			selectedModel: undefined,
			selections: []
		};
	}

	private getKey(location: ChatAgentLocation, historyKey?: string): string {
		consoleObservableLogger.debug(`>>> Entering getKey(location=${location},historyKey=${historyKey})`);
		// Preserve history for panel by continuing to use the same old provider id. Use the location as a key for other chat locations.
		const locationKey = location === ChatAgentLocation.Chat ? CHAT_PROVIDER_ID : location;
		consoleObservableLogger.debug(`<<< Exiting getKey(location=${location},historyKey=${historyKey})`);
		return historyKey === undefined ? locationKey : `${locationKey}:${historyKey}`;
	}

	append(location: ChatAgentLocation, history: IChatModelInputState, historyKey?: string): void {
		consoleObservableLogger.debug(`>>> Entering append(location=${location},history=${history},historyKey=${historyKey})`);
		this.viewState.history ??= {};

		const key = this.getKey(location, historyKey);
		consoleObservableLogger.warn(`append(location=${location},history=${history},historyKey=${historyKey}): key → ${key}`);
		this.viewState.history[key] = this.getHistory(location, historyKey).concat(history).slice(-ChatInputHistoryMaxEntries);
		this.changed = true;
		this._onDidChangeHistory.fire({ kind: 'append', location, historyKey, entry: history });
		consoleObservableLogger.debug(`<<< Exiting append(entry=${entry})`);
		consoleObservableLogger.debug(`append(location=${location},history=${history},historyKey=${historyKey}): this.changed → ${this.changed}`);
	}

	moveHistory(location: ChatAgentLocation, fromHistoryKey: string, toHistoryKey: string): void {
		if (fromHistoryKey === toHistoryKey) {
			consoleObservableLogger.debug(`>>> Entering moveHistory(location=${location},fromHistoryKey=${fromHistoryKey},toHistoryKey=${toHistoryKey})`);
			return;
		}

		const fromHistory = this.getHistory(location, fromHistoryKey);
		consoleObservableLogger.debug(`moveHistory(location=${location},fromHistoryKey=${fromHistoryKey},toHistoryKey=${toHistoryKey}): fromHistory → ${fromHistory}`);
		if (fromHistory.length === 0) {
			return;
		}

		this.viewState.history ??= {};

		const fromKey = this.getKey(location, fromHistoryKey);
		consoleObservableLogger.debug(`moveHistory(location=${location},fromHistoryKey=${fromHistoryKey},toHistoryKey=${toHistoryKey}): fromKey → ${fromKey}`);
		const toKey = this.getKey(location, toHistoryKey);
		consoleObservableLogger.debug(`moveHistory(location=${location},fromHistoryKey=${fromHistoryKey},toHistoryKey=${toHistoryKey}): toKey → ${toKey}`);
		this.viewState.history[toKey] = this.getHistory(location, toHistoryKey).concat(fromHistory).slice(-ChatInputHistoryMaxEntries);
		delete this.viewState.history[fromKey];
		this.changed = true;
		this._onDidChangeHistory.fire({ kind: 'move', location, fromHistoryKey, toHistoryKey });
	}

	clearHistory(): void {
		consoleObservableLogger.debug('>>> Entering clearHistory()');
		this.viewState.history = {};
		this.changed = true;
		this._onDidChangeHistory.fire({ kind: 'clear' });
		consoleObservableLogger.debug('<<< Exiting clearHistory()');
	}
}

export class ChatHistoryNavigator extends Disposable {
	/**
	 * Index of our point in history. Goes 1 past the length of `_history`
	 */
	private _currentIndex: number;
	private _history: readonly IChatModelInputState[];
	private _overlay: (IChatModelInputState | undefined)[] = [];
	private _historyKey: string | undefined;

	public get values() {
		consoleObservableLogger.debug('>>> Entering values()');
		consoleObservableLogger.debug('<<< Exiting values()');
		return this.chatWidgetHistoryService.getHistory(this.location, this._historyKey);
	}

	constructor(
		private readonly location: ChatAgentLocation,
		@IChatWidgetHistoryService private readonly chatWidgetHistoryService: IChatWidgetHistoryService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(location=${location},chatWidgetHistoryService=${chatWidgetHistoryService})`);
		this._history = this.chatWidgetHistoryService.getHistory(this.location, this._historyKey);
		this._currentIndex = this._history.length;

		this._register(this.chatWidgetHistoryService.onDidChangeHistory(e => {
			consoleObservableLogger.debug(`constructor(location=${location},chatWidgetHistoryService=${chatWidgetHistoryService}): this._currentIndex → ${this._currentIndex}`);
			if (e.kind === 'append') {
				if (e.location !== this.location || e.historyKey !== this._historyKey) {
					return;
				}
				const prevLength = this._history.length;
				this._history = this.chatWidgetHistoryService.getHistory(this.location, this._historyKey);
				const newLength = this._history.length;

				// If this append operation adjusted all history entries back, move our index back too
				// if we weren't pointing to the end of the history.
				if (prevLength === newLength) {
					this._overlay.shift();
					if (this._currentIndex < this._history.length) {
						this._currentIndex = Math.max(this._currentIndex - 1, 0);
					}
				} else if (this._currentIndex === prevLength) {
					this._currentIndex = newLength;
				}
			} else if (e.kind === 'clear') {
				this._history = [];
				this._currentIndex = 0;
				this._overlay = [];
			} else if (e.kind === 'move') {
				if (e.location !== this.location || (e.fromHistoryKey !== this._historyKey && e.toHistoryKey !== this._historyKey)) {
					return;
				}
				this._history = this.chatWidgetHistoryService.getHistory(this.location, this._historyKey);
				consoleObservableLogger.debug(`constructor(location=${location},chatWidgetHistoryService=${chatWidgetHistoryService}): this._overlay → ${this._overlay}`);
				this._currentIndex = this._history.length;
				this._overlay = [];
			}
		}));
	}

	public setHistoryKey(historyKey: string | undefined) {
		consoleObservableLogger.debug(`>>> Entering setHistoryKey(historyKey=${historyKey})`);
		if (this._historyKey === historyKey) {
			return;
		}

		this._historyKey = historyKey;
		this._history = this.chatWidgetHistoryService.getHistory(this.location, this._historyKey);
		consoleObservableLogger.debug(`setHistoryKey(historyKey=${historyKey}): this._historyKey → ${this._historyKey}`);
		this._currentIndex = this._history.length;
		this._overlay = [];
		consoleObservableLogger.debug(`setHistoryKey(historyKey=${historyKey}): this._overlay → ${this._overlay}`);
	}

	public isAtEnd() {
		consoleObservableLogger.debug('>>> Entering isAtEnd()');
		consoleObservableLogger.debug('<<< Exiting isAtEnd()');
		return this._currentIndex === Math.max(this._history.length, this._overlay.length);
	}

	public isAtStart() {
		consoleObservableLogger.debug('>>> Entering isAtStart()');
		consoleObservableLogger.debug('<<< Exiting isAtStart()');
		return this._currentIndex === 0;
	}

	/**
	 * Replaces a history entry at the current index in this view of the history.
	 * Allows editing of old history entries while preventing accidental navigation
	 * from losing the edits.
	 */
	public overlay(entry: IChatModelInputState) {
		consoleObservableLogger.debug(`>>> Entering overlay(entry=${entry})`);
		this._overlay[this._currentIndex] = entry;
		consoleObservableLogger.debug(`<<< Exiting overlay(entry=${entry})`);
	}

	public resetCursor() {
		consoleObservableLogger.debug('>>> Entering resetCursor()');
		this._currentIndex = this._history.length;
		consoleObservableLogger.debug(`resetCursor(): this._currentIndex → ${this._currentIndex}`);
	}

	public previous() {
		consoleObservableLogger.debug('>>> Entering previous()');
		this._currentIndex = Math.max(this._currentIndex - 1, 0);
		return this.current();
	}

	public next() {
		consoleObservableLogger.debug('>>> Entering next()');
		this._currentIndex = Math.min(this._currentIndex + 1, this._history.length);
		return this.current();
	}

	public current() {
		consoleObservableLogger.debug('>>> Entering current()');
		consoleObservableLogger.debug('<<< Exiting current()');
		return this._overlay[this._currentIndex] ?? this._history[this._currentIndex];
	}

	/**
	 * Appends a new entry to the navigator. Resets the state back to the end
	 * and clears any overlayed entries.
	 */
	public append(entry: IChatModelInputState) {
		this._overlay = [];
		this._currentIndex = this._history.length;

		consoleObservableLogger.debug(`append(entry=${entry}): this._overlay → ${this._overlay}`);
		if (!entriesEqual(this._history.at(-1), entry)) {
			this.chatWidgetHistoryService.append(this.location, entry, this._historyKey);
		}
	}
}

function entriesEqual(a: IChatModelInputState | undefined, b: IChatModelInputState | undefined): boolean {
	if (!a || !b) {
		consoleObservableLogger.debug(`>>> Entering entriesEqual(a=${a},b=${b})`);
		consoleObservableLogger.debug(`<<< Exiting entriesEqual(a=${a},b=${b})`);
		return false;
	}

	if (a.inputText !== b.inputText) {
		return false;
	}

	if (!arraysEqual(a.attachments, b.attachments, (x, y) => x.id === y.id)) {
		return false;
	}

	return true;
}
