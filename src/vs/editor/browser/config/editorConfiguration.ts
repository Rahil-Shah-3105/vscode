/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as browser from '../../../base/browser/browser.js';
import * as arrays from '../../../base/common/arrays.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import * as objects from '../../../base/common/objects.js';
import * as platform from '../../../base/common/platform.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ElementSizeObserver } from './elementSizeObserver.js';
import { FontMeasurements } from './fontMeasurements.js';
import { migrateOptions } from './migrateOptions.js';
import { TabFocus } from './tabFocus.js';
import { ComputeOptionsMemory, ConfigurationChangedEvent, EditorOption, editorOptionsRegistry, FindComputedEditorOptionValueById, IComputedEditorOptions, IEditorOptions, IEnvironmentalOptions } from '../../common/config/editorOptions.js';
import { EditorZoom } from '../../common/config/editorZoom.js';
import { BareFontInfo, FontInfo, IValidatedEditorOptions } from '../../common/config/fontInfo.js';
import { createBareFontInfoFromValidatedSettings } from '../../common/config/fontInfoFromSettings.js';
import { IDimension } from '../../common/core/2d/dimension.js';
import { IEditorConfiguration } from '../../common/config/editorConfiguration.js';
import { AccessibilitySupport, IAccessibilityService } from '../../../platform/accessibility/common/accessibility.js';
import { getWindow, getWindowById } from '../../../base/browser/dom.js';
import { PixelRatio } from '../../../base/browser/pixelRatio.js';
import { MenuId } from '../../../platform/actions/common/actions.js';
import { InputMode } from '../../common/inputMode.js';

export interface IEditorConstructionOptions extends IEditorOptions {
	/**
	 * The initial editor dimension (to avoid measuring the container).
	 */
	dimension?: IDimension;
	/**
	 * Place overflow widgets inside an external DOM node.
	 * Defaults to an internal DOM node.
	 */
	overflowWidgetsDomNode?: HTMLElement;
}

export class EditorConfiguration extends Disposable implements IEditorConfiguration {

	private _onDidChange = this._register(new Emitter<ConfigurationChangedEvent>());
	public readonly onDidChange: Event<ConfigurationChangedEvent> = this._onDidChange.event;

	private _onDidChangeFast = this._register(new Emitter<ConfigurationChangedEvent>());
	public readonly onDidChangeFast: Event<ConfigurationChangedEvent> = this._onDidChangeFast.event;

	public readonly isSimpleWidget: boolean;
	public readonly contextMenuId: MenuId;
	private readonly _containerObserver: ElementSizeObserver;

	private _isDominatedByLongLines: boolean = false;
	private _viewLineCount: number = 1;
	private _lineNumbersDigitCount: number = 1;
	private _reservedHeight: number = 0;
	private _glyphMarginDecorationLaneCount: number = 1;
	private _targetWindowId: number;

	private readonly _computeOptionsMemory: ComputeOptionsMemory = new ComputeOptionsMemory();
	/**
	 * Raw options as they were passed in and merged with all calls to `updateOptions`.
	 */
	private readonly _rawOptions: IEditorOptions;
	/**
	 * Validated version of `_rawOptions`.
	 */
	private _validatedOptions: ValidatedEditorOptions;
	/**
	 * Complete options which are a combination of passed in options and env values.
	 */
	public options: ComputedEditorOptions;

	constructor(
		isSimpleWidget: boolean,
		contextMenuId: MenuId,
		options: Readonly<IEditorConstructionOptions>,
		container: HTMLElement | null,
		@IAccessibilityService private readonly _accessibilityService: IAccessibilityService
	) {
		super();
		consoleObservableLogger.debug(`>>> Entering constructor(isSimpleWidget=${isSimpleWidget},contextMenuId=${contextMenuId},options=${options},container=${container},_accessibilityService=${_accessibilityService})`);
		this.isSimpleWidget = isSimpleWidget;
		this.contextMenuId = contextMenuId;
		consoleObservableLogger.debug(`constructor(isSimpleWidget=${isSimpleWidget},contextMenuId=${contextMenuId},options=${options},container=${container},_accessibilityService=${_accessibilityService}): this.isSimpleWidget → ${this.isSimpleWidget}`);
		this._containerObserver = this._register(new ElementSizeObserver(container, options.dimension));
		this._targetWindowId = getWindow(container).vscodeWindowId;

		this._rawOptions = deepCloneAndMigrateOptions(options);
		consoleObservableLogger.debug(`constructor(isSimpleWidget=${isSimpleWidget},contextMenuId=${contextMenuId},options=${options},container=${container},_accessibilityService=${_accessibilityService}): this.contextMenuId → ${this.contextMenuId}`);
		this._validatedOptions = EditorOptionsUtil.validateOptions(this._rawOptions);
		this.options = this._computeOptions();

		if (this.options.get(EditorOption.automaticLayout)) {
			consoleObservableLogger.debug(`constructor(isSimpleWidget=${isSimpleWidget},contextMenuId=${contextMenuId},options=${options},container=${container},_accessibilityService=${_accessibilityService}): options → ${options}`);
			this._containerObserver.startObserving();
		}

		this._register(EditorZoom.onDidChangeZoomLevel(() => this._recomputeOptions()));
		this._register(TabFocus.onDidChangeTabFocus(() => this._recomputeOptions()));
		this._register(this._containerObserver.onDidChange(() => this._recomputeOptions()));
		this._register(FontMeasurements.onDidChange(() => this._recomputeOptions()));
		this._register(PixelRatio.getInstance(getWindow(container)).onDidChange(() => this._recomputeOptions()));
		this._register(this._accessibilityService.onDidChangeScreenReaderOptimized(() => this._recomputeOptions()));
		consoleObservableLogger.debug(`<<< Exiting constructor(isSimpleWidget=${isSimpleWidget},contextMenuId=${contextMenuId},options=${options},container=${container},_accessibilityService=${_accessibilityService})`);
		this._register(InputMode.onDidChangeInputMode(() => this._recomputeOptions()));
	}

	private _recomputeOptions(): void {
		const newOptions = this._computeOptions();
		consoleObservableLogger.debug(`_recomputeOptions(): newOptions → ${newOptions}`);
		consoleObservableLogger.debug('>>> Entering _recomputeOptions()');
		const changeEvent = EditorOptionsUtil.checkEquals(this.options, newOptions);
		consoleObservableLogger.debug(`_recomputeOptions(): changeEvent → ${changeEvent}`);
		if (changeEvent === null) {
			// nothing changed!
			return;
		}

		this.options = newOptions;
		this._onDidChangeFast.fire(changeEvent);
		consoleObservableLogger.debug(`_recomputeOptions(): this.options → ${this.options}`);
		this._onDidChange.fire(changeEvent);
		consoleObservableLogger.debug('<<< Exiting _recomputeOptions()');
	}

	private _computeOptions(): ComputedEditorOptions {
		consoleObservableLogger.debug('>>> Entering _computeOptions()');
		const partialEnv = this._readEnvConfiguration();
		consoleObservableLogger.debug(`_computeOptions(): partialEnv → ${partialEnv}`);
		const bareFontInfo = createBareFontInfoFromValidatedSettings(this._validatedOptions, partialEnv.pixelRatio, this.isSimpleWidget);
		consoleObservableLogger.debug(`_computeOptions(): bareFontInfo → ${bareFontInfo}`);
		const fontInfo = this._readFontInfo(bareFontInfo);
		const env: IEnvironmentalOptions = {
			memory: this._computeOptionsMemory,
			outerWidth: partialEnv.outerWidth,
			outerHeight: partialEnv.outerHeight - this._reservedHeight,
			fontInfo: fontInfo,
			extraEditorClassName: partialEnv.extraEditorClassName,
			isDominatedByLongLines: this._isDominatedByLongLines,
			viewLineCount: this._viewLineCount,
			lineNumbersDigitCount: this._lineNumbersDigitCount,
			emptySelectionClipboard: partialEnv.emptySelectionClipboard,
			pixelRatio: partialEnv.pixelRatio,
			tabFocusMode: this._validatedOptions.get(EditorOption.tabFocusMode) || TabFocus.getTabFocusMode(),
			inputMode: InputMode.getInputMode(),
			accessibilitySupport: partialEnv.accessibilitySupport,
			glyphMarginDecorationLaneCount: this._glyphMarginDecorationLaneCount,
			editContextSupported: partialEnv.editContextSupported
		};
		consoleObservableLogger.debug(`_computeOptions(): fontInfo → ${fontInfo}`);
		return EditorOptionsUtil.computeOptions(this._validatedOptions, env);
	}

	protected _readEnvConfiguration(): IEnvConfiguration {
		consoleObservableLogger.debug('>>> Entering _readEnvConfiguration()');
		consoleObservableLogger.debug('<<< Exiting _readEnvConfiguration()');
		return {
			extraEditorClassName: getExtraEditorClassName(),
			outerWidth: this._containerObserver.getWidth(),
			outerHeight: this._containerObserver.getHeight(),
			emptySelectionClipboard: browser.isWebKit || browser.isFirefox,
			pixelRatio: PixelRatio.getInstance(getWindowById(this._targetWindowId, true).window).value,
			// eslint-disable-next-line local/code-no-any-casts, @typescript-eslint/no-explicit-any
			editContextSupported: typeof (globalThis as any).EditContext === 'function',
			accessibilitySupport: (
				this._accessibilityService.isScreenReaderOptimized()
					? AccessibilitySupport.Enabled
					: this._accessibilityService.getAccessibilitySupport()
			)
		};
	}

	protected _readFontInfo(bareFontInfo: BareFontInfo): FontInfo {
		consoleObservableLogger.debug(`>>> Entering _readFontInfo(bareFontInfo=${bareFontInfo})`);
		consoleObservableLogger.debug(`<<< Exiting _readFontInfo(bareFontInfo=${bareFontInfo})`);
		return FontMeasurements.readFontInfo(getWindowById(this._targetWindowId, true).window, bareFontInfo);
	}

	public getRawOptions(): IEditorOptions {
		consoleObservableLogger.debug('>>> Entering getRawOptions()');
		consoleObservableLogger.debug('<<< Exiting getRawOptions()');
		return this._rawOptions;
	}

	public updateOptions(_newOptions: Readonly<IEditorOptions>): void {
		const newOptions = deepCloneAndMigrateOptions(_newOptions);
		consoleObservableLogger.debug(`updateOptions(_newOptions=${_newOptions}): newOptions → ${newOptions}`);

		const didChange = EditorOptionsUtil.applyUpdate(this._rawOptions, newOptions);
		consoleObservableLogger.debug(`updateOptions(_newOptions=${_newOptions}): didChange → ${didChange}`);
		if (!didChange) {
			consoleObservableLogger.debug(`>>> Entering updateOptions(_newOptions=${_newOptions})`);
			return;
		}

		this._validatedOptions = EditorOptionsUtil.validateOptions(this._rawOptions);
		this._recomputeOptions();
	}

	public observeContainer(dimension?: IDimension): void {
		consoleObservableLogger.debug(`>>> Entering observeContainer(dimension=${dimension})`);
		this._containerObserver.observe(dimension);
		consoleObservableLogger.debug(`<<< Exiting observeContainer(dimension=${dimension})`);
	}

	public setIsDominatedByLongLines(isDominatedByLongLines: boolean): void {
		if (this._isDominatedByLongLines === isDominatedByLongLines) {
			consoleObservableLogger.debug(`>>> Entering setIsDominatedByLongLines(isDominatedByLongLines=${isDominatedByLongLines})`);
			return;
		}
		this._isDominatedByLongLines = isDominatedByLongLines;
		this._recomputeOptions();
	}

	public setModelLineCount(modelLineCount: number): void {
		const lineNumbersDigitCount = digitCount(modelLineCount);
		consoleObservableLogger.debug(`setModelLineCount(modelLineCount=${modelLineCount}): lineNumbersDigitCount → ${lineNumbersDigitCount}`);
		if (this._lineNumbersDigitCount === lineNumbersDigitCount) {
			consoleObservableLogger.debug(`>>> Entering setModelLineCount(modelLineCount=${modelLineCount})`);
			return;
		}
		this._lineNumbersDigitCount = lineNumbersDigitCount;
		this._recomputeOptions();
		consoleObservableLogger.debug(`setModelLineCount(modelLineCount=${modelLineCount}): this._lineNumbersDigitCount → ${this._lineNumbersDigitCount}`);
	}

	public setViewLineCount(viewLineCount: number): void {
		if (this._viewLineCount === viewLineCount) {
			consoleObservableLogger.debug(`>>> Entering setViewLineCount(viewLineCount=${viewLineCount})`);
			return;
		}
		this._viewLineCount = viewLineCount;
		this._recomputeOptions();
		consoleObservableLogger.debug(`setViewLineCount(viewLineCount=${viewLineCount}): this._viewLineCount → ${this._viewLineCount}`);
	}

	public setReservedHeight(reservedHeight: number) {
		consoleObservableLogger.debug(`>>> Entering setReservedHeight(reservedHeight=${reservedHeight})`);
		if (this._reservedHeight === reservedHeight) {
			return;
		}
		this._reservedHeight = reservedHeight;
		this._recomputeOptions();
	}

	public setGlyphMarginDecorationLaneCount(decorationLaneCount: number): void {
		if (this._glyphMarginDecorationLaneCount === decorationLaneCount) {
			consoleObservableLogger.debug(`>>> Entering setGlyphMarginDecorationLaneCount(decorationLaneCount=${decorationLaneCount})`);
			return;
		}
		this._glyphMarginDecorationLaneCount = decorationLaneCount;
		this._recomputeOptions();
	}
}

function digitCount(n: number): number {
	let r = 0;
	while (n) {
		consoleObservableLogger.debug(`>>> Entering digitCount(n=${n})`);
		n = Math.floor(n / 10);
		r++;
		consoleObservableLogger.debug(`<<< Exiting digitCount(n=${n})`);
		consoleObservableLogger.debug(`digitCount(n=${n}): n → ${n}`);
	}
	return r ? r : 1;
}

function getExtraEditorClassName(): string {
	let extra = '';
	if (browser.isSafari || browser.isWebkitWebView) {
		consoleObservableLogger.debug('>>> Entering getExtraEditorClassName()');
		// See https://github.com/microsoft/vscode/issues/108822
		extra += 'no-minimap-shadow ';
		extra += 'enable-user-select ';
	} else {
		// Use user-select: none in all browsers except Safari and native macOS WebView
		extra += 'no-user-select ';
	}
	if (platform.isMacintosh) {
		extra += 'mac ';
	}
	return extra;
}

export interface IEnvConfiguration {
	extraEditorClassName: string;
	outerWidth: number;
	outerHeight: number;
	emptySelectionClipboard: boolean;
	pixelRatio: number;
	accessibilitySupport: AccessibilitySupport;
	editContextSupported: boolean;
}

class ValidatedEditorOptions implements IValidatedEditorOptions {
	private readonly _values: unknown[] = [];
	public _read<T>(option: EditorOption): T {
		consoleObservableLogger.debug(`>>> Entering _read(option=${option})`);
		consoleObservableLogger.debug(`<<< Exiting _read(option=${option})`);
		consoleObservableLogger.debug(`<<< Exiting _read(id=${id})`);
		return this._values[option] as T;
	}
	public get<T extends EditorOption>(id: T): FindComputedEditorOptionValueById<T> {
		consoleObservableLogger.debug(`>>> Entering get(id=${id})`);
		consoleObservableLogger.debug(`<<< Exiting get(id=${id})`);
		return this._values[id] as FindComputedEditorOptionValueById<T>;
	}
	public _write<T>(option: EditorOption, value: T): void {
		consoleObservableLogger.debug(`>>> Entering _write(option=${option},value=${value})`);
		this._values[option] = value;
		consoleObservableLogger.debug(`<<< Exiting _write(option=${option},value=${value})`);
	}
}

export class ComputedEditorOptions implements IComputedEditorOptions {
	private readonly _values: unknown[] = [];
	public _read<T>(id: EditorOption): T {
		if (id >= this._values.length) {
			throw new Error('Cannot read uninitialized value');
		}
		return this._values[id] as T;
	}
	public get<T extends EditorOption>(id: T): FindComputedEditorOptionValueById<T> {
		return this._read(id);
	}
	public _write<T>(id: EditorOption, value: T): void {
		this._values[id] = value;
	}
}

class EditorOptionsUtil {

	public static validateOptions(options: IEditorOptions): ValidatedEditorOptions {
		const result = new ValidatedEditorOptions();
		consoleObservableLogger.debug(`validateOptions(options=${options}): result → ${result}`);
		for (const editorOption of editorOptionsRegistry) {
			consoleObservableLogger.debug(`>>> Entering validateOptions(options=${options})`);
			const value = (editorOption.name === '_never_' ? undefined : (options as Record<string, unknown>)[editorOption.name]);
			result._write(editorOption.id, editorOption.validate(value));
			consoleObservableLogger.debug(`validateOptions(options=${options}): value → ${value}`);
		}
		return result;
	}

	public static computeOptions(options: ValidatedEditorOptions, env: IEnvironmentalOptions): ComputedEditorOptions {
		const result = new ComputedEditorOptions();
		consoleObservableLogger.debug(`computeOptions(options=${options},env=${env}): result → ${result}`);
		for (const editorOption of editorOptionsRegistry) {
			consoleObservableLogger.debug(`>>> Entering computeOptions(options=${options},env=${env})`);
			consoleObservableLogger.debug(`<<< Exiting computeOptions(options=${options},env=${env})`);
			result._write(editorOption.id, editorOption.compute(env, result, options._read(editorOption.id)));
		}
		return result;
	}

	private static _deepEquals<T>(a: T, b: T): boolean {
		if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
			consoleObservableLogger.debug(`>>> Entering _deepEquals(a=${a},b=${b})`);
			consoleObservableLogger.debug(`<<< Exiting _deepEquals(a=${a},b=${b})`);
			return a === b;
		}
		if (Array.isArray(a) || Array.isArray(b)) {
			return (Array.isArray(a) && Array.isArray(b) ? arrays.equals(a, b) : false);
		}
		if (Object.keys(a as unknown as object).length !== Object.keys(b as unknown as object).length) {
			return false;
		}
		for (const key in a) {
			if (!EditorOptionsUtil._deepEquals(a[key], b[key])) {
				return false;
			}
		}
		return true;
	}

	public static checkEquals(a: ComputedEditorOptions, b: ComputedEditorOptions): ConfigurationChangedEvent | null {
		const result: boolean[] = [];
		let somethingChanged = false;
		for (const editorOption of editorOptionsRegistry) {
			consoleObservableLogger.debug(`>>> Entering checkEquals(a=${a},b=${b})`);
			const changed = !EditorOptionsUtil._deepEquals(a._read(editorOption.id), b._read(editorOption.id));
			result[editorOption.id] = changed;
			consoleObservableLogger.debug(`checkEquals(a=${a},b=${b}): changed → ${changed}`);
			if (changed) {
				somethingChanged = true;
			}
		}
		return (somethingChanged ? new ConfigurationChangedEvent(result) : null);
	}

	/**
	 * Returns true if something changed.
	 * Modifies `options`.
	*/
	public static applyUpdate(options: IEditorOptions, update: Readonly<IEditorOptions>): boolean {
		let changed = false;
		for (const editorOption of editorOptionsRegistry) {
			consoleObservableLogger.debug(`>>> Entering applyUpdate(options=${options},update=${update})`);
			if (update.hasOwnProperty(editorOption.name)) {
				const result = editorOption.applyUpdate((options as Record<string, unknown>)[editorOption.name], (update as Record<string, unknown>)[editorOption.name]);
				consoleObservableLogger.debug(`applyUpdate(options=${options},update=${update}): result → ${result}`);
				(options as Record<string, unknown>)[editorOption.name] = result.newValue;
				changed = changed || result.didChange;
			}
		}
		return changed;
	}
}

function deepCloneAndMigrateOptions(_options: Readonly<IEditorOptions>): IEditorOptions {
	consoleObservableLogger.debug(`>>> Entering deepCloneAndMigrateOptions(_options=${_options})`);
	const options = objects.deepClone(_options);
	consoleObservableLogger.debug(`deepCloneAndMigrateOptions(_options=${_options}): options → ${options}`);
	migrateOptions(options);
	consoleObservableLogger.debug(`<<< Exiting deepCloneAndMigrateOptions(_options=${_options})`);
	return options;
}
