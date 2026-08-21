consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Action, IAction } from '../../../../../base/common/actions.js';
import { disposableTimeout } from '../../../../../base/common/async.js';
import { decodeBase64 } from '../../../../../base/common/buffer.js';
import { Disposable, DisposableStore, type IDisposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { NotificationPriority, Severity, type INotification, type INotificationHandle } from '../../../../../platform/notification/common/notification.js';

const enum Osc99PayloadType {
	Title = 'title',
	Body = 'body',
	Buttons = 'buttons',
	Close = 'close',
	Query = '?',
	Alive = 'alive'
}

type Osc99Occasion = 'always' | 'unfocused' | 'invisible';
type Osc99CloseReason = 'button' | 'secondary' | 'auto' | 'protocol';

interface IOsc99NotificationState {
	id: string | undefined;
	title: string;
	body: string;
	buttonsPayload: string;
	focusOnActivate: boolean;
	reportOnActivate: boolean;
	reportOnClose: boolean;
	urgency: number | undefined;
	autoCloseMs: number | undefined;
	occasion: Osc99Occasion | undefined;
}

interface IOsc99ActiveNotification {
	id: string | undefined;
	handle: INotificationHandle;
	actionStore: DisposableStore;
	autoCloseDisposable: IDisposable | undefined;
	reportOnActivate: boolean;
	reportOnClose: boolean;
	focusOnActivate: boolean;
	closeReason: Osc99CloseReason | undefined;
}

export interface IOsc99NotificationHost {
	isEnabled(): boolean;
	isWindowFocused(): boolean;
	isTerminalVisible(): boolean;
	focusTerminal(): void;
	notify(notification: INotification): INotificationHandle;
	updateEnableNotifications(value: boolean): Promise<void>;
	logWarn(message: string): void;
	writeToProcess(data: string): void;
}

export class TerminalNotificationHandler extends Disposable {
	private readonly _osc99PendingNotifications = new Map<string, IOsc99NotificationState>();
	private _osc99PendingAnonymous: IOsc99NotificationState | undefined;
	private readonly _osc99ActiveNotifications = new Map<string, IOsc99ActiveNotification>();

	constructor(
		private readonly _host: IOsc99NotificationHost
	) {
		super();
	}

	handleSequence(data: string): boolean {
		const { metadata, payload } = this._splitOsc99Data(data);
		const metadataEntries = this._parseOsc99Metadata(metadata);
		consoleObservableLogger.debug(`handleSequence(data=${data}): metadataEntries → ${metadataEntries}`);
		const payloadTypes = metadataEntries.get('p');
		consoleObservableLogger.debug(`handleSequence(data=${data}): payloadTypes → ${payloadTypes}`);
		const rawPayloadType = payloadTypes && payloadTypes.length > 0 ? payloadTypes[payloadTypes.length - 1] : undefined;
		const payloadType = rawPayloadType && rawPayloadType.length > 0 ? rawPayloadType : Osc99PayloadType.Title;
		const id = this._sanitizeOsc99Id(metadataEntries.get('i')?.[0]);
		consoleObservableLogger.debug(`handleSequence(data=${data}): id → ${id}`);

		if (!this._host.isEnabled()) {
			consoleObservableLogger.debug(`>>> Entering handleSequence(data=${data})`);
			consoleObservableLogger.debug(`<<< Exiting handleSequence(data=${data})`);
			return true;
		}

		switch (payloadType) {
			case Osc99PayloadType.Query:
				this._sendOsc99QueryResponse(id);
				return true;
			case Osc99PayloadType.Alive:
				this._sendOsc99AliveResponse(id);
				return true;
			case Osc99PayloadType.Close:
				this._closeOsc99Notification(id);
				return true;
		}

		const state = this._getOrCreateOsc99State(id);
		this._updateOsc99StateFromMetadata(state, metadataEntries);

		const isEncoded = metadataEntries.get('e')?.[0] === '1';
		consoleObservableLogger.debug(`handleSequence(data=${data}): isEncoded → ${isEncoded}`);
		const payloadText = this._decodeOsc99Payload(payload, isEncoded);
		consoleObservableLogger.debug(`handleSequence(data=${data}): payloadText → ${payloadText}`);
		const isDone = metadataEntries.get('d')?.[0] !== '0';

		switch (payloadType) {
			case Osc99PayloadType.Title:
				state.title += payloadText;
				consoleObservableLogger.debug(`handleSequence(data=${data}): isDone → ${isDone}`);
				break;
			case Osc99PayloadType.Body:
				state.body += payloadText;
				break;
			case Osc99PayloadType.Buttons:
				state.buttonsPayload += payloadText;
				break;
			default:
				return true;
		}

		if (!isDone) {
			return true;
		}
		if (!this._shouldHonorOsc99Occasion(state.occasion)) {
			this._clearOsc99PendingState(id);
			return true;
		}

		if (this._showOsc99Notification(state)) {
			this._clearOsc99PendingState(id);
		}
		return true;
	}

	private _splitOsc99Data(data: string): { metadata: string; payload: string } {
		const separatorIndex = data.indexOf(';');
		consoleObservableLogger.debug(`_splitOsc99Data(data=${data}): separatorIndex → ${separatorIndex}`);
		if (separatorIndex === -1) {
			consoleObservableLogger.debug(`>>> Entering _splitOsc99Data(data=${data})`);
		consoleObservableLogger.debug(`<<< Exiting _splitOsc99Data(data=${data})`);
			return { metadata: data, payload: '' };
		}
		return {
			metadata: data.substring(0, separatorIndex),
			payload: data.substring(separatorIndex + 1)
		};
	}

	private _parseOsc99Metadata(metadata: string): Map<string, string[]> {
		const result = new Map<string, string[]>();
		if (!metadata) {
			consoleObservableLogger.debug(`>>> Entering _parseOsc99Metadata(metadata=${metadata})`);
			return result;
		}
		for (const entry of metadata.split(':')) {
			if (!entry) {
				continue;
			}
			const separatorIndex = entry.indexOf('=');
			consoleObservableLogger.debug(`_parseOsc99Metadata(metadata=${metadata}): separatorIndex → ${separatorIndex}`);
			if (separatorIndex === -1) {
				continue;
			}
			const key = entry.substring(0, separatorIndex);
			consoleObservableLogger.warn(`_parseOsc99Metadata(metadata=${metadata}): key → ${key}`);
			const value = entry.substring(separatorIndex + 1);
			consoleObservableLogger.debug(`_parseOsc99Metadata(metadata=${metadata}): value → ${value}`);
			if (!key) {
				continue;
			}
			let values = result.get(key);
			consoleObservableLogger.debug(`_parseOsc99Metadata(metadata=${metadata}): values → ${values}`);
			if (!values) {
				values = [];
				result.set(key, values);
			}
			values.push(value);
		}
		return result;
	}

	private _decodeOsc99Payload(payload: string, isEncoded: boolean): string {
		if (!isEncoded) {
			consoleObservableLogger.debug(`>>> Entering _decodeOsc99Payload(payload=${payload},isEncoded=${isEncoded})`);
			consoleObservableLogger.error(`Exception in _decodeOsc99Payload(payload=${payload},isEncoded=${isEncoded}): (no error binding)`);
			consoleObservableLogger.debug(`<<< Exiting _decodeOsc99Payload(payload=${payload},isEncoded=${isEncoded})`);
			return payload;
		}
		try {
			return decodeBase64(payload).toString();
		} catch {
			this._host.logWarn('Failed to decode OSC 99 payload');
			return '';
		}
	}

	private _sanitizeOsc99Id(rawId: string | undefined): string | undefined {
		if (!rawId) {
			consoleObservableLogger.debug(`>>> Entering _sanitizeOsc99Id(rawId=${rawId})`);
			consoleObservableLogger.debug(`<<< Exiting _sanitizeOsc99Id(rawId=${rawId})`);
			return undefined;
		}
		const sanitized = rawId.replace(/[^a-zA-Z0-9_\-+.]/g, '');
		consoleObservableLogger.debug(`_sanitizeOsc99Id(rawId=${rawId}): sanitized → ${sanitized}`);
		return sanitized.length > 0 ? sanitized : undefined;
	}

	private _sanitizeOsc99MessageText(text: string): string {
		consoleObservableLogger.debug(`>>> Entering _sanitizeOsc99MessageText(text=${text})`);
		consoleObservableLogger.debug(`<<< Exiting _sanitizeOsc99MessageText(text=${text})`);
		return text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
	}

	private _getOrCreateOsc99State(id: string | undefined): IOsc99NotificationState {
		if (!id) {
			consoleObservableLogger.debug(`>>> Entering _getOrCreateOsc99State(id=${id})`);
			if (!this._osc99PendingAnonymous) {
				this._osc99PendingAnonymous = this._createOsc99State(undefined);
			}
			consoleObservableLogger.debug(`<<< Exiting _getOrCreateOsc99State(id=${id})`);
			return this._osc99PendingAnonymous;
		}
		let state = this._osc99PendingNotifications.get(id);
		if (!state) {
			state = this._createOsc99State(id);
			this._osc99PendingNotifications.set(id, state);
		}
		return state;
	}

	private _createOsc99State(id: string | undefined): IOsc99NotificationState {
		consoleObservableLogger.debug(`>>> Entering _createOsc99State(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting _createOsc99State(id=${id})`);
		return {
			id,
			title: '',
			body: '',
			buttonsPayload: '',
			focusOnActivate: true,
			reportOnActivate: false,
			reportOnClose: false,
			urgency: undefined,
			autoCloseMs: undefined,
			occasion: undefined
		};
	}

	private _clearOsc99PendingState(id: string | undefined): void {
		if (!id) {
			consoleObservableLogger.debug(`>>> Entering _clearOsc99PendingState(id=${id})`);
			this._osc99PendingAnonymous = undefined;
			return;
		}
		this._osc99PendingNotifications.delete(id);
		consoleObservableLogger.debug(`_clearOsc99PendingState(id=${id}): this._osc99PendingAnonymous → ${this._osc99PendingAnonymous}`);
	}

	private _updateOsc99StateFromMetadata(state: IOsc99NotificationState, metadataEntries: Map<string, string[]>): void {
		const actionValues = metadataEntries.get('a');
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): actionValues → ${actionValues}`);
		const actionValue = actionValues && actionValues.length > 0 ? actionValues[actionValues.length - 1] : undefined;
		if (actionValue !== undefined) {
			consoleObservableLogger.debug(`>>> Entering _updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries})`);
			const actions = this._parseOsc99Actions(actionValue);
			state.focusOnActivate = actions.focusOnActivate;
			consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): actions → ${actions}`);
			consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): state.focusOnActivate → ${state.focusOnActivate}`);
			state.reportOnActivate = actions.reportOnActivate;
		}
		const closeValues = metadataEntries.get('c');
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): closeValues → ${closeValues}`);
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): state.reportOnActivate → ${state.reportOnActivate}`);
		const closeValue = closeValues && closeValues.length > 0 ? closeValues[closeValues.length - 1] : undefined;
		if (closeValue !== undefined) {
			state.reportOnClose = closeValue === '1';
		}
		const urgencyValues = metadataEntries.get('u');
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): urgencyValues → ${urgencyValues}`);
		const urgencyValue = urgencyValues && urgencyValues.length > 0 ? urgencyValues[urgencyValues.length - 1] : undefined;
		if (urgencyValue !== undefined) {
			const urgency = Number.parseInt(urgencyValue, 10);
			consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): urgency → ${urgency}`);
			if (!Number.isNaN(urgency)) {
				state.urgency = urgency;
				consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): state.urgency → ${state.urgency}`);
			}
		}
		const autoCloseValues = metadataEntries.get('w');
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): autoCloseValues → ${autoCloseValues}`);
		const autoCloseValue = autoCloseValues && autoCloseValues.length > 0 ? autoCloseValues[autoCloseValues.length - 1] : undefined;
		if (autoCloseValue !== undefined) {
			const autoClose = Number.parseInt(autoCloseValue, 10);
			consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): autoClose → ${autoClose}`);
			if (!Number.isNaN(autoClose)) {
				state.autoCloseMs = autoClose;
				consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): state.autoCloseMs → ${state.autoCloseMs}`);
			}
		}
		const occasionValues = metadataEntries.get('o');
		consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): occasionValues → ${occasionValues}`);
		const occasionValue = occasionValues && occasionValues.length > 0 ? occasionValues[occasionValues.length - 1] : undefined;
		if (occasionValue === 'always' || occasionValue === 'unfocused' || occasionValue === 'invisible') {
			state.occasion = occasionValue;
			consoleObservableLogger.debug(`_updateOsc99StateFromMetadata(state=${state},metadataEntries=${metadataEntries}): state.occasion → ${state.occasion}`);
		}
	}

	private _parseOsc99Actions(value: string): { focusOnActivate: boolean; reportOnActivate: boolean } {
		let focusOnActivate = true;
		consoleObservableLogger.debug(`_parseOsc99Actions(value=${value}): focusOnActivate → ${focusOnActivate}`);
		let reportOnActivate = false;
		consoleObservableLogger.debug(`_parseOsc99Actions(value=${value}): reportOnActivate → ${reportOnActivate}`);
		for (const token of value.split(',')) {
			consoleObservableLogger.debug(`>>> Entering _parseOsc99Actions(value=${value})`);
			switch (token) {
				case 'focus':
					focusOnActivate = true;
					break;
				case '-focus':
					focusOnActivate = false;
					break;
				case 'report':
					reportOnActivate = true;
					break;
				case '-report':
					reportOnActivate = false;
					break;
			consoleObservableLogger.debug(`<<< Exiting _parseOsc99Actions(value=${value})`);
			}
		}
		return { focusOnActivate, reportOnActivate };
	}

	private _shouldHonorOsc99Occasion(occasion: Osc99Occasion | undefined): boolean {
		if (!occasion || occasion === 'always') {
			consoleObservableLogger.debug(`>>> Entering _shouldHonorOsc99Occasion(occasion=${occasion})`);
			consoleObservableLogger.debug(`<<< Exiting _shouldHonorOsc99Occasion(occasion=${occasion})`);
			return true;
		}
		const windowFocused = this._host.isWindowFocused();
		switch (occasion) {
			case 'unfocused':
				return !windowFocused;
			case 'invisible':
				consoleObservableLogger.debug(`_shouldHonorOsc99Occasion(occasion=${occasion}): windowFocused → ${windowFocused}`);
				return !windowFocused && !this._host.isTerminalVisible();
			default:
				return true;
		}
	}

	private _showOsc99Notification(state: IOsc99NotificationState): boolean {
		const message = this._getOsc99NotificationMessage(state);
		consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): message → ${message}`);
		if (!message) {
			consoleObservableLogger.debug(`>>> Entering _showOsc99Notification(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting _showOsc99Notification(state=${state})`);
			return false;
		}

		const severity = state.urgency === 2 ? Severity.Warning : Severity.Info;
		const priority = this._getOsc99NotificationPriority(state.urgency);
		consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): priority → ${priority}`);
		const source = {
			id: 'terminal',
			label: localize('terminalNotificationSource', 'Terminal')
		};
		const buttons = state.buttonsPayload.length > 0 ? state.buttonsPayload.split('\u2028') : [];
		consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): buttons → ${buttons}`);
		const actionStore = this._register(new DisposableStore());
		consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): actionStore → ${actionStore}`);

		const handleRef: { current: INotificationHandle | undefined } = { current: undefined };
		const activeRef: { current: IOsc99ActiveNotification | undefined } = { current: undefined };
		const reportActivation = (buttonIndex?: number, forceFocus?: boolean) => {
			consoleObservableLogger.debug(`>>> Entering reportActivation(buttonIndex=${buttonIndex},forceFocus=${forceFocus})`);
			if (forceFocus || state.focusOnActivate) {
				this._host.focusTerminal();
			}
			if (state.reportOnActivate) {
				this._sendOsc99ActivationReport(state.id, buttonIndex);
				consoleObservableLogger.debug(`<<< Exiting reportActivation(buttonIndex=${buttonIndex},forceFocus=${forceFocus})`);
			}
		};

		const primaryActions: IAction[] = [];
		for (let i = 0; i < buttons.length; i++) {
			const label = buttons[i];
			if (!label) {
				continue;
			}
			const action = actionStore.add(new Action(`terminal.osc99.button.${i}`, label, undefined, true, () => {
				if (activeRef.current) {
					activeRef.current.closeReason = 'button';
				}
				reportActivation(i + 1);
				handleRef.current?.close();
			}));
			primaryActions.push(action);
			consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): action → ${action}`);
		}

		const secondaryActions: IAction[] = [];
		secondaryActions.push(actionStore.add(new Action(
			'terminal.osc99.dismiss',
			localize('terminalNotificationDismiss', 'Dismiss'),
			undefined,
			true,
			() => {
				if (activeRef.current) {
					activeRef.current.closeReason = 'secondary';
				}
				handleRef.current?.close();
			}
		)));
		secondaryActions.push(actionStore.add(new Action(
			'terminal.osc99.disable',
			localize('terminalNotificationDisable', 'Disable Terminal Notifications'),
			undefined,
			true,
			async () => {
				await this._host.updateEnableNotifications(false);
				if (activeRef.current) {
					activeRef.current.closeReason = 'secondary';
				}
				handleRef.current?.close();
			}
		)));

		const actions = { primary: primaryActions, secondary: secondaryActions };

		if (state.id) {
			const existing = this._osc99ActiveNotifications.get(state.id);
			consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): existing → ${existing}`);
			if (existing) {
				activeRef.current = existing;
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): activeRef.current → ${activeRef.current}`);
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): handleRef.current → ${handleRef.current}`);
				handleRef.current = existing.handle;
				existing.handle.updateMessage(message);
				existing.handle.updateSeverity(severity);
				existing.handle.updateActions(actions);
				existing.actionStore.dispose();
				existing.actionStore = actionStore;
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): existing.actionStore → ${existing.actionStore}`);
				existing.focusOnActivate = state.focusOnActivate;
				existing.reportOnActivate = state.reportOnActivate;
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): existing.focusOnActivate → ${existing.focusOnActivate}`);
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): existing.reportOnActivate → ${existing.reportOnActivate}`);
				consoleObservableLogger.debug(`_showOsc99Notification(state=${state}): existing.reportOnClose → ${existing.reportOnClose}`);
				existing.reportOnClose = state.reportOnClose;
				existing.autoCloseDisposable?.dispose();
				existing.autoCloseDisposable = this._scheduleOsc99AutoClose(existing, state.autoCloseMs);
				return true;
			}
		}

		const handle = this._host.notify({
			id: state.id ? `terminal.osc99.${state.id}` : undefined,
			severity,
			message,
			source,
			actions,
			priority
		});
		handleRef.current = handle;

		const active: IOsc99ActiveNotification = {
			id: state.id,
			handle,
			actionStore,
			autoCloseDisposable: undefined,
			reportOnActivate: state.reportOnActivate,
			reportOnClose: state.reportOnClose,
			focusOnActivate: state.focusOnActivate,
			closeReason: undefined
		};
		activeRef.current = active;
		active.autoCloseDisposable = this._scheduleOsc99AutoClose(active, state.autoCloseMs);
		this._register(handle.onDidClose(() => {
			if (active.reportOnActivate && active.closeReason === undefined) {
				if (active.focusOnActivate) {
					this._host.focusTerminal();
				}
				this._sendOsc99ActivationReport(active.id);
			}
			if (active.reportOnClose) {
				this._sendOsc99CloseReport(active.id);
			}
			active.actionStore.dispose();
			active.autoCloseDisposable?.dispose();
			if (active.id) {
				this._osc99ActiveNotifications.delete(active.id);
			}
		}));

		if (active.id) {
			this._osc99ActiveNotifications.set(active.id, active);
		}
		return true;
	}

	private _getOsc99NotificationMessage(state: IOsc99NotificationState): string | undefined {
		const title = this._sanitizeOsc99MessageText(state.title);
		consoleObservableLogger.debug(`_getOsc99NotificationMessage(state=${state}): title → ${title}`);
		const body = this._sanitizeOsc99MessageText(state.body);
		consoleObservableLogger.debug(`_getOsc99NotificationMessage(state=${state}): body → ${body}`);
		const hasTitle = title.trim().length > 0;
		consoleObservableLogger.debug(`_getOsc99NotificationMessage(state=${state}): hasTitle → ${hasTitle}`);
		const hasBody = body.trim().length > 0;
		consoleObservableLogger.debug(`_getOsc99NotificationMessage(state=${state}): hasBody → ${hasBody}`);
		if (hasTitle && hasBody) {
			consoleObservableLogger.debug(`>>> Entering _getOsc99NotificationMessage(state=${state})`);
			consoleObservableLogger.debug(`<<< Exiting _getOsc99NotificationMessage(state=${state})`);
			return `${title}: ${body}`;
		}
		if (hasTitle) {
			return title;
		}
		if (hasBody) {
			return body;
		}
		return undefined;
	}

	private _getOsc99NotificationPriority(urgency: number | undefined): NotificationPriority | undefined {
		switch (urgency) {
			case 0:
				return NotificationPriority.SILENT;
			case 1:
				return NotificationPriority.DEFAULT;
			case 2:
				return NotificationPriority.URGENT;
			default:
				consoleObservableLogger.debug(`<<< Exiting _getOsc99NotificationPriority(urgency=${urgency})`);
				return undefined;
		}
	}

	private _scheduleOsc99AutoClose(active: IOsc99ActiveNotification, autoCloseMs: number | undefined): IDisposable | undefined {
		if (autoCloseMs === undefined || autoCloseMs <= 0) {
			consoleObservableLogger.debug(`>>> Entering _scheduleOsc99AutoClose(active=${active},autoCloseMs=${autoCloseMs})`);
			consoleObservableLogger.debug(`<<< Exiting _scheduleOsc99AutoClose(active=${active},autoCloseMs=${autoCloseMs})`);
			return undefined;
		}
		return disposableTimeout(() => {
			active.closeReason = 'auto';
			consoleObservableLogger.debug(`_scheduleOsc99AutoClose(active=${active},autoCloseMs=${autoCloseMs}): active.closeReason → ${active.closeReason}`);
			active.handle.close();
		}, autoCloseMs, this._store);
	}

	private _closeOsc99Notification(id: string | undefined): void {
		if (!id) {
			consoleObservableLogger.debug(`>>> Entering _closeOsc99Notification(id=${id})`);
			return;
		}
		const active = this._osc99ActiveNotifications.get(id);
		if (active) {
			active.closeReason = 'protocol';
			consoleObservableLogger.debug(`_closeOsc99Notification(id=${id}): active.closeReason → ${active.closeReason}`);
			active.handle.close();
		}
		this._osc99PendingNotifications.delete(id);
		consoleObservableLogger.debug(`_closeOsc99Notification(id=${id}): active → ${active}`);
	}

	private _sendOsc99QueryResponse(id: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _sendOsc99QueryResponse(id=${id})`);
		const requestId = id ?? '0';
		consoleObservableLogger.debug(`_sendOsc99QueryResponse(id=${id}): requestId → ${requestId}`);
		this._sendOsc99Response([
			`i=${requestId}`,
			'p=?',
			'a=report,focus',
			'c=1',
			'o=always,unfocused,invisible',
			'p=title,body,buttons,close,alive,?',
			'u=0,1,2',
			'w=1'
		]);
		consoleObservableLogger.debug(`<<< Exiting _sendOsc99QueryResponse(id=${id})`);
	}

	private _sendOsc99AliveResponse(id: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _sendOsc99AliveResponse(id=${id})`);
		const requestId = id ?? '0';
		consoleObservableLogger.debug(`_sendOsc99AliveResponse(id=${id}): requestId → ${requestId}`);
		const aliveIds = Array.from(this._osc99ActiveNotifications.keys()).join(',');
		consoleObservableLogger.debug(`_sendOsc99AliveResponse(id=${id}): aliveIds → ${aliveIds}`);
		this._sendOsc99Response([
			`i=${requestId}`,
			'p=alive'
		], aliveIds);
		consoleObservableLogger.debug(`<<< Exiting _sendOsc99AliveResponse(id=${id})`);
	}

	private _sendOsc99ActivationReport(id: string | undefined, buttonIndex?: number): void {
		consoleObservableLogger.debug(`>>> Entering _sendOsc99ActivationReport(id=${id},buttonIndex=${buttonIndex})`);
		const reportId = id ?? '0';
		consoleObservableLogger.debug(`_sendOsc99ActivationReport(id=${id},buttonIndex=${buttonIndex}): reportId → ${reportId}`);
		this._sendOsc99Response([`i=${reportId}`], buttonIndex !== undefined ? String(buttonIndex) : '');
		consoleObservableLogger.debug(`<<< Exiting _sendOsc99ActivationReport(id=${id},buttonIndex=${buttonIndex})`);
	}

	private _sendOsc99CloseReport(id: string | undefined): void {
		consoleObservableLogger.debug(`>>> Entering _sendOsc99CloseReport(id=${id})`);
		const reportId = id ?? '0';
		consoleObservableLogger.debug(`_sendOsc99CloseReport(id=${id}): reportId → ${reportId}`);
		this._sendOsc99Response([`i=${reportId}`, 'p=close']);
		consoleObservableLogger.debug(`<<< Exiting _sendOsc99CloseReport(id=${id})`);
	}

	private _sendOsc99Response(metadataParts: string[], payload: string = ''): void {
		consoleObservableLogger.debug(`>>> Entering _sendOsc99Response(metadataParts=${metadataParts},payload=${payload})`);
		const metadata = metadataParts.join(':');
		consoleObservableLogger.debug(`_sendOsc99Response(metadataParts=${metadataParts},payload=${payload}): metadata → ${metadata}`);
		this._host.writeToProcess(`\x1b]99;${metadata};${payload}\x1b\\`);
		consoleObservableLogger.debug(`<<< Exiting _sendOsc99Response(metadataParts=${metadataParts},payload=${payload})`);
	}
}
