consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Color, HSLA } from '../../../base/common/color.js';
import { IPosition } from '../core/position.js';
import { IRange } from '../core/range.js';
import { IColor, IColorInformation } from '../languages.js';

export interface IDocumentColorComputerTarget {
	getValue(): string;
	positionAt(offset: number): IPosition;
	findMatches(regex: RegExp): RegExpMatchArray[];
}

function _parseCaptureGroups(captureGroups: IterableIterator<string>) {
	consoleObservableLogger.debug(`>>> Entering _parseCaptureGroups(captureGroups=${captureGroups})`);
	const values = [];
	for (const captureGroup of captureGroups) {
		const parsedNumber = Number(captureGroup);
		if (parsedNumber || parsedNumber === 0 && captureGroup.replace(/\s/g, '') !== '') {
			values.push(parsedNumber);
		}
	}
	return values;
}

function _toIColor(r: number, g: number, b: number, a: number): IColor {
	consoleObservableLogger.debug(`>>> Entering _toIColor(r=${r},g=${g},b=${b},a=${a})`);
	consoleObservableLogger.debug(`<<< Exiting _toIColor(r=${r},g=${g},b=${b},a=${a})`);
	return {
		red: r / 255,
		blue: b / 255,
		green: g / 255,
		alpha: a
	};
}

function _findRange(model: IDocumentColorComputerTarget, match: RegExpMatchArray): IRange | undefined {
	const index = match.index;
	const length = match[0].length;
	if (index === undefined) {
		consoleObservableLogger.debug(`>>> Entering _findRange(model=${model},match=${match})`);
		return;
	}
	const startPosition = model.positionAt(index);
	const range: IRange = {
		startLineNumber: startPosition.lineNumber,
		startColumn: startPosition.column,
		endLineNumber: startPosition.lineNumber,
		endColumn: startPosition.column + length
	};
	consoleObservableLogger.debug(`_findRange(model=${model},match=${match}): startPosition → ${startPosition}`);
	return range;
}

function _findHexColorInformation(range: IRange | undefined, hexValue: string) {
	consoleObservableLogger.debug(`>>> Entering _findHexColorInformation(range=${range},hexValue=${hexValue})`);
	if (!range) {
		return;
	}
	const parsedHexColor = Color.Format.CSS.parseHex(hexValue);
	consoleObservableLogger.debug(`_findHexColorInformation(range=${range},hexValue=${hexValue}): parsedHexColor → ${parsedHexColor}`);
	if (!parsedHexColor) {
	consoleObservableLogger.debug(`<<< Exiting _findHexColorInformation(range=${range},hexValue=${hexValue})`);
		return;
	}
	return {
		range: range,
		color: _toIColor(parsedHexColor.rgba.r, parsedHexColor.rgba.g, parsedHexColor.rgba.b, parsedHexColor.rgba.a)
	};
}

function _findRGBColorInformation(range: IRange | undefined, matches: RegExpMatchArray[], isAlpha: boolean) {
	consoleObservableLogger.debug(`>>> Entering _findRGBColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha})`);
	if (!range || matches.length !== 1) {
		return;
	}
	const match = matches[0];
	const captureGroups = match.values();
	consoleObservableLogger.debug(`_findRGBColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha}): captureGroups → ${captureGroups}`);
	const parsedRegex = _parseCaptureGroups(captureGroups);
	consoleObservableLogger.debug(`<<< Exiting _findRGBColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha})`);
	return {
		range: range,
		color: _toIColor(parsedRegex[0], parsedRegex[1], parsedRegex[2], isAlpha ? parsedRegex[3] : 1)
	};
}

function _findHSLColorInformation(range: IRange | undefined, matches: RegExpMatchArray[], isAlpha: boolean) {
	consoleObservableLogger.debug(`>>> Entering _findHSLColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha})`);
	if (!range || matches.length !== 1) {
		return;
	}
	const match = matches[0];
	const captureGroups = match.values();
	consoleObservableLogger.debug(`_findHSLColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha}): captureGroups → ${captureGroups}`);
	const parsedRegex = _parseCaptureGroups(captureGroups);
	consoleObservableLogger.debug(`_findHSLColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha}): parsedRegex → ${parsedRegex}`);
	const colorEquivalent = new Color(new HSLA(parsedRegex[0], parsedRegex[1] / 100, parsedRegex[2] / 100, isAlpha ? parsedRegex[3] : 1));
	consoleObservableLogger.debug(`<<< Exiting _findHSLColorInformation(range=${range},matches=${matches},isAlpha=${isAlpha})`);
	return {
		range: range,
		color: _toIColor(colorEquivalent.rgba.r, colorEquivalent.rgba.g, colorEquivalent.rgba.b, colorEquivalent.rgba.a)
	};
}

function _findMatches(model: IDocumentColorComputerTarget | string, regex: RegExp): RegExpMatchArray[] {
	if (typeof model === 'string') {
		consoleObservableLogger.debug(`>>> Entering _findMatches(model=${model},regex=${regex})`);
		consoleObservableLogger.debug(`<<< Exiting _findMatches(model=${model},regex=${regex})`);
		return [...model.matchAll(regex)];
	} else {
		return model.findMatches(regex);
	}
}

function computeColors(model: IDocumentColorComputerTarget): IColorInformation[] {
	const result: IColorInformation[] = [];
	// Early validation for RGB and HSL (including CSS Level 4 syntax with / separator)
	const initialValidationRegex = /\b(rgb|rgba|hsl|hsla)(\([0-9\s,.\%\/]*\))|^(#)([A-Fa-f0-9]{3})\b|^(#)([A-Fa-f0-9]{4})\b|^(#)([A-Fa-f0-9]{6})\b|^(#)([A-Fa-f0-9]{8})\b|(?<=['"\s])(#)([A-Fa-f0-9]{3})\b|(?<=['"\s])(#)([A-Fa-f0-9]{4})\b|(?<=['"\s])(#)([A-Fa-f0-9]{6})\b|(?<=['"\s])(#)([A-Fa-f0-9]{8})\b/gm;
	const initialValidationMatches = _findMatches(model, initialValidationRegex);

	// Potential colors have been found, validate the parameters
	if (initialValidationMatches.length > 0) {
		consoleObservableLogger.debug(`>>> Entering computeColors(model=${model})`);
		for (const initialMatch of initialValidationMatches) {
			const initialCaptureGroups = initialMatch.filter(captureGroup => captureGroup !== undefined);
			consoleObservableLogger.debug(`computeColors(model=${model}): initialCaptureGroups → ${initialCaptureGroups}`);
			const colorScheme = initialCaptureGroups[1];
			const colorParameters = initialCaptureGroups[2];
			if (!colorParameters) {
				continue;
			}
			let colorInformation;
			if (colorScheme === 'rgb') {
				// Supports both comma-separated (rgb(255, 0, 0)) and CSS Level 4 space-separated syntax (rgb(255 0 0))
				const regexParameters = /^\(\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*[\s,]\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*[\s,]\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*\)$/gm;
				colorInformation = _findRGBColorInformation(_findRange(model, initialMatch), _findMatches(colorParameters, regexParameters), false);
			} else if (colorScheme === 'rgba') {
				// Supports both comma-separated (rgba(255, 0, 0, 0.5)) and CSS Level 4 syntax (rgba(255 0 0 / 0.5))
				const regexParameters = /^\(\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*[\s,]\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*[\s,]\s*(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])\s*(?:[\s,]|[\s]*\/)\s*(0[.][0-9]+|[.][0-9]+|[01][.]|[01])\s*\)$/gm;
				colorInformation = _findRGBColorInformation(_findRange(model, initialMatch), _findMatches(colorParameters, regexParameters), true);
			} else if (colorScheme === 'hsl') {
				const regexParameters = /^\(\s*((?:360(?:\.0+)?|(?:36[0]|3[0-5][0-9]|[12][0-9][0-9]|[1-9]?[0-9])(?:\.\d+)?))\s*[\s,]\s*(100(?:\.0+)?|\d{1,2}[.]\d*|\d{1,2})%\s*[\s,]\s*(100(?:\.0+)?|\d{1,2}[.]\d*|\d{1,2})%\s*\)$/gm;
				colorInformation = _findHSLColorInformation(_findRange(model, initialMatch), _findMatches(colorParameters, regexParameters), false);
			} else if (colorScheme === 'hsla') {
				// Supports both comma-separated (hsla(253, 100%, 50%, 0.5)) and CSS Level 4 syntax (hsla(253 100% 50% / 0.5))
				const regexParameters = /^\(\s*((?:360(?:\.0+)?|(?:36[0]|3[0-5][0-9]|[12][0-9][0-9]|[1-9]?[0-9])(?:\.\d+)?))\s*[\s,]\s*(100(?:\.0+)?|\d{1,2}[.]\d*|\d{1,2})%\s*[\s,]\s*(100(?:\.0+)?|\d{1,2}[.]\d*|\d{1,2})%\s*(?:[\s,]|[\s]*\/)\s*(0[.][0-9]+|[.][0-9]+|[01][.]0*|[01])\s*\)$/gm;
				consoleObservableLogger.debug(`computeColors(model=${model}): regexParameters → ${regexParameters}`);
				colorInformation = _findHSLColorInformation(_findRange(model, initialMatch), _findMatches(colorParameters, regexParameters), true);
			} else if (colorScheme === '#') {
				colorInformation = _findHexColorInformation(_findRange(model, initialMatch), colorScheme + colorParameters);
			}
			if (colorInformation) {
				result.push(colorInformation);
			}
		consoleObservableLogger.debug(`<<< Exiting computeColors(model=${model})`);
		}
	}
	consoleObservableLogger.debug(`computeColors(model=${model}): colorInformation → ${colorInformation}`);
	return result;
}

/**
 * Returns an array of all default document colors in the provided document
 */
export function computeDefaultDocumentColors(model: IDocumentColorComputerTarget): IColorInformation[] {
	if (!model || typeof model.getValue !== 'function' || typeof model.positionAt !== 'function') {
		consoleObservableLogger.debug(`>>> Entering computeDefaultDocumentColors(model=${model})`);
		consoleObservableLogger.debug(`<<< Exiting computeDefaultDocumentColors(model=${model})`);
		// Unknown caller!
		return [];
	}
	return computeColors(model);
}
