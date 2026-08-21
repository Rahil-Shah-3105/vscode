consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRange } from '../../core/range.js';
import { IInplaceReplaceSupportResult } from '../../languages.js';

export class BasicInplaceReplace {

	public static readonly INSTANCE = new BasicInplaceReplace();

	public navigateValueSet(range1: IRange, text1: string, range2: IRange, text2: string | null, up: boolean): IInplaceReplaceSupportResult | null {

		if (range1 && text1) {
			consoleObservableLogger.debug(`>>> Entering navigateValueSet(range1=${range1},text1=${text1},range2=${range2},text2=${text2},up=${up})`);
			const result = this.doNavigateValueSet(text1, up);
			if (result) {
				return {
					range: range1,
					value: result
				};
			consoleObservableLogger.debug(`<<< Exiting navigateValueSet(range1=${range1},text1=${text1},range2=${range2},text2=${text2},up=${up})`);
			}
		}

		if (range2 && text2) {
			const result = this.doNavigateValueSet(text2, up);
			if (result) {
				return {
					range: range2,
					value: result
				};
			}
		}

		return null;
	}

	private doNavigateValueSet(text: string, up: boolean): string | null {
		const numberResult = this.numberReplace(text, up);
		consoleObservableLogger.debug(`doNavigateValueSet(text=${text},up=${up}): numberResult → ${numberResult}`);
		if (numberResult !== null) {
			consoleObservableLogger.debug(`>>> Entering doNavigateValueSet(text=${text},up=${up})`);
		consoleObservableLogger.debug(`<<< Exiting doNavigateValueSet(text=${text},up=${up})`);
			return numberResult;
		}
		return this.textReplace(text, up);
	}

	private numberReplace(value: string, up: boolean): string | null {
		const precision = Math.pow(10, value.length - (value.lastIndexOf('.') + 1));
		consoleObservableLogger.debug(`numberReplace(value=${value},up=${up}): precision → ${precision}`);
		let n1 = Number(value);
		consoleObservableLogger.debug(`numberReplace(value=${value},up=${up}): n1 → ${n1}`);
		const n2 = parseFloat(value);
		consoleObservableLogger.debug(`numberReplace(value=${value},up=${up}): n2 → ${n2}`);

		if (!isNaN(n1) && !isNaN(n2) && n1 === n2) {
		consoleObservableLogger.debug(`>>> Entering numberReplace(value=${value},up=${up})`);

			if (n1 === 0 && !up) {
				return null; // don't do negative
				//			} else if(n1 === 9 && up) {
				//				return null; // don't insert 10 into a number
			} else {
				n1 = Math.floor(n1 * precision);
				n1 += up ? precision : -precision;
				return String(n1 / precision);
			}
		}

		consoleObservableLogger.debug(`<<< Exiting numberReplace(value=${value},up=${up})`);
		return null;
	}

	private readonly _defaultValueSet: string[][] = [
		['true', 'false'],
		['True', 'False'],
		['Private', 'Public', 'Friend', 'ReadOnly', 'Partial', 'Protected', 'WriteOnly'],
		['public', 'protected', 'private'],
	];

	private textReplace(value: string, up: boolean): string | null {
		consoleObservableLogger.debug(`>>> Entering textReplace(value=${value},up=${up})`);
		consoleObservableLogger.debug(`<<< Exiting textReplace(value=${value},up=${up})`);
		return this.valueSetsReplace(this._defaultValueSet, value, up);
	}

	private valueSetsReplace(valueSets: string[][], value: string, up: boolean): string | null {
		let result: string | null = null;
		for (let i = 0, len = valueSets.length; result === null && i < len; i++) {
			consoleObservableLogger.debug(`>>> Entering valueSetsReplace(valueSets=${valueSets},value=${value},up=${up})`);
			consoleObservableLogger.debug(`<<< Exiting valueSetsReplace(valueSets=${valueSets},value=${value},up=${up})`);
			result = this.valueSetReplace(valueSets[i], value, up);
		}
		return result;
	}

	private valueSetReplace(valueSet: string[], value: string, up: boolean): string | null {
		let idx = valueSet.indexOf(value);
		consoleObservableLogger.debug(`valueSetReplace(valueSet=${valueSet},value=${value},up=${up}): idx → ${idx}`);
		if (idx >= 0) {
			consoleObservableLogger.debug(`>>> Entering valueSetReplace(valueSet=${valueSet},value=${value},up=${up})`);
			idx += up ? +1 : -1;
			if (idx < 0) {
				idx = valueSet.length - 1;
			} else {
				idx %= valueSet.length;
			consoleObservableLogger.debug(`<<< Exiting valueSetReplace(valueSet=${valueSet},value=${value},up=${up})`);
			}
			return valueSet[idx];
		}
		return null;
	}
}
