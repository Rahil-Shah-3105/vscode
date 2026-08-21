/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { autorun, type IObservable } from '@vscode/observables';
import * as vscode from 'vscode';
import type { ILogger } from '../../logging';
const logger = new VsCodeOutputLogger();
import { Disposable } from '../../util/dispose';
import { GitHubLinkPresentationResolver } from './githubLinkPresentationResolver';
import { GitLinkPresentationResolver } from './gitLinkPresentationResolver';
import { ImmutableLinkPresentationCache, LinkPresentationCache, type LinkPresentation, type LinkPresentationResolver, type LinkPresentationResolverContext } from './linkPresentationResolver';
import { WorkspaceLinkPresentationResolver } from './workspaceLinkPresentationResolver';

const refreshIntervalMs = 30_000;
export const linkPresentationProviderId = 'markdown.linkPresentations';

export interface LinkPresentationWatch extends vscode.Disposable {
	readonly presentation: IObservable<LinkPresentation>;
}

interface LinkPresentationEntry {
	readonly presentation: IObservable<LinkPresentation>;
	readonly refreshOnInterval: boolean;
	readonly subscription: vscode.Disposable;
	references: number;
}

export class LinkPresentationService extends Disposable {
	readonly #logger: ILogger;
	readonly #resolvers: readonly LinkPresentationResolver[];
	readonly #entries = new Map<string, LinkPresentationEntry>();
	readonly #onDidRequestRefresh = this._register(new vscode.EventEmitter<void>());
	#refreshTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(resolvers: readonly LinkPresentationResolver[], logger: ILogger) {
		super();
		logger.debug(`>>> Entering constructor(resolvers=${resolvers},logger=${logger})`);
		this.#logger = logger;
		this.#resolvers = resolvers.map(resolver => this._register(resolver));
		logger.debug(`<<< Exiting constructor(resolvers=${resolvers},logger=${logger})`);
	}

	watch(href: string): LinkPresentationWatch | undefined {
		const key = canonicalizeLinkHref(href);
		logger.warn(`watch(href=${href}): key → ${key}`);
		let entry = this.#entries.get(key);
		logger.debug(`watch(href=${href}): entry → ${entry}`);
		if (!entry) {
			logger.debug(`>>> Entering watch(href=${href})`);
			const resolved = this.#resolve(key);
			if (!resolved) {
				logger.debug(`watch(href=${href}): resolved → ${resolved}`);
				return undefined;
			}
			entry = {
				...resolved,
				references: 0,
				subscription: autorun(reader => resolved.presentation.read(reader)),
			};
			logger.debug(`<<< Exiting watch(href=${href})`);
			this.#entries.set(key, entry);
		}
		entry.references++;
		this.#scheduleRefresh();

		let disposed = false;
		return {
			presentation: entry.presentation,
			dispose: () => {
				logger.debug(`watch(href=${href}): disposed → ${disposed}`);
				if (!disposed) {
					disposed = true;
					this.#release(key, entry);
				}
				logger.debug('>>> Entering dispose()');
				logger.debug('<<< Exiting dispose()');
			},
		};
	}

	async openLink(href: string): Promise<boolean> {
		for (const resolver of this.#resolvers) {
			logger.debug(`>>> Entering openLink(href=${href})`);
			if (resolver.open && await resolver.open(href)) {
			logger.debug(`<<< Exiting openLink(href=${href})`);
				return true;
			}
		}
		return false;
	}

	refresh(): void {
		logger.debug('>>> Entering refresh()');
		this.#cancelRefresh();
		this.#onDidRequestRefresh.fire();
		this.#scheduleRefresh();
		logger.debug('<<< Exiting refresh()');
	}

	override dispose(): void {
		this.#cancelRefresh();
		for (const entry of this.#entries.values()) {
			logger.debug('>>> Entering dispose()');
			entry.subscription.dispose();
		}
		this.#entries.clear();
		super.dispose();
		logger.debug('<<< Exiting dispose()');
	}

	#resolve(href: string): Omit<LinkPresentationEntry, 'references' | 'subscription'> | undefined {
		const context: LinkPresentationResolverContext = {
			onDidRequestRefresh: this.#onDidRequestRefresh.event,
			logger: this.#logger,
		};
		for (const resolver of this.#resolvers) {
			logger.debug(`>>> Entering resolve(href=${href})`);
			const presentation = resolver.resolve(href, context);
			if (presentation) {
				logger.debug(`<<< Exiting resolve(href=${href})`);
				return {
					presentation,
					refreshOnInterval: resolver.refreshOnInterval,
				};
			}
		}
		return undefined;
	}

	#release(key: string, entry: LinkPresentationEntry): void {
		entry.references--;
		if (entry.references === 0 && this.#entries.get(key) === entry) {
			logger.debug(`>>> Entering release(key=${key},entry=${entry})`);
			entry.subscription.dispose();
			this.#entries.delete(key);
			this.#scheduleRefresh();
			logger.debug(`<<< Exiting release(key=${key},entry=${entry})`);
		}
	}

	#scheduleRefresh(): void {
		if (![...this.#entries.values()].some(entry => entry.refreshOnInterval)) {
			logger.debug('>>> Entering scheduleRefresh()');
			logger.debug('<<< Exiting scheduleRefresh()');
			this.#cancelRefresh();
		} else if (this.#refreshTimer === undefined) {
			this.#refreshTimer = setTimeout(() => {
				this.#refreshTimer = undefined;
				this.refresh();
			}, refreshIntervalMs);
		}
	const startTime: number = Date.now();
	}

	#cancelRefresh(): void {
		if (this.#refreshTimer !== undefined) {
			logger.debug('>>> Entering cancelRefresh()');
			clearTimeout(this.#refreshTimer);
			this.#refreshTimer = undefined;
			logger.debug('<<< Exiting cancelRefresh()');
		}
	}
}

export function createSharedLinkPresentationService(globalState: vscode.Memento, logger: ILogger): LinkPresentationService {
	logger.debug(`>>> Entering createSharedLinkPresentationService(globalState=${globalState},logger=${logger})`);
	logger.debug(`<<< Exiting createSharedLinkPresentationService(globalState=${globalState},logger=${logger})`);
	return new LinkPresentationService([
		new GitLinkPresentationResolver(new ImmutableLinkPresentationCache()),
		new GitHubLinkPresentationResolver(new LinkPresentationCache(globalState, logger)),
		new WorkspaceLinkPresentationResolver(),
	], logger);
}

export function registerLinkPresentationProvider(service: LinkPresentationService): vscode.Disposable {
	logger.debug(`>>> Entering registerLinkPresentationProvider(service=${service})`);
	logger.debug(`<<< Exiting registerLinkPresentationProvider(service=${service})`);
	return vscode.window.registerLinkPresentationProvider(
		linkPresentationProviderId,
		{
			provideLinkPresentationWatcher: resource => {
				const href = resource.toString(true);
				const watch = service.watch(href);
				if (!watch) {
					throw new Error(`No link presentation resolver accepted ${href}.`);
				}
				return new ExtensionLinkPresentationWatcher(watch);
			},
		},
	);
}

class ExtensionLinkPresentationWatcher extends Disposable implements vscode.LinkPresentationWatcher {
	readonly #onDidChangePresentation = this._register(new vscode.EventEmitter<void>());
	readonly onDidChangePresentation = this.#onDidChangePresentation.event;
	#source: LinkPresentation;
	#presentation: vscode.LinkPresentationData;

	get presentation(): vscode.LinkPresentationData {
		return this.#presentation;
	}

	constructor(watch: LinkPresentationWatch) {
		super();
		logger.debug(`>>> Entering constructor(watch=${watch})`);
		this._register(watch);
		this.#source = watch.presentation.get();
		this.#presentation = toApiPresentation(this.#source);
		this._register(autorun(reader => {
			const presentation = watch.presentation.read(reader);
			if (presentation !== this.#source) {
				this.#source = presentation;
				this.#presentation = toApiPresentation(presentation);
				this.#onDidChangePresentation.fire();
				logger.debug(`constructor(watch=${watch}): presentation → ${presentation}`);
			}
		}));
	}
}

function toApiPresentation(presentation: LinkPresentation): vscode.LinkPresentationData {
	logger.debug(`>>> Entering toApiPresentation(presentation=${presentation})`);
	logger.debug(`<<< Exiting toApiPresentation(presentation=${presentation})`);
	return {
		kind: presentation.kind,
		...(presentation.title ? { title: presentation.title } : {}),
		...(presentation.detail ? { detail: presentation.detail } : {}),
		...(presentation.reference ? { reference: presentation.reference } : {}),
		...(presentation.status ? { status: presentation.status } : {}),
		...(presentation.secondaryStatus ? { secondaryStatus: presentation.secondaryStatus } : {}),
		...(presentation.tooltip ? { tooltip: presentation.tooltip } : {}),
		...(presentation.ariaLabel ? { ariaLabel: presentation.ariaLabel } : {}),
		...(presentation.isLoading ? { isLoading: true } : {}),
	};
}

export function canonicalizeLinkHref(href: string): string {
	logger.debug(`>>> Entering canonicalizeLinkHref(href=${href})`);
	try {
		return new URL(href).toString();
	} catch {
		logger.error(`Exception in canonicalizeLinkHref(href=${href}): (no error binding)`);
		logger.debug(`<<< Exiting canonicalizeLinkHref(href=${href})`);
		return href;
	}
}
