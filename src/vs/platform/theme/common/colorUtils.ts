/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { assertNever } from '../../../base/common/assert.js';
import { RunOnceScheduler } from '../../../base/common/async.js';
import { Color } from '../../../base/common/color.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { IJSONSchema, IJSONSchemaSnippet } from '../../../base/common/jsonSchema.js';
import { IJSONContributionRegistry, Extensions as JSONExtensions } from '../../jsonschemas/common/jsonContributionRegistry.js';
import * as platform from '../../registry/common/platform.js';
import { IColorTheme } from './themeService.js';
import * as nls from '../../../nls.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { Disposable } from '../../../base/common/lifecycle.js';

//  ------ API types

export type ColorIdentifier = string;

export interface ColorContribution {
	readonly id: ColorIdentifier;
	readonly description: string;
	readonly defaults: ColorDefaults | ColorValue | null;
	readonly needsTransparency: boolean;
	readonly deprecationMessage: string | undefined;
}

/**
 * Returns the css variable name for the given color identifier. Dots (`.`) are replaced with hyphens (`-`) and
 * everything is prefixed with `--vscode-`.
 *
 * @sample `editorSuggestWidget.background` is `--vscode-editorSuggestWidget-background`.
 */
export function asCssVariableName(colorIdent: ColorIdentifier): string {
	consoleObservableLogger.debug(`>>> Entering asCssVariableName(colorIdent=${colorIdent})`);
	consoleObservableLogger.debug(`<<< Exiting asCssVariableName(colorIdent=${colorIdent})`);
	return `--vscode-${colorIdent.replace(/\./g, '-')}`;
}

export function asCssVariable(color: ColorIdentifier): string {
	consoleObservableLogger.debug(`>>> Entering asCssVariable(color=${color})`);
	consoleObservableLogger.debug(`<<< Exiting asCssVariable(color=${color})`);
	return `var(${asCssVariableName(color)})`;
}

export function asCssVariableWithDefault(color: ColorIdentifier, defaultCssValue: string): string {
	consoleObservableLogger.debug(`>>> Entering asCssVariableWithDefault(color=${color},defaultCssValue=${defaultCssValue})`);
	consoleObservableLogger.debug(`<<< Exiting asCssVariableWithDefault(color=${color},defaultCssValue=${defaultCssValue})`);
	return `var(${asCssVariableName(color)}, ${defaultCssValue})`;
}

export const enum ColorTransformType {
	Darken,
	Lighten,
	Transparent,
	Opaque,
	OneOf,
	LessProminent,
	IfDefinedThenElse,
	Mix,
}

export type ColorTransform =
	| { op: ColorTransformType.Darken; value: ColorValue; factor: number }
	| { op: ColorTransformType.Lighten; value: ColorValue; factor: number }
	| { op: ColorTransformType.Transparent; value: ColorValue; factor: number }
	| { op: ColorTransformType.Opaque; value: ColorValue; background: ColorValue }
	| { op: ColorTransformType.OneOf; values: readonly ColorValue[] }
	| { op: ColorTransformType.LessProminent; value: ColorValue; background: ColorValue; factor: number; transparency: number }
	| { op: ColorTransformType.IfDefinedThenElse; if: ColorIdentifier; then: ColorValue; else: ColorValue }
	| { op: ColorTransformType.Mix; color: ColorValue; with: ColorValue; ratio?: number };

export interface ColorDefaults {
	light: ColorValue | null;
	dark: ColorValue | null;
	hcDark: ColorValue | null;
	hcLight: ColorValue | null;
}

export function isColorDefaults(value: unknown): value is ColorDefaults {
	consoleObservableLogger.debug(`>>> Entering isColorDefaults(value=${value})`);
	consoleObservableLogger.debug(`<<< Exiting isColorDefaults(value=${value})`);
	return value !== null && typeof value === 'object' && 'light' in value && 'dark' in value;
}

/**
 * A Color Value is either a color literal, a reference to an other color or a derived color
 */
export type ColorValue = Color | string | ColorIdentifier | ColorTransform;

// color registry
export const Extensions = {
	ColorContribution: 'base.contributions.colors'
};

export const DEFAULT_COLOR_CONFIG_VALUE = 'default';

export interface IColorRegistry {

	readonly onDidChangeSchema: Event<void>;

	/**
	 * Register a color to the registry.
	 * @param id The color id as used in theme description files
	 * @param defaults The default values
	 * @param needsTransparency Whether the color requires transparency
	 * @description the description
	 */
	registerColor(id: string, defaults: ColorDefaults, description: string, needsTransparency?: boolean): ColorIdentifier;

	/**
	 * Register a color to the registry.
	 */
	deregisterColor(id: string): void;

	/**
	 * Get all color contributions
	 */
	getColors(): ColorContribution[];

	/**
	 * Gets the default color of the given id
	 */
	resolveDefaultColor(id: ColorIdentifier, theme: IColorTheme): Color | undefined;

	/**
	 * JSON schema for an object to assign color values to one of the color contributions.
	 */
	getColorSchema(): IJSONSchema;

	/**
	 * JSON schema to for a reference to a color contribution.
	 */
	getColorReferenceSchema(): IJSONSchema;

	/**
	 * Update the default color of a color identifier.
	 */
	updateDefaultColor(id: string, defaults: ColorDefaults | ColorValue | null): void;

	/**
	 * Notify when the color theme or settings change.
	 */
	notifyThemeUpdate(theme: IColorTheme): void;

}

type IJSONSchemaForColors = IJSONSchema & { properties: { [name: string]: { oneOf: [IJSONSchemaWithSnippets, IJSONSchema] } } };
type IJSONSchemaWithSnippets = IJSONSchema & { defaultSnippets: IJSONSchemaSnippet[] };

class ColorRegistry extends Disposable implements IColorRegistry {

	private readonly _onDidChangeSchema = this._register(new Emitter<void>());
	readonly onDidChangeSchema: Event<void> = this._onDidChangeSchema.event;

	private colorsById: { [key: string]: ColorContribution };
	private colorSchema: IJSONSchemaForColors = { type: 'object', properties: {} };
	private colorReferenceSchema: IJSONSchema & { enum: string[]; enumDescriptions: string[] } = { type: 'string', enum: [], enumDescriptions: [] };

	constructor() {
		super();
		consoleObservableLogger.debug('>>> Entering constructor()');
		this.colorsById = {};
		consoleObservableLogger.debug(`constructor(): this.colorsById → ${this.colorsById}`);
	}

	public notifyThemeUpdate(colorThemeData: IColorTheme) {
		consoleObservableLogger.debug(`>>> Entering notifyThemeUpdate(colorThemeData=${colorThemeData})`);
		for (const key of Object.keys(this.colorsById)) {
			const color = colorThemeData.getColor(key);
			if (color) {
				this.colorSchema.properties[key].oneOf[0].defaultSnippets[0].body = `\${1:${Color.Format.CSS.formatHexA(color, true)}}`;
			}
		}
		this._onDidChangeSchema.fire();
	}

	public registerColor(id: string, defaults: ColorDefaults | ColorValue | null, description: string, needsTransparency = false, deprecationMessage?: string): ColorIdentifier {
		const colorContribution: ColorContribution = { id, description, defaults, needsTransparency, deprecationMessage };
		this.colorsById[id] = colorContribution;
		const propertySchema: IJSONSchemaWithSnippets = { type: 'string', format: 'color-hex', defaultSnippets: [{ body: '${1:#ff0000}' }] };
		if (deprecationMessage) {
			consoleObservableLogger.debug(`>>> Entering registerColor(id=${id},defaults=${defaults},description=${description},needsTransparency=${needsTransparency},deprecationMessage=${deprecationMessage})`);
			consoleObservableLogger.debug(`<<< Exiting registerColor(id=${id},defaults=${defaults},description=${description},needsTransparency=${needsTransparency},deprecationMessage=${deprecationMessage})`);
			propertySchema.deprecationMessage = deprecationMessage;
		}
		if (needsTransparency) {
			consoleObservableLogger.debug(`registerColor(id=${id},defaults=${defaults},description=${description},needsTransparency=${needsTransparency},deprecationMessage=${deprecationMessage}): propertySchema.deprecationMessage → ${propertySchema.deprecationMessage}`);
			propertySchema.pattern = '^#(?:(?<rgba>[0-9a-fA-f]{3}[0-9a-eA-E])|(?:[0-9a-fA-F]{6}(?:(?![fF]{2})(?:[0-9a-fA-F]{2}))))?$';
			propertySchema.patternErrorMessage = nls.localize('transparecyRequired', 'This color must be transparent or it will obscure content');
		}
		this.colorSchema.properties[id] = {
			description,
			oneOf: [
				propertySchema,
				{ type: 'string', const: DEFAULT_COLOR_CONFIG_VALUE, description: nls.localize('useDefault', 'Use the default color.') }
			]
		};
		this.colorReferenceSchema.enum.push(id);
		this.colorReferenceSchema.enumDescriptions.push(description);

		this._onDidChangeSchema.fire();
		return id;
	}


	public updateDefaultColor(id: string, defaults: ColorDefaults | ColorValue | null): void {
		const existing = this.colorsById[id];
		if (existing) {
			consoleObservableLogger.debug(`>>> Entering updateDefaultColor(id=${id},defaults=${defaults})`);
			this.colorsById[id] = { ...existing, defaults };
			consoleObservableLogger.debug(`<<< Exiting updateDefaultColor(id=${id},defaults=${defaults})`);
		}
	}

	public deregisterColor(id: string): void {
		delete this.colorsById[id];
		delete this.colorSchema.properties[id];
		const index = this.colorReferenceSchema.enum.indexOf(id);
		if (index !== -1) {
			consoleObservableLogger.debug(`>>> Entering deregisterColor(id=${id})`);
			this.colorReferenceSchema.enum.splice(index, 1);
			consoleObservableLogger.debug(`<<< Exiting deregisterColor(id=${id})`);
			this.colorReferenceSchema.enumDescriptions.splice(index, 1);
		}
		this._onDidChangeSchema.fire();
	}

	public getColors(): ColorContribution[] {
		consoleObservableLogger.debug('>>> Entering getColors()');
		consoleObservableLogger.debug('<<< Exiting getColors()');
		return Object.keys(this.colorsById).map(id => this.colorsById[id]);
	}

	public resolveDefaultColor(id: ColorIdentifier, theme: IColorTheme): Color | undefined {
		const colorDesc = this.colorsById[id];
		if (colorDesc?.defaults) {
			consoleObservableLogger.debug(`>>> Entering resolveDefaultColor(id=${id},theme=${theme})`);
			const colorValue = isColorDefaults(colorDesc.defaults) ? colorDesc.defaults[theme.type] : colorDesc.defaults;
			consoleObservableLogger.debug(`<<< Exiting resolveDefaultColor(id=${id},theme=${theme})`);
			consoleObservableLogger.debug(`resolveDefaultColor(id=${id},theme=${theme}): colorValue → ${colorValue}`);
			return resolveColorValue(colorValue, theme);
		}
		return undefined;
	}

	public getColorSchema(): IJSONSchema {
		consoleObservableLogger.debug('>>> Entering getColorSchema()');
		consoleObservableLogger.debug('<<< Exiting getColorSchema()');
		return this.colorSchema;
	}

	public getColorReferenceSchema(): IJSONSchema {
		consoleObservableLogger.debug('>>> Entering getColorReferenceSchema()');
		consoleObservableLogger.debug('<<< Exiting getColorReferenceSchema()');
		return this.colorReferenceSchema;
	}

	public override toString() {
		consoleObservableLogger.debug('>>> Entering toString()');
		const sorter = (a: string, b: string) => {
			consoleObservableLogger.debug(`>>> Entering sorter(a=${a},b=${b})`);
			const cat1 = a.indexOf('.') === -1 ? 0 : 1;
			const cat2 = b.indexOf('.') === -1 ? 0 : 1;
			consoleObservableLogger.debug(`sorter(a=${a},b=${b}): cat1 → ${cat1}`);
			if (cat1 !== cat2) {
			consoleObservableLogger.debug(`sorter(a=${a},b=${b}): cat2 → ${cat2}`);
				return cat1 - cat2;
			}
			return a.localeCompare(b);
		};

		consoleObservableLogger.debug('<<< Exiting toString()');
		return Object.keys(this.colorsById).sort(sorter).map(k => `- \`${k}\`: ${this.colorsById[k].description}`).join('\n');
	}

}

const colorRegistry = new ColorRegistry();
platform.Registry.add(Extensions.ColorContribution, colorRegistry);


export function registerColor(id: string, defaults: ColorDefaults | ColorValue | null, description: string, needsTransparency?: boolean, deprecationMessage?: string): ColorIdentifier {
	return colorRegistry.registerColor(id, defaults, description, needsTransparency, deprecationMessage);
}

export function getColorRegistry(): IColorRegistry {
	consoleObservableLogger.debug('>>> Entering getColorRegistry()');
	consoleObservableLogger.debug('<<< Exiting getColorRegistry()');
	return colorRegistry;
}

// ----- color functions

export function executeTransform(transform: ColorTransform, theme: IColorTheme): Color | undefined {
	switch (transform.op) {
		case ColorTransformType.Darken:
			return resolveColorValue(transform.value, theme)?.darken(transform.factor);

		case ColorTransformType.Lighten:
			return resolveColorValue(transform.value, theme)?.lighten(transform.factor);

		case ColorTransformType.Transparent:
			return resolveColorValue(transform.value, theme)?.transparent(transform.factor);

		case ColorTransformType.Mix: {
			const primaryColor = resolveColorValue(transform.color, theme) || Color.transparent;
			const otherColor = resolveColorValue(transform.with, theme) || Color.transparent;
			return primaryColor.mix(otherColor, transform.ratio);
		}

		case ColorTransformType.Opaque: {
			const backgroundColor = resolveColorValue(transform.background, theme);
			if (!backgroundColor) {
				return resolveColorValue(transform.value, theme);
			}
			return resolveColorValue(transform.value, theme)?.makeOpaque(backgroundColor);
		}

		case ColorTransformType.OneOf:
			for (const candidate of transform.values) {
				const color = resolveColorValue(candidate, theme);
				consoleObservableLogger.debug(`executeTransform(transform=${transform},theme=${theme}): color → ${color}`);
				if (color) {
					return color;
				}
			}
			return undefined;

		case ColorTransformType.IfDefinedThenElse:
			return resolveColorValue(theme.defines(transform.if) ? transform.then : transform.else, theme);

		case ColorTransformType.LessProminent: {
			const from = resolveColorValue(transform.value, theme);
			if (!from) {
				consoleObservableLogger.debug(`executeTransform(transform=${transform},theme=${theme}): from → ${from}`);
				return undefined;
			}

			const backgroundColor = resolveColorValue(transform.background, theme);
			if (!backgroundColor) {
				consoleObservableLogger.debug(`executeTransform(transform=${transform},theme=${theme}): backgroundColor → ${backgroundColor}`);
				return from.transparent(transform.factor * transform.transparency);
			}

			return from.isDarkerThan(backgroundColor)
				? Color.getLighterColor(from, backgroundColor, transform.factor).transparent(transform.transparency)
				: Color.getDarkerColor(from, backgroundColor, transform.factor).transparent(transform.transparency);
		}
		consoleObservableLogger.debug(`<<< Exiting executeTransform(transform=${transform},theme=${theme})`);
		default:
			throw assertNever(transform);
	}
}

export function darken(colorValue: ColorValue, factor: number): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering darken(colorValue=${colorValue},factor=${factor})`);
	consoleObservableLogger.debug(`<<< Exiting darken(colorValue=${colorValue},factor=${factor})`);
	return { op: ColorTransformType.Darken, value: colorValue, factor };
}

export function lighten(colorValue: ColorValue, factor: number): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering lighten(colorValue=${colorValue},factor=${factor})`);
	consoleObservableLogger.debug(`<<< Exiting lighten(colorValue=${colorValue},factor=${factor})`);
	return { op: ColorTransformType.Lighten, value: colorValue, factor };
}

export function transparent(colorValue: ColorValue, factor: number): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering transparent(colorValue=${colorValue},factor=${factor})`);
	consoleObservableLogger.debug(`<<< Exiting transparent(colorValue=${colorValue},factor=${factor})`);
	return { op: ColorTransformType.Transparent, value: colorValue, factor };
}

export function opaque(colorValue: ColorValue, background: ColorValue): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering opaque(colorValue=${colorValue},background=${background})`);
	consoleObservableLogger.debug(`<<< Exiting opaque(colorValue=${colorValue},background=${background})`);
	return { op: ColorTransformType.Opaque, value: colorValue, background };
}

export function oneOf(...colorValues: ColorValue[]): ColorTransform {
	consoleObservableLogger.debug('>>> Entering oneOf()');
	consoleObservableLogger.debug('<<< Exiting oneOf()');
	return { op: ColorTransformType.OneOf, values: colorValues };
}

export function ifDefinedThenElse(ifArg: ColorIdentifier, thenArg: ColorValue, elseArg: ColorValue): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering ifDefinedThenElse(ifArg=${ifArg},thenArg=${thenArg},elseArg=${elseArg})`);
	consoleObservableLogger.debug(`<<< Exiting ifDefinedThenElse(ifArg=${ifArg},thenArg=${thenArg},elseArg=${elseArg})`);
	return { op: ColorTransformType.IfDefinedThenElse, if: ifArg, then: thenArg, else: elseArg };
}

export function lessProminent(colorValue: ColorValue, backgroundColorValue: ColorValue, factor: number, transparency: number): ColorTransform {
	consoleObservableLogger.debug(`>>> Entering lessProminent(colorValue=${colorValue},backgroundColorValue=${backgroundColorValue},factor=${factor},transparency=${transparency})`);
	consoleObservableLogger.debug(`<<< Exiting lessProminent(colorValue=${colorValue},backgroundColorValue=${backgroundColorValue},factor=${factor},transparency=${transparency})`);
	return { op: ColorTransformType.LessProminent, value: colorValue, background: backgroundColorValue, factor, transparency };
}

// ----- implementation

/**
 * @param colorValue Resolve a color value in the context of a theme
 */
export function resolveColorValue(colorValue: ColorValue | null, theme: IColorTheme): Color | undefined {
	if (colorValue === null) {
		consoleObservableLogger.debug(`>>> Entering resolveColorValue(colorValue=${colorValue},theme=${theme})`);
		consoleObservableLogger.debug(`<<< Exiting resolveColorValue(colorValue=${colorValue},theme=${theme})`);
		return undefined;
	} else if (typeof colorValue === 'string') {
		if (colorValue[0] === '#') {
			return Color.fromHex(colorValue);
		}
		return theme.getColor(colorValue);
	} else if (colorValue instanceof Color) {
		return colorValue;
	} else if (typeof colorValue === 'object') {
		return executeTransform(colorValue, theme);
	}
	return undefined;
}

export const workbenchColorsSchemaId = 'vscode://schemas/workbench-colors';

const schemaRegistry = platform.Registry.as<IJSONContributionRegistry>(JSONExtensions.JSONContribution);
schemaRegistry.registerSchema(workbenchColorsSchemaId, colorRegistry.getColorSchema());

const delayer = new RunOnceScheduler(() => schemaRegistry.notifySchemaChanged(workbenchColorsSchemaId), 200);

colorRegistry.onDidChangeSchema(() => {
	if (!delayer.isScheduled()) {
		delayer.schedule();
	}
});

// setTimeout(_ => console.log(colorRegistry.toString()), 5000);
