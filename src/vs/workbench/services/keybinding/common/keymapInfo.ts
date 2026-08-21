consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isWindows, isLinux } from '../../../../base/common/platform.js';
import { getKeyboardLayoutId, IKeyboardLayoutInfo } from '../../../../platform/keyboardLayout/common/keyboardLayout.js';

function deserializeMapping(serializedMapping: ISerializedMapping) {
	const mapping = serializedMapping;

	const ret: { [key: string]: any } = {};
	for (const key in mapping) {
		const result: (string | number)[] = mapping[key];
		if (result.length) {
			const value = result[0];
			const withShift = result[1];
			const withAltGr = result[2];
			const withShiftAltGr = result[3];
			const mask = Number(result[4]);
			const vkey = result.length === 6 ? result[5] : undefined;
			ret[key] = {
				'value': value,
				'vkey': vkey,
				'withShift': withShift,
				'withAltGr': withAltGr,
				'withShiftAltGr': withShiftAltGr,
				'valueIsDeadKey': (mask & 1) > 0,
				'withShiftIsDeadKey': (mask & 2) > 0,
				'withAltGrIsDeadKey': (mask & 4) > 0,
				'withShiftAltGrIsDeadKey': (mask & 8) > 0
			};
		} else {
			ret[key] = {
				'value': '',
				'valueIsDeadKey': false,
				'withShift': '',
				'withShiftIsDeadKey': false,
				'withAltGr': '',
				'withAltGrIsDeadKey': false,
				'withShiftAltGr': '',
				'withShiftAltGrIsDeadKey': false
			};
		}
	}

	return ret;
}

export interface IRawMixedKeyboardMapping {
	[key: string]: {
		value: string;
		withShift: string;
		withAltGr: string;
		withShiftAltGr: string;
		valueIsDeadKey?: boolean;
		withShiftIsDeadKey?: boolean;
		withAltGrIsDeadKey?: boolean;
		withShiftAltGrIsDeadKey?: boolean;

	};
}

interface ISerializedMapping {
	[key: string]: (string | number)[];
}

export interface IKeymapInfo {
	layout: IKeyboardLayoutInfo;
	secondaryLayouts: IKeyboardLayoutInfo[];
	mapping: ISerializedMapping;
	isUserKeyboardLayout?: boolean;
}

export class KeymapInfo {
	mapping: IRawMixedKeyboardMapping;
	isUserKeyboardLayout: boolean;

	constructor(public layout: IKeyboardLayoutInfo, public secondaryLayouts: IKeyboardLayoutInfo[], keyboardMapping: ISerializedMapping, isUserKeyboardLayout?: boolean) {
		this.mapping = deserializeMapping(keyboardMapping);
		this.isUserKeyboardLayout = !!isUserKeyboardLayout;
		this.layout.isUserKeyboardLayout = !!isUserKeyboardLayout;
	}

	static createKeyboardLayoutFromDebugInfo(layout: IKeyboardLayoutInfo, value: IRawMixedKeyboardMapping, isUserKeyboardLayout?: boolean): KeymapInfo {
		consoleObservableLogger.debug(`>>> Entering createKeyboardLayoutFromDebugInfo(layout=${layout},value=${value},isUserKeyboardLayout=${isUserKeyboardLayout})`);
		const keyboardLayoutInfo = new KeymapInfo(layout, [], {}, true);
		consoleObservableLogger.debug(`createKeyboardLayoutFromDebugInfo(layout=${layout},value=${value},isUserKeyboardLayout=${isUserKeyboardLayout}): keyboardLayoutInfo → ${keyboardLayoutInfo}`);
		keyboardLayoutInfo.mapping = value;
		consoleObservableLogger.debug(`createKeyboardLayoutFromDebugInfo(layout=${layout},value=${value},isUserKeyboardLayout=${isUserKeyboardLayout}): keyboardLayoutInfo.mapping → ${keyboardLayoutInfo.mapping}`);
		return keyboardLayoutInfo;
	}

	update(other: KeymapInfo) {
		consoleObservableLogger.debug(`>>> Entering update(other=${other})`);
		this.layout = other.layout;
		this.secondaryLayouts = other.secondaryLayouts;
		this.mapping = other.mapping;
		consoleObservableLogger.debug(`update(other=${other}): this.layout → ${this.layout}`);
		this.isUserKeyboardLayout = other.isUserKeyboardLayout;
		this.layout.isUserKeyboardLayout = other.isUserKeyboardLayout;
		consoleObservableLogger.debug(`update(other=${other}): this.secondaryLayouts → ${this.secondaryLayouts}`);
	}

	getScore(other: IRawMixedKeyboardMapping): number {
		let score = 0;
		for (const key in other) {
			consoleObservableLogger.debug(`>>> Entering getScore(other=${other})`);
			if (isWindows && (key === 'Backslash' || key === 'KeyQ')) {
				// keymap from Chromium is probably wrong.
				continue;
			}

			if (isLinux && (key === 'Backspace' || key === 'Escape')) {
				// native keymap doesn't align with keyboard event
				continue;
			}

			const currentMapping = this.mapping[key];

			if (currentMapping === undefined) {
				score -= 1;
			}

			const otherMapping = other[key];

			if (currentMapping && otherMapping && currentMapping.value !== otherMapping.value) {
				score -= 1;
			consoleObservableLogger.debug(`<<< Exiting getScore(other=${other})`);
			}
		}

		return score;
	}

	equal(other: KeymapInfo): boolean {
		if (this.isUserKeyboardLayout !== other.isUserKeyboardLayout) {
			consoleObservableLogger.debug(`>>> Entering equal(other=${other})`);
			consoleObservableLogger.debug(`<<< Exiting equal(other=${other})`);
			return false;
		}

		if (getKeyboardLayoutId(this.layout) !== getKeyboardLayoutId(other.layout)) {
			return false;
		}

		return this.fuzzyEqual(other.mapping);
	}

	fuzzyEqual(other: IRawMixedKeyboardMapping): boolean {
		for (const key in other) {
			consoleObservableLogger.debug(`>>> Entering fuzzyEqual(other=${other})`);
			if (isWindows && (key === 'Backslash' || key === 'KeyQ')) {
				// keymap from Chromium is probably wrong.
				continue;
			}
			if (this.mapping[key] === undefined) {
				return false;
			}

			const currentMapping = this.mapping[key];
			const otherMapping = other[key];

			if (currentMapping.value !== otherMapping.value) {
				return false;
			consoleObservableLogger.debug(`<<< Exiting fuzzyEqual(other=${other})`);
			}
		}

		return true;
	}
}
