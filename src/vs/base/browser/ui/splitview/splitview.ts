/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $, addDisposableListener, append, getWindow, scheduleAtNextAnimationFrame } from '../../dom.js';
import { DomEmitter } from '../../event.js';
import { ISashEvent as IBaseSashEvent, Orientation, Sash, SashState } from '../sash/sash.js';
import { SmoothScrollableElement } from '../scrollbar/scrollableElement.js';
import { pushToEnd, pushToStart, range } from '../../../common/arrays.js';
import { Color } from '../../../common/color.js';
import { Emitter, Event } from '../../../common/event.js';
import { combinedDisposable, Disposable, dispose, IDisposable, toDisposable } from '../../../common/lifecycle.js';
import { clamp } from '../../../common/numbers.js';
import { Scrollable, ScrollbarVisibility, ScrollEvent } from '../../../common/scrollable.js';
import * as types from '../../../common/types.js';
import './splitview.css';
consoleObservableLogger = new ConsoleObservableLogger();
export { Orientation } from '../sash/sash.js';

export interface ISplitViewStyles {
	readonly separatorBorder: Color;
}

const defaultStyles: ISplitViewStyles = {
	separatorBorder: Color.transparent
};

export const enum LayoutPriority {
	Normal,
	Low,
	High
}

/**
 * The interface to implement for views within a {@link SplitView}.
 *
 * An optional {@link TLayoutContext layout context type} may be used in order to
 * pass along layout contextual data from the {@link SplitView.layout} method down
 * to each view's {@link IView.layout} calls.
 */
export interface IView<TLayoutContext = undefined> {

	/**
	 * The DOM element for this view.
	 */
	readonly element: HTMLElement;

	/**
	 * A minimum size for this view.
	 *
	 * @remarks If none, set it to `0`.
	 */
	readonly minimumSize: number;

	/**
	 * A maximum size for this view.
	 *
	 * @remarks If none, set it to `Number.POSITIVE_INFINITY`.
	 */
	readonly maximumSize: number;

	/**
	 * The priority of the view when the {@link SplitView.resize layout} algorithm
	 * runs. Views with higher priority will be resized first.
	 *
	 * @remarks Only used when `proportionalLayout` is false.
	 */
	readonly priority?: LayoutPriority;

	/**
	 * If the {@link SplitView} supports {@link ISplitViewOptions.proportionalLayout proportional layout},
	 * this property allows for finer control over the proportional layout algorithm, per view.
	 *
	 * @defaultValue `true`
	 */
	readonly proportionalLayout?: boolean;

	/**
	 * Whether the view will snap whenever the user reaches its minimum size or
	 * attempts to grow it beyond the minimum size.
	 *
	 * @defaultValue `false`
	 */
	readonly snap?: boolean;

	/**
	 * View instances are supposed to fire the {@link IView.onDidChange} event whenever
	 * any of the constraint properties have changed:
	 *
	 * - {@link IView.minimumSize}
	 * - {@link IView.maximumSize}
	 * - {@link IView.priority}
	 * - {@link IView.snap}
	 *
	 * The SplitView will relayout whenever that happens. The event can optionally emit
	 * the view's preferred size for that relayout.
	 */
	readonly onDidChange: Event<number | undefined>;

	/**
	 * This will be called by the {@link SplitView} during layout. A view meant to
	 * pass along the layout information down to its descendants.
	 *
	 * @param size The size of this view, in pixels.
	 * @param offset The offset of this view, relative to the start of the {@link SplitView}.
	 * @param context The optional {@link IView layout context} passed to {@link SplitView.layout}.
	 */
	layout(size: number, offset: number, context: TLayoutContext | undefined): void;

	/**
	 * This will be called by the {@link SplitView} whenever this view is made
	 * visible or hidden.
	 *
	 * @param visible Whether the view becomes visible.
	 */
	setVisible?(visible: boolean): void;
}

/**
 * A descriptor for a {@link SplitView} instance.
 */
export interface ISplitViewDescriptor<TLayoutContext = undefined, TView extends IView<TLayoutContext> = IView<TLayoutContext>> {

	/**
	 * The layout size of the {@link SplitView}.
	 */
	readonly size: number;

	/**
	 * Descriptors for each {@link IView view}.
	 */
	readonly views: {

		/**
		 * Whether the {@link IView view} is visible.
		 *
		 * @defaultValue `true`
		 */
		readonly visible?: boolean;

		/**
		 * The size of the {@link IView view}.
		 *
		 * @defaultValue `true`
		 */
		readonly size: number;

		/**
		 * The size of the {@link IView view}.
		 *
		 * @defaultValue `true`
		 */
		readonly view: TView;
	}[];
}

export interface ISplitViewOptions<TLayoutContext = undefined, TView extends IView<TLayoutContext> = IView<TLayoutContext>> {

	/**
	 * Which axis the views align on.
	 *
	 * @defaultValue `Orientation.VERTICAL`
	 */
	readonly orientation?: Orientation;

	/**
	 * Styles overriding the {@link defaultStyles default ones}.
	 */
	readonly styles?: ISplitViewStyles;

	/**
	 * Make Alt-drag the default drag operation.
	 */
	readonly inverseAltBehavior?: boolean;

	/**
	 * Resize each view proportionally when resizing the SplitView.
	 *
	 * @defaultValue `true`
	 */
	readonly proportionalLayout?: boolean;

	/**
	 * An initial description of this {@link SplitView} instance, allowing
	 * to initialze all views within the ctor.
	 */
	readonly descriptor?: ISplitViewDescriptor<TLayoutContext, TView>;

	/**
	 * The scrollbar visibility setting for whenever the views within
	 * the {@link SplitView} overflow.
	 */
	readonly scrollbarVisibility?: ScrollbarVisibility;

	/**
	 * Override the orthogonal size of sashes.
	 */
	readonly getSashOrthogonalSize?: () => number;
}

interface ISashEvent {
	readonly sash: Sash;
	readonly start: number;
	readonly current: number;
	readonly alt: boolean;
}

type ViewItemSize = number | { cachedVisibleSize: number };

abstract class ViewItem<TLayoutContext, TView extends IView<TLayoutContext>> {

	private _size: number;
	set size(size: number) {
		consoleObservableLogger.debug(`>>> Entering size(size=${size})`);
		consoleObservableLogger.debug(`size(size=${size}): this._size → ${this._size}`);
		this._size = size;
	}

	get size(): number {
		return this._size;
	}

	private _cachedVisibleSize: number | undefined = undefined;
	get cachedVisibleSize(): number | undefined { return this._cachedVisibleSize; }

	get visible(): boolean {
		return typeof this._cachedVisibleSize === 'undefined';
	}

	setVisible(visible: boolean, size?: number): void {
		if (visible === this.visible) {
			consoleObservableLogger.debug(`>>> Entering setVisible(visible=${visible},size=${size})`);
			consoleObservableLogger.debug(`<<< Exiting setVisible(visible=${visible},size=${size})`);
			return;
		}

		if (visible) {
			this.size = clamp(this._cachedVisibleSize!, this.viewMinimumSize, this.viewMaximumSize);
			this._cachedVisibleSize = undefined;
		} else {
			consoleObservableLogger.debug(`setVisible(visible=${visible},size=${size}): this._cachedVisibleSize → ${this._cachedVisibleSize}`);
			this._cachedVisibleSize = typeof size === 'number' ? size : this.size;
			this.size = 0;
		}

		consoleObservableLogger.debug(`setVisible(visible=${visible},size=${size}): this.size → ${this.size}`);
		this.container.classList.toggle('visible', visible);

		try {
			this.view.setVisible?.(visible);
		} catch (e) {
			console.error('Splitview: Failed to set visible view');
			console.error(e);
		}
	}

	get minimumSize(): number { return this.visible ? this.view.minimumSize : 0; }
	get viewMinimumSize(): number { return this.view.minimumSize; }

	get maximumSize(): number { return this.visible ? this.view.maximumSize : 0; }
	get viewMaximumSize(): number { return this.view.maximumSize; }

	get priority(): LayoutPriority | undefined { return this.view.priority; }
	get proportionalLayout(): boolean { return this.view.proportionalLayout ?? true; }
	get snap(): boolean { return !!this.view.snap; }

	set enabled(enabled: boolean) {
		consoleObservableLogger.debug(`>>> Entering enabled(enabled=${enabled})`);
		this.container.style.pointerEvents = enabled ? '' : 'none';
		consoleObservableLogger.debug(`<<< Exiting enabled(enabled=${enabled})`);
	}

	constructor(
		protected container: HTMLElement,
		readonly view: TView,
		size: ViewItemSize,
		private disposable: IDisposable
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},view=${view},size=${size},disposable=${disposable})`);
		if (typeof size === 'number') {
			this._size = size;
			this._cachedVisibleSize = undefined;
			consoleObservableLogger.debug(`constructor(container=${container},view=${view},size=${size},disposable=${disposable}): this._size → ${this._size}`);
			container.classList.add('visible');
		} else {
			consoleObservableLogger.debug(`constructor(container=${container},view=${view},size=${size},disposable=${disposable}): this._cachedVisibleSize → ${this._cachedVisibleSize}`);
			this._size = 0;
			this._cachedVisibleSize = size.cachedVisibleSize;
			consoleObservableLogger.debug(`<<< Exiting constructor(container=${container},view=${view},size=${size},disposable=${disposable})`);
		}
	}

	layout(offset: number, layoutContext: TLayoutContext | undefined): void {
		this.layoutContainer(offset);

		try {
			this.view.layout(this.size, offset, layoutContext);
		} catch (e) {
			consoleObservableLogger.debug(`>>> Entering layout(offset=${offset},layoutContext=${layoutContext})`);
			console.error('Splitview: Failed to layout view');
			console.error(e);
			consoleObservableLogger.debug(`<<< Exiting layout(offset=${offset},layoutContext=${layoutContext})`);
		}
		consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): this.size → ${this.size}`);
		consoleObservableLogger.debug(`>>> Entering layout(size=${size},layoutContext=${layoutContext})`);
		consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): this.layoutContext → ${this.layoutContext}`);
		consoleObservableLogger.debug(`<<< Exiting layout(size=${size},layoutContext=${layoutContext})`);
	}

	abstract layoutContainer(offset: number): void;

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this.disposable.dispose();
		consoleObservableLogger.debug('<<< Exiting dispose()');
		consoleObservableLogger.debug(`>>> Entering layoutContainer(offset=${offset})`);
		consoleObservableLogger.debug(`<<< Exiting layoutContainer(offset=${offset})`);
	}
}

class VerticalViewItem<TLayoutContext, TView extends IView<TLayoutContext>> extends ViewItem<TLayoutContext, TView> {

	layoutContainer(offset: number): void {
		this.container.style.top = `${offset}px`;
		this.container.style.height = `${this.size}px`;
	}
}

class HorizontalViewItem<TLayoutContext, TView extends IView<TLayoutContext>> extends ViewItem<TLayoutContext, TView> {

	layoutContainer(offset: number): void {
		this.container.style.left = `${offset}px`;
		this.container.style.width = `${this.size}px`;
	}
}

interface ISashItem {
	sash: Sash;
	disposable: IDisposable;
}

interface ISashDragSnapState {
	readonly index: number;
	readonly limitDelta: number;
	readonly size: number;
}

interface ISashDragState {
	index: number;
	start: number;
	current: number;
	sizes: number[];
	minDelta: number;
	maxDelta: number;
	alt: boolean;
	snapBefore: ISashDragSnapState | undefined;
	snapAfter: ISashDragSnapState | undefined;
	disposable: IDisposable;
}

enum State {
	Idle,
	Busy
}

/**
 * When adding or removing views, uniformly distribute the entire split view space among
 * all views.
 */
export type DistributeSizing = { type: 'distribute' };

/**
 * When adding a view, make space for it by reducing the size of another view,
 * indexed by the provided `index`.
 */
export type SplitSizing = { type: 'split'; index: number };

/**
 * When adding a view, use DistributeSizing when all pre-existing views are
 * distributed evenly, otherwise use SplitSizing.
 */
export type AutoSizing = { type: 'auto'; index: number };

/**
 * When adding or removing views, assume the view is invisible.
 */
export type InvisibleSizing = { type: 'invisible'; cachedVisibleSize: number };

/**
 * When adding or removing views, the sizing provides fine grained
 * control over how other views get resized.
 */
export type Sizing = DistributeSizing | SplitSizing | AutoSizing | InvisibleSizing;

export namespace Sizing {

	/**
	 * When adding or removing views, distribute the delta space among
	 * all other views.
	 */
	export const Distribute: DistributeSizing = { type: 'distribute' };

	/**
	 * When adding or removing views, split the delta space with another
	 * specific view, indexed by the provided `index`.
	 */
	export function Split(index: number): SplitSizing { return { type: 'split', index }; }

	/**
	 * When adding a view, use DistributeSizing when all pre-existing views are
	 * distributed evenly, otherwise use SplitSizing.
	 */
	export function Auto(index: number): AutoSizing { return { type: 'auto', index }; }

	/**
	 * When adding or removing views, assume the view is invisible.
	 */
	export function Invisible(cachedVisibleSize: number): InvisibleSizing { return { type: 'invisible', cachedVisibleSize }; }
}

/**
 * The {@link SplitView} is the UI component which implements a one dimensional
 * flex-like layout algorithm for a collection of {@link IView} instances, which
 * are essentially HTMLElement instances with the following size constraints:
 *
 * - {@link IView.minimumSize}
 * - {@link IView.maximumSize}
 * - {@link IView.priority}
 * - {@link IView.snap}
 *
 * In case the SplitView doesn't have enough size to fit all views, it will overflow
 * its content with a scrollbar.
 *
 * In between each pair of views there will be a {@link Sash} allowing the user
 * to resize the views, making sure the constraints are respected.
 *
 * An optional {@link TLayoutContext layout context type} may be used in order to
 * pass along layout contextual data from the {@link SplitView.layout} method down
 * to each view's {@link IView.layout} calls.
 *
 * Features:
 * - Flex-like layout algorithm
 * - Snap support
 * - Orthogonal sash support, for corner sashes
 * - View hide/show support
 * - View swap/move support
 * - Alt key modifier behavior, macOS style
 */
export class SplitView<TLayoutContext = undefined, TView extends IView<TLayoutContext> = IView<TLayoutContext>> extends Disposable {

	/**
	 * This {@link SplitView}'s orientation.
	 */
	readonly orientation: Orientation;

	/**
	 * The DOM element representing this {@link SplitView}.
	 */
	readonly el: HTMLElement;

	private sashContainer: HTMLElement;
	private viewContainer: HTMLElement;
	private scrollable: Scrollable;
	private scrollableElement: SmoothScrollableElement;
	private size = 0;
	private layoutContext: TLayoutContext | undefined;
	private _contentSize = 0;
	private proportions: (number | undefined)[] | undefined = undefined;
	private viewItems: ViewItem<TLayoutContext, TView>[] = [];
	sashItems: ISashItem[] = []; // used in tests
	private sashDragState: ISashDragState | undefined;
	private state: State = State.Idle;
	private inverseAltBehavior: boolean;
	private proportionalLayout: boolean;
	private readonly getSashOrthogonalSize: { (): number } | undefined;

	private _onDidSashChange = this._register(new Emitter<number>());
	private _onDidSashReset = this._register(new Emitter<number>());
	private _orthogonalStartSash: Sash | undefined;
	private _orthogonalEndSash: Sash | undefined;
	private _startSnappingEnabled = true;
	private _endSnappingEnabled = true;

	/**
	 * The sum of all views' sizes.
	 */
	get contentSize(): number { return this._contentSize; }

	/**
	 * Fires whenever the user resizes a {@link Sash sash}.
	 */
	readonly onDidSashChange = this._onDidSashChange.event;

	/**
	 * Fires whenever the user double clicks a {@link Sash sash}.
	 */
	readonly onDidSashReset = this._onDidSashReset.event;

	/**
	 * Fires whenever the split view is scrolled.
	 */
	readonly onDidScroll: Event<ScrollEvent>;

	/**
	 * The amount of views in this {@link SplitView}.
	 */
	get length(): number {
		return this.viewItems.length;
	}

	/**
	 * The minimum size of this {@link SplitView}.
	 */
	get minimumSize(): number {
		return this.viewItems.reduce((r, item) => r + item.minimumSize, 0);
	}

	/**
	 * The maximum size of this {@link SplitView}.
	 */
	get maximumSize(): number {
		return this.length === 0 ? Number.POSITIVE_INFINITY : this.viewItems.reduce((r, item) => r + item.maximumSize, 0);
	}

	get orthogonalStartSash(): Sash | undefined { return this._orthogonalStartSash; }
	get orthogonalEndSash(): Sash | undefined { return this._orthogonalEndSash; }
	get startSnappingEnabled(): boolean { return this._startSnappingEnabled; }
	get endSnappingEnabled(): boolean { return this._endSnappingEnabled; }

	/**
	 * A reference to a sash, perpendicular to all sashes in this {@link SplitView},
	 * located at the left- or top-most side of the SplitView.
	 * Corner sashes will be created automatically at the intersections.
	 */
	set orthogonalStartSash(sash: Sash | undefined) {
		consoleObservableLogger.debug(`>>> Entering orthogonalStartSash(sash=${sash})`);
		for (const sashItem of this.sashItems) {
			sashItem.sash.orthogonalStartSash = sash;
		}

		this._orthogonalStartSash = sash;
		consoleObservableLogger.debug(`orthogonalStartSash(sash=${sash}): this._orthogonalStartSash → ${this._orthogonalStartSash}`);
	}

	/**
	 * A reference to a sash, perpendicular to all sashes in this {@link SplitView},
	 * located at the right- or bottom-most side of the SplitView.
	 * Corner sashes will be created automatically at the intersections.
	 */
	set orthogonalEndSash(sash: Sash | undefined) {
		consoleObservableLogger.debug(`>>> Entering orthogonalEndSash(sash=${sash})`);
		for (const sashItem of this.sashItems) {
			sashItem.sash.orthogonalEndSash = sash;
		}

		this._orthogonalEndSash = sash;
		consoleObservableLogger.debug(`orthogonalEndSash(sash=${sash}): this._orthogonalEndSash → ${this._orthogonalEndSash}`);
	}

	/**
	 * The internal sashes within this {@link SplitView}.
	 */
	get sashes(): readonly Sash[] {
		return this.sashItems.map(s => s.sash);
	}

	/**
	 * Enable/disable snapping at the beginning of this {@link SplitView}.
	 */
	set startSnappingEnabled(startSnappingEnabled: boolean) {
		if (this._startSnappingEnabled === startSnappingEnabled) {
			return;
		}

		this._startSnappingEnabled = startSnappingEnabled;
		this.updateSashEnablement();
	}

	/**
	 * Enable/disable snapping at the end of this {@link SplitView}.
	 */
	set endSnappingEnabled(endSnappingEnabled: boolean) {
		if (this._endSnappingEnabled === endSnappingEnabled) {
			return;
		}

		this._endSnappingEnabled = endSnappingEnabled;
		this.updateSashEnablement();
	}

	/**
	 * Create a new {@link SplitView} instance.
	 */
	constructor(container: HTMLElement, options: ISplitViewOptions<TLayoutContext, TView> = {}) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(container=${container},options=${options})`);

		this.orientation = options.orientation ?? Orientation.VERTICAL;
		this.inverseAltBehavior = options.inverseAltBehavior ?? false;
		this.proportionalLayout = options.proportionalLayout ?? true;
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.orientation → ${this.orientation}`);
		this.getSashOrthogonalSize = options.getSashOrthogonalSize;

		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.inverseAltBehavior → ${this.inverseAltBehavior}`);
		this.el = document.createElement('div');
		this.el.classList.add('monaco-split-view2');
		this.el.classList.add(this.orientation === Orientation.VERTICAL ? 'vertical' : 'horizontal');
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.proportionalLayout → ${this.proportionalLayout}`);
		container.appendChild(this.el);

		this.sashContainer = append(this.el, $('.sash-container'));
		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.getSashOrthogonalSize → ${this.getSashOrthogonalSize}`);
		this.viewContainer = $('.split-view-container');

		this.scrollable = this._register(new Scrollable({
			forceIntegerValues: true,
			smoothScrollDuration: 125,
			scheduleAtNextAnimationFrame: callback => scheduleAtNextAnimationFrame(getWindow(this.el), callback),
		}));
		this.scrollableElement = this._register(new SmoothScrollableElement(this.viewContainer, {
			vertical: this.orientation === Orientation.VERTICAL ? (options.scrollbarVisibility ?? ScrollbarVisibility.Auto) : ScrollbarVisibility.Hidden,
			horizontal: this.orientation === Orientation.HORIZONTAL ? (options.scrollbarVisibility ?? ScrollbarVisibility.Auto) : ScrollbarVisibility.Hidden
		}, this.scrollable));

		// https://github.com/microsoft/vscode/issues/157737
		const onDidScrollViewContainer = this._register(new DomEmitter(this.viewContainer, 'scroll')).event;
		this._register(onDidScrollViewContainer(_ => {
			const position = this.scrollableElement.getScrollPosition();
			const scrollLeft = Math.abs(this.viewContainer.scrollLeft - position.scrollLeft) <= 1 ? undefined : this.viewContainer.scrollLeft;
			const scrollTop = Math.abs(this.viewContainer.scrollTop - position.scrollTop) <= 1 ? undefined : this.viewContainer.scrollTop;

			if (scrollLeft !== undefined || scrollTop !== undefined) {
				consoleObservableLogger.debug(`constructor(container=${container},options=${options}): onDidScrollViewContainer → ${onDidScrollViewContainer}`);
				consoleObservableLogger.debug(`constructor(container=${container},options=${options}): position → ${position}`);
				this.scrollableElement.setScrollPosition({ scrollLeft, scrollTop });
			}
		}));

		consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.onDidScroll → ${this.onDidScroll}`);
		this.onDidScroll = this.scrollableElement.onScroll;
		this._register(this.onDidScroll(e => {
			if (e.scrollTopChanged) {
				this.viewContainer.scrollTop = e.scrollTop;
			}

			if (e.scrollLeftChanged) {
				this.viewContainer.scrollLeft = e.scrollLeft;
			}
		}));

		append(this.el, this.scrollableElement.getDomNode());

		this.style(options.styles || defaultStyles);

		// We have an existing set of view, add them now
		if (options.descriptor) {
			this.size = options.descriptor.size;
			options.descriptor.views.forEach((viewDescriptor, index) => {
				consoleObservableLogger.debug(`constructor(container=${container},options=${options}): this.size → ${this.size}`);
				const sizing = types.isUndefined(viewDescriptor.visible) || viewDescriptor.visible ? viewDescriptor.size : { type: 'invisible', cachedVisibleSize: viewDescriptor.size } satisfies InvisibleSizing;
				consoleObservableLogger.debug(`constructor(container=${container},options=${options}): sizing → ${sizing}`);

				const view = viewDescriptor.view;
				this.doAddView(view, sizing, index, true);
			});

			// Initialize content size and proportions for first layout
			this._contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);
			this.saveProportions();
		}
	}

	style(styles: ISplitViewStyles): void {
		if (styles.separatorBorder.isTransparent()) {
			consoleObservableLogger.debug(`>>> Entering style(styles=${styles})`);
			this.el.classList.remove('separator-border');
			consoleObservableLogger.debug(`<<< Exiting style(styles=${styles})`);
			this.el.style.removeProperty('--separator-border');
		} else {
			this.el.classList.add('separator-border');
			this.el.style.setProperty('--separator-border', styles.separatorBorder.toString());
		}
	}

	/**
	 * Add a {@link IView view} to this {@link SplitView}.
	 *
	 * @param view The view to add.
	 * @param size Either a fixed size, or a dynamic {@link Sizing} strategy.
	 * @param index The index to insert the view on.
	 * @param skipLayout Whether layout should be skipped.
	 */
	addView(view: TView, size: number | Sizing, index = this.viewItems.length, skipLayout?: boolean): void {
		consoleObservableLogger.debug(`>>> Entering addView(view=${view},size=${size},index=${index},skipLayout=${skipLayout})`);
		this.doAddView(view, size, index, skipLayout);
		consoleObservableLogger.debug(`<<< Exiting addView(view=${view},size=${size},index=${index},skipLayout=${skipLayout})`);
	}

	/**
	 * Remove a {@link IView view} from this {@link SplitView}.
	 *
	 * @param index The index where the {@link IView view} is located.
	 * @param sizing Whether to distribute other {@link IView view}'s sizes.
	 */
	removeView(index: number, sizing?: Sizing): TView {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering removeView(index=${index},sizing=${sizing})`);
			consoleObservableLogger.debug(`<<< Exiting removeView(index=${index},sizing=${sizing})`);
			throw new Error('Index out of bounds');
		}

		if (this.state !== State.Idle) {
			throw new Error('Cant modify splitview');
		}

		this.state = State.Busy;
		consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): this.state → ${this.state}`);

		try {
			if (sizing?.type === 'auto') {
				if (this.areViewsDistributed()) {
					sizing = { type: 'distribute' };
				} else {
					sizing = { type: 'split', index: sizing.index };
				}
			}

			consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): sizing → ${sizing}`);
			// Save referene view, in case of `split` sizing
			const referenceViewItem = sizing?.type === 'split' ? this.viewItems[sizing.index] : undefined;
			consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): referenceViewItem → ${referenceViewItem}`);

			// Remove view
			const viewItemToRemove = this.viewItems.splice(index, 1)[0];
			consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): viewItemToRemove → ${viewItemToRemove}`);

			// Resize reference view, in case of `split` sizing
			if (referenceViewItem) {
				referenceViewItem.size += viewItemToRemove.size;
			}

			// Remove sash
			if (this.viewItems.length >= 1) {
				const sashIndex = Math.max(index - 1, 0);
				consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): sashIndex → ${sashIndex}`);
				const sashItem = this.sashItems.splice(sashIndex, 1)[0];
				consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): sashItem → ${sashItem}`);
				sashItem.disposable.dispose();
			}

			this.relayout();

			if (sizing?.type === 'distribute') {
				this.distributeViewSizes();
			}

			const result = viewItemToRemove.view;
			consoleObservableLogger.debug(`removeView(index=${index},sizing=${sizing}): result → ${result}`);
			viewItemToRemove.dispose();
			consoleObservableLogger.debug(`>>> Entering moveView(from=${from},to=${to})`);
			return result;

		} finally {
			this.state = State.Idle;
		}
	}

	removeAllViews(): TView[] {
		if (this.state !== State.Idle) {
			consoleObservableLogger.debug('>>> Entering removeAllViews()');
			consoleObservableLogger.debug('<<< Exiting removeAllViews()');
			throw new Error('Cant modify splitview');
		}

		this.state = State.Busy;
		consoleObservableLogger.debug(`removeAllViews(): this.state → ${this.state}`);

		try {
			const viewItems = this.viewItems.splice(0, this.viewItems.length);
			consoleObservableLogger.debug(`removeAllViews(): viewItems → ${viewItems}`);

			for (const viewItem of viewItems) {
				viewItem.dispose();
			}

			const sashItems = this.sashItems.splice(0, this.sashItems.length);
			consoleObservableLogger.debug(`removeAllViews(): sashItems → ${sashItems}`);

			for (const sashItem of sashItems) {
				sashItem.disposable.dispose();
			}

			this.relayout();
			return viewItems.map(i => i.view);

		} finally {
			this.state = State.Idle;
		}
	}

	/**
	 * Move a {@link IView view} to a different index.
	 *
	 * @param from The source index.
	 * @param to The target index.
	 */
	moveView(from: number, to: number): void {
		if (this.state !== State.Idle) {
			throw new Error('Cant modify splitview');
		}

		const cachedVisibleSize = this.getViewCachedVisibleSize(from);
		const sizing = typeof cachedVisibleSize === 'undefined' ? this.getViewSize(from) : Sizing.Invisible(cachedVisibleSize);
		const view = this.removeView(from);
		this.addView(view, sizing, to);
	}


	/**
	 * Swap two {@link IView views}.
	 *
	 * @param from The source index.
	 * @param to The target index.
	 */
	swapViews(from: number, to: number): void {
		if (this.state !== State.Idle) {
			consoleObservableLogger.debug(`>>> Entering swapViews(from=${from},to=${to})`);
			consoleObservableLogger.debug(`<<< Exiting swapViews(from=${from},to=${to})`);
			throw new Error('Cant modify splitview');
		}

		if (from > to) {
			return this.swapViews(to, from);
		}

		const fromSize = this.getViewSize(from);
		consoleObservableLogger.debug(`swapViews(from=${from},to=${to}): fromSize → ${fromSize}`);
		const toSize = this.getViewSize(to);
		consoleObservableLogger.debug(`swapViews(from=${from},to=${to}): toSize → ${toSize}`);
		const toView = this.removeView(to);
		consoleObservableLogger.debug(`swapViews(from=${from},to=${to}): toView → ${toView}`);
		const fromView = this.removeView(from);
		consoleObservableLogger.debug(`swapViews(from=${from},to=${to}): fromView → ${fromView}`);

		this.addView(toView, fromSize, from);
		this.addView(fromView, toSize, to);
	}

	/**
	 * Returns whether the {@link IView view} is visible.
	 *
	 * @param index The {@link IView view} index.
	 */
	isViewVisible(index: number): boolean {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering isViewVisible(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting isViewVisible(index=${index})`);
			throw new Error('Index out of bounds');
		}

		const viewItem = this.viewItems[index];
		return viewItem.visible;
	}

	/**
	 * Set a {@link IView view}'s visibility.
	 *
	 * @param index The {@link IView view} index.
	 * @param visible Whether the {@link IView view} should be visible.
	 */
	setViewVisible(index: number, visible: boolean): void {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering setViewVisible(index=${index},visible=${visible})`);
			consoleObservableLogger.debug(`<<< Exiting setViewVisible(index=${index},visible=${visible})`);
			throw new Error('Index out of bounds');
		}

		const viewItem = this.viewItems[index];
		consoleObservableLogger.debug(`setViewVisible(index=${index},visible=${visible}): viewItem → ${viewItem}`);
		viewItem.setVisible(visible);

		this.distributeEmptySpace(index);
		this.layoutViews();
		this.saveProportions();
	}

	/**
	 * Returns the {@link IView view}'s size previously to being hidden.
	 *
	 * @param index The {@link IView view} index.
	 */
	getViewCachedVisibleSize(index: number): number | undefined {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering getViewCachedVisibleSize(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting getViewCachedVisibleSize(index=${index})`);
			throw new Error('Index out of bounds');
		}

		const viewItem = this.viewItems[index];
		return viewItem.cachedVisibleSize;
	}

	/**
	 * Layout the {@link SplitView}.
	 *
	 * @param size The entire size of the {@link SplitView}.
	 * @param layoutContext An optional layout context to pass along to {@link IView views}.
	 */
	layout(size: number, layoutContext?: TLayoutContext): void {
		const previousSize = Math.max(this.size, this._contentSize);
		consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): previousSize → ${previousSize}`);
		this.size = size;
		this.layoutContext = layoutContext;

		if (!this.proportions) {
			const indexes = range(this.viewItems.length);
			consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): indexes → ${indexes}`);
			const lowPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.Low);
			const highPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.High);
			consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): lowPriorityIndexes → ${lowPriorityIndexes}`);
			consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): highPriorityIndexes → ${highPriorityIndexes}`);

			this.resize(this.viewItems.length - 1, size - previousSize, undefined, lowPriorityIndexes, highPriorityIndexes);
		} else {
			let total = 0;
			consoleObservableLogger.debug(`layout(size=${size},layoutContext=${layoutContext}): total → ${total}`);

			for (let i = 0; i < this.viewItems.length; i++) {
				const item = this.viewItems[i];
				const proportion = this.proportions[i];

				if (typeof proportion === 'number') {
					total += proportion;
				} else {
					size -= item.size;
				}
			}

			for (let i = 0; i < this.viewItems.length; i++) {
				const item = this.viewItems[i];
				const proportion = this.proportions[i];

				if (typeof proportion === 'number' && total > 0) {
					item.size = clamp(Math.round(proportion * size / total), item.minimumSize, item.maximumSize);
				}
			}
		}

		this.distributeEmptySpace();
		this.layoutViews();
	}

	private saveProportions(): void {
		if (this.proportionalLayout && this._contentSize > 0) {
			consoleObservableLogger.debug('>>> Entering saveProportions()');
			this.proportions = this.viewItems.map(v => v.proportionalLayout && v.visible ? v.size / this._contentSize : undefined);
			consoleObservableLogger.debug('<<< Exiting saveProportions()');
		}
	}

	private onSashStart({ sash, start, alt }: ISashEvent): void {
		for (const item of this.viewItems) {
			consoleObservableLogger.debug('>>> Entering onSashStart()');
			consoleObservableLogger.debug('<<< Exiting onSashStart()');
			item.enabled = false;
		}

		const index = this.sashItems.findIndex(item => item.sash === sash);

		// This way, we can press Alt while we resize a sash, macOS style!
		const disposable = combinedDisposable(
			addDisposableListener(this.el.ownerDocument.body, 'keydown', e => resetSashDragState(this.sashDragState!.current, e.altKey)),
			addDisposableListener(this.el.ownerDocument.body, 'keyup', () => resetSashDragState(this.sashDragState!.current, false))
		);

		const resetSashDragState = (start: number, alt: boolean) => {
			consoleObservableLogger.debug(`>>> Entering resetSashDragState(start=${start},alt=${alt})`);
			const sizes = this.viewItems.map(i => i.size);
			let minDelta = Number.NEGATIVE_INFINITY;
			consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): sizes → ${sizes}`);
			let maxDelta = Number.POSITIVE_INFINITY;

			if (this.inverseAltBehavior) {
				alt = !alt;
			}

			if (alt) {
				// When we're using the last sash with Alt, we're resizing
				// the view to the left/up, instead of right/down as usual
				// Thus, we must do the inverse of the usual
				const isLastSash = index === this.sashItems.length - 1;

				if (isLastSash) {
					const viewItem = this.viewItems[index];
					minDelta = (viewItem.minimumSize - viewItem.size) / 2;
					maxDelta = (viewItem.maximumSize - viewItem.size) / 2;
				} else {
					const viewItem = this.viewItems[index + 1];
					minDelta = (viewItem.size - viewItem.maximumSize) / 2;
					maxDelta = (viewItem.size - viewItem.minimumSize) / 2;
				}
			}

			let snapBefore: ISashDragSnapState | undefined;
			let snapAfter: ISashDragSnapState | undefined;

			if (!alt) {
				const upIndexes = range(index, -1);
				const downIndexes = range(index + 1, this.viewItems.length);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): downIndexes → ${downIndexes}`);
				const minDeltaUp = upIndexes.reduce((r, i) => r + (this.viewItems[i].minimumSize - sizes[i]), 0);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): minDeltaUp → ${minDeltaUp}`);
				const maxDeltaUp = upIndexes.reduce((r, i) => r + (this.viewItems[i].viewMaximumSize - sizes[i]), 0);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): maxDeltaUp → ${maxDeltaUp}`);
				const maxDeltaDown = downIndexes.length === 0 ? Number.POSITIVE_INFINITY : downIndexes.reduce((r, i) => r + (sizes[i] - this.viewItems[i].minimumSize), 0);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): maxDeltaDown → ${maxDeltaDown}`);
				const minDeltaDown = downIndexes.length === 0 ? Number.NEGATIVE_INFINITY : downIndexes.reduce((r, i) => r + (sizes[i] - this.viewItems[i].viewMaximumSize), 0);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): minDeltaDown → ${minDeltaDown}`);
				const minDelta = Math.max(minDeltaUp, minDeltaDown);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): minDelta → ${minDelta}`);
				const maxDelta = Math.min(maxDeltaDown, maxDeltaUp);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): maxDelta → ${maxDelta}`);
				const snapBeforeIndex = this.findFirstSnapIndex(upIndexes);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): snapBeforeIndex → ${snapBeforeIndex}`);
				const snapAfterIndex = this.findFirstSnapIndex(downIndexes);
				consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): snapAfterIndex → ${snapAfterIndex}`);

				if (typeof snapBeforeIndex === 'number') {
					const viewItem = this.viewItems[snapBeforeIndex];
					const halfSize = Math.floor(viewItem.viewMinimumSize / 2);

					snapBefore = {
						index: snapBeforeIndex,
						limitDelta: viewItem.visible ? minDelta - halfSize : minDelta + halfSize,
						size: viewItem.size
					};
				}

				if (typeof snapAfterIndex === 'number') {
					const viewItem = this.viewItems[snapAfterIndex];
					const halfSize = Math.floor(viewItem.viewMinimumSize / 2);
					consoleObservableLogger.debug(`resetSashDragState(start=${start},alt=${alt}): halfSize → ${halfSize}`);

					snapAfter = {
						index: snapAfterIndex,
						limitDelta: viewItem.visible ? maxDelta + halfSize : maxDelta - halfSize,
						size: viewItem.size
					};
				}
			}

			this.sashDragState = { start, current: start, index, sizes, minDelta, maxDelta, alt, snapBefore, snapAfter, disposable };
			consoleObservableLogger.debug(`<<< Exiting resetSashDragState(start=${start},alt=${alt})`);
		};

		consoleObservableLogger.debug(`onSashStart(): this.sashDragState → ${this.sashDragState}`);
		resetSashDragState(start, alt);
	}

	private onSashChange({ current }: ISashEvent): void {
		const { index, start, sizes, alt, minDelta, maxDelta, snapBefore, snapAfter } = this.sashDragState!;
		this.sashDragState!.current = current;

		const delta = current - start;
		const newDelta = this.resize(index, delta, sizes, undefined, undefined, minDelta, maxDelta, snapBefore, snapAfter);
		consoleObservableLogger.debug(`onSashChange(): newDelta → ${newDelta}`);

		if (alt) {
			consoleObservableLogger.debug('>>> Entering onSashChange()');
			const isLastSash = index === this.sashItems.length - 1;
			const newSizes = this.viewItems.map(i => i.size);
			consoleObservableLogger.debug(`onSashChange(): newSizes → ${newSizes}`);
			const viewItemIndex = isLastSash ? index : index + 1;
			const viewItem = this.viewItems[viewItemIndex];
			const newMinDelta = viewItem.size - viewItem.maximumSize;
			const newMaxDelta = viewItem.size - viewItem.minimumSize;
			const resizeIndex = isLastSash ? index - 1 : index + 1;

			consoleObservableLogger.debug('<<< Exiting onSashChange()');
			this.resize(resizeIndex, -newDelta, newSizes, undefined, undefined, newMinDelta, newMaxDelta);
		}

		this.distributeEmptySpace();
		this.layoutViews();
	}

	private onSashEnd(index: number): void {
		this._onDidSashChange.fire(index);
		this.sashDragState!.disposable.dispose();
		this.saveProportions();

		for (const item of this.viewItems) {
			consoleObservableLogger.debug(`>>> Entering onSashEnd(index=${index})`);
			item.enabled = true;
			consoleObservableLogger.debug(`<<< Exiting onSashEnd(index=${index})`);
		}
	}

	private onViewChange(item: ViewItem<TLayoutContext, TView>, size: number | undefined): void {
		const index = this.viewItems.indexOf(item);

		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering onViewChange(item=${item},size=${size})`);
			consoleObservableLogger.debug(`<<< Exiting onViewChange(item=${item},size=${size})`);
			return;
		}

		size = typeof size === 'number' ? size : item.size;
		size = clamp(size, item.minimumSize, item.maximumSize);

		if (this.inverseAltBehavior && index > 0) {
			// In this case, we want the view to grow or shrink both sides equally
			// so we just resize the "left" side by half and let `resize` do the clamping magic
			this.resize(index - 1, Math.floor((item.size - size) / 2));
			this.distributeEmptySpace();
			this.layoutViews();
		} else {
			item.size = size;
			consoleObservableLogger.debug(`onViewChange(item=${item},size=${size}): item.size → ${item.size}`);
			this.relayout([index], undefined);
		}
	}

	/**
	 * Resize a {@link IView view} within the {@link SplitView}.
	 *
	 * @param index The {@link IView view} index.
	 * @param size The {@link IView view} size.
	 */
	resizeView(index: number, size: number): void {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering resizeView(index=${index},size=${size})`);
			consoleObservableLogger.debug(`<<< Exiting resizeView(index=${index},size=${size})`);
			return;
		}

		if (this.state !== State.Idle) {
			throw new Error('Cant modify splitview');
		}

		this.state = State.Busy;
		consoleObservableLogger.debug(`resizeView(index=${index},size=${size}): this.state → ${this.state}`);

		try {
			const indexes = range(this.viewItems.length).filter(i => i !== index);
			consoleObservableLogger.debug(`resizeView(index=${index},size=${size}): indexes → ${indexes}`);
			const lowPriorityIndexes = [...indexes.filter(i => this.viewItems[i].priority === LayoutPriority.Low), index];
			consoleObservableLogger.debug(`resizeView(index=${index},size=${size}): lowPriorityIndexes → ${lowPriorityIndexes}`);
			const highPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.High);
			consoleObservableLogger.debug(`resizeView(index=${index},size=${size}): highPriorityIndexes → ${highPriorityIndexes}`);

			const item = this.viewItems[index];
			size = Math.round(size);
			size = clamp(size, item.minimumSize, Math.min(item.maximumSize, this.size));

			item.size = size;
			consoleObservableLogger.debug(`resizeView(index=${index},size=${size}): item.size → ${item.size}`);
			this.relayout(lowPriorityIndexes, highPriorityIndexes);
		} finally {
			this.state = State.Idle;
		}
	}

	/**
	 * Returns whether all other {@link IView views} are at their minimum size.
	 */
	isViewExpanded(index: number): boolean {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering isViewExpanded(index=${index})`);
			consoleObservableLogger.debug(`<<< Exiting isViewExpanded(index=${index})`);
			return false;
		}

		for (const item of this.viewItems) {
			if (item !== this.viewItems[index] && item.size > item.minimumSize) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Distribute the entire {@link SplitView} size among all {@link IView views}.
	 */
	distributeViewSizes(): void {
		const flexibleViewItems: ViewItem<TLayoutContext, TView>[] = [];
		let flexibleSize = 0;

		for (const item of this.viewItems) {
			consoleObservableLogger.debug('>>> Entering distributeViewSizes()');
			if (item.maximumSize - item.minimumSize > 0) {
				flexibleViewItems.push(item);
				flexibleSize += item.size;
			consoleObservableLogger.debug('<<< Exiting distributeViewSizes()');
			}
		}

		const size = Math.floor(flexibleSize / flexibleViewItems.length);

		for (const item of flexibleViewItems) {
			item.size = clamp(size, item.minimumSize, item.maximumSize);
		}

		const indexes = range(this.viewItems.length);
		consoleObservableLogger.debug(`distributeViewSizes(): indexes → ${indexes}`);
		const lowPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.Low);
		consoleObservableLogger.debug(`distributeViewSizes(): lowPriorityIndexes → ${lowPriorityIndexes}`);
		const highPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.High);
		consoleObservableLogger.debug(`distributeViewSizes(): highPriorityIndexes → ${highPriorityIndexes}`);

		this.relayout(lowPriorityIndexes, highPriorityIndexes);
	}

	/**
	 * Returns the size of a {@link IView view}.
	 */
	getViewSize(index: number): number {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering getViewSize(index=${index})`);
		consoleObservableLogger.debug(`<<< Exiting getViewSize(index=${index})`);
			return -1;
		}

		return this.viewItems[index].size;
	}

	private doAddView(view: TView, size: number | Sizing, index = this.viewItems.length, skipLayout?: boolean): void {
		if (this.state !== State.Idle) {
			consoleObservableLogger.debug(`>>> Entering doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout})`);
			consoleObservableLogger.debug(`<<< Exiting doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout})`);
			throw new Error('Cant modify splitview');
		}

		this.state = State.Busy;
		consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): this.state → ${this.state}`);

		try {
			// Add view
			const container = $('.split-view-view');
			consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): container → ${container}`);

			if (index === this.viewItems.length) {
				this.viewContainer.appendChild(container);
			} else {
				this.viewContainer.insertBefore(container, this.viewContainer.children.item(index));
			}

			const onChangeDisposable = view.onDidChange(size => this.onViewChange(item, size));
			const containerDisposable = toDisposable(() => container.remove());
			consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): containerDisposable → ${containerDisposable}`);
			const disposable = combinedDisposable(onChangeDisposable, containerDisposable);

			let viewSize: ViewItemSize;

			if (typeof size === 'number') {
				viewSize = size;
			} else {
				if (size.type === 'auto') {
					if (this.areViewsDistributed()) {
						size = { type: 'distribute' };
					} else {
						size = { type: 'split', index: size.index };
					}
				}

				if (size.type === 'split') {
					viewSize = this.getViewSize(size.index) / 2;
				} else if (size.type === 'invisible') {
					viewSize = { cachedVisibleSize: size.cachedVisibleSize };
				} else {
					viewSize = view.minimumSize;
				}
			}

			const item = this.orientation === Orientation.VERTICAL
				? new VerticalViewItem(container, view, viewSize, disposable)
				: new HorizontalViewItem(container, view, viewSize, disposable);

			this.viewItems.splice(index, 0, item);

			// Add sash
			if (this.viewItems.length > 1) {
				const opts = { orthogonalStartSash: this.orthogonalStartSash, orthogonalEndSash: this.orthogonalEndSash };

				const sash = this.orientation === Orientation.VERTICAL
					? new Sash(this.sashContainer, { getHorizontalSashTop: s => this.getSashPosition(s), getHorizontalSashWidth: this.getSashOrthogonalSize }, { ...opts, orientation: Orientation.HORIZONTAL })
					: new Sash(this.sashContainer, { getVerticalSashLeft: s => this.getSashPosition(s), getVerticalSashHeight: this.getSashOrthogonalSize }, { ...opts, orientation: Orientation.VERTICAL });

				const sashEventMapper = this.orientation === Orientation.VERTICAL
					? (e: IBaseSashEvent) => ({ sash, start: e.startY, current: e.currentY, alt: e.altKey })
					: (e: IBaseSashEvent) => ({ sash, start: e.startX, current: e.currentX, alt: e.altKey });

				const onStart = Event.map(sash.onDidStart, sashEventMapper);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onStart → ${onStart}`);
				const onStartDisposable = onStart(this.onSashStart, this);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onStartDisposable → ${onStartDisposable}`);
				const onChange = Event.map(sash.onDidChange, sashEventMapper);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onChange → ${onChange}`);
				const onChangeDisposable = onChange(this.onSashChange, this);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onChangeDisposable → ${onChangeDisposable}`);
				const onEnd = Event.map(sash.onDidEnd, () => this.sashItems.findIndex(item => item.sash === sash));
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onEnd → ${onEnd}`);
				const onEndDisposable = onEnd(this.onSashEnd, this);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onEndDisposable → ${onEndDisposable}`);

				const onDidResetDisposable = sash.onDidReset(() => {
					const index = this.sashItems.findIndex(item => item.sash === sash);
					const upIndexes = range(index, -1);
					const downIndexes = range(index + 1, this.viewItems.length);
					consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): downIndexes → ${downIndexes}`);
					const snapBeforeIndex = this.findFirstSnapIndex(upIndexes);
					consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): snapBeforeIndex → ${snapBeforeIndex}`);
					const snapAfterIndex = this.findFirstSnapIndex(downIndexes);
					consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): snapAfterIndex → ${snapAfterIndex}`);

					if (typeof snapBeforeIndex === 'number' && !this.viewItems[snapBeforeIndex].visible) {
						return;
					}

					if (typeof snapAfterIndex === 'number' && !this.viewItems[snapAfterIndex].visible) {
						return;
					}

					this._onDidSashReset.fire(index);
				});

				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): onDidResetDisposable → ${onDidResetDisposable}`);
				const disposable = combinedDisposable(onStartDisposable, onChangeDisposable, onEndDisposable, onDidResetDisposable, sash);
				consoleObservableLogger.debug(`doAddView(view=${view},size=${size},index=${index},skipLayout=${skipLayout}): disposable → ${disposable}`);
				const sashItem: ISashItem = { sash, disposable };

				this.sashItems.splice(index - 1, 0, sashItem);
			}

			container.appendChild(view.element);

			let highPriorityIndexes: number[] | undefined;

			if (typeof size !== 'number' && size.type === 'split') {
				highPriorityIndexes = [size.index];
			}

			if (!skipLayout) {
				this.relayout([index], highPriorityIndexes);
			}


			if (!skipLayout && typeof size !== 'number' && size.type === 'distribute') {
				this.distributeViewSizes();
			}

		} finally {
			this.state = State.Idle;
		}
	}

	private relayout(lowPriorityIndexes?: number[], highPriorityIndexes?: number[]): void {
		consoleObservableLogger.debug(`>>> Entering relayout(lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes})`);
		const contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);
		consoleObservableLogger.debug(`relayout(lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes}): contentSize → ${contentSize}`);

		this.resize(this.viewItems.length - 1, this.size - contentSize, undefined, lowPriorityIndexes, highPriorityIndexes);
		this.distributeEmptySpace();
		this.layoutViews();
		this.saveProportions();
		consoleObservableLogger.debug(`<<< Exiting relayout(lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes})`);
	}

	private resize(
		index: number,
		delta: number,
		sizes = this.viewItems.map(i => i.size),
		lowPriorityIndexes?: number[],
		highPriorityIndexes?: number[],
		overloadMinDelta: number = Number.NEGATIVE_INFINITY,
		overloadMaxDelta: number = Number.POSITIVE_INFINITY,
		snapBefore?: ISashDragSnapState,
		snapAfter?: ISashDragSnapState
	): number {
		if (index < 0 || index >= this.viewItems.length) {
			consoleObservableLogger.debug(`>>> Entering resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter})`);
			consoleObservableLogger.debug(`<<< Exiting resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter})`);
			return 0;
		}

		const upIndexes = range(index, -1);
		const downIndexes = range(index + 1, this.viewItems.length);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): downIndexes → ${downIndexes}`);

		if (highPriorityIndexes) {
			for (const index of highPriorityIndexes) {
				pushToStart(upIndexes, index);
				pushToStart(downIndexes, index);
			}
		}

		if (lowPriorityIndexes) {
			for (const index of lowPriorityIndexes) {
				pushToEnd(upIndexes, index);
				pushToEnd(downIndexes, index);
			}
		}

		const upItems = upIndexes.map(i => this.viewItems[i]);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): upItems → ${upItems}`);
		const upSizes = upIndexes.map(i => sizes[i]);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): upSizes → ${upSizes}`);

		const downItems = downIndexes.map(i => this.viewItems[i]);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): downItems → ${downItems}`);
		const downSizes = downIndexes.map(i => sizes[i]);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): downSizes → ${downSizes}`);

		const minDeltaUp = upIndexes.reduce((r, i) => r + (this.viewItems[i].minimumSize - sizes[i]), 0);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): minDeltaUp → ${minDeltaUp}`);
		const maxDeltaUp = upIndexes.reduce((r, i) => r + (this.viewItems[i].maximumSize - sizes[i]), 0);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): maxDeltaUp → ${maxDeltaUp}`);
		const maxDeltaDown = downIndexes.length === 0 ? Number.POSITIVE_INFINITY : downIndexes.reduce((r, i) => r + (sizes[i] - this.viewItems[i].minimumSize), 0);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): maxDeltaDown → ${maxDeltaDown}`);
		const minDeltaDown = downIndexes.length === 0 ? Number.NEGATIVE_INFINITY : downIndexes.reduce((r, i) => r + (sizes[i] - this.viewItems[i].maximumSize), 0);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): minDeltaDown → ${minDeltaDown}`);
		const minDelta = Math.max(minDeltaUp, minDeltaDown, overloadMinDelta);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): minDelta → ${minDelta}`);
		const maxDelta = Math.min(maxDeltaDown, maxDeltaUp, overloadMaxDelta);
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): maxDelta → ${maxDelta}`);

		let snapped = false;
		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): snapped → ${snapped}`);

		if (snapBefore) {
			const snapView = this.viewItems[snapBefore.index];
			const visible = delta >= snapBefore.limitDelta;
			snapped = visible !== snapView.visible;
			snapView.setVisible(visible, snapBefore.size);
		}

		if (!snapped && snapAfter) {
			const snapView = this.viewItems[snapAfter.index];
			consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): snapView → ${snapView}`);
			const visible = delta < snapAfter.limitDelta;
			snapped = visible !== snapView.visible;
			snapView.setVisible(visible, snapAfter.size);
		}

		if (snapped) {
			return this.resize(index, delta, sizes, lowPriorityIndexes, highPriorityIndexes, overloadMinDelta, overloadMaxDelta);
		}

		delta = clamp(delta, minDelta, maxDelta);

		consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): delta → ${delta}`);
		for (let i = 0, deltaUp = delta; i < upItems.length; i++) {
			const item = upItems[i];
			const size = clamp(upSizes[i] + deltaUp, item.minimumSize, item.maximumSize);
			const viewDelta = size - upSizes[i];

			deltaUp -= viewDelta;
			item.size = size;
			consoleObservableLogger.debug(`resize(index=${index},delta=${delta},sizes=${sizes},lowPriorityIndexes=${lowPriorityIndexes},highPriorityIndexes=${highPriorityIndexes},overloadMinDelta=${overloadMinDelta},overloadMaxDelta=${overloadMaxDelta},snapBefore=${snapBefore},snapAfter=${snapAfter}): item.size → ${item.size}`);
		}

		for (let i = 0, deltaDown = delta; i < downItems.length; i++) {
			const item = downItems[i];
			const size = clamp(downSizes[i] - deltaDown, item.minimumSize, item.maximumSize);
			const viewDelta = size - downSizes[i];

			deltaDown += viewDelta;
			item.size = size;
		}

		return delta;
	}

	private distributeEmptySpace(lowPriorityIndex?: number): void {
		const contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);
		consoleObservableLogger.debug(`distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex}): contentSize → ${contentSize}`);
		let emptyDelta = this.size - contentSize;

		const indexes = range(this.viewItems.length - 1, -1);
		consoleObservableLogger.debug(`distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex}): indexes → ${indexes}`);
		const lowPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.Low);
		consoleObservableLogger.debug(`distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex}): lowPriorityIndexes → ${lowPriorityIndexes}`);
		const highPriorityIndexes = indexes.filter(i => this.viewItems[i].priority === LayoutPriority.High);
		consoleObservableLogger.debug(`distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex}): highPriorityIndexes → ${highPriorityIndexes}`);

		for (const index of highPriorityIndexes) {
			consoleObservableLogger.debug(`>>> Entering distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex})`);
			pushToStart(indexes, index);
		}

		for (const index of lowPriorityIndexes) {
			pushToEnd(indexes, index);
		}

		if (typeof lowPriorityIndex === 'number') {
			pushToEnd(indexes, lowPriorityIndex);
		}

		for (let i = 0; emptyDelta !== 0 && i < indexes.length; i++) {
			const item = this.viewItems[indexes[i]];
			const size = clamp(item.size + emptyDelta, item.minimumSize, item.maximumSize);
			const viewDelta = size - item.size;

			emptyDelta -= viewDelta;
			item.size = size;
			consoleObservableLogger.debug(`distributeEmptySpace(lowPriorityIndex=${lowPriorityIndex}): item.size → ${item.size}`);
		}
	}

	private layoutViews(): void {
		// Save new content size
		this._contentSize = this.viewItems.reduce((r, i) => r + i.size, 0);

		// Layout views
		let offset = 0;

		for (const viewItem of this.viewItems) {
			consoleObservableLogger.debug('>>> Entering layoutViews()');
			viewItem.layout(offset, this.layoutContext);
			consoleObservableLogger.debug('<<< Exiting layoutViews()');
			offset += viewItem.size;
		}

		// Layout sashes
		this.sashItems.forEach(item => item.sash.layout());
		this.updateSashEnablement();
		this.updateScrollableElement();
	}

	private updateScrollableElement(): void {
		if (this.orientation === Orientation.VERTICAL) {
			consoleObservableLogger.debug('>>> Entering updateScrollableElement()');
			this.scrollableElement.setScrollDimensions({
				height: this.size,
				scrollHeight: this._contentSize
			});
		} else {
			this.scrollableElement.setScrollDimensions({
				width: this.size,
				scrollWidth: this._contentSize
			});
		}
	}

	private updateSashEnablement(): void {
		let previous = false;
		consoleObservableLogger.debug(`updateSashEnablement(): previous → ${previous}`);
		const collapsesDown = this.viewItems.map(i => previous = (i.size - i.minimumSize > 0) || previous);
		consoleObservableLogger.debug(`updateSashEnablement(): collapsesDown → ${collapsesDown}`);

		previous = false;
		const expandsDown = this.viewItems.map(i => previous = (i.maximumSize - i.size > 0) || previous);
		consoleObservableLogger.debug(`updateSashEnablement(): expandsDown → ${expandsDown}`);

		const reverseViews = [...this.viewItems].reverse();
		consoleObservableLogger.debug(`updateSashEnablement(): reverseViews → ${reverseViews}`);
		previous = false;
		const collapsesUp = reverseViews.map(i => previous = (i.size - i.minimumSize > 0) || previous).reverse();
		consoleObservableLogger.debug(`updateSashEnablement(): collapsesUp → ${collapsesUp}`);

		previous = false;
		const expandsUp = reverseViews.map(i => previous = (i.maximumSize - i.size > 0) || previous).reverse();
		consoleObservableLogger.debug(`updateSashEnablement(): expandsUp → ${expandsUp}`);

		let position = 0;
		for (let index = 0; index < this.sashItems.length; index++) {
			consoleObservableLogger.debug('>>> Entering updateSashEnablement()');
			const { sash } = this.sashItems[index];
			const viewItem = this.viewItems[index];
			position += viewItem.size;

			const min = !(collapsesDown[index] && expandsUp[index + 1]);
			consoleObservableLogger.debug(`updateSashEnablement(): min → ${min}`);
			const max = !(expandsDown[index] && collapsesUp[index + 1]);
			consoleObservableLogger.debug(`updateSashEnablement(): max → ${max}`);

			if (min && max) {
				const upIndexes = range(index, -1);
				const downIndexes = range(index + 1, this.viewItems.length);
				consoleObservableLogger.debug(`updateSashEnablement(): downIndexes → ${downIndexes}`);
				const snapBeforeIndex = this.findFirstSnapIndex(upIndexes);
				consoleObservableLogger.debug(`updateSashEnablement(): snapBeforeIndex → ${snapBeforeIndex}`);
				const snapAfterIndex = this.findFirstSnapIndex(downIndexes);
				consoleObservableLogger.debug(`updateSashEnablement(): snapAfterIndex → ${snapAfterIndex}`);

				const snappedBefore = typeof snapBeforeIndex === 'number' && !this.viewItems[snapBeforeIndex].visible;
				consoleObservableLogger.debug(`updateSashEnablement(): snappedBefore → ${snappedBefore}`);
				const snappedAfter = typeof snapAfterIndex === 'number' && !this.viewItems[snapAfterIndex].visible;
				consoleObservableLogger.debug(`updateSashEnablement(): snappedAfter → ${snappedAfter}`);

				if (snappedBefore && collapsesUp[index] && (position > 0 || this.startSnappingEnabled)) {
					sash.state = SashState.AtMinimum;
				} else if (snappedAfter && collapsesDown[index] && (position < this._contentSize || this.endSnappingEnabled)) {
					sash.state = SashState.AtMaximum;
				} else {
					sash.state = SashState.Disabled;
				}
			} else if (min && !max) {
				sash.state = SashState.AtMinimum;
			} else if (!min && max) {
				sash.state = SashState.AtMaximum;
			} else {
				sash.state = SashState.Enabled;
				consoleObservableLogger.debug('<<< Exiting updateSashEnablement()');
			}
		}
	}

	private getSashPosition(sash: Sash): number {
		let position = 0;

		for (let i = 0; i < this.sashItems.length; i++) {
			consoleObservableLogger.debug(`>>> Entering getSashPosition(sash=${sash})`);
			position += this.viewItems[i].size;

			if (this.sashItems[i].sash === sash) {
				return position;
			consoleObservableLogger.debug(`<<< Exiting getSashPosition(sash=${sash})`);
			}
		}

		return 0;
	}

	private findFirstSnapIndex(indexes: number[]): number | undefined {
		// visible views first
		for (const index of indexes) {
			consoleObservableLogger.debug(`>>> Entering findFirstSnapIndex(indexes=${indexes})`);
			const viewItem = this.viewItems[index];

			if (!viewItem.visible) {
				continue;
			}

			if (viewItem.snap) {
				return index;
			consoleObservableLogger.debug(`<<< Exiting findFirstSnapIndex(indexes=${indexes})`);
			}
		}

		// then, hidden views
		for (const index of indexes) {
			const viewItem = this.viewItems[index];

			if (viewItem.visible && viewItem.maximumSize - viewItem.minimumSize > 0) {
				return undefined;
			}

			if (!viewItem.visible && viewItem.snap) {
				return index;
			}
		}

		return undefined;
	}

	private areViewsDistributed() {
		consoleObservableLogger.debug('>>> Entering areViewsDistributed()');
		let min = undefined, max = undefined;

		consoleObservableLogger.debug(`areViewsDistributed(): min → ${min}`);
		for (const view of this.viewItems) {
			min = min === undefined ? view.size : Math.min(min, view.size);
			max = max === undefined ? view.size : Math.max(max, view.size);

			if (max - min > 2) {
				return false;
			}
		}

		consoleObservableLogger.debug('<<< Exiting areViewsDistributed()');
		return true;
	}

	override dispose(): void {
		this.sashDragState?.disposable.dispose();

		dispose(this.viewItems);
		this.viewItems = [];

		consoleObservableLogger.debug(`dispose(): this.viewItems → ${this.viewItems}`);
		this.sashItems.forEach(i => i.disposable.dispose());
		this.sashItems = [];

		consoleObservableLogger.debug(`dispose(): this.sashItems → ${this.sashItems}`);
		super.dispose();
	}
}
