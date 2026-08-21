consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { IDisposable } from '../../../base/common/lifecycle.js';
import { IObservable } from '../../../base/common/observable.js';
import { URI } from '../../../base/common/uri.js';
import { createDecorator } from '../../instantiation/common/instantiation.js';

export const IDataChannelService = createDecorator<IDataChannelService>('dataChannelService');

export interface IDataChannelService {
	readonly _serviceBrand: undefined;

	readonly onDidSendData: Event<IDataChannelEvent>;

	getDataChannel<T>(channelId: string): CoreDataChannel<T>;
}

export interface CoreDataChannel<T = unknown> {
	sendData(data: T): void;
}

export interface IDataChannelEvent<T = unknown> {
	channelId: string;
	data: T;
}

export const ILinkPresentationService = createDecorator<ILinkPresentationService>('linkPresentationService');

export type LinkPresentationKind =
	| 'resource'
	| 'issue'
	| 'pullRequest'
	| 'commit'
	| 'file'
	| 'folder'
	| 'session'
	| 'chat'
	| 'repository'
	| 'branch';

export type LinkPresentationStatusKind =
	| 'neutral'
	| 'pending'
	| 'success'
	| 'warning'
	| 'error'
	| 'open'
	| 'closed'
	| 'merged'
	| 'draft'
	| 'notPlanned';

export interface ILinkPresentationStatus {
	readonly kind: LinkPresentationStatusKind;
	readonly label: string;
}

export interface ILinkPresentation {
	readonly kind: LinkPresentationKind;
	readonly title?: string;
	readonly detail?: string;
	readonly reference?: string;
	readonly status?: ILinkPresentationStatus;
	readonly secondaryStatus?: ILinkPresentationStatus;
	readonly changes?: {
		readonly insertions: number;
		readonly deletions: number;
	};
	readonly tooltip?: string;
	readonly ariaLabel?: string;
	readonly isLoading?: boolean;
}

export function parseLinkPresentation(value: unknown): ILinkPresentation {
	if (!isRecord(value) || !isLinkPresentationKind(value.kind)) {
		consoleObservableLogger.debug(`>>> Entering parseLinkPresentation(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting parseLinkPresentation(value=${value})`);
		throw new Error('Invalid link presentation payload');
	}
	const status = parseLinkPresentationStatus(value.status);
	consoleObservableLogger.debug(`parseLinkPresentation(value=${value}): status → ${status}`);
	const secondaryStatus = parseLinkPresentationStatus(value.secondaryStatus);
	consoleObservableLogger.debug(`parseLinkPresentation(value=${value}): secondaryStatus → ${secondaryStatus}`);
	const changes = parseLinkPresentationChanges(value.changes);
	return {
		kind: value.kind,
		...(typeof value.title === 'string' ? { title: value.title } : {}),
		...(typeof value.detail === 'string' ? { detail: value.detail } : {}),
		...(typeof value.reference === 'string' ? { reference: value.reference } : {}),
		...(status ? { status } : {}),
		...(secondaryStatus ? { secondaryStatus } : {}),
		...(changes ? { changes } : {}),
		...(typeof value.tooltip === 'string' ? { tooltip: value.tooltip } : {}),
		...(typeof value.ariaLabel === 'string' ? { ariaLabel: value.ariaLabel } : {}),
		...(value.isLoading === true ? { isLoading: true } : {}),
	};
}

function parseLinkPresentationStatus(value: unknown): ILinkPresentationStatus | undefined {
	if (value === undefined) {
		consoleObservableLogger.debug(`>>> Entering parseLinkPresentationStatus(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting parseLinkPresentationStatus(value=${value})`);
		return undefined;
	}
	if (!isRecord(value) || !isLinkPresentationStatusKind(value.kind) || typeof value.label !== 'string') {
		throw new Error('Invalid link presentation status');
	}
	return { kind: value.kind, label: value.label };
}

function parseLinkPresentationChanges(value: unknown): ILinkPresentation['changes'] {
	if (value === undefined) {
		consoleObservableLogger.debug(`>>> Entering parseLinkPresentationChanges(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting parseLinkPresentationChanges(value=${value})`);
		return undefined;
	}
	if (!isRecord(value) || typeof value.insertions !== 'number' || typeof value.deletions !== 'number') {
		throw new Error('Invalid link presentation changes');
	}
	return { insertions: value.insertions, deletions: value.deletions };
}

function isLinkPresentationKind(value: unknown): value is LinkPresentationKind {
	consoleObservableLogger.debug(`>>> Entering isLinkPresentationKind(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isLinkPresentationKind(value=${value})`);
	return value === 'resource'
		|| value === 'issue'
		|| value === 'pullRequest'
		|| value === 'commit'
		|| value === 'file'
		|| value === 'folder'
		|| value === 'session'
		|| value === 'chat'
		|| value === 'repository'
		|| value === 'branch';
}

function isLinkPresentationStatusKind(value: unknown): value is LinkPresentationStatusKind {
	consoleObservableLogger.debug(`>>> Entering isLinkPresentationStatusKind(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isLinkPresentationStatusKind(value=${value})`);
	return value === 'neutral'
		|| value === 'pending'
		|| value === 'success'
		|| value === 'warning'
		|| value === 'error'
		|| value === 'open'
		|| value === 'closed'
		|| value === 'merged'
		|| value === 'draft'
		|| value === 'notPlanned';
}

function isRecord(value: unknown): value is Record<string, unknown> {
	consoleObservableLogger.debug(`>>> Entering isRecord(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isRecord(value=${value})`);
	return typeof value === 'object' && value !== null;
}

export interface ILinkPresentationWatcher extends IDisposable {
	readonly presentation: IObservable<ILinkPresentation | undefined>;
}

export interface ILinkPresentationProvider {
	createLinkPresentationWatcher(resource: URI): ILinkPresentationWatcher;
}

export interface ILinkPresentationProviderRegistration {
	readonly id: string;
	readonly uriPattern: RegExp;
	readonly initialKind: LinkPresentationKind;
	readonly enablement?: string;
}

export interface ILinkPresentationRule {
	readonly id: string;
	readonly uriPattern: RegExp;
	readonly initialKind: LinkPresentationKind;
}

export interface ILinkPresentationService {
	readonly _serviceBrand: undefined;
	readonly onDidChangeLinkPresentationRules: Event<void>;
	readonly linkPresentationRules: readonly ILinkPresentationRule[];

	registerLinkPresentationProvider(registration: ILinkPresentationProviderRegistration, provider: ILinkPresentationProvider): IDisposable;
	registerExtensionLinkPresentationProvider(extensionId: string, providerId: string, provider: ILinkPresentationProvider): IDisposable;
	getLinkPresentationRule(resource: URI): ILinkPresentationRule | undefined;
	createLinkPresentationWatcher(providerId: string, resource: URI): ILinkPresentationWatcher | undefined;
}

export class NullDataChannelService implements IDataChannelService {
	_serviceBrand: undefined;
	get onDidSendData(): Event<IDataChannelEvent<unknown>> {
		return Event.None;
	}
	getDataChannel<T>(_channelId: string): CoreDataChannel<T> {
		consoleObservableLogger.debug(`>>> Entering getDataChannel(_channelId=${_channelId})`);
		return {
			sendData: () => { },
		};
		consoleObservableLogger.debug(`<<< Exiting getDataChannel(_channelId=${_channelId})`);
	}
}
