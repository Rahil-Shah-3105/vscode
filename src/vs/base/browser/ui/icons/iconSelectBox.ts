/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './iconSelectBox.css';
import * as dom from '../../dom.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { alert } from '../aria/aria.js';
import { IInputBoxStyles, InputBox } from '../inputbox/inputBox.js';
import { DomScrollableElement } from '../scrollbar/scrollableElement.js';
import { Emitter } from '../../../common/event.js';
import { IDisposable, DisposableStore, Disposable, MutableDisposable } from '../../../common/lifecycle.js';
import { ThemeIcon } from '../../../common/themables.js';
import { localize } from '../../../../nls.js';
import { IMatch } from '../../../common/filters.js';
import { ScrollbarVisibility } from '../../../common/scrollable.js';
import { HighlightedLabel } from '../highlightedlabel/highlightedLabel.js';

export interface IIconSelectBoxOptions {
	readonly icons: ThemeIcon[];
	readonly inputBoxStyles: IInputBoxStyles;
	readonly showIconInfo?: boolean;
}

interface IRenderedIconItem {
	readonly icon: ThemeIcon;
	readonly element: HTMLElement;
	readonly highlightMatches?: IMatch[];
}

export class IconSelectBox extends Disposable {

	private static InstanceCount = 0;
	readonly domId = `icon_select_box_id_${++IconSelectBox.InstanceCount}`;

	readonly domNode: HTMLElement;

	private _onDidSelect = this._register(new Emitter<ThemeIcon>());
	readonly onDidSelect = this._onDidSelect.event;

	private renderedIcons: IRenderedIconItem[] = [];

	private focusedItemIndex: number = 0;
	private numberOfElementsPerRow: number = 1;

	protected inputBox: InputBox | undefined;
	private scrollableElement: DomScrollableElement | undefined;
	private iconsContainer: HTMLElement | undefined;
	private iconIdElement: HighlightedLabel | undefined;
	private readonly iconContainerWidth = 36;
	private readonly iconContainerHeight = 36;

	constructor(
		private readonly options: IIconSelectBoxOptions,
	) {
		super();
		this.domNode = dom.$('.icon-select-box');
		this._register(this.create());
	}

	private create(): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`create(): disposables → ${disposables}`);

		const iconSelectBoxContainer = dom.append(this.domNode, dom.$('.icon-select-box-container'));
		consoleObservableLogger.debug(`create(): iconSelectBoxContainer → ${iconSelectBoxContainer}`);
		iconSelectBoxContainer.style.margin = '10px 15px';

		const iconSelectInputContainer = dom.append(iconSelectBoxContainer, dom.$('.icon-select-input-container'));
		consoleObservableLogger.debug(`create(): iconSelectInputContainer → ${iconSelectInputContainer}`);
		iconSelectInputContainer.style.paddingBottom = '10px';
		this.inputBox = disposables.add(new InputBox(iconSelectInputContainer, undefined, {
			placeholder: localize('iconSelect.placeholder', "Search icons"),
			inputBoxStyles: this.options.inputBoxStyles,
		}));

		const iconsContainer = this.iconsContainer = dom.$('.icon-select-icons-container', { id: `${this.domId}_icons` });
		consoleObservableLogger.debug(`create(): iconsContainer → ${iconsContainer}`);
		iconsContainer.role = 'listbox';
		iconsContainer.tabIndex = 0;
		this.scrollableElement = disposables.add(new DomScrollableElement(iconsContainer, {
			useShadows: false,
			horizontal: ScrollbarVisibility.Hidden,
		}));
		dom.append(iconSelectBoxContainer, this.scrollableElement.getDomNode());
		consoleObservableLogger.debug(`create(): iconsContainer.role → ${iconsContainer.role}`);
		consoleObservableLogger.debug(`create(): iconsContainer.tabIndex → ${iconsContainer.tabIndex}`);
		consoleObservableLogger.debug('>>> Entering create()');

		if (this.options.showIconInfo) {
			this.iconIdElement = this._register(new HighlightedLabel(dom.append(dom.append(iconSelectBoxContainer, dom.$('.icon-select-id-container')), dom.$('.icon-select-id-label'))));
		}

		const iconsDisposables = disposables.add(new MutableDisposable());
		consoleObservableLogger.debug(`create(): iconsDisposables → ${iconsDisposables}`);
		iconsDisposables.value = this.renderIcons(this.options.icons, [], iconsContainer);
		this.scrollableElement.scanDomNode();

		disposables.add(this.inputBox.onDidChange(value => {
			const icons = [], matches = [];
			for (const icon of this.options.icons) {
				const match = this.matchesContiguous(value, icon.id);
				consoleObservableLogger.debug(`create(): match → ${match}`);
				if (match) {
					icons.push(icon);
					matches.push(match);
				}
			}
			if (icons.length) {
				iconsDisposables.value = this.renderIcons(icons, matches, iconsContainer);
				this.scrollableElement?.scanDomNode();
			}
		}));

		this.inputBox.inputElement.role = 'combobox';
		this.inputBox.inputElement.ariaHasPopup = 'menu';
		this.inputBox.inputElement.ariaAutoComplete = 'list';
		this.inputBox.inputElement.ariaExpanded = 'true';
		this.inputBox.inputElement.setAttribute('aria-controls', iconsContainer.id);

		consoleObservableLogger.debug('<<< Exiting create()');
		return disposables;
	}

	private renderIcons(icons: ThemeIcon[], matches: IMatch[][], container: HTMLElement): IDisposable {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): disposables → ${disposables}`);
		dom.clearNode(container);
		const focusedIcon = this.renderedIcons[this.focusedItemIndex]?.icon;
		let focusedIconIndex = 0;
		consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): focusedIconIndex → ${focusedIconIndex}`);
		const renderedIcons: IRenderedIconItem[] = [];
		if (icons.length) {
			consoleObservableLogger.debug(`>>> Entering renderIcons(icons=${icons},matches=${matches},container=${container})`);
			for (let index = 0; index < icons.length; index++) {
				const icon = icons[index];
				const iconContainer = dom.append(container, dom.$('.icon-container', { id: `${this.domId}_icons_${index}` }));
				consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): iconContainer → ${iconContainer}`);
				iconContainer.style.width = `${this.iconContainerWidth}px`;
				iconContainer.style.height = `${this.iconContainerHeight}px`;
				iconContainer.title = icon.id;
				consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): iconContainer.title → ${iconContainer.title}`);
				consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): iconContainer.role → ${iconContainer.role}`);
				iconContainer.role = 'button';
				iconContainer.setAttribute('aria-setsize', `${icons.length}`);
				iconContainer.setAttribute('aria-posinset', `${index + 1}`);
				dom.append(iconContainer, dom.$(ThemeIcon.asCSSSelector(icon)));
				renderedIcons.push({ icon, element: iconContainer, highlightMatches: matches[index] });

				disposables.add(dom.addDisposableListener(iconContainer, dom.EventType.CLICK, (e: MouseEvent) => {
					e.stopPropagation();
					this.setSelection(index);
				}));

				if (icon === focusedIcon) {
					focusedIconIndex = index;
				}
			consoleObservableLogger.debug(`<<< Exiting renderIcons(icons=${icons},matches=${matches},container=${container})`);
			}
		} else {
			const noResults = localize('iconSelect.noResults', "No results");
			consoleObservableLogger.debug(`renderIcons(icons=${icons},matches=${matches},container=${container}): noResults → ${noResults}`);
			dom.append(container, dom.$('.icon-no-results', undefined, noResults));
			alert(noResults);
		}

		this.renderedIcons.splice(0, this.renderedIcons.length, ...renderedIcons);
		this.focusIcon(focusedIconIndex);

		return disposables;
	}

	private focusIcon(index: number): void {
		const existing = this.renderedIcons[this.focusedItemIndex];
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering focusIcon(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting focusIcon(index=${index})`);
			existing.element.classList.remove('focused');
		}

		this.focusedItemIndex = index;
		const renderedItem = this.renderedIcons[index];
		consoleObservableLogger.debug(`focusIcon(index=${index}): this.focusedItemIndex → ${this.focusedItemIndex}`);

		if (renderedItem) {
			renderedItem.element.classList.add('focused');
		}

		if (this.inputBox) {
			if (renderedItem) {
				this.inputBox.inputElement.setAttribute('aria-activedescendant', renderedItem.element.id);
			} else {
				this.inputBox.inputElement.removeAttribute('aria-activedescendant');
			}
		}

		if (this.iconIdElement) {
			if (renderedItem) {
				this.iconIdElement.set(renderedItem.icon.id, renderedItem.highlightMatches);
			} else {
				this.iconIdElement.set('');
			}
		}

		this.reveal(index);
	}

	private reveal(index: number): void {
		if (!this.scrollableElement) {
			consoleObservableLogger.debug(`>>> Entering reveal(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting reveal(index=${index})`);
			return;
		}
		if (index < 0 || index >= this.renderedIcons.length) {
			return;
		}
		const element = this.renderedIcons[index].element;
		if (!element) {
			return;
		}
		const { height } = this.scrollableElement.getScrollDimensions();
		const { scrollTop } = this.scrollableElement.getScrollPosition();
		if (element.offsetTop + this.iconContainerHeight > scrollTop + height) {
			this.scrollableElement.setScrollPosition({ scrollTop: element.offsetTop + this.iconContainerHeight - height });
		} else if (element.offsetTop < scrollTop) {
			this.scrollableElement.setScrollPosition({ scrollTop: element.offsetTop });
		}
	}

	private matchesContiguous(word: string, wordToMatchAgainst: string): IMatch[] | null {
		const matchIndex = wordToMatchAgainst.toLowerCase().indexOf(word.toLowerCase());
		consoleObservableLogger.debug(`matchesContiguous(word=${word},wordToMatchAgainst=${wordToMatchAgainst}): matchIndex → ${matchIndex}`);
		if (matchIndex !== -1) {
			consoleObservableLogger.debug(`>>> Entering matchesContiguous(word=${word},wordToMatchAgainst=${wordToMatchAgainst})`);
		consoleObservableLogger.debug(`<<< Exiting matchesContiguous(word=${word},wordToMatchAgainst=${wordToMatchAgainst})`);
			return [{ start: matchIndex, end: matchIndex + word.length }];
		}
		return null;
	}

	layout(dimension: dom.Dimension): void {
		this.domNode.style.width = `${dimension.width}px`;
		this.domNode.style.height = `${dimension.height}px`;

		const iconsContainerWidth = dimension.width - 30;
		this.numberOfElementsPerRow = Math.floor(iconsContainerWidth / this.iconContainerWidth);
		if (this.numberOfElementsPerRow === 0) {
			consoleObservableLogger.debug(`>>> Entering layout(dimension=${dimension})`);
			consoleObservableLogger.debug(`<<< Exiting layout(dimension=${dimension})`);
			throw new Error('Insufficient width');
		}

		const extraSpace = iconsContainerWidth % this.iconContainerWidth;
		const iconElementMargin = Math.floor(extraSpace / this.numberOfElementsPerRow);
		consoleObservableLogger.debug(`layout(dimension=${dimension}): iconElementMargin → ${iconElementMargin}`);
		for (const { element } of this.renderedIcons) {
			element.style.marginRight = `${iconElementMargin}px`;
		}

		const containerPadding = extraSpace % this.numberOfElementsPerRow;
		if (this.iconsContainer) {
			this.iconsContainer.style.paddingLeft = `${Math.floor(containerPadding / 2)}px`;
			this.iconsContainer.style.paddingRight = `${Math.ceil(containerPadding / 2)}px`;
		}

		if (this.scrollableElement) {
			this.scrollableElement.getDomNode().style.height = `${this.iconIdElement ? dimension.height - 80 : dimension.height - 40}px`;
			this.scrollableElement.scanDomNode();
		}
	}

	getFocus(): number[] {
		consoleObservableLogger.debug('>>> Entering getFocus()');
		consoleObservableLogger.debug('<<< Exiting getFocus()');
		return [this.focusedItemIndex];
	}

	setSelection(index: number): void {
		if (index < 0 || index >= this.renderedIcons.length) {
			consoleObservableLogger.debug(`>>> Entering setSelection(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting setSelection(index=${index})`);
			throw new Error(`Invalid index ${index}`);
		}
		this.focusIcon(index);
		this._onDidSelect.fire(this.renderedIcons[index].icon);
	}

	clearInput(): void {
		if (this.inputBox) {
			consoleObservableLogger.debug('>>> Entering clearInput()');
			this.inputBox.value = '';
			consoleObservableLogger.debug('<<< Exiting clearInput()');
		}
	}

	focus(): void {
		consoleObservableLogger.debug('>>> Entering focus()');
		this.inputBox?.focus();
		this.focusIcon(0);
		consoleObservableLogger.debug('<<< Exiting focus()');
	}

	focusNext(): void {
		consoleObservableLogger.debug('>>> Entering focusNext()');
		this.focusIcon((this.focusedItemIndex + 1) % this.renderedIcons.length);
		consoleObservableLogger.debug('<<< Exiting focusNext()');
	}

	focusPrevious(): void {
		consoleObservableLogger.debug('>>> Entering focusPrevious()');
		this.focusIcon((this.focusedItemIndex - 1 + this.renderedIcons.length) % this.renderedIcons.length);
		consoleObservableLogger.debug('<<< Exiting focusPrevious()');
	}

	focusNextRow(): void {
		let nextRowIndex = this.focusedItemIndex + this.numberOfElementsPerRow;
		if (nextRowIndex >= this.renderedIcons.length) {
			consoleObservableLogger.debug('>>> Entering focusNextRow()');
			nextRowIndex = (nextRowIndex + 1) % this.numberOfElementsPerRow;
			nextRowIndex = nextRowIndex >= this.renderedIcons.length ? 0 : nextRowIndex;
		}
		this.focusIcon(nextRowIndex);
	}

	focusPreviousRow(): void {
		let previousRowIndex = this.focusedItemIndex - this.numberOfElementsPerRow;
		consoleObservableLogger.debug(`focusPreviousRow(): previousRowIndex → ${previousRowIndex}`);
		consoleObservableLogger.debug('>>> Entering focusPreviousRow()');
		if (previousRowIndex < 0) {
			const numberOfRows = Math.floor(this.renderedIcons.length / this.numberOfElementsPerRow);
			previousRowIndex = this.focusedItemIndex + (this.numberOfElementsPerRow * numberOfRows) - 1;
			consoleObservableLogger.debug(`focusPreviousRow(): numberOfRows → ${numberOfRows}`);
			previousRowIndex = previousRowIndex < 0
				? this.renderedIcons.length - 1
				: previousRowIndex >= this.renderedIcons.length
					? previousRowIndex - this.numberOfElementsPerRow
					: previousRowIndex;
		}
		this.focusIcon(previousRowIndex);
		consoleObservableLogger.debug('<<< Exiting focusPreviousRow()');
	}

	getFocusedIcon(): ThemeIcon {
		consoleObservableLogger.debug('>>> Entering getFocusedIcon()');
		consoleObservableLogger.debug('<<< Exiting getFocusedIcon()');
		return this.renderedIcons[this.focusedItemIndex].icon;
	}

}
