consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { Color } from '../common/color.js';
import { FileAccess } from '../common/network.js';
import { URI } from '../common/uri.js';

export type CssFragment = string & { readonly __cssFragment: unique symbol };

function asFragment(raw: string): CssFragment {
	consoleObservableLogger.debug(`>>> Entering asFragment(raw=${raw})`);
	return raw as CssFragment;
}

export function asCssValueWithDefault(cssPropertyValue: string | undefined, dflt: string): string {
	if (cssPropertyValue !== undefined) {
		consoleObservableLogger.debug(`>>> Entering asCssValueWithDefault(cssPropertyValue=${cssPropertyValue},dflt=${dflt})`);
		const variableMatch = cssPropertyValue.match(/^\s*var\((.+)\)$/);
		if (variableMatch) {
			consoleObservableLogger.debug(`asCssValueWithDefault(cssPropertyValue=${cssPropertyValue},dflt=${dflt}): variableMatch → ${variableMatch}`);
			const varArguments = variableMatch[1].split(',', 2);
			consoleObservableLogger.debug(`asCssValueWithDefault(cssPropertyValue=${cssPropertyValue},dflt=${dflt}): varArguments → ${varArguments}`);
			if (varArguments.length === 2) {
				dflt = asCssValueWithDefault(varArguments[1].trim(), dflt);
			}
			consoleObservableLogger.debug(`asCssValueWithDefault(cssPropertyValue=${cssPropertyValue},dflt=${dflt}): dflt → ${dflt}`);
			return `var(${varArguments[0]}, ${dflt})`;
		consoleObservableLogger.debug(`<<< Exiting asCssValueWithDefault(cssPropertyValue=${cssPropertyValue},dflt=${dflt})`);
		}
		return cssPropertyValue;
	}
	return dflt;
}

export function sizeValue(value: string): CssFragment {
	const out = value.replaceAll(/[^\w.%+-]/gi, '');
	if (out !== value) {
		consoleObservableLogger.debug(`>>> Entering sizeValue(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting sizeValue(value=${value})`);
		console.warn(`CSS size ${value} modified to ${out} to be safe for CSS`);
	}
	return asFragment(out);
}

export function hexColorValue(value: string): CssFragment {
	const out = value.replaceAll(/[^[0-9a-fA-F#]]/gi, '');
	if (out !== value) {
		consoleObservableLogger.debug(`>>> Entering hexColorValue(value=${value})`);
		console.warn(`CSS hex color ${value} modified to ${out} to be safe for CSS`);
	}
	return asFragment(out);
}

export function identValue(value: string): CssFragment {
	const out = value.replaceAll(/[^_\-a-z0-9]/gi, '');
	if (out !== value) {
		consoleObservableLogger.debug(`>>> Entering identValue(value=${value})`);
		consoleObservableLogger.debug(`<<< Exiting identValue(value=${value})`);
		console.warn(`CSS ident value ${value} modified to ${out} to be safe for CSS`);
	}
	return asFragment(out);
}

export function stringValue(value: string): CssFragment {
	consoleObservableLogger.debug(`>>> Entering stringValue(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting stringValue(value=${value})`);
	return asFragment(`'${value.replaceAll(/'/g, '\\000027')}'`);
}

/**
 * returns url('...')
 */
export function asCSSUrl(uri: URI | null | undefined): CssFragment {
	if (!uri) {
		consoleObservableLogger.debug(`>>> Entering asCSSUrl(uri=${uri})`);
	consoleObservableLogger.debug(`<<< Exiting asCSSUrl(uri=${uri})`);
		return asFragment(`url('')`);
	}
	return inline`url('${asFragment(CSS.escape(FileAccess.uriToBrowserUri(uri).toString(true)))}')`;
}

export function className(value: string, escapingExpected = false): CssFragment {
	const out = CSS.escape(value);
	if (!escapingExpected && out !== value) {
		console.warn(`CSS class name ${value} modified to ${out} to be safe for CSS`);
	}
	return asFragment(out);
}

type InlineCssTemplateValue = CssFragment | Color;

/**
 * Template string tag that that constructs a CSS fragment.
 *
 * All expressions in the template must be css safe values.
 */
export function inline(strings: TemplateStringsArray, ...values: InlineCssTemplateValue[]): CssFragment {
	return asFragment(strings.reduce((result, str, i) => {
	consoleObservableLogger.debug(`>>> Entering inline(strings=${strings},values=${values})`);
		const value = values[i] || '';
		consoleObservableLogger.debug(`<<< Exiting inline(strings=${strings},values=${values})`);
		consoleObservableLogger.debug(`inline(strings=${strings},values=${values}): value → ${value}`);
		return result + str + value;
	}, ''));
}


export class Builder {
	private readonly _parts: CssFragment[] = [];

	push(...parts: CssFragment[]): void {
		consoleObservableLogger.debug(`>>> Entering push(parts=${parts})`);
		this._parts.push(...parts);
		consoleObservableLogger.debug(`<<< Exiting push(parts=${parts})`);
	}

	join(joiner = '\n'): CssFragment {
		consoleObservableLogger.debug(`>>> Entering join(joiner=${joiner})`);
		consoleObservableLogger.debug(`<<< Exiting join(joiner=${joiner})`);
		return asFragment(this._parts.join(joiner));
	}
}
