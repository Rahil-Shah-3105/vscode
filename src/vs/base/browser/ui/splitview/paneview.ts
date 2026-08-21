/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isFirefox } from '../../browser.js';
import { DataTransfers } from '../../dnd.js';
import { $, addDisposableListener, append, clearNode, EventHelper, EventType, getWindow, isHTMLElement, trackFocus } from '../../dom.js';
import { DomEmitter } from '../../event.js';
import { StandardKeyboardEvent } from '../../keyboardEvent.js';
import { Gesture, EventType as TouchEventType } from '../../touch.js';
import { IBoundarySashes, Orientation } from '../sash/sash.js';
import { Color, RGBA } from '../../../common/color.js';
import { Emitter, Event } from '../../../common/event.js';
import { KeyCode } from '../../../common/keyCodes.js';
import { Disposable, DisposableStore, IDisposable } from '../../../common/lifecycle.js';
import { ScrollEvent } from '../../../common/scrollable.js';
import './paneview.css';
consoleObservableLogger = new ConsoleObservableLogger();
import { localize } from '../../../../nls.js';
import { IView, Sizing, SplitView } from './splitview.js';
import { applyDragImage } from '../dnd/dnd.js';

export interface IPaneOptions {
	minimumBodySize?: number;
	maximumBodySize?: number;
	expanded?: boolean;
	orientation?: Orientation;
	title: string;
	titleDescription?: string;
}

export interface IPaneStyles {
	readonly dropBackground: string | undefined;
	readonly headerForeground: string | undefined;
	readonly headerBackground: string | undefined;
	readonly headerBorder: string | undefined;
	readonly leftBorder: string | undefined;
}

export const DEFAULT_PANE_HEADER_SIZE = 22;
let globalPaneHeaderSize = DEFAULT_PANE_HEADER_SIZE;

/**
 * Updates the header size used by all panes.
 */
export function setGlobalPaneHeaderSize(size: number): void {
	consoleObservableLogger.debug(`>>> Entering setGlobalPaneHeaderSize(size=${size})`);
	globalPaneHeaderSize = size;
	consoleObservableLogger.debug(`<<< Exiting setGlobalPaneHeaderSize(size=${size})`);
}

/**
 * A Pane is a structured SplitView view.
 *
 * WARNING: You must call `render()` after you construct it.
 * It can't be done automatically at the end of the ctor
 * because of the order of property initialization in TypeScript.
 * Subclasses wouldn't be able to set own properties
 * before the `render()` call, thus forbidding their use.
 */
export abstract class Pane extends Disposable implements IView {

	readonly element: HTMLElement;
	private header: HTMLElement | undefined;
	private body!: HTMLElement;

	protected _expanded: boolean;
	protected _orientation: Orientation;

	private expandedSize: number | undefined = undefined;
	private _headerVisible = true;
	private _collapsible = true;
	private _bodyRendered = false;
	private _minimumBodySize: number;
	private _maximumBodySize: number;
	private _ariaHeaderLabel: string;
	private styles: IPaneStyles = {
		dropBackground: undefined,
		headerBackground: undefined,
		headerBorder: undefined,
		headerForeground: undefined,
		leftBorder: undefined
	};
	private animationTimer: number | undefined = undefined;

	private readonly _onDidChange = this._register(new Emitter<number | undefined>());
	readonly onDidChange: Event<number | undefined> = this._onDidChange.event;

	private readonly _onDidChangeExpansionState = this._register(new Emitter<boolean>());
	readonly onDidChangeExpansionState: Event<boolean> = this._onDidChangeExpansionState.event;

	get ariaHeaderLabel(): string {
		consoleObservableLogger.debug(`>>> Entering ariaHeaderLabel(newLabel=${newLabel})`);
		return this._ariaHeaderLabel;
	}

	set ariaHeaderLabel(newLabel: string) {
		this._ariaHeaderLabel = newLabel;
		this.header?.setAttribute('aria-label', this.ariaHeaderLabel);
	}

	get draggableElement(): HTMLElement | undefined {
		return this.header;
	}

	get dropTargetElement(): HTMLElement {
		return this.element;
	}

	get dropBackground(): string | undefined {
		return this.styles.dropBackground;
	}

	get minimumBodySize(): number {
		consoleObservableLogger.debug(`>>> Entering minimumBodySize(size=${size})`);
		return this._minimumBodySize;
	}

	set minimumBodySize(size: number) {
		this._minimumBodySize = size;
		this._onDidChange.fire(undefined);
	}

	get maximumBodySize(): number {
		consoleObservableLogger.debug(`>>> Entering maximumBodySize(size=${size})`);
		return this._maximumBodySize;
	}

	set maximumBodySize(size: number) {
		this._maximumBodySize = size;
		this._onDidChange.fire(undefined);
	}

	private get headerSize(): number {
		return this.headerVisible ? globalPaneHeaderSize : 0;
	}

	get minimumSize(): number {
		const headerSize = this.headerSize;
		const expanded = !this.headerVisible || this.isExpanded();
		const minimumBodySize = expanded ? this.minimumBodySize : 0;

		return headerSize + minimumBodySize;
	}

	get maximumSize(): number {
		const headerSize = this.headerSize;
		const expanded = !this.headerVisible || this.isExpanded();
		const maximumBodySize = expanded ? this.maximumBodySize : 0;

		return headerSize + maximumBodySize;
	}

	orthogonalSize: number = 0;

	protected getAriaHeaderLabel(title: string): string {
		consoleObservableLogger.debug(`>>> Entering getAriaHeaderLabel(title=${title})`);
		consoleObservableLogger.debug(`<<< Exiting getAriaHeaderLabel(title=${title})`);
		return localize('viewSection', "{0} Section", title);
	}

	constructor(options: IPaneOptions) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(options=${options})`);
		this._expanded = typeof options.expanded === 'undefined' ? true : !!options.expanded;
		this._orientation = typeof options.orientation === 'undefined' ? Orientation.VERTICAL : options.orientation;
		this._ariaHeaderLabel = this.getAriaHeaderLabel(options.title);
		this._minimumBodySize = typeof options.minimumBodySize === 'number' ? options.minimumBodySize : this._orientation === Orientation.HORIZONTAL ? 200 : 120;
		this._maximumBodySize = typeof options.maximumBodySize === 'number' ? options.maximumBodySize : Number.POSITIVE_INFINITY;

		this.element = $('.pane');
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.onDidSashChange → ${this.onDidSashChange}`);
		consoleObservableLogger.debug(`<<< Exiting constructor(Pane=${Pane},IPaneDndController=${IPaneDndController},IDndContext=${IDndContext})`);
	}

	isExpanded(): boolean {
		consoleObservableLogger.debug('>>> Entering isExpanded()');
		consoleObservableLogger.debug('<<< Exiting isExpanded()');
		return this._expanded;
	}

	setExpanded(expanded: boolean): boolean {
		if (!expanded && !this.collapsible) {
			consoleObservableLogger.debug(`>>> Entering setExpanded(expanded=${expanded})`);
			consoleObservableLogger.debug(`<<< Exiting setExpanded(expanded=${expanded})`);
			return false;
		}

		if (this._expanded === !!expanded) {
			return false;
		}

		this.element?.classList.toggle('expanded', expanded);

		this._expanded = !!expanded;
		this.updateHeader();
		consoleObservableLogger.debug(`setExpanded(expanded=${expanded}): this._expanded → ${this._expanded}`);

		if (expanded) {
			if (!this._bodyRendered) {
				this.renderBody(this.body);
				this._bodyRendered = true;
			}

			consoleObservableLogger.debug(`setExpanded(expanded=${expanded}): this._bodyRendered → ${this._bodyRendered}`);
			if (typeof this.animationTimer === 'number') {
				getWindow(this.element).clearTimeout(this.animationTimer);
			}
			append(this.element, this.body);
		} else {
			this.animationTimer = getWindow(this.element).setTimeout(() => {
				this.body.remove();
			}, 200);
		}

		this._onDidChangeExpansionState.fire(expanded);
		this._onDidChange.fire(expanded ? this.expandedSize : undefined);
		return true;
	}

	get headerVisible(): boolean {
		consoleObservableLogger.debug(`>>> Entering headerVisible(visible=${visible})`);
		consoleObservableLogger.debug(`<<< Exiting headerVisible(visible=${visible})`);
		return this._headerVisible;
	}

	set headerVisible(visible: boolean) {
		if (this._headerVisible === !!visible) {
			return;
		}

		this._headerVisible = !!visible;
		this.updateHeader();
		this._onDidChange.fire(undefined);
	}

	get collapsible(): boolean {
		consoleObservableLogger.debug(`>>> Entering collapsible(collapsible=${collapsible})`);
		return this._collapsible;
	}

	set collapsible(collapsible: boolean) {
		if (this._collapsible === !!collapsible) {
			return;
		}

		this._collapsible = !!collapsible;
		this.updateHeader();
	}

	get orientation(): Orientation {
		consoleObservableLogger.debug(`>>> Entering orientation(orientation=${orientation})`);
		consoleObservableLogger.debug(`<<< Exiting orientation(orientation=${orientation})`);
		return this._orientation;
	}

	set orientation(orientation: Orientation) {
		if (this._orientation === orientation) {
			return;
		}

		this._orientation = orientation;

		if (this.element) {
			this.element.classList.toggle('horizontal', this.orientation === Orientation.HORIZONTAL);
			this.element.classList.toggle('vertical', this.orientation === Orientation.VERTICAL);
		}

		if (this.header) {
			this.updateHeader();
		}
	}

	render(): void {
		this.element.classList.toggle('expanded', this.isExpanded());
		this.element.classList.toggle('horizontal', this.orientation === Orientation.HORIZONTAL);
		this.element.classList.toggle('vertical', this.orientation === Orientation.VERTICAL);

		this.header = $('.pane-header');
		append(this.element, this.header);
		this.header.setAttribute('tabindex', '0');
		// Use role button so the aria-expanded state gets read https://github.com/microsoft/vscode/issues/95996
		this.header.setAttribute('role', 'button');
		this.header.setAttribute('aria-label', this.ariaHeaderLabel);
		this.renderHeader(this.header);

		const focusTracker = trackFocus(this.header);
		consoleObservableLogger.debug(`render(): focusTracker → ${focusTracker}`);
		this._register(focusTracker);
		this._register(focusTracker.onDidFocus(() => this.header?.classList.add('focused'), null));
		this._register(focusTracker.onDidBlur(() => this.header?.classList.remove('focused'), null));

		this.updateHeader();

		const eventDisposables = this._register(new DisposableStore());
		consoleObservableLogger.debug(`render(): eventDisposables → ${eventDisposables}`);
		const onKeyDown = this._register(new DomEmitter(this.header, 'keydown'));
		consoleObservableLogger.debug(`render(): onKeyDown → ${onKeyDown}`);
		const onHeaderKeyDown = Event.map(onKeyDown.event, e => new StandardKeyboardEvent(e), eventDisposables);
		consoleObservableLogger.debug(`render(): onHeaderKeyDown → ${onHeaderKeyDown}`);

		this._register(Event.filter(onHeaderKeyDown, e => e.keyCode === KeyCode.Enter || e.keyCode === KeyCode.Space, eventDisposables)(() => this.setExpanded(!this.isExpanded()), null));

		this._register(Event.filter(onHeaderKeyDown, e => e.keyCode === KeyCode.LeftArrow, eventDisposables)(() => this.setExpanded(false), null));

		this._register(Event.filter(onHeaderKeyDown, e => e.keyCode === KeyCode.RightArrow, eventDisposables)(() => this.setExpanded(true), null));

		this._register(Gesture.addTarget(this.header));

		const header = this.header;
		[EventType.CLICK, TouchEventType.Tap].forEach(eventType => {
			consoleObservableLogger.debug('>>> Entering render()');
			this._register(addDisposableListener(header, eventType, e => {
				if (!e.defaultPrevented) {
					this.setExpanded(!this.isExpanded());
				}
			consoleObservableLogger.debug('<<< Exiting render()');
			}));
		});

		this.body = append(this.element, $('.pane-body'));

		// Only render the body if it will be visible
		// Otherwise, render it when the pane is expanded
		if (!this._bodyRendered && this.isExpanded()) {
			this.renderBody(this.body);
			this._bodyRendered = true;
		}

		consoleObservableLogger.debug(`render(): this._bodyRendered → ${this._bodyRendered}`);
		if (!this.isExpanded()) {
			this.body.remove();
		}
	}

	layout(size: number): void {
		const headerSize = this.headerSize;

		const width = this._orientation === Orientation.VERTICAL ? this.orthogonalSize : size;
		const height = this._orientation === Orientation.VERTICAL ? size - headerSize : this.orthogonalSize - headerSize;

		if (this.isExpanded()) {
			consoleObservableLogger.debug(`>>> Entering layout(size=${size})`);
			this.body.classList.toggle('wide', width >= 600);
			this.layoutBody(height, width);
			this.expandedSize = size;
			consoleObservableLogger.debug(`layout(size=${size}): this.expandedSize → ${this.expandedSize}`);
		}
		consoleObservableLogger.debug(`>>> Entering layout(height=${height},width=${width})`);
		consoleObservableLogger.debug(`<<< Exiting layout(height=${height},width=${width})`);
	}

	style(styles: IPaneStyles): void {
		this.styles = styles;

		consoleObservableLogger.debug(`style(styles=${styles}): this.styles → ${this.styles}`);
		if (!this.header) {
			consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
			consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
			return;
		}

		this.updateHeader();
	}

	protected updateHeader(): void {
		if (!this.header) {
			consoleObservableLogger.debug('>>> Entering updateHeader()');
			consoleObservableLogger.debug('<<< Exiting updateHeader()');
			return;
		}
		const expanded = !this.headerVisible || this.isExpanded();
		consoleObservableLogger.debug(`updateHeader(): expanded → ${expanded}`);

		if (this.collapsible) {
			this.header.setAttribute('tabindex', '0');
			this.header.setAttribute('role', 'button');
		} else {
			this.header.removeAttribute('tabindex');
			this.header.removeAttribute('role');
		}

		this.header.classList.toggle('hidden', !this.headerVisible);
		this.header.classList.toggle('expanded', expanded);
		this.header.classList.toggle('not-collapsible', !this.collapsible);
		this.header.setAttribute('aria-expanded', String(expanded));

		this.header.style.color = this.collapsible ? this.styles.headerForeground ?? '' : '';
		this.header.style.backgroundColor = (this.collapsible ? this.styles.headerBackground : 'transparent') ?? '';
		this.header.style.borderTop = this.styles.headerBorder && this.orientation === Orientation.VERTICAL ? `1px solid ${this.styles.headerBorder}` : '';
		this.element.style.borderLeft = this.styles.leftBorder && this.orientation === Orientation.HORIZONTAL ? `1px solid ${this.styles.leftBorder}` : '';
	}

	protected abstract renderHeader(container: HTMLElement): void;
	protected abstract renderBody(container: HTMLElement): void;
	protected abstract layoutBody(height: number, width: number): void;
}

interface IDndContext {
	draggable: PaneDraggable | null;
}

class PaneDraggable extends Disposable {

	private static readonly DefaultDragOverBackgroundColor = new Color(new RGBA(128, 128, 128, 0.5));

	private dragOverCounter = 0; // see https://github.com/microsoft/vscode/issues/14470

	private _onDidDrop = this._register(new Emitter<{ from: Pane; to: Pane }>());
	readonly onDidDrop = this._onDidDrop.event;

	constructor(private pane: Pane, private dnd: IPaneDndController, private context: IDndContext) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(Pane=${Pane},IPaneDndController=${IPaneDndController},IDndContext=${IDndContext})`);

		pane.draggableElement!.draggable = true;
		this._register(addDisposableListener(pane.draggableElement!, 'dragstart', e => this.onDragStart(e)));
		this._register(addDisposableListener(pane.dropTargetElement, 'dragenter', e => this.onDragEnter(e)));
		this._register(addDisposableListener(pane.dropTargetElement, 'dragleave', e => this.onDragLeave(e)));
		this._register(addDisposableListener(pane.dropTargetElement, 'dragend', e => this.onDragEnd(e)));
		this._register(addDisposableListener(pane.dropTargetElement, 'drop', e => this.onDrop(e)));
	}

	private onDragStart(e: DragEvent): void {
		if (!this.dnd.canDrag(this.pane) || !e.dataTransfer) {
			consoleObservableLogger.debug(`>>> Entering onDragStart(e=${e})`);
			e.preventDefault();
			e.stopPropagation();
			consoleObservableLogger.debug(`<<< Exiting onDragStart(e=${e})`);
			return;
		}

		const label = this.pane.draggableElement?.textContent || '';
		consoleObservableLogger.debug(`onDragStart(e=${e}): label → ${label}`);

		e.dataTransfer.effectAllowed = 'move';

		if (isFirefox) {
			// Firefox: requires to set a text data transfer to get going
			e.dataTransfer?.setData(DataTransfers.TEXT, label);
		}

		applyDragImage(e, this.pane.element, label);

		this.context.draggable = this;
	}

	private onDragEnter(e: DragEvent): void {
		if (!this.context.draggable || this.context.draggable === this) {
			consoleObservableLogger.debug(`>>> Entering onDragEnter(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDragEnter(e=${e})`);
			return;
		}

		if (!this.dnd.canDrop(this.context.draggable.pane, this.pane)) {
			return;
		}

		this.dragOverCounter++;
		this.render();
	}

	private onDragLeave(e: DragEvent): void {
		if (!this.context.draggable || this.context.draggable === this) {
			consoleObservableLogger.debug(`>>> Entering onDragLeave(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDragLeave(e=${e})`);
			return;
		}

		if (!this.dnd.canDrop(this.context.draggable.pane, this.pane)) {
			return;
		}

		this.dragOverCounter--;

		if (this.dragOverCounter === 0) {
			this.render();
		}
	}

	private onDragEnd(e: DragEvent): void {
		if (!this.context.draggable) {
			consoleObservableLogger.debug(`>>> Entering onDragEnd(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDragEnd(e=${e})`);
			return;
		}

		this.dragOverCounter = 0;
		this.render();
		consoleObservableLogger.debug(`onDragEnd(e=${e}): this.dragOverCounter → ${this.dragOverCounter}`);
		this.context.draggable = null;
	}

	private onDrop(e: DragEvent): void {
		if (!this.context.draggable) {
			consoleObservableLogger.debug(`>>> Entering onDrop(e=${e})`);
			consoleObservableLogger.debug(`<<< Exiting onDrop(e=${e})`);
			return;
		}

		EventHelper.stop(e);

		this.dragOverCounter = 0;
		this.render();
		consoleObservableLogger.debug(`onDrop(e=${e}): this.dragOverCounter → ${this.dragOverCounter}`);

		if (this.dnd.canDrop(this.context.draggable.pane, this.pane) && this.context.draggable !== this) {
			this._onDidDrop.fire({ from: this.context.draggable.pane, to: this.pane });
		}

		this.context.draggable = null;
	}

	private render(): void {
		let backgroundColor: string | null = null;

		if (this.dragOverCounter > 0) {
			backgroundColor = this.pane.dropBackground ?? PaneDraggable.DefaultDragOverBackgroundColor.toString();
		}

		this.pane.dropTargetElement.style.backgroundColor = backgroundColor || '';
	}
}

export interface IPaneDndController {
	canDrag(pane: Pane): boolean;
	canDrop(pane: Pane, overPane: Pane): boolean;
}

export class DefaultPaneDndController implements IPaneDndController {

	canDrag(pane: Pane): boolean {
		consoleObservableLogger.debug(`>>> Entering canDrag(pane=${pane})`);
		consoleObservableLogger.debug(`<<< Exiting canDrag(pane=${pane})`);
		return true;
	}

	canDrop(pane: Pane, overPane: Pane): boolean {
		consoleObservableLogger.debug(`>>> Entering canDrop(pane=${pane},overPane=${overPane})`);
		consoleObservableLogger.debug(`<<< Exiting canDrop(pane=${pane},overPane=${overPane})`);
		return true;
	}
}

export interface IPaneViewOptions {
	dnd?: IPaneDndController;
	orientation?: Orientation;
}

interface IPaneItem {
	pane: Pane;
	disposable: IDisposable;
}

export class PaneView extends Disposable {

	private dnd: IPaneDndController | undefined;
	private dndContext: IDndContext = { draggable: null };
	readonly element: HTMLElement;
	private paneItems: IPaneItem[] = [];
	private orthogonalSize: number = 0;
	private size: number = 0;
	private splitview: SplitView;
	private animationTimer: number | undefined = undefined;

	private _onDidDrop = this._register(new Emitter<{ from: Pane; to: Pane }>());
	readonly onDidDrop: Event<{ from: Pane; to: Pane }> = this._onDidDrop.event;

	orientation: Orientation;
	private boundarySashes: IBoundarySashes | undefined;
	readonly onDidSashChange: Event<number>;
	readonly onDidSashReset: Event<number>;
	readonly onDidScroll: Event<ScrollEvent>;

	constructor(container: HTMLElement, options: IPaneViewOptions = {}) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},options=${options})`);

		this.dnd = options.dnd;
		this.orientation = options.orientation ?? Orientation.VERTICAL;
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.dnd → ${this.dnd}`);
		this.element = append(container, $('.monaco-pane-view'));
		this.splitview = this._register(new SplitView(this.element, { orientation: this.orientation }));
		this.onDidSashReset = this.splitview.onDidSashReset;
		this.onDidSashChange = this.splitview.onDidSashChange;
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.orientation → ${this.orientation}`);
		this.onDidScroll = this.splitview.onDidScroll;

		const eventDisposables = this._register(new DisposableStore());
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): eventDisposables → ${eventDisposables}`);
		const onKeyDown = this._register(new DomEmitter(this.element, 'keydown'));
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): onKeyDown → ${onKeyDown}`);
		const onHeaderKeyDown = Event.map(Event.filter(onKeyDown.event, e => isHTMLElement(e.target) && e.target.classList.contains('pane-header'), eventDisposables), e => new StandardKeyboardEvent(e), eventDisposables);
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): onHeaderKeyDown → ${onHeaderKeyDown}`);

		this._register(Event.filter(onHeaderKeyDown, e => e.keyCode === KeyCode.UpArrow, eventDisposables)(() => this.focusPrevious()));
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.onDidSashReset → ${this.onDidSashReset}`);
		this._register(Event.filter(onHeaderKeyDown, e => e.keyCode === KeyCode.DownArrow, eventDisposables)(() => this.focusNext()));
		consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},options=${options})`);
	}

	addPane(pane: Pane, size: number, index = this.splitview.length): void {
		const disposables = new DisposableStore();
		consoleObservableLogger.debug(`addPane(pane=${pane},size=${size},index=${index}): disposables → ${disposables}`);
		pane.onDidChangeExpansionState(this.setupAnimation, this, disposables);

		const paneItem = { pane: pane, disposable: disposables };
		this.paneItems.splice(index, 0, paneItem);
		pane.orientation = this.orientation;
		consoleObservableLogger.debug(`addPane(pane=${pane},size=${size},index=${index}): pane.orientation → ${pane.orientation}`);
		consoleObservableLogger.debug(`addPane(pane=${pane},size=${size},index=${index}): pane.orthogonalSize → ${pane.orthogonalSize}`);
		pane.orthogonalSize = this.orthogonalSize;
		this.splitview.addView(pane, size, index);

		if (this.dnd) {
			consoleObservableLogger.debug(`>>> Entering addPane(pane=${pane},size=${size},index=${index})`);
			const draggable = new PaneDraggable(pane, this.dnd, this.dndContext);
			disposables.add(draggable);
			consoleObservableLogger.debug(`addPane(pane=${pane},size=${size},index=${index}): draggable → ${draggable}`);
			disposables.add(draggable.onDidDrop(this._onDidDrop.fire, this._onDidDrop));
			consoleObservableLogger.debug(`<<< Exiting addPane(pane=${pane},size=${size},index=${index})`);
		}
	}

	removePane(pane: Pane): void {
		const index = this.paneItems.findIndex(item => item.pane === pane);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering removePane(pane=${pane})`);
			return;
		}

		this.splitview.removeView(index, pane.isExpanded() ? Sizing.Distribute : undefined);
		const paneItem = this.paneItems.splice(index, 1)[0];
		paneItem.disposable.dispose();
		consoleObservableLogger.debug(`removePane(pane=${pane}): paneItem → ${paneItem}`);
	}

	movePane(from: Pane, to: Pane): void {
		const fromIndex = this.paneItems.findIndex(item => item.pane === from);
		consoleObservableLogger.debug(`movePane(from=${from},to=${to}): fromIndex → ${fromIndex}`);
		const toIndex = this.paneItems.findIndex(item => item.pane === to);
		consoleObservableLogger.debug(`movePane(from=${from},to=${to}): toIndex → ${toIndex}`);

		if (fromIndex === -1 || toIndex === -1) {
			consoleObservableLogger.debug(`>>> Entering movePane(from=${from},to=${to})`);
			consoleObservableLogger.debug(`<<< Exiting movePane(from=${from},to=${to})`);
			return;
		}

		const [paneItem] = this.paneItems.splice(fromIndex, 1);
		this.paneItems.splice(toIndex, 0, paneItem);

		this.splitview.moveView(fromIndex, toIndex);
	}

	resizePane(pane: Pane, size: number): void {
		const index = this.paneItems.findIndex(item => item.pane === pane);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering resizePane(pane=${pane},size=${size})`);
			consoleObservableLogger.debug(`<<< Exiting resizePane(pane=${pane},size=${size})`);
			return;
		}

		this.splitview.resizeView(index, size);
	}

	getPaneSize(pane: Pane): number {
		const index = this.paneItems.findIndex(item => item.pane === pane);

		if (index === -1) {
			consoleObservableLogger.debug(`>>> Entering getPaneSize(pane=${pane})`);
		consoleObservableLogger.debug(`<<< Exiting getPaneSize(pane=${pane})`);
			return -1;
		}

		return this.splitview.getViewSize(index);
	}

	layout(height: number, width: number): void {
		this.orthogonalSize = this.orientation === Orientation.VERTICAL ? width : height;
		this.size = this.orientation === Orientation.HORIZONTAL ? width : height;

		for (const paneItem of this.paneItems) {
			paneItem.pane.orthogonalSize = this.orthogonalSize;
		}

		this.splitview.layout(this.size);
	}

	setBoundarySashes(sashes: IBoundarySashes) {
		consoleObservableLogger.debug(`>>> Entering setBoundarySashes(sashes=${sashes})`);
		this.boundarySashes = sashes;
		this.updateSplitviewOrthogonalSashes(sashes);
	}

	private updateSplitviewOrthogonalSashes(sashes: IBoundarySashes | undefined) {
		consoleObservableLogger.debug(`>>> Entering updateSplitviewOrthogonalSashes(sashes=${sashes})`);
		if (this.orientation === Orientation.VERTICAL) {
			this.splitview.orthogonalStartSash = sashes?.left;
			this.splitview.orthogonalEndSash = sashes?.right;
		} else {
			this.splitview.orthogonalEndSash = sashes?.bottom;
			consoleObservableLogger.debug(`<<< Exiting updateSplitviewOrthogonalSashes(sashes=${sashes})`);
		}
	}

	flipOrientation(height: number, width: number): void {
		this.orientation = this.orientation === Orientation.VERTICAL ? Orientation.HORIZONTAL : Orientation.VERTICAL;
		const paneSizes = this.paneItems.map(pane => this.getPaneSize(pane.pane));
		consoleObservableLogger.debug(`flipOrientation(height=${height},width=${width}): paneSizes → ${paneSizes}`);

		this.splitview.dispose();
		clearNode(this.element);

		this.splitview = this._register(new SplitView(this.element, { orientation: this.orientation }));
		this.updateSplitviewOrthogonalSashes(this.boundarySashes);

		const newOrthogonalSize = this.orientation === Orientation.VERTICAL ? width : height;
		const newSize = this.orientation === Orientation.HORIZONTAL ? width : height;

		this.paneItems.forEach((pane, index) => {
			consoleObservableLogger.debug(`>>> Entering flipOrientation(height=${height},width=${width})`);
			pane.pane.orthogonalSize = newOrthogonalSize;
			pane.pane.orientation = this.orientation;

			const viewSize = this.size === 0 ? 0 : (newSize * paneSizes[index]) / this.size;
			consoleObservableLogger.debug(`flipOrientation(height=${height},width=${width}): viewSize → ${viewSize}`);
			this.splitview.addView(pane.pane, viewSize, index);
		});

		this.size = newSize;
		this.orthogonalSize = newOrthogonalSize;
		consoleObservableLogger.debug(`flipOrientation(height=${height},width=${width}): this.size → ${this.size}`);

		this.splitview.layout(this.size);
		consoleObservableLogger.debug(`flipOrientation(height=${height},width=${width}): this.orthogonalSize → ${this.orthogonalSize}`);
	}

	private setupAnimation(): void {
		if (typeof this.animationTimer === 'number') {
			consoleObservableLogger.debug('>>> Entering setupAnimation()');
			consoleObservableLogger.debug('<<< Exiting setupAnimation()');
			getWindow(this.element).clearTimeout(this.animationTimer);
		}

		this.element.classList.add('animated');

		this.animationTimer = getWindow(this.element).setTimeout(() => {
			this.animationTimer = undefined;
			this.element.classList.remove('animated');
			consoleObservableLogger.debug(`setupAnimation(): this.animationTimer → ${this.animationTimer}`);
		}, 200);
	}

	private getPaneHeaderElements(): HTMLElement[] {
		consoleObservableLogger.debug('>>> Entering getPaneHeaderElements()');
		// eslint-disable-next-line no-restricted-syntax
		consoleObservableLogger.debug('<<< Exiting getPaneHeaderElements()');
		return [...this.element.querySelectorAll('.pane-header')] as HTMLElement[];
	}

	private focusPrevious(): void {
		const headers = this.getPaneHeaderElements();
		consoleObservableLogger.debug(`focusPrevious(): headers → ${headers}`);
		const index = headers.indexOf(this.element.ownerDocument.activeElement as HTMLElement);

		if (index === -1) {
			consoleObservableLogger.debug('>>> Entering focusPrevious()');
			consoleObservableLogger.debug('<<< Exiting focusPrevious()');
			return;
		}

		headers[Math.max(index - 1, 0)].focus();
	}

	private focusNext(): void {
		const headers = this.getPaneHeaderElements();
		consoleObservableLogger.debug(`focusNext(): headers → ${headers}`);
		const index = headers.indexOf(this.element.ownerDocument.activeElement as HTMLElement);

		if (index === -1) {
			consoleObservableLogger.debug('>>> Entering focusNext()');
			consoleObservableLogger.debug('<<< Exiting focusNext()');
			return;
		}

		headers[Math.min(index + 1, headers.length - 1)].focus();
	}

	override dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		super.dispose();

		this.paneItems.forEach(i => i.disposable.dispose());
		consoleObservableLogger.debug('<<< Exiting dispose()');
	}
}
