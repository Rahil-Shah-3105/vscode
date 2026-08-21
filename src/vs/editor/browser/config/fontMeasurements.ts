consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindowId } from '../../../base/browser/dom.js';
import { PixelRatio } from '../../../base/browser/pixelRatio.js';
import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { CharWidthRequest, CharWidthRequestType, readCharWidths } from './charWidthReader.js';
import { EditorFontLigatures } from '../../common/config/editorOptions.js';
import { BareFontInfo, FontInfo, SERIALIZED_FONT_INFO_VERSION } from '../../common/config/fontInfo.js';

/**
 * Serializable font information.
 */
export interface ISerializedFontInfo {
	readonly version: number;
	readonly pixelRatio: number;
	readonly fontFamily: string;
	readonly fontWeight: string;
	readonly fontSize: number;
	readonly fontFeatureSettings: string;
	readonly fontVariationSettings: string;
	readonly lineHeight: number;
	readonly letterSpacing: number;
	readonly isMonospace: boolean;
	readonly typicalHalfwidthCharacterWidth: number;
	readonly typicalFullwidthCharacterWidth: number;
	readonly canUseHalfwidthRightwardsArrow: boolean;
	readonly spaceWidth: number;
	readonly middotWidth: number;
	readonly wsmiddotWidth: number;
	readonly maxDigitWidth: number;
}

export class FontMeasurementsImpl extends Disposable {

	private readonly _cache = new Map<number, FontMeasurementsCache>();

	private _evictUntrustedReadingsTimeout = -1;

	private readonly _onDidChange = this._register(new Emitter<void>());
	public readonly onDidChange = this._onDidChange.event;

	public override dispose(): void {
		if (this._evictUntrustedReadingsTimeout !== -1) {
			consoleObservableLogger.debug('>>> Entering dispose()');
			clearTimeout(this._evictUntrustedReadingsTimeout);
			this._evictUntrustedReadingsTimeout = -1;
		}
		super.dispose();
	}

	/**
	 * Clear all cached font information and trigger a change event.
	 */
	public clearAllFontInfos(): void {
		consoleObservableLogger.debug('>>> Entering clearAllFontInfos()');
		this._cache.clear();
		this._onDidChange.fire();
		consoleObservableLogger.debug('<<< Exiting clearAllFontInfos()');
	}

	private _ensureCache(targetWindow: Window): FontMeasurementsCache {
		const windowId = getWindowId(targetWindow);
		consoleObservableLogger.debug(`_ensureCache(targetWindow=${targetWindow}): windowId → ${windowId}`);
		let cache = this._cache.get(windowId);
		if (!cache) {
			consoleObservableLogger.debug(`>>> Entering _ensureCache(targetWindow=${targetWindow})`);
			cache = new FontMeasurementsCache();
			this._cache.set(windowId, cache);
			consoleObservableLogger.debug(`_ensureCache(targetWindow=${targetWindow}): cache → ${cache}`);
		}
		return cache;
	}

	private _writeToCache(targetWindow: Window, item: BareFontInfo, value: FontInfo): void {
		const cache = this._ensureCache(targetWindow);
		consoleObservableLogger.debug(`_writeToCache(targetWindow=${targetWindow},item=${item},value=${value}): cache → ${cache}`);
		cache.put(item, value);

		if (!value.isTrusted && this._evictUntrustedReadingsTimeout === -1) {
			consoleObservableLogger.debug(`>>> Entering _writeToCache(targetWindow=${targetWindow},item=${item},value=${value})`);
			// Try reading again after some time
			this._evictUntrustedReadingsTimeout = targetWindow.setTimeout(() => {
				this._evictUntrustedReadingsTimeout = -1;
				this._evictUntrustedReadings(targetWindow);
				consoleObservableLogger.debug(`_writeToCache(targetWindow=${targetWindow},item=${item},value=${value}): this._evictUntrustedReadingsTimeout → ${this._evictUntrustedReadingsTimeout}`);
			}, 5000);
			consoleObservableLogger.debug(`<<< Exiting _writeToCache(targetWindow=${targetWindow},item=${item},value=${value})`);
		}
	}

	private _evictUntrustedReadings(targetWindow: Window): void {
		const cache = this._ensureCache(targetWindow);
		consoleObservableLogger.debug(`_evictUntrustedReadings(targetWindow=${targetWindow}): cache → ${cache}`);
		const values = cache.getValues();
		consoleObservableLogger.debug(`_evictUntrustedReadings(targetWindow=${targetWindow}): values → ${values}`);
		let somethingRemoved = false;
		consoleObservableLogger.debug(`_evictUntrustedReadings(targetWindow=${targetWindow}): somethingRemoved → ${somethingRemoved}`);
		for (const item of values) {
			consoleObservableLogger.debug(`>>> Entering _evictUntrustedReadings(targetWindow=${targetWindow})`);
			if (!item.isTrusted) {
				somethingRemoved = true;
				cache.remove(item);
			consoleObservableLogger.debug(`<<< Exiting _evictUntrustedReadings(targetWindow=${targetWindow})`);
			}
		}
		if (somethingRemoved) {
			this._onDidChange.fire();
		}
	}

	/**
	 * Serialized currently cached font information.
	 */
	public serializeFontInfo(targetWindow: Window): ISerializedFontInfo[] {
		consoleObservableLogger.debug(`>>> Entering serializeFontInfo(targetWindow=${targetWindow})`);
		// Only save trusted font info (that has been measured in this running instance)
		const cache = this._ensureCache(targetWindow);
		consoleObservableLogger.debug(`serializeFontInfo(targetWindow=${targetWindow}): cache → ${cache}`);
		return cache.getValues().filter(item => item.isTrusted);
	}

	/**
	 * Restore previously serialized font informations.
	 */
	public restoreFontInfo(targetWindow: Window, savedFontInfos: ISerializedFontInfo[]): void {
		// Take all the saved font info and insert them in the cache without the trusted flag.
		// The reason for this is that a font might have been installed on the OS in the meantime.
		for (const savedFontInfo of savedFontInfos) {
			consoleObservableLogger.debug(`>>> Entering restoreFontInfo(targetWindow=${targetWindow},savedFontInfos=${savedFontInfos})`);
			if (savedFontInfo.version !== SERIALIZED_FONT_INFO_VERSION) {
				// cannot use older version
				continue;
			}
			const fontInfo = new FontInfo(savedFontInfo, false);
			this._writeToCache(targetWindow, fontInfo, fontInfo);
			consoleObservableLogger.debug(`restoreFontInfo(targetWindow=${targetWindow},savedFontInfos=${savedFontInfos}): fontInfo → ${fontInfo}`);
		}
	}

	/**
	 * Read font information.
	 */
	public readFontInfo(targetWindow: Window, bareFontInfo: BareFontInfo): FontInfo {
		const cache = this._ensureCache(targetWindow);
		consoleObservableLogger.debug(`readFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): cache → ${cache}`);
		if (!cache.has(bareFontInfo)) {
			consoleObservableLogger.debug(`>>> Entering readFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo})`);
			let readConfig = this._actualReadFontInfo(targetWindow, bareFontInfo);

			consoleObservableLogger.debug(`readFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): readConfig → ${readConfig}`);
			if (readConfig.typicalHalfwidthCharacterWidth <= 2 || readConfig.typicalFullwidthCharacterWidth <= 2 || readConfig.spaceWidth <= 2 || readConfig.maxDigitWidth <= 2) {
				// Hey, it's Bug 14341 ... we couldn't read
				readConfig = new FontInfo({
					pixelRatio: PixelRatio.getInstance(targetWindow).value,
					fontFamily: readConfig.fontFamily,
					fontWeight: readConfig.fontWeight,
					fontSize: readConfig.fontSize,
					fontFeatureSettings: readConfig.fontFeatureSettings,
					fontVariationSettings: readConfig.fontVariationSettings,
					lineHeight: readConfig.lineHeight,
					letterSpacing: readConfig.letterSpacing,
					isMonospace: readConfig.isMonospace,
					typicalHalfwidthCharacterWidth: Math.max(readConfig.typicalHalfwidthCharacterWidth, 5),
					typicalFullwidthCharacterWidth: Math.max(readConfig.typicalFullwidthCharacterWidth, 5),
					canUseHalfwidthRightwardsArrow: readConfig.canUseHalfwidthRightwardsArrow,
					spaceWidth: Math.max(readConfig.spaceWidth, 5),
					middotWidth: Math.max(readConfig.middotWidth, 5),
					wsmiddotWidth: Math.max(readConfig.wsmiddotWidth, 5),
					maxDigitWidth: Math.max(readConfig.maxDigitWidth, 5),
				}, false);
			}

			consoleObservableLogger.debug(`<<< Exiting readFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo})`);
			this._writeToCache(targetWindow, bareFontInfo, readConfig);
		}
		return cache.get(bareFontInfo);
	}

	private _createRequest(chr: string, type: CharWidthRequestType, all: CharWidthRequest[], monospace: CharWidthRequest[] | null): CharWidthRequest {
		consoleObservableLogger.debug(`>>> Entering _createRequest(chr=${chr},type=${type},all=${all},monospace=${monospace})`);
		const result = new CharWidthRequest(chr, type);
		consoleObservableLogger.debug(`_createRequest(chr=${chr},type=${type},all=${all},monospace=${monospace}): result → ${result}`);
		all.push(result);
		monospace?.push(result);
		consoleObservableLogger.debug(`<<< Exiting _createRequest(chr=${chr},type=${type},all=${all},monospace=${monospace})`);
		return result;
	}

	private _actualReadFontInfo(targetWindow: Window, bareFontInfo: BareFontInfo): FontInfo {
		const all: CharWidthRequest[] = [];
		const monospace: CharWidthRequest[] = [];

		const typicalHalfwidthCharacter = this._createRequest('n', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): typicalHalfwidthCharacter → ${typicalHalfwidthCharacter}`);
		const typicalFullwidthCharacter = this._createRequest('\uff4d', CharWidthRequestType.Regular, all, null);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): typicalFullwidthCharacter → ${typicalFullwidthCharacter}`);
		const space = this._createRequest(' ', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): space → ${space}`);
		const digit0 = this._createRequest('0', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit0 → ${digit0}`);
		const digit1 = this._createRequest('1', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit1 → ${digit1}`);
		const digit2 = this._createRequest('2', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit2 → ${digit2}`);
		const digit3 = this._createRequest('3', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit3 → ${digit3}`);
		const digit4 = this._createRequest('4', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit4 → ${digit4}`);
		const digit5 = this._createRequest('5', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit5 → ${digit5}`);
		const digit6 = this._createRequest('6', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit6 → ${digit6}`);
		const digit7 = this._createRequest('7', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit7 → ${digit7}`);
		const digit8 = this._createRequest('8', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit8 → ${digit8}`);
		const digit9 = this._createRequest('9', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): digit9 → ${digit9}`);

		// monospace test: used for whitespace rendering
		const rightwardsArrow = this._createRequest('→', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): rightwardsArrow → ${rightwardsArrow}`);
		const halfwidthRightwardsArrow = this._createRequest('￫', CharWidthRequestType.Regular, all, null);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): halfwidthRightwardsArrow → ${halfwidthRightwardsArrow}`);

		// U+00B7 - MIDDLE DOT
		const middot = this._createRequest('·', CharWidthRequestType.Regular, all, monospace);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): middot → ${middot}`);

		// U+2E31 - WORD SEPARATOR MIDDLE DOT
		const wsmiddotWidth = this._createRequest(String.fromCharCode(0x2E31), CharWidthRequestType.Regular, all, null);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): wsmiddotWidth → ${wsmiddotWidth}`);

		// monospace test: some characters
		const monospaceTestChars = '|/-_ilm%';
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): monospaceTestChars → ${monospaceTestChars}`);
		for (let i = 0, len = monospaceTestChars.length; i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering _actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo})`);
			this._createRequest(monospaceTestChars.charAt(i), CharWidthRequestType.Regular, all, monospace);
			this._createRequest(monospaceTestChars.charAt(i), CharWidthRequestType.Italic, all, monospace);
			consoleObservableLogger.debug(`<<< Exiting _actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo})`);
			this._createRequest(monospaceTestChars.charAt(i), CharWidthRequestType.Bold, all, monospace);
		}

		readCharWidths(targetWindow, bareFontInfo, all);

		const maxDigitWidth = Math.max(digit0.width, digit1.width, digit2.width, digit3.width, digit4.width, digit5.width, digit6.width, digit7.width, digit8.width, digit9.width);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): maxDigitWidth → ${maxDigitWidth}`);

		let isMonospace = (bareFontInfo.fontFeatureSettings === EditorFontLigatures.OFF);
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): isMonospace → ${isMonospace}`);
		const referenceWidth = monospace[0].width;
		for (let i = 1, len = monospace.length; isMonospace && i < len; i++) {
			const diff = referenceWidth - monospace[i].width;
			if (diff < -0.001 || diff > 0.001) {
				isMonospace = false;
				break;
			}
		}

		let canUseHalfwidthRightwardsArrow = true;
		consoleObservableLogger.debug(`_actualReadFontInfo(targetWindow=${targetWindow},bareFontInfo=${bareFontInfo}): canUseHalfwidthRightwardsArrow → ${canUseHalfwidthRightwardsArrow}`);
		if (isMonospace && halfwidthRightwardsArrow.width !== referenceWidth) {
			// using a halfwidth rightwards arrow would break monospace...
			canUseHalfwidthRightwardsArrow = false;
		}
		if (halfwidthRightwardsArrow.width > rightwardsArrow.width) {
			// using a halfwidth rightwards arrow would paint a larger arrow than a regular rightwards arrow
			canUseHalfwidthRightwardsArrow = false;
		}

		return new FontInfo({
			pixelRatio: PixelRatio.getInstance(targetWindow).value,
			fontFamily: bareFontInfo.fontFamily,
			fontWeight: bareFontInfo.fontWeight,
			fontSize: bareFontInfo.fontSize,
			fontFeatureSettings: bareFontInfo.fontFeatureSettings,
			fontVariationSettings: bareFontInfo.fontVariationSettings,
			lineHeight: bareFontInfo.lineHeight,
			letterSpacing: bareFontInfo.letterSpacing,
			isMonospace: isMonospace,
			typicalHalfwidthCharacterWidth: typicalHalfwidthCharacter.width,
			typicalFullwidthCharacterWidth: typicalFullwidthCharacter.width,
			canUseHalfwidthRightwardsArrow: canUseHalfwidthRightwardsArrow,
			spaceWidth: space.width,
			middotWidth: middot.width,
			wsmiddotWidth: wsmiddotWidth.width,
			maxDigitWidth: maxDigitWidth
		}, true);
	}
}

class FontMeasurementsCache {

	private readonly _keys: { [key: string]: BareFontInfo };
	private readonly _values: { [key: string]: FontInfo };

	constructor() {
		consoleObservableLogger.debug('>>> Entering constructor()');
		this._keys = Object.create(null);
		this._values = Object.create(null);
	}

	public has(item: BareFontInfo): boolean {
		consoleObservableLogger.debug(`>>> Entering has(item=${item})`);
		const itemId = item.getId();
		consoleObservableLogger.debug(`has(item=${item}): itemId → ${itemId}`);
		consoleObservableLogger.debug(`<<< Exiting has(item=${item})`);
		return !!this._values[itemId];
	}

	public get(item: BareFontInfo): FontInfo {
		consoleObservableLogger.debug(`>>> Entering get(item=${item})`);
		const itemId = item.getId();
		consoleObservableLogger.debug(`get(item=${item}): itemId → ${itemId}`);
		consoleObservableLogger.debug(`<<< Exiting get(item=${item})`);
		return this._values[itemId];
	}

	public put(item: BareFontInfo, value: FontInfo): void {
		consoleObservableLogger.debug(`>>> Entering put(item=${item},value=${value})`);
		const itemId = item.getId();
		consoleObservableLogger.debug(`put(item=${item},value=${value}): itemId → ${itemId}`);
		this._keys[itemId] = item;
		this._values[itemId] = value;
		consoleObservableLogger.debug(`<<< Exiting put(item=${item},value=${value})`);
	}

	public remove(item: FontInfo): void {
		consoleObservableLogger.debug(`>>> Entering remove(item=${item})`);
		const itemId = item.getId();
		consoleObservableLogger.debug(`remove(item=${item}): itemId → ${itemId}`);
		delete this._keys[itemId];
		delete this._values[itemId];
		consoleObservableLogger.debug(`<<< Exiting remove(item=${item})`);
	}

	public getValues(): FontInfo[] {
		consoleObservableLogger.debug('>>> Entering getValues()');
		consoleObservableLogger.debug('<<< Exiting getValues()');
		return Object.keys(this._keys).map(id => this._values[id]);
	}
}

export const FontMeasurements = new FontMeasurementsImpl();
