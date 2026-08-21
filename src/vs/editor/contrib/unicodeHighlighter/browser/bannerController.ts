/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import './bannerController.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { ActionBar } from '../../../../base/browser/ui/actionbar/actionbar.js';
import { Action } from '../../../../base/common/actions.js';
import { MarkdownString } from '../../../../base/common/htmlContent.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IMarkdownRendererService } from '../../../../platform/markdown/browser/markdownRenderer.js';
import { ICodeEditor } from '../../../browser/editorBrowser.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ILinkDescriptor, Link } from '../../../../platform/opener/browser/link.js';
import { widgetClose } from '../../../../platform/theme/common/iconRegistry.js';
import { ThemeIcon } from '../../../../base/common/themables.js';

const BANNER_ELEMENT_HEIGHT = 26;

export class BannerController extends Disposable {
	private readonly banner: Banner;

	constructor(
		private readonly _editor: ICodeEditor,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},instantiationService=${instantiationService})`);

		this.banner = this._register(this.instantiationService.createInstance(Banner));
	}

	public hide() {
		consoleObservableLogger.debug('>>> Entering hide()');
		this._editor.setBanner(null, 0);
		this.banner.clear();
		consoleObservableLogger.debug('<<< Exiting hide()');
	}

	public show(item: IBannerItem) {
		consoleObservableLogger.debug(`>>> Entering show(item=${item})`);
		this.banner.show({
			...item,
			onClose: () => {
				this.hide();
				item.onClose?.();
			}
		});
		this._editor.setBanner(this.banner.element, BANNER_ELEMENT_HEIGHT);
		consoleObservableLogger.debug(`<<< Exiting show(item=${item})`);
	}
}

// TODO@hediet: Investigate if this can be reused by the workspace banner (bannerPart.ts).
class Banner extends Disposable {
	public element: HTMLElement;

	private messageActionsContainer: HTMLElement | undefined;

	private actionBar: ActionBar | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IMarkdownRendererService private readonly markdownRendererService: IMarkdownRendererService,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(instantiationService=${instantiationService},markdownRendererService=${markdownRendererService})`);

		this.element = $('div.editor-banner');
		this.element.tabIndex = 0;
		consoleObservableLogger.debug(`constructor(instantiationService=${instantiationService},markdownRendererService=${markdownRendererService}): element → ${element}`);
	}

	private getAriaLabel(item: IBannerItem): string | undefined {
		if (item.ariaLabel) {
			consoleObservableLogger.debug(`>>> Entering getAriaLabel(item=${item})`);
			consoleObservableLogger.debug(`<<< Exiting getAriaLabel(item=${item})`);
			return item.ariaLabel;
		}
		if (typeof item.message === 'string') {
			return item.message;
		}

		return undefined;
	}

	private getBannerMessage(message: MarkdownString | string): HTMLElement {
		if (typeof message === 'string') {
			consoleObservableLogger.debug(`>>> Entering getBannerMessage(message=${message})`);
			const element = $('span');
			element.innerText = message;
			consoleObservableLogger.debug(`getBannerMessage(message=${message}): element → ${element}`);
			consoleObservableLogger.debug(`<<< Exiting getBannerMessage(message=${message})`);
			consoleObservableLogger.debug(`getBannerMessage(message=${message}): element.innerText → ${element.innerText}`);
			return element;
		}

		return this.markdownRendererService.render(message).element;
	}

	public clear() {
		consoleObservableLogger.debug('>>> Entering clear()');
		clearNode(this.element);
		consoleObservableLogger.debug('<<< Exiting clear()');
	}

	public show(item: IBannerItem) {
		// Clear previous item
		clearNode(this.element);

		// Banner aria label
		const ariaLabel = this.getAriaLabel(item);
		consoleObservableLogger.debug(`show(item=${item}): ariaLabel → ${ariaLabel}`);
		if (ariaLabel) {
			this.element.setAttribute('aria-label', ariaLabel);
		}

		// Icon
		const iconContainer = append(this.element, $('div.icon-container'));
		consoleObservableLogger.debug(`show(item=${item}): iconContainer → ${iconContainer}`);
		iconContainer.setAttribute('aria-hidden', 'true');

		if (item.icon) {
			iconContainer.appendChild($(`div${ThemeIcon.asCSSSelector(item.icon)}`));
		}

		// Message
		const messageContainer = append(this.element, $('div.message-container'));
		consoleObservableLogger.debug(`show(item=${item}): messageContainer → ${messageContainer}`);
		messageContainer.setAttribute('aria-hidden', 'true');
		messageContainer.appendChild(this.getBannerMessage(item.message));

		// Message Actions
		this.messageActionsContainer = append(this.element, $('div.message-actions-container'));
		if (item.actions) {
			for (const action of item.actions) {
				this._register(this.instantiationService.createInstance(Link, this.messageActionsContainer, { ...action, tabIndex: -1 }, {}));
			}
		}

		// Action
		const actionBarContainer = append(this.element, $('div.action-container'));
		consoleObservableLogger.debug(`show(item=${item}): actionBarContainer → ${actionBarContainer}`);
		this.actionBar = this._register(new ActionBar(actionBarContainer));
		this.actionBar.push(this._register(
			new Action(
				'banner.close',
				localize('closeBanner', "Close Banner"),
				ThemeIcon.asClassName(widgetClose),
				true,
				() => {
					if (typeof item.onClose === 'function') {
						item.onClose();
					}
				}
			)
		), { icon: true, label: false });
		this.actionBar.setFocusable(false);
	}
}

export interface IBannerItem {
	readonly id: string;
	readonly icon: ThemeIcon | undefined;
	readonly message: string | MarkdownString;
	readonly actions?: ILinkDescriptor[];
	readonly ariaLabel?: string;
	readonly onClose?: () => void;
}
