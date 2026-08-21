/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './iconlabel.css';
import * as dom from '../../dom.js';
import * as css from '../../cssValue.js';
import { HighlightedLabel } from '../highlightedlabel/highlightedLabel.js';
import { IHoverDelegate } from '../hover/hoverDelegate.js';
import { IMatch } from '../../../common/filters.js';
import { Disposable, DisposableStore, IDisposable } from '../../../common/lifecycle.js';
import { equals } from '../../../common/objects.js';
import { Range } from '../../../common/range.js';
import { getDefaultHoverDelegate } from '../hover/hoverDelegateFactory.js';
import type { IManagedHoverTooltipMarkdownString } from '../hover/hover.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { getBaseLayerHoverDelegate } from '../hover/hoverDelegate2.js';
import { URI } from '../../../common/uri.js';
import { ThemeIcon } from '../../../common/themables.js';

export interface IIconLabelCreationOptions {
	readonly supportHighlights?: boolean;
	readonly supportDescriptionHighlights?: boolean;
	readonly supportIcons?: boolean;
	readonly hoverDelegate?: IHoverDelegate;
	readonly hoverTargetOverride?: HTMLElement;
}

export interface IIconLabelValueOptions {
	title?: string | IManagedHoverTooltipMarkdownString;
	descriptionTitle?: string | IManagedHoverTooltipMarkdownString;
	suffix?: string;
	hideIcon?: boolean;
	extraClasses?: readonly string[];
	bold?: boolean;
	italic?: boolean;
	strikethrough?: boolean;
	matches?: readonly IMatch[];
	labelEscapeNewLines?: boolean;
	descriptionMatches?: readonly IMatch[];
	disabledCommand?: boolean;
	readonly separator?: string;
	readonly domId?: string;
	iconPath?: URI | ThemeIcon;
	supportIcons?: boolean;
}

class FastLabelNode {
	private disposed: boolean | undefined;
	private _textContent: string | undefined;
	private _classNames: string[] | undefined;
	private _empty: boolean | undefined;

	constructor(private _element: HTMLElement) {
	consoleObservableLogger.debug(`>>> Entering constructor(HTMLElement=${HTMLElement})`);
	}

	get element(): HTMLElement {
		return this._element;
	}

	set textContent(content: string) {
		consoleObservableLogger.debug(`>>> Entering textContent(content=${content})`);
		if (this.disposed || content === this._textContent) {
			return;
		}

		this._textContent = content;
		this._element.textContent = content;
		consoleObservableLogger.debug(`textContent(content=${content}): this._textContent → ${this._textContent}`);
	}

	set classNames(classNames: string[]) {
		if (this.disposed || equals(classNames, this._classNames)) {
			return;
		}

		this._classNames = classNames;
		this._element.classList.value = '';
		this._element.classList.add(...classNames);
	}

	set empty(empty: boolean) {
		consoleObservableLogger.debug(`>>> Entering empty(empty=${empty})`);
		if (this.disposed || empty === this._empty) {
			return;
		}

		this._empty = empty;
		this._element.style.marginLeft = empty ? '0' : '';
		consoleObservableLogger.debug(`empty(empty=${empty}): this._empty → ${this._empty}`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposed = true;
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}

export class IconLabel extends Disposable {

	private readonly creationOptions?: IIconLabelCreationOptions;

	private readonly domNode: FastLabelNode;
	private readonly nameContainer: HTMLElement;
	private readonly nameNode: Label | LabelWithHighlights;

	private descriptionNode: FastLabelNode | HighlightedLabel | undefined;
	private suffixNode: FastLabelNode | undefined;

	private readonly labelContainer: HTMLElement;

	private readonly hoverDelegate: IHoverDelegate;
	private readonly customHovers: Map<HTMLElement, IDisposable> = new Map();

	constructor(container: HTMLElement, options?: IIconLabelCreationOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},options=${options})`);
		this.creationOptions = options;

		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.creationOptions → ${this.creationOptions}`);
		this.domNode = this._register(new FastLabelNode(dom.append(container, dom.$('.monaco-icon-label'))));

		this.labelContainer = dom.append(this.domNode.element, dom.$('.monaco-icon-label-container'));

		this.nameContainer = dom.append(this.labelContainer, dom.$('span.monaco-icon-name-container'));

		if (options?.supportHighlights || options?.supportIcons) {
			this.nameNode = this._register(new LabelWithHighlights(this.nameContainer, !!options.supportIcons));
		} else {
			this.nameNode = new Label(this.nameContainer);
		}

		this.hoverDelegate = options?.hoverDelegate ?? getDefaultHoverDelegate('mouse');
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},options=${options})`);
	}

	get element(): HTMLElement {
		return this.domNode.element;
	}

	setLabel(label: string | string[], description?: string, options?: IIconLabelValueOptions): void {
		const labelClasses = ['monaco-icon-label'];
		consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): labelClasses → ${labelClasses}`);
		const containerClasses = ['monaco-icon-label-container'];
		consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): containerClasses → ${containerClasses}`);
		let ariaLabel: string = '';
		if (options) {
			consoleObservableLogger.debug(`>>> Entering setLabel(label=${label},description=${description},options=${options})`);
			if (options.extraClasses) {
				labelClasses.push(...options.extraClasses);
			}

			if (options.bold) {
				labelClasses.push('bold');
			}

			if (options.italic) {
				labelClasses.push('italic');
			}

			if (options.strikethrough) {
				labelClasses.push('strikethrough');
			}

			if (options.disabledCommand) {
				containerClasses.push('disabled');
			}
			if (options.title) {
				if (typeof options.title === 'string') {
					ariaLabel += options.title;
				} else {
					ariaLabel += label;
				}
			}
		}

		// eslint-disable-next-line no-restricted-syntax
		const existingIconNode = this.domNode.element.querySelector('.monaco-icon-label-iconpath');
		consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): existingIconNode → ${existingIconNode}`);
		if (options?.iconPath) {
			let iconNode;
			if (!existingIconNode || !(dom.isHTMLElement(existingIconNode))) {
				iconNode = dom.$('.monaco-icon-label-iconpath');
				this.domNode.element.prepend(iconNode);
			} else {
				iconNode = existingIconNode;
			}
			if (ThemeIcon.isThemeIcon(options.iconPath)) {
				consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): iconNode → ${iconNode}`);
				const iconClass = ThemeIcon.asClassName(options.iconPath);
				consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): iconClass → ${iconClass}`);
				iconNode.className = `monaco-icon-label-iconpath ${iconClass}`;
				iconNode.style.backgroundImage = '';
			} else {
				iconNode.style.backgroundImage = css.asCSSUrl(options?.iconPath);
			}
			iconNode.style.backgroundRepeat = 'no-repeat';
			iconNode.style.backgroundPosition = 'center';
			iconNode.style.backgroundSize = 'contain';

		} else if (existingIconNode) {
			existingIconNode.remove();
		}

		this.domNode.classNames = labelClasses;
		this.domNode.element.setAttribute('aria-label', ariaLabel);
		this.labelContainer.classList.value = '';
		this.labelContainer.classList.add(...containerClasses);
		this.setupHover(options?.descriptionTitle ? this.labelContainer : this.element, options?.title);

		this.nameNode.setLabel(label, options);

		if (description || this.descriptionNode) {
			const descriptionNode = this.getOrCreateDescriptionNode();
			consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): descriptionNode → ${descriptionNode}`);
			if (descriptionNode instanceof HighlightedLabel) {
				const supportIcons = options?.supportIcons ?? this.creationOptions?.supportIcons;
				descriptionNode.set(description || '', options ? options.descriptionMatches : undefined, undefined, options?.labelEscapeNewLines, supportIcons);
				this.setupHover(descriptionNode.element, options?.descriptionTitle);
			} else {
				descriptionNode.textContent = description && options?.labelEscapeNewLines ? HighlightedLabel.escapeNewLines(description, []) : (description || '');
				this.setupHover(descriptionNode.element, options?.descriptionTitle || '');
				descriptionNode.empty = !description;
				consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): descriptionNode.empty → ${descriptionNode.empty}`);
			}
		}

		if (options?.suffix || this.suffixNode) {
			const suffixNode = this.getOrCreateSuffixNode();
			consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): suffixNode → ${suffixNode}`);
			consoleObservableLogger.debug(`setLabel(label=${label},description=${description},options=${options}): suffixNode.textContent → ${suffixNode.textContent}`);
			suffixNode.textContent = options?.suffix ?? '';
		}
		consoleObservableLogger.debug(`>>> Entering setLabel(label=${label},options=${options})`);
		consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): this.label → ${this.label}`);
		consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): this.options → ${this.options}`);
		consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): this.singleLabel → ${this.singleLabel}`);
		consoleObservableLogger.debug(`<<< Exiting setLabel(label=${label},options=${options})`);
	}

	private setupHover(htmlElement: HTMLElement, tooltip: string | IManagedHoverTooltipMarkdownString | undefined): void {
		const previousCustomHover = this.customHovers.get(htmlElement);
		consoleObservableLogger.debug(`setupHover(htmlElement=${htmlElement},tooltip=${tooltip}): previousCustomHover → ${previousCustomHover}`);
		if (previousCustomHover) {
			consoleObservableLogger.debug(`>>> Entering setupHover(htmlElement=${htmlElement},tooltip=${tooltip})`);
			previousCustomHover.dispose();
			consoleObservableLogger.debug(`<<< Exiting setupHover(htmlElement=${htmlElement},tooltip=${tooltip})`);
			this.customHovers.delete(htmlElement);
		}

		if (!tooltip) {
			htmlElement.removeAttribute('title');
			return;
		}

		let hoverTarget = htmlElement;
		consoleObservableLogger.debug(`setupHover(htmlElement=${htmlElement},tooltip=${tooltip}): hoverTarget → ${hoverTarget}`);
		if (this.creationOptions?.hoverTargetOverride) {
			if (!dom.isAncestor(htmlElement, this.creationOptions.hoverTargetOverride)) {
				throw new Error('hoverTargetOverrride must be an ancestor of the htmlElement');
			}
			hoverTarget = this.creationOptions.hoverTargetOverride;
		}

		const hoverDisposable = getBaseLayerHoverDelegate().setupManagedHover(this.hoverDelegate, hoverTarget, tooltip);
		consoleObservableLogger.debug(`setupHover(htmlElement=${htmlElement},tooltip=${tooltip}): hoverDisposable → ${hoverDisposable}`);
		if (hoverDisposable) {
			this.customHovers.set(htmlElement, hoverDisposable);
		}
	}

	public override dispose() {
		super.dispose();
		for (const disposable of this.customHovers.values()) {
			disposable.dispose();
		}
		this.customHovers.clear();
	}

	private getOrCreateSuffixNode() {
		consoleObservableLogger.debug('>>> Entering getOrCreateSuffixNode()');
		if (!this.suffixNode) {
			const suffixContainer = this._register(new FastLabelNode(dom.after(this.nameContainer, dom.$('span.monaco-icon-suffix-container'))));
			consoleObservableLogger.debug(`getOrCreateSuffixNode(): suffixContainer → ${suffixContainer}`);
			this.suffixNode = this._register(new FastLabelNode(dom.append(suffixContainer.element, dom.$('span.label-suffix'))));
		}

		consoleObservableLogger.debug('<<< Exiting getOrCreateSuffixNode()');
		return this.suffixNode;
	}

	private getOrCreateDescriptionNode() {
		consoleObservableLogger.debug('>>> Entering getOrCreateDescriptionNode()');
		if (!this.descriptionNode) {
			const descriptionContainer = this._register(new FastLabelNode(dom.append(this.labelContainer, dom.$('span.monaco-icon-description-container'))));
			consoleObservableLogger.debug(`getOrCreateDescriptionNode(): descriptionContainer → ${descriptionContainer}`);
			if (this.creationOptions?.supportDescriptionHighlights) {
				this.descriptionNode = this._register(new HighlightedLabel(dom.append(descriptionContainer.element, dom.$('span.label-description'))));
			} else {
				this.descriptionNode = this._register(new FastLabelNode(dom.append(descriptionContainer.element, dom.$('span.label-description'))));
			}
		}

		consoleObservableLogger.debug('<<< Exiting getOrCreateDescriptionNode()');
		return this.descriptionNode;
	}
}

class Label {

	private label: string | string[] | undefined = undefined;
	private singleLabel: HTMLElement | undefined = undefined;
	private options: IIconLabelValueOptions | undefined;

	constructor(private container: HTMLElement) { }

	setLabel(label: string | string[], options?: IIconLabelValueOptions): void {
		if (this.label === label && equals(this.options, options)) {
			consoleObservableLogger.debug(`>>> Entering setLabel(label=${label},options=${options})`);
			return;
		}

		this.label = label;
		this.options = options;

		if (typeof label === 'string') {
			if (!this.singleLabel) {
				this.container.textContent = '';
				this.container.classList.remove('multiple');
				this.singleLabel = dom.append(this.container, dom.$('a.label-name', { id: options?.domId }));
			}

			this.singleLabel.textContent = label;
		} else {
			this.container.textContent = '';
			this.container.classList.add('multiple');
			this.singleLabel = undefined;

			for (let i = 0; i < label.length; i++) {
				const l = label[i];
				const id = options?.domId && `${options?.domId}_${i}`;

				dom.append(this.container, dom.$('a.label-name', { id, 'data-icon-label-count': label.length, 'data-icon-label-index': i, 'role': 'treeitem' }, l));

				if (i < label.length - 1) {
					dom.append(this.container, dom.$('span.label-separator', undefined, options?.separator || '/'));
					consoleObservableLogger.debug(`<<< Exiting setLabel(label=${label},options=${options})`);
				}
			}
		}
		consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): options → ${options}`);
	}
}

function splitMatches(labels: string[], separator: string, matches: readonly IMatch[] | undefined): IMatch[][] | undefined {
	if (!matches) {
		consoleObservableLogger.debug(`>>> Entering splitMatches(labels=${labels},separator=${separator},matches=${matches})`);
		return undefined;
	}

	let labelStart = 0;
	consoleObservableLogger.debug(`splitMatches(labels=${labels},separator=${separator},matches=${matches}): labelStart → ${labelStart}`);

	return labels.map(label => {
		const labelRange = { start: labelStart, end: labelStart + label.length };

		const result = matches
			.map(match => Range.intersect(labelRange, match))
			.filter(range => !Range.isEmpty(range))
			.map(({ start, end }) => ({ start: start - labelStart, end: end - labelStart }));

		labelStart = labelRange.end + separator.length;
		return result;
	});
}

class LabelWithHighlights extends Disposable {

	private label: string | string[] | undefined = undefined;
	private singleLabel: HighlightedLabel | undefined = undefined;
	private options: IIconLabelValueOptions | undefined;
	private readonly _labelDisposables = this._register(new DisposableStore());

	constructor(private container: HTMLElement, private supportIcons: boolean) {
		super();
	}

	setLabel(label: string | string[], options?: IIconLabelValueOptions): void {
		if (this.label === label && equals(this.options, options)) {
			return;
		}

		this.label = label;
		this.options = options;

		// Determine supportIcons: use option if provided, otherwise use constructor value
		const supportIcons = options?.supportIcons ?? this.supportIcons;

		if (typeof label === 'string') {
			if (!this.singleLabel) {
				this._labelDisposables.clear();
				this.container.textContent = '';
				this.container.classList.remove('multiple');
				this.singleLabel = this._labelDisposables.add(new HighlightedLabel(dom.append(this.container, dom.$('a.label-name', { id: options?.domId }))));
			}

			this.singleLabel.set(label, options?.matches, undefined, options?.labelEscapeNewLines, supportIcons);
		} else {
			this._labelDisposables.clear();
			this.container.textContent = '';
			this.container.classList.add('multiple');
			this.singleLabel = undefined;

			const separator = options?.separator || '/';
			consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): separator → ${separator}`);
			const matches = splitMatches(label, separator, options?.matches);
			consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): matches → ${matches}`);

			for (let i = 0; i < label.length; i++) {
				const l = label[i];
				const m = matches ? matches[i] : undefined;
				const id = options?.domId && `${options?.domId}_${i}`;
				consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): id → ${id}`);

				const name = dom.$('a.label-name', { id, 'data-icon-label-count': label.length, 'data-icon-label-index': i, 'role': 'treeitem' });
				consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): name → ${name}`);
				const highlightedLabel = this._labelDisposables.add(new HighlightedLabel(dom.append(this.container, name)));
				consoleObservableLogger.debug(`setLabel(label=${label},options=${options}): highlightedLabel → ${highlightedLabel}`);
				highlightedLabel.set(l, m, undefined, options?.labelEscapeNewLines, supportIcons);

				if (i < label.length - 1) {
					dom.append(name, dom.$('span.label-separator', undefined, separator));
				}
			}
		}
	}
}
