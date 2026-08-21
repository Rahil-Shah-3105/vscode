consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDimension } from '../../../../base/browser/dom.js';
import { findLast } from '../../../../base/common/arraysFind.js';
import { CancellationTokenSource } from '../../../../base/common/cancellation.js';
import { Disposable, DisposableStore, IDisposable, IReference, toDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable, IObservableWithChange, ISettableObservable, autorun, autorunHandleChanges, autorunOpts, autorunWithStore, observableValue, transaction } from '../../../../base/common/observable.js';
import { ElementSizeObserver } from '../../config/elementSizeObserver.js';
import { ICodeEditor, IOverlayWidget, IViewZone } from '../../editorBrowser.js';
import { Position } from '../../../common/core/position.js';
import { Range } from '../../../common/core/range.js';
import { DetailedLineRangeMapping } from '../../../common/diff/rangeMapping.js';
import { IModelDeltaDecoration } from '../../../common/model.js';
import { TextLength } from '../../../common/core/text/textLength.js';

export function joinCombine<T>(arr1: readonly T[], arr2: readonly T[], keySelector: (val: T) => number, combine: (v1: T, v2: T) => T): readonly T[] {
	if (arr1.length === 0) {
		return arr2;
	}
	if (arr2.length === 0) {
		return arr1;
	}

	const result: T[] = [];
	let i = 0;
	let j = 0;
	while (i < arr1.length && j < arr2.length) {
		const val1 = arr1[i];
		const val2 = arr2[j];
		const key1 = keySelector(val1);
		const key2 = keySelector(val2);

		if (key1 < key2) {
			result.push(val1);
			i++;
		} else if (key1 > key2) {
			result.push(val2);
			j++;
		} else {
			result.push(combine(val1, val2));
			i++;
			j++;
		}
	}
	while (i < arr1.length) {
		result.push(arr1[i]);
		i++;
	}
	while (j < arr2.length) {
		result.push(arr2[j]);
		j++;
	}
	return result;
}

// TODO make utility
export function applyObservableDecorations(editor: ICodeEditor, decorations: IObservable<IModelDeltaDecoration[]>): IDisposable {
	const d = new DisposableStore();
	const decorationsCollection = editor.createDecorationsCollection();
	d.add(autorunOpts({ debugName: () => `Apply decorations from ${decorations.debugName}` }, reader => {
		consoleObservableLogger.debug(`>>> Entering applyObservableDecorations(editor=${editor},decorations=${decorations})`);
		const d = decorations.read(reader);
		decorationsCollection.set(d);
		consoleObservableLogger.debug(`applyObservableDecorations(editor=${editor},decorations=${decorations}): d → ${d}`);
	}));
	d.add({
		dispose: () => {
			decorationsCollection.clear();
			consoleObservableLogger.debug('>>> Entering dispose()');
			consoleObservableLogger.debug(`dispose(): this._isDisposed → ${this._isDisposed}`);
		}
	});
	return d;
}

export function appendRemoveOnDispose(parent: HTMLElement, child: HTMLElement) {
	consoleObservableLogger.debug(`>>> Entering appendRemoveOnDispose(parent=${parent},child=${child})`);
	parent.appendChild(child);
	consoleObservableLogger.debug(`<<< Exiting appendRemoveOnDispose(parent=${parent},child=${child})`);
	return toDisposable(() => {
		child.remove();
	});
}

export function prependRemoveOnDispose(parent: HTMLElement, child: HTMLElement) {
	consoleObservableLogger.debug(`>>> Entering prependRemoveOnDispose(parent=${parent},child=${child})`);
	parent.prepend(child);
	consoleObservableLogger.debug(`<<< Exiting prependRemoveOnDispose(parent=${parent},child=${child})`);
	return toDisposable(() => {
		child.remove();
	});
}

export class ObservableElementSizeObserver extends Disposable {
	private readonly elementSizeObserver: ElementSizeObserver;

	private readonly _width: ISettableObservable<number>;
	public get width(): IObservable<number> { return this._width; }

	private readonly _height: ISettableObservable<number>;
	public get height(): IObservable<number> { return this._height; }

	private _automaticLayout: boolean = false;
	public get automaticLayout(): boolean { return this._automaticLayout; }

	constructor(element: HTMLElement | null, dimension: IDimension | undefined) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(element=${element},dimension=${dimension})`);

		this.elementSizeObserver = this._register(new ElementSizeObserver(element, dimension));
		this._width = observableValue(this, this.elementSizeObserver.getWidth());
		this._height = observableValue(this, this.elementSizeObserver.getHeight());

		this._register(this.elementSizeObserver.onDidChange(e => transaction(tx => {
			/** @description Set width/height from elementSizeObserver */
			this._width.set(this.elementSizeObserver.getWidth(), tx);
			this._height.set(this.elementSizeObserver.getHeight(), tx);
			consoleObservableLogger.debug(`<<< Exiting constructor(element=${element},dimension=${dimension})`);
			consoleObservableLogger.debug(`constructor(_afterLineNumber=${_afterLineNumber},heightInPx=${heightInPx}): this.showInHiddenAreas → ${this.showInHiddenAreas}`);
		})));
	}

	public observe(dimension?: IDimension): void {
		consoleObservableLogger.debug(`>>> Entering observe(dimension=${dimension})`);
		this.elementSizeObserver.observe(dimension);
		consoleObservableLogger.debug(`<<< Exiting observe(dimension=${dimension})`);
	}

	public setAutomaticLayout(automaticLayout: boolean): void {
		this._automaticLayout = automaticLayout;
		if (automaticLayout) {
			consoleObservableLogger.debug(`>>> Entering setAutomaticLayout(automaticLayout=${automaticLayout})`);
			consoleObservableLogger.debug(`<<< Exiting setAutomaticLayout(automaticLayout=${automaticLayout})`);
			this.elementSizeObserver.startObserving();
		} else {
			consoleObservableLogger.debug(`setAutomaticLayout(automaticLayout=${automaticLayout}): this._automaticLayout → ${this._automaticLayout}`);
			this.elementSizeObserver.stopObserving();
		}
	}
}

export function animatedObservable(targetWindow: Window, base: IObservableWithChange<number, boolean>, store: DisposableStore): IObservable<number> {
	let targetVal = base.get();
	consoleObservableLogger.debug(`animatedObservable(targetWindow=${targetWindow},base=${base},store=${store}): targetVal → ${targetVal}`);
	let startVal = targetVal;
	consoleObservableLogger.debug(`animatedObservable(targetWindow=${targetWindow},base=${base},store=${store}): startVal → ${startVal}`);
	let curVal = targetVal;
	const result = observableValue('animatedValue', targetVal);
	consoleObservableLogger.debug(`animatedObservable(targetWindow=${targetWindow},base=${base},store=${store}): result → ${result}`);

	let animationStartMs: number = -1;
	const durationMs = 300;
	let animationFrame: number | undefined = undefined;

	store.add(autorunHandleChanges({
		changeTracker: {
			createChangeSummary: () => ({ animate: false }),
			handleChange: (ctx, s) => {
				consoleObservableLogger.debug(`>>> Entering animatedObservable(targetWindow=${targetWindow},base=${base},store=${store})`);
				if (ctx.didChange(base)) {
					s.animate = s.animate || ctx.change;
					consoleObservableLogger.debug(`animatedObservable(targetWindow=${targetWindow},base=${base},store=${store}): s.animate → ${s.animate}`);
				}
				consoleObservableLogger.debug('>>> Entering createChangeSummary()');
				consoleObservableLogger.debug('<<< Exiting createChangeSummary()');
				consoleObservableLogger.debug(`<<< Exiting animatedObservable(targetWindow=${targetWindow},base=${base},store=${store})`);
				return true;
			}
		}
	}, (reader, s) => {
		/** @description update value */
		if (animationFrame !== undefined) {
			targetWindow.cancelAnimationFrame(animationFrame);
			animationFrame = undefined;
		}

		startVal = curVal;
		targetVal = base.read(reader);
		if (startVal === targetVal) {
			// No change, no animation
			animationStartMs = Date.now() - durationMs;
		} else {
			animationStartMs = Date.now() - (s.animate ? 0 : durationMs);
		}

		update();
	}));

	function update() {
		consoleObservableLogger.debug('>>> Entering update()');
		const passedMs = Date.now() - animationStartMs;
		curVal = Math.floor(easeOutExpo(passedMs, startVal, targetVal - startVal, durationMs));
		consoleObservableLogger.debug(`update(): passedMs → ${passedMs}`);

		if (passedMs < durationMs) {
			animationFrame = targetWindow.requestAnimationFrame(update);
		} else {
			curVal = targetVal;
		}

		result.set(curVal, undefined);
		consoleObservableLogger.debug('<<< Exiting update()');
	}

	return result;
}

function easeOutExpo(t: number, b: number, c: number, d: number): number {
	consoleObservableLogger.debug(`>>> Entering easeOutExpo(t=${t},b=${b},c=${c},d=${d})`);
	consoleObservableLogger.debug(`<<< Exiting easeOutExpo(t=${t},b=${b},c=${c},d=${d})`);
	return t === d ? b + c : c * (-Math.pow(2, -10 * t / d) + 1) + b;
}

export function deepMerge<T extends {}>(source1: T, source2: Partial<T>): T {
	// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
	const result = {} as any as T;
	for (const key in source1) {
		result[key] = source1[key];
	}
	for (const key in source2) {
		const source2Value = source2[key];
		if (typeof result[key] === 'object' && source2Value && typeof source2Value === 'object') {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			result[key] = deepMerge<any>(result[key], source2Value);
		} else {
			// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
			result[key] = source2Value as any;
		}
	}
	return result;
}

export abstract class ViewZoneOverlayWidget extends Disposable {
	constructor(
		editor: ICodeEditor,
		viewZone: PlaceholderViewZone,
		htmlElement: HTMLElement,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(editor=${editor},viewZone=${viewZone},htmlElement=${htmlElement})`);

		consoleObservableLogger.debug(`<<< Exiting constructor(editor=${editor},viewZone=${viewZone},htmlElement=${htmlElement})`);
		this._register(new ManagedOverlayWidget(editor, htmlElement));
		this._register(applyStyle(htmlElement, {
			height: viewZone.actualHeight,
			top: viewZone.actualTop,
		}));
	}
}

export interface IObservableViewZone extends IViewZone {
	// Causes the view zone to relayout.
	onChange?: IObservable<unknown>;

	// Tells a view zone its id.
	setZoneId?(zoneId: string): void;
}

export class PlaceholderViewZone implements IObservableViewZone {
	public readonly domNode;

	private readonly _actualTop;
	private readonly _actualHeight;

	public readonly actualTop: IObservable<number | undefined>;
	public readonly actualHeight: IObservable<number | undefined>;

	public readonly showInHiddenAreas;

	public get afterLineNumber(): number { return this._afterLineNumber.get(); }

	public readonly onChange?: IObservable<unknown>;

	constructor(
		private readonly _afterLineNumber: IObservable<number>,
		public readonly heightInPx: number,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_afterLineNumber=${_afterLineNumber},heightInPx=${heightInPx})`);
		this.domNode = document.createElement('div');
		this._actualTop = observableValue<number | undefined>(this, undefined);
		this._actualHeight = observableValue<number | undefined>(this, undefined);
		this.actualTop = this._actualTop;
		this.actualHeight = this._actualHeight;
		this.showInHiddenAreas = true;
		this.onChange = this._afterLineNumber;
		this.onDomNodeTop = (top: number) => {
			this._actualTop.set(top, undefined);
			consoleObservableLogger.debug(`constructor(_afterLineNumber=${_afterLineNumber},heightInPx=${heightInPx}): this.actualTop → ${this.actualTop}`);
		};
		this.onComputedHeight = (height: number) => {
			consoleObservableLogger.debug(`constructor(_afterLineNumber=${_afterLineNumber},heightInPx=${heightInPx}): this.actualHeight → ${this.actualHeight}`);
			this._actualHeight.set(height, undefined);
			consoleObservableLogger.debug(`<<< Exiting constructor(_afterLineNumber=${_afterLineNumber},heightInPx=${heightInPx})`);
		};
	}

	onDomNodeTop;

	onComputedHeight;
}


export class ManagedOverlayWidget implements IDisposable {
	private static _counter = 0;
	private readonly _overlayWidgetId = `managedOverlayWidget-${ManagedOverlayWidget._counter++}`;

	private readonly _overlayWidget: IOverlayWidget = {
		getId: () => this._overlayWidgetId,
		getDomNode: () => this._domElement,
		getPosition: () => null
	};

	constructor(
		private readonly _editor: ICodeEditor,
		private readonly _domElement: HTMLElement,
	) {
		consoleObservableLogger.debug(`>>> Entering constructor(_editor=${_editor},_domElement=${_domElement})`);
		this._editor.addOverlayWidget(this._overlayWidget);
		consoleObservableLogger.debug(`<<< Exiting constructor(_editor=${_editor},_domElement=${_domElement})`);
	}

	dispose(): void {
		consoleObservableLogger.debug('>>> Entering dispose()');
		this._editor.removeOverlayWidget(this._overlayWidget);
	}
}

export interface CSSStyle {
	height: number | string;
	width: number | string;
	top: number | string;
	visibility: 'visible' | 'hidden' | 'collapse';
	display: 'block' | 'inline' | 'inline-block' | 'flex' | 'none';
	paddingLeft: number | string;
	paddingRight: number | string;
}

export function applyStyle(domNode: HTMLElement, style: Partial<{ [TKey in keyof CSSStyle]: CSSStyle[TKey] | IObservable<CSSStyle[TKey] | undefined> | undefined }>) {
	consoleObservableLogger.debug(`>>> Entering applyStyle(domNode=${domNode},style=${style})`);
	return autorun(reader => {
		/** @description applyStyle */
		for (let [key, val] of Object.entries(style)) {
			consoleObservableLogger.debug(`<<< Exiting applyStyle(domNode=${domNode},style=${style})`);
			if (val && typeof val === 'object' && 'read' in val) {
				// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
				val = val.read(reader) as any;
			}
			if (typeof val === 'number') {
				val = `${val}px`;
			}
			key = key.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
			// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
			domNode.style[key as any] = val as any;
		}
	});
}

export function applyViewZones(editor: ICodeEditor, viewZones: IObservable<IObservableViewZone[]>, setIsUpdating?: (isUpdatingViewZones: boolean) => void, zoneIds?: Set<string>): IDisposable {
	const store = new DisposableStore();
	consoleObservableLogger.debug(`applyViewZones(editor=${editor},viewZones=${viewZones},setIsUpdating=${setIsUpdating},zoneIds=${zoneIds}): store → ${store}`);
	const lastViewZoneIds: string[] = [];

	store.add(autorunWithStore((reader, store) => {
		/** @description applyViewZones */
		const curViewZones = viewZones.read(reader);
		consoleObservableLogger.debug(`applyViewZones(editor=${editor},viewZones=${viewZones},setIsUpdating=${setIsUpdating},zoneIds=${zoneIds}): curViewZones → ${curViewZones}`);

		const viewZonIdsPerViewZone = new Map<IObservableViewZone, string>();
		consoleObservableLogger.debug(`applyViewZones(editor=${editor},viewZones=${viewZones},setIsUpdating=${setIsUpdating},zoneIds=${zoneIds}): viewZonIdsPerViewZone → ${viewZonIdsPerViewZone}`);
		const viewZoneIdPerOnChangeObservable = new Map<IObservable<unknown>, string>();
		consoleObservableLogger.debug(`applyViewZones(editor=${editor},viewZones=${viewZones},setIsUpdating=${setIsUpdating},zoneIds=${zoneIds}): viewZoneIdPerOnChangeObservable → ${viewZoneIdPerOnChangeObservable}`);

		// Add/remove view zones
		if (setIsUpdating) { setIsUpdating(true); }
		editor.changeViewZones(a => {
			for (const id of lastViewZoneIds) { a.removeZone(id); zoneIds?.delete(id); }
			lastViewZoneIds.length = 0;
			consoleObservableLogger.debug(`applyViewZones(editor=${editor},viewZones=${viewZones},setIsUpdating=${setIsUpdating},zoneIds=${zoneIds}): lastViewZoneIds.length → ${lastViewZoneIds.length}`);

			for (const z of curViewZones) {
				const id = a.addZone(z);
				if (z.setZoneId) {
					z.setZoneId(id);
				}
				lastViewZoneIds.push(id);
				zoneIds?.add(id);
				viewZonIdsPerViewZone.set(z, id);
			}
		});
		if (setIsUpdating) { setIsUpdating(false); }

		// Layout zone on change
		store.add(autorunHandleChanges({
			changeTracker: {
				createChangeSummary() {
					consoleObservableLogger.debug('>>> Entering createChangeSummary()');
					consoleObservableLogger.debug('<<< Exiting createChangeSummary()');
					return { zoneIds: [] as string[] };
				},
				handleChange(context, changeSummary) {
					const id = viewZoneIdPerOnChangeObservable.get(context.changedObservable);
					if (id !== undefined) { changeSummary.zoneIds.push(id); }
					return true;
				},
			}
		}, (reader, changeSummary) => {
			/** @description layoutZone on change */
			for (const vz of curViewZones) {
				if (vz.onChange) {
					viewZoneIdPerOnChangeObservable.set(vz.onChange, viewZonIdsPerViewZone.get(vz)!);
					vz.onChange.read(reader);
				}
			}
			if (setIsUpdating) { setIsUpdating(true); }
			editor.changeViewZones(a => { for (const id of changeSummary.zoneIds) { a.layoutZone(id); } });
			if (setIsUpdating) { setIsUpdating(false); }
		}));
	}));

	store.add({
		dispose() {
			if (setIsUpdating) { setIsUpdating(true); }
			editor.changeViewZones(a => { for (const id of lastViewZoneIds) { a.removeZone(id); } });
			zoneIds?.clear();
			if (setIsUpdating) { setIsUpdating(false); }
		}
	});

	return store;
}

export class DisposableCancellationTokenSource extends CancellationTokenSource {
	public override dispose() {
		super.dispose(true);
	}
}

export function translatePosition(posInOriginal: Position, mappings: DetailedLineRangeMapping[]): Range {
	const mapping = findLast(mappings, m => m.original.startLineNumber <= posInOriginal.lineNumber);
	if (!mapping) {
		// No changes before the position
		return Range.fromPositions(posInOriginal);
	}

	if (mapping.original.endLineNumberExclusive <= posInOriginal.lineNumber) {
		const newLineNumber = posInOriginal.lineNumber - mapping.original.endLineNumberExclusive + mapping.modified.endLineNumberExclusive;
		return Range.fromPositions(new Position(newLineNumber, posInOriginal.column));
	}

	if (!mapping.innerChanges) {
		// Only for legacy algorithm
		return Range.fromPositions(new Position(mapping.modified.startLineNumber, 1));
	}

	const innerMapping = findLast(mapping.innerChanges, m => m.originalRange.getStartPosition().isBeforeOrEqual(posInOriginal));
	if (!innerMapping) {
		const newLineNumber = posInOriginal.lineNumber - mapping.original.startLineNumber + mapping.modified.startLineNumber;
		return Range.fromPositions(new Position(newLineNumber, posInOriginal.column));
	}

	if (innerMapping.originalRange.containsPosition(posInOriginal)) {
		return innerMapping.modifiedRange;
	} else {
		const l = lengthBetweenPositions(innerMapping.originalRange.getEndPosition(), posInOriginal);
		return Range.fromPositions(l.addToPosition(innerMapping.modifiedRange.getEndPosition()));
	}
}

function lengthBetweenPositions(position1: Position, position2: Position): TextLength {
	if (position1.lineNumber === position2.lineNumber) {
		consoleObservableLogger.debug(`>>> Entering lengthBetweenPositions(position1=${position1},position2=${position2})`);
		consoleObservableLogger.debug(`<<< Exiting lengthBetweenPositions(position1=${position1},position2=${position2})`);
		return new TextLength(0, position2.column - position1.column);
	} else {
		return new TextLength(position2.lineNumber - position1.lineNumber, position2.column - 1);
	}
}

export function filterWithPrevious<T>(arr: T[], filter: (cur: T, prev: T | undefined) => boolean): T[] {
	let prev: T | undefined;
	return arr.filter(cur => {
		const result = filter(cur, prev);
		prev = cur;
		return result;
	});
}

export interface IRefCounted extends IDisposable {
	createNewRef(): this;
}

export abstract class RefCounted<T> implements IDisposable, IReference<T> {
	public static create<T extends IDisposable>(value: T, debugOwner: object | undefined = undefined): RefCounted<T> {
		consoleObservableLogger.debug(`>>> Entering create(value=${value},debugOwner=${debugOwner})`);
		consoleObservableLogger.debug(`<<< Exiting create(value=${value},debugOwner=${debugOwner})`);
		return new BaseRefCounted(value, value, debugOwner);
	}

	public static createWithDisposable<T extends IDisposable>(value: T, disposable: IDisposable, debugOwner: object | undefined = undefined): RefCounted<T> {
		consoleObservableLogger.debug(`>>> Entering createWithDisposable(value=${value},disposable=${disposable},debugOwner=${debugOwner})`);
		const store = new DisposableStore();
		consoleObservableLogger.debug(`createWithDisposable(value=${value},disposable=${disposable},debugOwner=${debugOwner}): store → ${store}`);
		store.add(disposable);
		store.add(value);
		consoleObservableLogger.debug(`<<< Exiting createWithDisposable(value=${value},disposable=${disposable},debugOwner=${debugOwner})`);
		return new BaseRefCounted(value, store, debugOwner);
	}

	public static createOfNonDisposable<T>(value: T, disposable: IDisposable, debugOwner: object | undefined = undefined): RefCounted<T> {
		consoleObservableLogger.debug(`>>> Entering createOfNonDisposable(value=${value},disposable=${disposable},debugOwner=${debugOwner})`);
		consoleObservableLogger.debug(`<<< Exiting createOfNonDisposable(value=${value},disposable=${disposable},debugOwner=${debugOwner})`);
		return new BaseRefCounted(value, disposable, debugOwner);
	}

	public abstract createNewRef(debugOwner?: object | undefined): RefCounted<T>;

	public abstract dispose(): void;

	public abstract get object(): T;
}

class BaseRefCounted<T> extends RefCounted<T> {
	private _refCount = 1;
	private _isDisposed = false;
	private readonly _owners: object[] = [];

	constructor(
		public override readonly object: T,
		private readonly _disposable: IDisposable,
		private readonly _debugOwner: object | undefined,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(object=${object},_disposable=${_disposable},_debugOwner=${_debugOwner})`);

		if (_debugOwner) {
			this._addOwner(_debugOwner);
			consoleObservableLogger.debug(`<<< Exiting constructor(object=${object},_disposable=${_disposable},_debugOwner=${_debugOwner})`);
		}
	}

	private _addOwner(debugOwner: object | undefined) {
		consoleObservableLogger.debug(`>>> Entering _addOwner(debugOwner=${debugOwner})`);
		if (debugOwner) {
			this._owners.push(debugOwner);
			consoleObservableLogger.debug(`<<< Exiting _addOwner(debugOwner=${debugOwner})`);
		}
	}

	public createNewRef(debugOwner?: object | undefined): RefCounted<T> {
		this._refCount++;
		if (debugOwner) {
			consoleObservableLogger.debug(`>>> Entering createNewRef(debugOwner=${debugOwner})`);
			consoleObservableLogger.debug(`<<< Exiting createNewRef(debugOwner=${debugOwner})`);
			this._addOwner(debugOwner);
		}
		return new ClonedRefCounted(this, debugOwner);
	}

	public dispose(): void {
		if (this._isDisposed) { return; }
		this._isDisposed = true;
		this._decreaseRefCount(this._debugOwner);
	}

	public _decreaseRefCount(debugOwner?: object | undefined): void {
		this._refCount--;
		if (this._refCount === 0) {
			consoleObservableLogger.debug(`>>> Entering _decreaseRefCount(debugOwner=${debugOwner})`);
			consoleObservableLogger.debug(`<<< Exiting _decreaseRefCount(debugOwner=${debugOwner})`);
			this._disposable.dispose();
		}

		if (debugOwner) {
			const idx = this._owners.indexOf(debugOwner);
			consoleObservableLogger.debug(`_decreaseRefCount(debugOwner=${debugOwner}): idx → ${idx}`);
			if (idx !== -1) {
				this._owners.splice(idx, 1);
			}
		}
	}
}

class ClonedRefCounted<T> extends RefCounted<T> {
	private _isDisposed = false;
	constructor(
		private readonly _base: BaseRefCounted<T>,
		private readonly _debugOwner: object | undefined,
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(_base=${_base},_debugOwner=${_debugOwner})`);
	}

	public get object(): T { return this._base.object; }

	public createNewRef(debugOwner?: object | undefined): RefCounted<T> {
		return this._base.createNewRef(debugOwner);
	}

	public dispose(): void {
		if (this._isDisposed) { return; }
		this._isDisposed = true;
		this._base._decreaseRefCount(this._debugOwner);
	}
}
