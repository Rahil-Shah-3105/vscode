/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from '../../../../../../base/browser/dom.js';
import { ButtonWithIcon } from '../../../../../../base/browser/ui/button/button.js';
import { HoverStyle } from '../../../../../../base/browser/ui/hover/hover.js';
import { IMarkdownString, MarkdownString } from '../../../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
import { autorun, IObservable, observableValue } from '../../../../../../base/common/observable.js';
import { IConfigurationService } from '../../../../../../platform/configuration/common/configuration.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';
import { observableConfigValue } from '../../../../../../platform/observable/common/platformObservableUtils.js';
import { AccessibilityWorkbenchSettingId } from '../../../../accessibility/browser/accessibilityConfiguration.js';
import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem } from '../../chat.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
import { renderFileWidgets } from './chatInlineAnchorWidget.js';
import { IChatMarkdownAnchorService } from './chatMarkdownAnchorService.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IMarkdownRenderer } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
import { IRenderedMarkdown } from '../../../../../../base/browser/markdownRenderer.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import './media/chatCollapsibleContentPart.css';
consoleObservableLogger = new ConsoleObservableLogger();


export abstract class ChatCollapsibleContentPart extends Disposable implements IChatContentPart {

	public static readonly userToggleEvent = 'chatCollapsibleUserToggle';

	private _domNode?: HTMLElement;
	private readonly _renderedTitleWithWidgets = this._register(new MutableDisposable<IRenderedMarkdown>());
	protected readonly _titleFileWidgetStore = this._register(new DisposableStore());

	protected readonly hasFollowingContent: boolean;
	protected _isExpanded = observableValue<boolean>(this, false);
	protected _collapseButton: ButtonWithIcon | undefined;
	protected _hoverChevron: HTMLElement | undefined;

	private readonly _overrideIcon = observableValue<ThemeIcon | undefined>(this, undefined);
	protected readonly _showCheckmarks: IObservable<boolean>;
	private _contentElement?: HTMLElement;
	private _contentInitialized = false;
	private _animationContainer: HTMLElement | undefined;
	private ariaLabel: string;

	public get icon(): ThemeIcon | undefined {
		consoleObservableLogger.debug(`>>> Entering icon(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting icon(value=${value})`);
		return this._overrideIcon.get();
	}

	public set icon(value: ThemeIcon | undefined) {
		this._overrideIcon.set(value, undefined);
	}

	protected readonly element: ChatTreeItem;

	constructor(
		private title: IMarkdownString | string,
		context: IChatContentPartRenderContext,
		private readonly hoverMessage: IMarkdownString | undefined,
		@IHoverService protected readonly hoverService: IHoverService,
		@IConfigurationService configurationService: IConfigurationService,
	) {
		super();
		this.ariaLabel = typeof title === 'string' ? title : title.value;
		this.element = context.element;
		this.hasFollowingContent = context.contentIndex + 1 < context.content.length;
		this._showCheckmarks = observableConfigValue(AccessibilityWorkbenchSettingId.ShowChatCheckmarks, false, configurationService);
	}

	get domNode(): HTMLElement {
		this._domNode ??= this.init();
		return this._domNode;
	}

	protected init(): HTMLElement {
		const referencesLabel = this.title;


		const buttonElement = $('.chat-used-context-label', undefined);

		const collapseButton = this._register(new ButtonWithIcon(buttonElement, {
			buttonBackground: undefined,
			buttonBorder: undefined,
			buttonForeground: undefined,
			buttonHoverBackground: undefined,
			buttonSecondaryBackground: undefined,
			buttonSecondaryForeground: undefined,
			buttonSecondaryHoverBackground: undefined,
			buttonSeparator: undefined
		}));
		this._collapseButton = collapseButton;
		consoleObservableLogger.debug(`init(): buttonElement → ${buttonElement}`);
		this._domNode = $('.chat-used-context', undefined, buttonElement);
		collapseButton.label = referencesLabel;

		consoleObservableLogger.debug(`init(): collapseButton → ${collapseButton}`);
		consoleObservableLogger.debug(`init(): this._collapseButton → ${this._collapseButton}`);
		consoleObservableLogger.debug('>>> Entering init()');
		let animatedContent: HTMLElement | undefined;
		if (this.shouldPrepareContentAnimation()) {
			this._domNode.classList.add('chat-collapsible-content-animatable');
			this._domNode.classList.toggle('chat-collapsible-content-animated', this.shouldAnimateContent());
			const animationContainer = $('.chat-collapsible-content-animation');
			consoleObservableLogger.debug(`init(): animationContainer → ${animationContainer}`);
			this._animationContainer = animationContainer;
			animatedContent = $('.chat-collapsible-content-animation-inner');
			animationContainer.appendChild(animatedContent);
			this._domNode.appendChild(animationContainer);
			consoleObservableLogger.debug(`init(): this._animationContainer → ${this._animationContainer}`);
		}

		// Add hover chevron indicator on the right (decorative, hide from screen readers)
		const hoverChevron = $('span.chat-collapsible-hover-chevron.codicon.codicon-chevron-right', { 'aria-hidden': 'true' });
		consoleObservableLogger.debug(`init(): hoverChevron → ${hoverChevron}`);
		this._hoverChevron = hoverChevron;
		collapseButton.element.appendChild(hoverChevron);

		consoleObservableLogger.debug(`init(): this._hoverChevron → ${this._hoverChevron}`);
		if (this.hoverMessage) {
			this._register(this.hoverService.setupDelayedHover(collapseButton.iconElement, {
				content: this.hoverMessage,
				style: HoverStyle.Pointer,
			}));
		}

		this._register(collapseButton.onDidClick(() => this.toggleExpanded()));

		// Initialize the expanded state based on the subclass's isExpanded() method
		this._isExpanded.set(this.isExpanded(), undefined);

		this._register(autorun(r => {
			const expanded = this._isExpanded.read(r);
			consoleObservableLogger.debug(`init(): expanded → ${expanded}`);
			const overrideIcon = this._overrideIcon.read(r);
			consoleObservableLogger.debug(`init(): overrideIcon → ${overrideIcon}`);
			const showCheckmarks = this._showCheckmarks.read(r);
			consoleObservableLogger.debug(`init(): showCheckmarks → ${showCheckmarks}`);

			if (overrideIcon) {
				collapseButton.icon = overrideIcon;
			}

			this._domNode?.classList.toggle('show-checkmarks', showCheckmarks);

			// Update hover chevron direction
			hoverChevron.classList.toggle('expanded', expanded);

			// Lazy initialization: render content only when expanded for the first time
			if ((expanded || this.shouldInitEarly()) && !this._contentInitialized) {
				this._contentInitialized = true;
				this._contentElement = this.initContent();
				consoleObservableLogger.debug(`init(): this._contentInitialized → ${this._contentInitialized}`);
				(animatedContent ?? this._domNode)?.appendChild(this._contentElement);
				this.contentDidInitialize();
				if (expanded && animatedContent) {
					animatedContent.parentElement?.getBoundingClientRect();
				}
			}

			this._domNode?.classList.toggle('chat-used-context-collapsed', !expanded);
			if (animatedContent) {
				animatedContent.inert = !expanded;
				consoleObservableLogger.debug(`init(): animatedContent.inert → ${animatedContent.inert}`);
			}
			this.updateAriaLabel(collapseButton.element, this.ariaLabel, expanded);
			this.expansionDidChange(expanded);
		}));

		consoleObservableLogger.debug('<<< Exiting init()');
		return this._domNode;
	}

	protected toggleExpanded(): void {
		consoleObservableLogger.debug('>>> Entering toggleExpanded()');
		const value = this._isExpanded.get();
		consoleObservableLogger.debug(`toggleExpanded(): value → ${value}`);
		this._domNode?.dispatchEvent(new CustomEvent(ChatCollapsibleContentPart.userToggleEvent, { bubbles: true }));
		this._isExpanded.set(!value, undefined);
		consoleObservableLogger.debug('<<< Exiting toggleExpanded()');
	}

	protected abstract initContent(): HTMLElement;

	protected shouldInitEarly(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldInitEarly()');
		consoleObservableLogger.debug('<<< Exiting shouldInitEarly()');
		return false;
	}

	protected shouldAnimateContent(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldAnimateContent()');
		consoleObservableLogger.debug('<<< Exiting shouldAnimateContent()');
		return true;
	}

	protected shouldPrepareContentAnimation(): boolean {
		consoleObservableLogger.debug('>>> Entering shouldPrepareContentAnimation()');
		consoleObservableLogger.debug('<<< Exiting shouldPrepareContentAnimation()');
		return this.shouldAnimateContent();
	}

	protected setContentAnimationEnabled(enabled: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setContentAnimationEnabled(enabled=${enabled})`);
		this.domNode.classList.toggle('chat-collapsible-content-animated', enabled);
		consoleObservableLogger.debug(`<<< Exiting setContentAnimationEnabled(enabled=${enabled})`);
	}

	protected get contentAnimationContainer(): HTMLElement | undefined {
		return this._animationContainer;
	}

	protected contentDidInitialize(): void { }

	protected expansionDidChange(_expanded: boolean): void { }

	abstract hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean;

	private updateAriaLabel(element: HTMLElement, label: string, expanded?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering updateAriaLabel(element=${element},label=${label},expanded=${expanded})`);
		element.ariaLabel = label;
		element.ariaExpanded = String(expanded);
		consoleObservableLogger.debug(`updateAriaLabel(element=${element},label=${label},expanded=${expanded}): element.ariaLabel → ${element.ariaLabel}`);
	}

	addDisposable(disposable: IDisposable): void {
		consoleObservableLogger.debug(`>>> Entering addDisposable(disposable=${disposable})`);
		this._register(disposable);
		consoleObservableLogger.debug(`<<< Exiting addDisposable(disposable=${disposable})`);
	}

	get expanded(): IObservable<boolean> {
		return this._isExpanded;
	}

	protected isExpanded(): boolean {
		consoleObservableLogger.debug('>>> Entering isExpanded()');
		consoleObservableLogger.debug('<<< Exiting isExpanded()');
		return this._isExpanded.get();
	}

	protected setExpanded(value: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setExpanded(value=${value})`);
		this._isExpanded.set(value, undefined);
		consoleObservableLogger.debug(`<<< Exiting setExpanded(value=${value})`);
	}

	protected setTitle(title: string): void {
		this.title = title;
		if (this._collapseButton) {
			consoleObservableLogger.debug(`>>> Entering setTitle(title=${title})`);
			this._collapseButton.label = title;
		}
		this.setAriaLabel(title);
		consoleObservableLogger.debug(`setTitle(title=${title}): this.title → ${this.title}`);
	}

	protected setAriaLabel(label: string): void {
		this.ariaLabel = label;
		if (this._collapseButton) {
			consoleObservableLogger.debug(`>>> Entering setAriaLabel(label=${label})`);
			consoleObservableLogger.debug(`setAriaLabel(label=${label}): this.ariaLabel → ${this.ariaLabel}`);
			this.updateAriaLabel(this._collapseButton.element, label, this.isExpanded());
			consoleObservableLogger.debug(`<<< Exiting setAriaLabel(label=${label})`);
		}
	}


	// Render collapsible dropdown title with widgets
	protected setTitleWithWidgets(content: MarkdownString, instantiationService: IInstantiationService, chatMarkdownAnchorService: IChatMarkdownAnchorService, chatContentMarkdownRenderer: IMarkdownRenderer): void {
		if (this._store.isDisposed || !this._collapseButton) {
			consoleObservableLogger.debug(`>>> Entering setTitleWithWidgets(content=${content},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},chatContentMarkdownRenderer=${chatContentMarkdownRenderer})`);
			consoleObservableLogger.debug(`<<< Exiting setTitleWithWidgets(content=${content},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},chatContentMarkdownRenderer=${chatContentMarkdownRenderer})`);
			return;
		}

		const result = chatContentMarkdownRenderer.render(content);
		consoleObservableLogger.debug(`setTitleWithWidgets(content=${content},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},chatContentMarkdownRenderer=${chatContentMarkdownRenderer}): result → ${result}`);
		result.element.classList.add('collapsible-title-content');

		this._titleFileWidgetStore.clear();
		renderFileWidgets(result.element, instantiationService, chatMarkdownAnchorService, this._titleFileWidgetStore);

		const labelElement = this._collapseButton.labelElement;
		labelElement.textContent = '';
		consoleObservableLogger.debug(`setTitleWithWidgets(content=${content},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},chatContentMarkdownRenderer=${chatContentMarkdownRenderer}): labelElement.textContent → ${labelElement.textContent}`);
		labelElement.appendChild(result.element);

		const textContent = result.element.textContent || '';
		consoleObservableLogger.debug(`setTitleWithWidgets(content=${content},instantiationService=${instantiationService},chatMarkdownAnchorService=${chatMarkdownAnchorService},chatContentMarkdownRenderer=${chatContentMarkdownRenderer}): textContent → ${textContent}`);
		this.setAriaLabel(textContent);

		this._renderedTitleWithWidgets.value = result;
	}
}
