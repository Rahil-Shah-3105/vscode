consoleObservableLogger = new ConsoleObservableLogger();
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Open ended enum at runtime
 */
export const enum LanguageId {
	Null = 0,
	PlainText = 1
}

/**
 * A font style. Values are 2^x such that a bit mask can be used.
 */
export const enum FontStyle {
	NotSet = -1,
	None = 0,
	Italic = 1,
	Bold = 2,
	Underline = 4,
	Strikethrough = 8,
}

/**
 * Open ended enum at runtime
 */
export const enum ColorId {
	None = 0,
	DefaultForeground = 1,
	DefaultBackground = 2
}

/**
 * A standard token type.
 */
export const enum StandardTokenType {
	Other = 0,
	Comment = 1,
	String = 2,
	RegEx = 3
}

/**
 * Helpers to manage the "collapsed" metadata of an entire StackElement stack.
 * The following assumptions have been made:
 *  - languageId < 256 => needs 8 bits
 *  - unique color count < 512 => needs 9 bits
 *
 * The binary format is:
 * - -------------------------------------------
 *     3322 2222 2222 1111 1111 1100 0000 0000
 *     1098 7654 3210 9876 5432 1098 7654 3210
 * - -------------------------------------------
 *     xxxx xxxx xxxx xxxx xxxx xxxx xxxx xxxx
 *     bbbb bbbb ffff ffff fFFF FBTT LLLL LLLL
 * - -------------------------------------------
 *  - L = LanguageId (8 bits)
 *  - T = StandardTokenType (2 bits)
 *  - B = Balanced bracket (1 bit)
 *  - F = FontStyle (4 bits)
 *  - f = foreground color (9 bits)
 *  - b = background color (8 bits)
 *
 */
export const enum MetadataConsts {
	LANGUAGEID_MASK /*            */ = 0b00000000_00000000_00000000_11111111,
	TOKEN_TYPE_MASK /*            */ = 0b00000000_00000000_00000011_00000000,
	BALANCED_BRACKETS_MASK /*     */ = 0b00000000_00000000_00000100_00000000,
	FONT_STYLE_MASK /*            */ = 0b00000000_00000000_01111000_00000000,
	FOREGROUND_MASK /*            */ = 0b00000000_11111111_10000000_00000000,
	BACKGROUND_MASK /*            */ = 0b11111111_00000000_00000000_00000000,

	ITALIC_MASK /*                */ = 0b00000000_00000000_00001000_00000000,
	BOLD_MASK /*                  */ = 0b00000000_00000000_00010000_00000000,
	UNDERLINE_MASK /*             */ = 0b00000000_00000000_00100000_00000000,
	STRIKETHROUGH_MASK /*         */ = 0b00000000_00000000_01000000_00000000,

	// Semantic tokens cannot set the language id, so we can
	// use the first 8 bits for control purposes
	SEMANTIC_USE_ITALIC /*        */ = 0b00000000_00000000_00000000_00000001,
	SEMANTIC_USE_BOLD /*          */ = 0b00000000_00000000_00000000_00000010,
	SEMANTIC_USE_UNDERLINE  /*    */ = 0b00000000_00000000_00000000_00000100,
	SEMANTIC_USE_STRIKETHROUGH /* */ = 0b00000000_00000000_00000000_00001000,
	SEMANTIC_USE_FOREGROUND /*    */ = 0b00000000_00000000_00000000_00010000,
	SEMANTIC_USE_BACKGROUND /*    */ = 0b00000000_00000000_00000000_00100000,

	LANGUAGEID_OFFSET = 0,
	TOKEN_TYPE_OFFSET = 8,
	BALANCED_BRACKETS_OFFSET = 10,
	FONT_STYLE_OFFSET = 11,
	FOREGROUND_OFFSET = 15,
	BACKGROUND_OFFSET = 24
}

/**
 */
export class TokenMetadata {

	public static getLanguageId(metadata: number): LanguageId {
		consoleObservableLogger.debug(`>>> Entering getLanguageId(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting getLanguageId(metadata=${metadata})`);
		return (metadata & MetadataConsts.LANGUAGEID_MASK) >>> MetadataConsts.LANGUAGEID_OFFSET;
	}

	public static getTokenType(metadata: number): StandardTokenType {
		consoleObservableLogger.debug(`>>> Entering getTokenType(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting getTokenType(metadata=${metadata})`);
		return (metadata & MetadataConsts.TOKEN_TYPE_MASK) >>> MetadataConsts.TOKEN_TYPE_OFFSET;
	}

	public static containsBalancedBrackets(metadata: number): boolean {
		consoleObservableLogger.debug(`>>> Entering containsBalancedBrackets(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting containsBalancedBrackets(metadata=${metadata})`);
		return (metadata & MetadataConsts.BALANCED_BRACKETS_MASK) !== 0;
	}

	public static getFontStyle(metadata: number): FontStyle {
		consoleObservableLogger.debug(`>>> Entering getFontStyle(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting getFontStyle(metadata=${metadata})`);
		return (metadata & MetadataConsts.FONT_STYLE_MASK) >>> MetadataConsts.FONT_STYLE_OFFSET;
	}

	public static getForeground(metadata: number): ColorId {
		consoleObservableLogger.debug(`>>> Entering getForeground(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting getForeground(metadata=${metadata})`);
		return (metadata & MetadataConsts.FOREGROUND_MASK) >>> MetadataConsts.FOREGROUND_OFFSET;
	}

	public static getBackground(metadata: number): ColorId {
		consoleObservableLogger.debug(`>>> Entering getBackground(metadata=${metadata})`);
		consoleObservableLogger.debug(`<<< Exiting getBackground(metadata=${metadata})`);
		return (metadata & MetadataConsts.BACKGROUND_MASK) >>> MetadataConsts.BACKGROUND_OFFSET;
	}

	public static getClassNameFromMetadata(metadata: number): string {
		const foreground = this.getForeground(metadata);
		consoleObservableLogger.debug(`getClassNameFromMetadata(metadata=${metadata}): foreground → ${foreground}`);
		let className = 'mtk' + foreground;

		const fontStyle = this.getFontStyle(metadata);
		if (fontStyle & FontStyle.Italic) {
			consoleObservableLogger.debug(`>>> Entering getClassNameFromMetadata(metadata=${metadata})`);
			consoleObservableLogger.debug(`<<< Exiting getClassNameFromMetadata(metadata=${metadata})`);
			className += ' mtki';
		}
		if (fontStyle & FontStyle.Bold) {
			className += ' mtkb';
		}
		if (fontStyle & FontStyle.Underline) {
			className += ' mtku';
		}
		if (fontStyle & FontStyle.Strikethrough) {
			className += ' mtks';
		}

		return className;
	}

	public static getInlineStyleFromMetadata(metadata: number, colorMap: string[]): string {
		const foreground = this.getForeground(metadata);
		consoleObservableLogger.debug(`getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap}): foreground → ${foreground}`);
		const fontStyle = this.getFontStyle(metadata);
		consoleObservableLogger.debug(`getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap}): fontStyle → ${fontStyle}`);

		let result = `color: ${colorMap[foreground]};`;
		consoleObservableLogger.debug(`getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap}): result → ${result}`);
		if (fontStyle & FontStyle.Italic) {
			consoleObservableLogger.debug(`>>> Entering getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap})`);
			consoleObservableLogger.debug(`<<< Exiting getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap})`);
			result += 'font-style: italic;';
		}
		if (fontStyle & FontStyle.Bold) {
			result += 'font-weight: bold;';
		}
		let textDecoration = '';
		consoleObservableLogger.debug(`getInlineStyleFromMetadata(metadata=${metadata},colorMap=${colorMap}): textDecoration → ${textDecoration}`);
		if (fontStyle & FontStyle.Underline) {
			textDecoration += ' underline';
		}
		if (fontStyle & FontStyle.Strikethrough) {
			textDecoration += ' line-through';
		}
		if (textDecoration) {
			result += `text-decoration:${textDecoration};`;

		}
		return result;
	}

	public static getPresentationFromMetadata(metadata: number): ITokenPresentation {
		consoleObservableLogger.debug(`>>> Entering getPresentationFromMetadata(metadata=${metadata})`);
		const foreground = this.getForeground(metadata);
		consoleObservableLogger.debug(`getPresentationFromMetadata(metadata=${metadata}): foreground → ${foreground}`);
		const fontStyle = this.getFontStyle(metadata);

		consoleObservableLogger.debug(`<<< Exiting getPresentationFromMetadata(metadata=${metadata})`);
		return {
			foreground: foreground,
			italic: Boolean(fontStyle & FontStyle.Italic),
			bold: Boolean(fontStyle & FontStyle.Bold),
			underline: Boolean(fontStyle & FontStyle.Underline),
			strikethrough: Boolean(fontStyle & FontStyle.Strikethrough),
		};
	}
}

/**
 */
export interface ITokenPresentation {
	foreground: ColorId;
	italic: boolean;
	bold: boolean;
	underline: boolean;
	strikethrough: boolean;
}
