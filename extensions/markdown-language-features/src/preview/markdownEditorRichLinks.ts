/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import type { ILogger } from '../logging';
import { Disposable } from '../util/dispose';
import { getAbsoluteUri, MdLinkOpener } from '../util/openDocumentLink';
import type { LinkPresentation } from './linkPresentation/linkPresentationResolver';
const logger = new VsCodeOutputLogger();

export class MarkdownEditorRichLinkController extends Disposable {
	readonly #documentUri: vscode.Uri;
	readonly #linkOpener: MdLinkOpener;
	readonly #logger: ILogger;
	readonly #postMessage: (message: object) => Thenable<boolean>;
	readonly #entries = new Map<string, vscode.Disposable>();

	constructor(
		document: vscode.TextDocument,
		linkOpener: MdLinkOpener,
		logger: ILogger,
		postMessage: (message: object) => Thenable<boolean>,
	) {
		super();
		logger.debug(`>>> Entering constructor(document=${document},linkOpener=${linkOpener},logger=${logger},postMessage=${postMessage})`);
		this.#documentUri = document.uri;
		this.#linkOpener = linkOpener;
		this.#logger = logger;
		this.#postMessage = postMessage;
	}

	updateTargets(hrefs: readonly string[]): void {
		const targets = new Set(hrefs);
		logger.debug(`updateTargets(hrefs=${hrefs}): targets → ${targets}`);
		for (const [href, entry] of this.#entries) {
			logger.debug(`>>> Entering updateTargets(hrefs=${hrefs})`);
			if (!targets.has(href)) {
				entry.dispose();
				this.#entries.delete(href);
			logger.debug(`<<< Exiting updateTargets(hrefs=${hrefs})`);
			}
		}
		for (const href of targets) {
			if (!this.#entries.has(href)) {
				this.#entries.set(href, new ApiLinkPresentationEntry(
					href,
					this.#documentUri,
					this.#linkOpener,
					presentation => this.#publishPresentation(href, presentation),
					this.#logger,
				));
			}
		}
	}

	override dispose(): void {
		for (const entry of this.#entries.values()) {
			logger.debug('>>> Entering dispose()');
			logger.debug('<<< Exiting dispose()');
			entry.dispose();
		}
		this.#entries.clear();
		super.dispose();
	}

	async #publishPresentation(href: string, presentation: LinkPresentation | undefined): Promise<void> {
		try {
			await this.#postMessage({
				type: 'richLinkPresentations',
				presentations: [{ href, presentation }],
			});
		} catch (error) {
			logger.debug(`>>> Entering publishPresentation(href=${href},presentation=${presentation})`);
			this.#logger.trace('Markdown rich link', `Failed to publish ${href}`, error);
			logger.debug(`<<< Exiting publishPresentation(href=${href},presentation=${presentation})`);
		}
	}
}

class ApiLinkPresentationEntry extends Disposable {
	constructor(
		href: string,
		documentUri: vscode.Uri,
		linkOpener: MdLinkOpener,
		publishPresentation: (presentation: LinkPresentation | undefined) => void,
		logger: ILogger,
	) {
		super();
		logger.debug(`>>> Entering constructor(href=${href},documentUri=${documentUri},linkOpener=${linkOpener},publishPresentation=${publishPresentation},logger=${logger})`);
		void this.#initialize(href, documentUri, linkOpener, publishPresentation, logger);
		logger.debug(`<<< Exiting constructor(href=${href},documentUri=${documentUri},linkOpener=${linkOpener},publishPresentation=${publishPresentation},logger=${logger})`);
	}

	async #initialize(
		href: string,
		documentUri: vscode.Uri,
		linkOpener: MdLinkOpener,
		publishPresentation: (presentation: LinkPresentation | undefined) => void,
		logger: ILogger,
	): Promise<void> {
		try {
			const resource = await resolveLinkResource(href, documentUri, linkOpener);
			if (this.isDisposed) {
				logger.debug(`>>> Entering initialize(href=${href},documentUri=${documentUri},linkOpener=${linkOpener},publishPresentation=${publishPresentation},logger=${logger})`);
				logger.debug(`>>> Entering resolveLinkResource(href=${href},documentUri=${documentUri},linkOpener=${linkOpener})`);
				logger.debug(`<<< Exiting initialize(href=${href},documentUri=${documentUri},linkOpener=${linkOpener},publishPresentation=${publishPresentation},logger=${logger})`);
				return;
			}
			if (!resource) {
				publishPresentation(undefined);
				return;
			}
			const resourceString = resource.toString(true);
			const rule = vscode.window.linkPresentationRules.find(rule => matchesRule(rule.uriPattern, resourceString));
			if (!rule) {
				publishPresentation(undefined);
				return;
			}

			const watcher = this._register(vscode.window.createLinkPresentationWatcher(rule.id, resource));
			publishPresentation(toMarkdownEditorPresentation(watcher.presentation));
			this._register(watcher.onDidChangePresentation(() => publishPresentation(toMarkdownEditorPresentation(watcher.presentation))));
		} catch (error) {
			logger.trace('Markdown rich link', `Failed to resolve ${href}`, error);
			if (!this.isDisposed) {
				publishPresentation(undefined);
			}
		}

	}
}

function toMarkdownEditorPresentation(presentation: vscode.LinkPresentationData | undefined): LinkPresentation | undefined {
	if (!presentation) {
		logger.debug(`>>> Entering toMarkdownEditorPresentation(presentation=${presentation})`);
	logger.debug(`<<< Exiting toMarkdownEditorPresentation(presentation=${presentation})`);
		return undefined;
	}
	return {
		...presentation,
		kind: presentation.kind === 'chat' ? 'session' : presentation.kind,
	};
}

async function resolveLinkResource(href: string, documentUri: vscode.Uri, linkOpener: MdLinkOpener): Promise<vscode.Uri | undefined> {
	const absoluteUri = getAbsoluteUri(href);
	logger.debug(`resolveLinkResource(href=${href},documentUri=${documentUri},linkOpener=${linkOpener}): absoluteUri → ${absoluteUri}`);
	if (absoluteUri) {
		logger.debug(`>>> Entering resolveLinkResource(href=${href},documentUri=${documentUri},linkOpener=${linkOpener})`);
		return absoluteUri;
	}
	const resolved = await linkOpener.resolveDocumentLink(href, documentUri);
	logger.debug(`resolveLinkResource(href=${href},documentUri=${documentUri},linkOpener=${linkOpener}): resolved → ${resolved}`);
	return resolved && resolved.kind !== 'external' ? vscode.Uri.from(resolved.uri) : undefined;
}

function matchesRule(rule: RegExp, value: string): boolean {
	logger.debug(`>>> Entering matchesRule(rule=${rule},value=${value})`);
	rule.lastIndex = 0;
	logger.debug(`matchesRule(rule=${rule},value=${value}): rule.lastIndex → ${rule.lastIndex}`);
	logger.debug(`<<< Exiting matchesRule(rule=${rule},value=${value})`);
	return rule.test(value);
}
