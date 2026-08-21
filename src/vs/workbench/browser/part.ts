/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/part.css';
import './media/floatingPanels.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { Component } from '../common/component.js';
import { IThemeService, IColorTheme } from '../../platform/theme/common/themeService.js';
import { Dimension, size, IDimension, getActiveDocument, prepend, IDomPosition } from '../../base/browser/dom.js';
import { IStorageService } from '../../platform/storage/common/storage.js';
import { ISerializableView, IViewSize } from '../../base/browser/ui/grid/grid.js';
import { Event, Emitter } from '../../base/common/event.js';
import { IWorkbenchLayoutService } from '../services/layout/browser/layoutService.js';
import { assertReturnsDefined } from '../../base/common/types.js';
import { IDisposable, toDisposable } from '../../base/common/lifecycle.js';

export interface IPartOptions {
	readonly hasTitle?: boolean;
	readonly borderWidth?: () => number;
}

export interface ILayoutContentResult {
	readonly headerSize: IDimension;
	readonly titleSize: IDimension;
	readonly contentSize: IDimension;
	readonly footerSize: IDimension;
}

/**
 * Parts are layed out in the workbench and have their own layout that
 * arranges an optional title and mandatory content area to show content.
 */
export abstract class Part<MementoType extends object = object> extends Component<MementoType> implements ISerializableView {

	private _dimension: Dimension | undefined;
	get dimension(): Dimension | undefined { return this._dimension; }

	private _contentPosition: IDomPosition | undefined;
	get contentPosition(): IDomPosition | undefined { return this._contentPosition; }

	protected _onDidVisibilityChange = this._register(new Emitter<boolean>());
	readonly onDidVisibilityChange = this._onDidVisibilityChange.event;

	private parent: HTMLElement | undefined;
	private headerArea: HTMLElement | undefined;
	protected titleArea: HTMLElement | undefined;
	protected contentArea: HTMLElement | undefined;
	private footerArea: HTMLElement | undefined;
	private partLayout: PartLayout | undefined;

	constructor(
		id: string,
		protected options: IPartOptions,
		themeService: IThemeService,
		storageService: IStorageService,
		protected readonly layoutService: IWorkbenchLayoutService
	) {
		super(id, themeService, storageService);
		consoleObservableLogger.debug(`>>> Entering constructor(id=${id},options=${options},themeService=${themeService},storageService=${storageService},layoutService=${layoutService})`);

		consoleObservableLogger.debug(`<<< Exiting constructor(id=${id},options=${options},themeService=${themeService},storageService=${storageService},layoutService=${layoutService})`);
		this._register(layoutService.registerPart(this));
	}

	protected override onThemeChange(theme: IColorTheme): void {

		// only call if our create() method has been called
		if (this.parent) {
			consoleObservableLogger.debug(`>>> Entering onThemeChange(theme=${theme})`);
			super.onThemeChange(theme);
			consoleObservableLogger.debug(`<<< Exiting onThemeChange(theme=${theme})`);
		}
	}

	/**
	 * Note: Clients should not call this method, the workbench calls this
	 * method. Calling it otherwise may result in unexpected behavior.
	 *
	 * Called to create title and content area of the part.
	 */
	create(parent: HTMLElement, options?: object): void {
		consoleObservableLogger.debug(`>>> Entering create(parent=${parent},options=${options})`);
		this.parent = parent;
		this.titleArea = this.createTitleArea(parent, options);
		this.contentArea = this.createContentArea(parent, options);

		this.partLayout = new PartLayout(this.options, this.contentArea, this.layoutService);
		consoleObservableLogger.debug(`create(parent=${parent},options=${options}): this.parent → ${this.parent}`);

		this.updateStyles();
		consoleObservableLogger.debug(`<<< Exiting create(parent=${parent},options=${options})`);
	}

	/**
	 * Returns the overall part container.
	 */
	getContainer(): HTMLElement | undefined {
		consoleObservableLogger.debug('>>> Entering getContainer()');
		consoleObservableLogger.debug('<<< Exiting getContainer()');
		return this.parent;
	}

	/**
	 * Subclasses override to provide a title area implementation.
	 */
	protected createTitleArea(parent: HTMLElement, options?: object): HTMLElement | undefined {
		consoleObservableLogger.debug(`>>> Entering createTitleArea(parent=${parent},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createTitleArea(parent=${parent},options=${options})`);
		return undefined;
	}

	/**
	 * Subclasses override to provide a content area implementation.
	 */
	protected createContentArea(parent: HTMLElement, options?: object): HTMLElement | undefined {
		consoleObservableLogger.debug(`>>> Entering createContentArea(parent=${parent},options=${options})`);
		consoleObservableLogger.debug(`<<< Exiting createContentArea(parent=${parent},options=${options})`);
		return undefined;
	}

	protected setHeaderArea(headerContainer: HTMLElement): void {
		if (this.headerArea) {
			consoleObservableLogger.debug(`>>> Entering setHeaderArea(headerContainer=${headerContainer})`);
			consoleObservableLogger.debug(`<<< Exiting setHeaderArea(headerContainer=${headerContainer})`);
			throw new Error('Header already exists');
		}

		if (!this.parent || !this.titleArea) {
			return;
		}

		prepend(this.parent, headerContainer);
		headerContainer.classList.add('header-or-footer');
		headerContainer.classList.add('header');

		this.headerArea = headerContainer;
		this.partLayout?.setHeaderVisibility(true);
		consoleObservableLogger.debug(`setHeaderArea(headerContainer=${headerContainer}): this.headerArea → ${this.headerArea}`);
		this.relayout();
	}

	protected setFooterArea(footerContainer: HTMLElement): void {
		if (this.footerArea) {
			consoleObservableLogger.debug(`>>> Entering setFooterArea(footerContainer=${footerContainer})`);
			consoleObservableLogger.debug(`<<< Exiting setFooterArea(footerContainer=${footerContainer})`);
			throw new Error('Footer already exists');
		}

		if (!this.parent || !this.titleArea) {
			return;
		}

		this.parent.appendChild(footerContainer);
		footerContainer.classList.add('header-or-footer');
		footerContainer.classList.add('footer');

		this.footerArea = footerContainer;
		this.partLayout?.setFooterVisibility(true);
		consoleObservableLogger.debug(`setFooterArea(footerContainer=${footerContainer}): this.footerArea → ${this.footerArea}`);
		this.relayout();
	}

	protected removeHeaderArea(): void {
		if (this.headerArea) {
			consoleObservableLogger.debug('>>> Entering removeHeaderArea()');
			this.headerArea.remove();
			this.headerArea = undefined;
			this.partLayout?.setHeaderVisibility(false);
			consoleObservableLogger.debug(`removeHeaderArea(): this.headerArea → ${this.headerArea}`);
			this.relayout();
			consoleObservableLogger.debug('<<< Exiting removeHeaderArea()');
		}
	}

	protected removeFooterArea(): void {
		if (this.footerArea) {
			consoleObservableLogger.debug('>>> Entering removeFooterArea()');
			this.footerArea.remove();
			this.footerArea = undefined;
			this.partLayout?.setFooterVisibility(false);
			consoleObservableLogger.debug(`removeFooterArea(): this.footerArea → ${this.footerArea}`);
			this.relayout();
			consoleObservableLogger.debug('<<< Exiting removeFooterArea()');
		}
	}

	private relayout() {
		consoleObservableLogger.debug('>>> Entering relayout()');
		const dimension = this.getRelayoutDimension();
		if (dimension && this.contentPosition) {
			consoleObservableLogger.debug(`relayout(): dimension → ${dimension}`);
			this.layout(dimension.width, dimension.height, this.contentPosition.top, this.contentPosition.left);
			consoleObservableLogger.debug('<<< Exiting relayout()');
		}
	}

	/**
	 * The dimension to use when the part re-lays out itself in response to internal
	 * changes (e.g. title, header or footer visibility). Subclasses that reduce the
	 * dimension passed to {@link layout} (for example to reserve space for a floating
	 * card margin) must override this to return the original, unreduced dimension so
	 * the reduction is not applied repeatedly on every relayout.
	 */
	protected getRelayoutDimension(): Dimension | undefined {
		consoleObservableLogger.debug('>>> Entering getRelayoutDimension()');
		consoleObservableLogger.debug('<<< Exiting getRelayoutDimension()');
		return this._dimension;
	}

	/**
	 * Layout title and content area in the given dimension.
	 */
	protected layoutContents(width: number, height: number): ILayoutContentResult {
		consoleObservableLogger.debug(`>>> Entering layoutContents(width=${width},height=${height})`);
		const partLayout = assertReturnsDefined(this.partLayout);
		consoleObservableLogger.debug(`layoutContents(width=${width},height=${height}): partLayout → ${partLayout}`);

		consoleObservableLogger.debug(`<<< Exiting layoutContents(width=${width},height=${height})`);
		return partLayout.layout(width, height);
	}

	//#region ISerializableView

	protected _onDidChange = this._register(new Emitter<IViewSize | undefined>());
	get onDidChange(): Event<IViewSize | undefined> { return this._onDidChange.event; }

	element!: HTMLElement;

	abstract minimumWidth: number;
	abstract maximumWidth: number;
	abstract minimumHeight: number;
	abstract maximumHeight: number;

	layout(width: number, height: number, top: number, left: number): void {
		consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height},top=${top},left=${left})`);
		this._dimension = new Dimension(width, height);
		this._contentPosition = { top, left };
		consoleObservableLogger.debug(`layout(width=${width},height=${height},top=${top},left=${left}): this._contentPosition → ${this._contentPosition}`);
		consoleObservableLogger.debug(`>>> Entering layout(width=${width},height=${height})`);
		consoleObservableLogger.debug(`<<< Exiting layout(width=${width},height=${height})`);
	}

	setVisible(visible: boolean) {
		consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible})`);
		this._onDidVisibilityChange.fire(visible);
		consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible})`);
	}

	abstract toJSON(): object;

	//#endregion
}

class PartLayout {

	private static readonly HEADER_HEIGHT = 35;
	private static readonly TITLE_HEIGHT = 35;
	private static readonly FOOTER_HEIGHT = 35;
	// KEEP IN SYNC WITH: modernUI/browser/media/padding.css
	private static readonly AREA_HEIGHT_MODERN_UI = 32;

	private headerVisible: boolean = false;
	private footerVisible: boolean = false;

	constructor(
		private options: IPartOptions,
		private contentArea: HTMLElement | undefined,
		private layoutService: IWorkbenchLayoutService,
	) { }

	layout(width: number, height: number): ILayoutContentResult {
		const isModernUI = this.layoutService.isFloatingPanelsEnabled();
		consoleObservableLogger.debug(`layout(width=${width},height=${height}): isModernUI → ${isModernUI}`);

		// Title Size: Width (Fill), Height (Variable).
		let titleSize: Dimension;
		if (this.options.hasTitle) {
			const titleHeight = isModernUI ? PartLayout.AREA_HEIGHT_MODERN_UI : PartLayout.TITLE_HEIGHT;
			titleSize = new Dimension(width, Math.min(height, titleHeight));
		} else {
			titleSize = Dimension.None;
		}

		// Header Size: Width (Fill), Height (Variable)
		let headerSize: Dimension;
		if (this.headerVisible) {
			const headerHeight = isModernUI ? PartLayout.AREA_HEIGHT_MODERN_UI : PartLayout.HEADER_HEIGHT;
			headerSize = new Dimension(width, Math.min(height, headerHeight));
		} else {
			headerSize = Dimension.None;
		}

		// Footer Size: Width (Fill), Height (Variable)
		let footerSize: Dimension;
		if (this.footerVisible) {
			const footerHeight = isModernUI ? PartLayout.AREA_HEIGHT_MODERN_UI : PartLayout.FOOTER_HEIGHT;
			footerSize = new Dimension(width, Math.min(height, footerHeight));
		} else {
			footerSize = Dimension.None;
		}

		let contentWidth = width;
		if (this.options && typeof this.options.borderWidth === 'function') {
			contentWidth -= this.options.borderWidth(); // adjust for border size
		}

		// Content Size: Width (Fill), Height (Variable)
		const contentSize = new Dimension(contentWidth, height - titleSize.height - headerSize.height - footerSize.height);
		consoleObservableLogger.debug(`layout(width=${width},height=${height}): contentSize → ${contentSize}`);

		// Content
		if (this.contentArea) {
			size(this.contentArea, contentSize.width, contentSize.height);
		}

		return { headerSize, titleSize, contentSize, footerSize };
	}

	setFooterVisibility(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setFooterVisibility(visible=${visible})`);
		consoleObservableLogger.debug(`setFooterVisibility(visible=${visible}): this.footerVisible → ${this.footerVisible}`);
		this.footerVisible = visible;
	}

	setHeaderVisibility(visible: boolean): void {
		consoleObservableLogger.debug(`>>> Entering setHeaderVisibility(visible=${visible})`);
		this.headerVisible = visible;
		consoleObservableLogger.debug(`<<< Exiting setHeaderVisibility(visible=${visible})`);
	}
}

export interface IMultiWindowPart {
	readonly element: HTMLElement;
}

export abstract class MultiWindowParts<T extends IMultiWindowPart, MementoType extends object = object> extends Component<MementoType> {

	protected readonly _parts = new Set<T>();
	get parts() { return Array.from(this._parts); }

	abstract readonly mainPart: T;

	registerPart(part: T): IDisposable {
		consoleObservableLogger.debug(`>>> Entering registerPart(part=${part})`);
		this._parts.add(part);

		consoleObservableLogger.debug(`<<< Exiting registerPart(part=${part})`);
		return toDisposable(() => this.unregisterPart(part));
	}

	protected unregisterPart(part: T): void {
		consoleObservableLogger.debug(`>>> Entering unregisterPart(part=${part})`);
		this._parts.delete(part);
		consoleObservableLogger.debug(`<<< Exiting unregisterPart(part=${part})`);
	}

	getPart(container: HTMLElement): T {
		consoleObservableLogger.debug(`>>> Entering getPart(container=${container})`);
		consoleObservableLogger.debug(`<<< Exiting getPart(container=${container})`);
		return this.getPartByDocument(container.ownerDocument);
	}

	protected getPartByDocument(document: Document): T {
		if (this._parts.size > 1) {
			consoleObservableLogger.debug(`>>> Entering getPartByDocument(document=${document})`);
			for (const part of this._parts) {
				if (part.element?.ownerDocument === document) {
					return part;
				}
			consoleObservableLogger.debug(`<<< Exiting getPartByDocument(document=${document})`);
			}
		}

		return this.mainPart;
	}

	get activePart(): T {
		return this.getPartByDocument(getActiveDocument());
	}
}
