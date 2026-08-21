/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asCSSUrl } from '../../../../../base/browser/cssValue.js';
import * as dom from '../../../../../base/browser/dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { createCSSRule } from '../../../../../base/browser/domStylesheets.js';
import { IRenderedMarkdown } from '../../../../../base/browser/markdownRenderer.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { renderIcon } from '../../../../../base/browser/ui/iconLabel/iconLabels.js';
import { Event } from '../../../../../base/common/event.js';
import { StringSHA1 } from '../../../../../base/common/hash.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { IObservable, ISettableObservable, observableValue } from '../../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IMarkdownRendererService } from '../../../../../platform/markdown/browser/markdownRenderer.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { defaultButtonStyles } from '../../../../../platform/theme/browser/defaultStyles.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { chatViewsWelcomeRegistry, IChatViewsWelcomeDescriptor } from './chatViewsWelcome.js';

const $ = dom.$;

export interface IViewWelcomeDelegate {
	readonly onDidChangeViewWelcomeState: Event<void>;
	shouldShowWelcome(): boolean;
}

export class ChatViewWelcomeController extends Disposable {
	private element: HTMLElement | undefined;

	private enabled = false;
	private readonly enabledDisposables = this._register(new DisposableStore());
	private readonly renderDisposables = this._register(new DisposableStore());

	private readonly _isShowingWelcome: ISettableObservable<boolean> = observableValue(this, false);
	public get isShowingWelcome(): IObservable<boolean> {
		return this._isShowingWelcome;
	}

	constructor(
		private readonly container: HTMLElement,
		private readonly delegate: IViewWelcomeDelegate,
		private readonly location: ChatAgentLocation,
		@IContextKeyService private contextKeyService: IContextKeyService,
		@IInstantiationService private instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},delegate=${delegate},location=${location},contextKeyService=${contextKeyService},instantiationService=${instantiationService})`);

		this.element = dom.append(this.container, dom.$('.chat-view-welcome'));
		this._register(Event.runAndSubscribe(
			delegate.onDidChangeViewWelcomeState,
			() => this.update()));
		this._register(chatViewsWelcomeRegistry.onDidChange(() => this.update(true)));
	}

	getMatchingWelcomeView(): IChatViewsWelcomeDescriptor | undefined {
		consoleObservableLogger.debug('>>> Entering getMatchingWelcomeView()');
		const descriptors = chatViewsWelcomeRegistry.get();
		consoleObservableLogger.debug(`getMatchingWelcomeView(): descriptors → ${descriptors}`);
		const matchingDescriptors = descriptors.filter(descriptor => this.contextKeyService.contextMatchesRules(descriptor.when));
		consoleObservableLogger.debug(`getMatchingWelcomeView(): matchingDescriptors → ${matchingDescriptors}`);
		return matchingDescriptors.at(0);
	}

	private update(force?: boolean): void {
		const enabled = this.delegate.shouldShowWelcome();
		consoleObservableLogger.info(`update(force=${force}): enabled → ${enabled}`);
		if (this.enabled === enabled && !force) {
			consoleObservableLogger.debug(`>>> Entering update(force=${force})`);
			consoleObservableLogger.debug(`<<< Exiting update(force=${force})`);
			return;
		}

		this.enabled = enabled;
		this.enabledDisposables.clear();
		consoleObservableLogger.debug(`update(force=${force}): this.enabled → ${this.enabled}`);

		if (!enabled) {
			this.container.classList.toggle('chat-view-welcome-visible', false);
			this.renderDisposables.clear();
			this._isShowingWelcome.set(false, undefined);
			return;
		}

		const descriptors = chatViewsWelcomeRegistry.get();
		consoleObservableLogger.debug(`update(force=${force}): descriptors → ${descriptors}`);
		if (descriptors.length) {
			this.render(descriptors);

			const descriptorKeys: Set<string> = new Set(descriptors.flatMap(d => d.when.keys()));
			this.enabledDisposables.add(this.contextKeyService.onDidChangeContext(e => {
				if (e.affectsSome(descriptorKeys)) {
					this.render(descriptors);
				}
			}));
		}
	}

	private render(descriptors: ReadonlyArray<IChatViewsWelcomeDescriptor>): void {
		this.renderDisposables.clear();
		dom.clearNode(this.element!);

		const matchingDescriptors = descriptors.filter(descriptor => this.contextKeyService.contextMatchesRules(descriptor.when));
		consoleObservableLogger.debug(`render(descriptors=${descriptors}): matchingDescriptors → ${matchingDescriptors}`);
		const enabledDescriptor = matchingDescriptors.at(0);
		consoleObservableLogger.debug(`render(descriptors=${descriptors}): enabledDescriptor → ${enabledDescriptor}`);
		if (enabledDescriptor) {
			consoleObservableLogger.debug(`>>> Entering render(descriptors=${descriptors})`);
			const content: IChatViewWelcomeContent = {
				icon: enabledDescriptor.icon,
				title: enabledDescriptor.title,
				message: enabledDescriptor.content
			};
			const welcomeView = this.renderDisposables.add(this.instantiationService.createInstance(ChatViewWelcomePart, content, { firstLinkToButton: true, location: this.location }));
			consoleObservableLogger.debug(`render(descriptors=${descriptors}): welcomeView → ${welcomeView}`);
			this.element!.appendChild(welcomeView.element);
			this.container.classList.toggle('chat-view-welcome-visible', true);
			consoleObservableLogger.debug(`<<< Exiting render(descriptors=${descriptors})`);
			this._isShowingWelcome.set(true, undefined);
		} else {
			this.container.classList.toggle('chat-view-welcome-visible', false);
			this._isShowingWelcome.set(false, undefined);
		}
	}
}

export interface IChatViewWelcomeContent {
	readonly icon?: ThemeIcon | URI;
	readonly title: string;
	readonly message: IMarkdownString;
	readonly additionalMessage?: string | IMarkdownString;
	tips?: IMarkdownString;
	readonly inputPart?: HTMLElement;
	readonly useLargeIcon?: boolean;
}

export interface IChatViewWelcomeRenderOptions {
	readonly firstLinkToButton?: boolean;
	readonly location: ChatAgentLocation;
	readonly isWidgetAgentWelcomeViewContent?: boolean;
}

export class ChatViewWelcomePart extends Disposable {
	public readonly element: HTMLElement;

	constructor(
		public readonly content: IChatViewWelcomeContent,
		options: IChatViewWelcomeRenderOptions | undefined,
		@IOpenerService private openerService: IOpenerService,
		@ILogService private logService: ILogService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService})`);

		this.element = dom.$('.chat-welcome-view');

		try {

			// Icon
			const icon = dom.append(this.element, $('.chat-welcome-view-icon'));
			consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): icon → ${icon}`);
			if (content.useLargeIcon) {
				icon.classList.add('large-icon');
			}
			if (content.icon) {
				if (ThemeIcon.isThemeIcon(content.icon)) {
					const iconElement = renderIcon(content.icon);
					consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): iconElement → ${iconElement}`);
					icon.appendChild(iconElement);
				} else if (URI.isUri(content.icon)) {
					const cssUrl = asCSSUrl(content.icon);
					consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): cssUrl → ${cssUrl}`);
					const hash = new StringSHA1();
					hash.update(cssUrl);
					const iconId = `chat-welcome-icon-${hash.digest()}`;
					consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): iconId → ${iconId}`);
					const iconClass = `.chat-welcome-view-icon.${iconId}`;

					createCSSRule(iconClass, `
					mask: ${cssUrl} no-repeat 50% 50%;
					-webkit-mask: ${cssUrl} no-repeat 50% 50%;
					background-color: var(--vscode-icon-foreground);
				`);
					icon.classList.add(iconId, 'custom-icon');
				}
			}
			const title = dom.append(this.element, $('.chat-welcome-view-title'));
			consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): title → ${title}`);
			title.textContent = content.title;

			consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): title.textContent → ${title.textContent}`);
			const message = dom.append(this.element, $('.chat-welcome-view-message'));
			consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): message → ${message}`);

			const messageResult = this.renderMarkdownMessageContent(content.message, options);
			consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): messageResult → ${messageResult}`);
			dom.append(message, messageResult.element);

			// Additional message
			if (content.additionalMessage) {
				const disclaimers = dom.append(this.element, $('.chat-welcome-view-disclaimer'));
				consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): disclaimers → ${disclaimers}`);
				if (typeof content.additionalMessage === 'string') {
					disclaimers.textContent = content.additionalMessage;
				} else {
					const additionalMessageResult = this.renderMarkdownMessageContent(content.additionalMessage, options);
					consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): additionalMessageResult → ${additionalMessageResult}`);
					disclaimers.appendChild(additionalMessageResult.element);
				}
			}

			// Tips
			if (content.tips) {
				const tips = dom.append(this.element, $('.chat-welcome-view-tips'));
				consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): tips → ${tips}`);
				const tipsResult = this._register(this.markdownRendererService.render(content.tips));
				consoleObservableLogger.debug(`constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): tipsResult → ${tipsResult}`);
				tips.appendChild(tipsResult.element);
			}
		} catch (err) {
			consoleObservableLogger.error(`Exception in constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService}): ${(err as Error).message}`, err);
			this.logService.error('Failed to render chat view welcome content', err);
			consoleObservableLogger.debug(`<<< Exiting constructor(content=${content},options=${options},openerService=${openerService},logService=${logService},markdownRendererService=${markdownRendererService})`);
		}
	}

	public needsRerender(content: IChatViewWelcomeContent): boolean {
		consoleObservableLogger.debug(`>>> Entering needsRerender(content=${content})`);
		// Heuristic based on content that changes between states
		consoleObservableLogger.debug(`<<< Exiting needsRerender(content=${content})`);
		return !!(
			this.content.title !== content.title ||
			this.content.message.value !== content.message.value ||
			this.content.additionalMessage !== content.additionalMessage ||
			this.content.tips?.value !== content.tips?.value);
	}

	private renderMarkdownMessageContent(content: IMarkdownString, options: IChatViewWelcomeRenderOptions | undefined): IRenderedMarkdown {
		const messageResult = this._register(this.markdownRendererService.render(content));
		consoleObservableLogger.debug(`renderMarkdownMessageContent(content=${content},options=${options}): messageResult → ${messageResult}`);
		// eslint-disable-next-line no-restricted-syntax
		const firstLink = options?.firstLinkToButton ? messageResult.element.querySelector('a') : undefined;
		consoleObservableLogger.debug(`renderMarkdownMessageContent(content=${content},options=${options}): firstLink → ${firstLink}`);
		if (firstLink) {
			consoleObservableLogger.debug(`>>> Entering renderMarkdownMessageContent(content=${content},options=${options})`);
			const target = firstLink.getAttribute('data-href');
			const button = this._register(new Button(firstLink.parentElement!, defaultButtonStyles));
			consoleObservableLogger.debug(`renderMarkdownMessageContent(content=${content},options=${options}): target → ${target}`);
			consoleObservableLogger.debug(`renderMarkdownMessageContent(content=${content},options=${options}): button → ${button}`);
			consoleObservableLogger.debug(`renderMarkdownMessageContent(content=${content},options=${options}): button.label → ${button.label}`);
			button.label = firstLink.textContent ?? '';
			if (target) {
				this._register(button.onDidClick(() => {
					this.openerService.open(target, { allowCommands: true });
				}));
			}
			consoleObservableLogger.debug(`<<< Exiting renderMarkdownMessageContent(content=${content},options=${options})`);
			firstLink.replaceWith(button.element);
		}
		return messageResult;
	}
}
