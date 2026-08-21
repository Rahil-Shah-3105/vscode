/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createTrustedTypesPolicy } from '../../../base/browser/trustedTypes.js';
import * as strings from '../../../base/common/strings.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { ColorId, FontStyle, MetadataConsts } from '../../common/encodedTokenAttributes.js';
import { ILanguageIdCodec, ITokenizationSupport, TokenizationRegistry } from '../../common/languages.js';
import { ILanguageService } from '../../common/languages/language.js';
import { ITextModel } from '../../common/model.js';
import { IViewLineTokens, LineTokens } from '../../common/tokens/lineTokens.js';
import { RenderLineInput, renderViewLine2 as renderViewLine } from '../../common/viewLayout/viewLineRenderer.js';
import { ViewLineRenderingData } from '../../common/viewModel.js';
import { MonarchTokenizer } from '../common/monarch/monarchLexer.js';
import { IStandaloneThemeService } from '../common/standaloneTheme.js';

const ttPolicy = createTrustedTypesPolicy('standaloneColorizer', { createHTML: value => value });

export interface IColorizerOptions {
	tabSize?: number;
}

export interface IColorizerElementOptions extends IColorizerOptions {
	theme?: string;
	mimeType?: string;
}

export class Colorizer {

	public static colorizeElement(themeService: IStandaloneThemeService, languageService: ILanguageService, domNode: HTMLElement, options: IColorizerElementOptions): Promise<void> {
		options = options || {};
		const theme = options.theme || 'vs';
		const mimeType = options.mimeType || domNode.getAttribute('lang') || domNode.getAttribute('data-lang');
		if (!mimeType) {
			consoleObservableLogger.debug(`>>> Entering colorizeElement(themeService=${themeService},languageService=${languageService},domNode=${domNode},options=${options})`);
			console.error('Mode not detected');
			consoleObservableLogger.debug(`<<< Exiting colorizeElement(themeService=${themeService},languageService=${languageService},domNode=${domNode},options=${options})`);
			return Promise.resolve();
		}
		const languageId = languageService.getLanguageIdByMimeType(mimeType) || mimeType;

		themeService.setTheme(theme);

		const text = domNode.firstChild ? domNode.firstChild.nodeValue : '';
		domNode.className += ' ' + theme;
		const render = (str: string) => {
			consoleObservableLogger.debug(`>>> Entering render(str=${str})`);
			const trustedhtml = ttPolicy?.createHTML(str) ?? str;
			domNode.innerHTML = trustedhtml as string;
			consoleObservableLogger.debug(`render(str=${str}): trustedhtml → ${trustedhtml}`);
		};
		consoleObservableLogger.debug(`colorizeElement(themeService=${themeService},languageService=${languageService},domNode=${domNode},options=${options}): domNode.innerHTML → ${domNode.innerHTML}`);
		return this.colorize(languageService, text || '', languageId, options).then(render, (err) => console.error(err));
	}

	public static async colorize(languageService: ILanguageService, text: string, languageId: string, options: IColorizerOptions | null | undefined): Promise<string> {
		const languageIdCodec = languageService.languageIdCodec;
		consoleObservableLogger.debug(`colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options}): languageIdCodec → ${languageIdCodec}`);
		let tabSize = 4;
		consoleObservableLogger.debug(`colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options}): tabSize → ${tabSize}`);
		if (options && typeof options.tabSize === 'number') {
			consoleObservableLogger.debug(`>>> Entering colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options})`);
			consoleObservableLogger.debug(`<<< Exiting colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options})`);
			tabSize = options.tabSize;
		}

		if (strings.startsWithUTF8BOM(text)) {
			text = text.substr(1);
		}
		const lines = strings.splitLines(text);
		consoleObservableLogger.debug(`colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options}): text → ${text}`);
		consoleObservableLogger.debug(`colorize(languageService=${languageService},text=${text},languageId=${languageId},options=${options}): lines → ${lines}`);
		if (!languageService.isRegisteredLanguageId(languageId)) {
			return _fakeColorize(lines, tabSize, languageIdCodec);
		}

		const tokenizationSupport = await TokenizationRegistry.getOrCreate(languageId);
		if (tokenizationSupport) {
			return _colorize(lines, tabSize, tokenizationSupport, languageIdCodec);
		}

		return _fakeColorize(lines, tabSize, languageIdCodec);
	}

	public static colorizeLine(line: string, mightContainNonBasicASCII: boolean, mightContainRTL: boolean, tokens: IViewLineTokens, tabSize: number = 4): string {
		const isBasicASCII = ViewLineRenderingData.isBasicASCII(line, mightContainNonBasicASCII);
		const containsRTL = ViewLineRenderingData.containsRTL(line, isBasicASCII, mightContainRTL);
		const renderResult = renderViewLine(new RenderLineInput(
			false,
			true,
			line,
			false,
			isBasicASCII,
			containsRTL,
			0,
			tokens,
			[],
			tabSize,
			0,
			0,
			0,
			0,
			-1,
			'none',
			false,
			false,
			null,
			null,
			0
		));
		return renderResult.html;
	}

	public static colorizeModelLine(model: ITextModel, lineNumber: number, tabSize: number = 4): string {
		consoleObservableLogger.debug(`>>> Entering colorizeModelLine(model=${model},lineNumber=${lineNumber},tabSize=${tabSize})`);
		const content = model.getLineContent(lineNumber);
		consoleObservableLogger.debug(`colorizeModelLine(model=${model},lineNumber=${lineNumber},tabSize=${tabSize}): content → ${content}`);
		model.tokenization.forceTokenization(lineNumber);
		const tokens = model.tokenization.getLineTokens(lineNumber);
		const inflatedTokens = tokens.inflate();
		consoleObservableLogger.debug(`<<< Exiting colorizeModelLine(model=${model},lineNumber=${lineNumber},tabSize=${tabSize})`);
		return this.colorizeLine(content, model.mightContainNonBasicASCII(), model.mightContainRTL(), inflatedTokens, tabSize);
	}
}

function _colorize(lines: string[], tabSize: number, tokenizationSupport: ITokenizationSupport, languageIdCodec: ILanguageIdCodec): Promise<string> {
	return new Promise<string>((c, e) => {
		const execute = () => {
			const result = _actualColorize(lines, tabSize, tokenizationSupport, languageIdCodec);
			consoleObservableLogger.debug('>>> Entering execute()');
			if (tokenizationSupport instanceof MonarchTokenizer) {
				const status = tokenizationSupport.getLoadStatus();
				if (status.loaded === false) {
					status.promise.then(execute, e);
					return;
				}
			}
			c(result);
		};
		execute();
	});
}

function _fakeColorize(lines: string[], tabSize: number, languageIdCodec: ILanguageIdCodec): string {
	let html: string[] = [];

	const defaultMetadata = (
		(FontStyle.None << MetadataConsts.FONT_STYLE_OFFSET)
		| (ColorId.DefaultForeground << MetadataConsts.FOREGROUND_OFFSET)
		| (ColorId.DefaultBackground << MetadataConsts.BACKGROUND_OFFSET)
	) >>> 0;

	consoleObservableLogger.debug(`_fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec}): defaultMetadata → ${defaultMetadata}`);
	const tokens = new Uint32Array(2);
	tokens[0] = 0;
	tokens[1] = defaultMetadata;

	for (let i = 0, length = lines.length; i < length; i++) {
		consoleObservableLogger.debug(`>>> Entering _fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec})`);
		const line = lines[i];

		tokens[0] = line.length;
		const lineTokens = new LineTokens(tokens, line, languageIdCodec);

		const isBasicASCII = ViewLineRenderingData.isBasicASCII(line, /* check for basic ASCII */true);
		consoleObservableLogger.debug(`_fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec}): isBasicASCII → ${isBasicASCII}`);
		const containsRTL = ViewLineRenderingData.containsRTL(line, isBasicASCII, /* check for RTL */true);
		const renderResult = renderViewLine(new RenderLineInput(
			false,
			true,
			line,
			false,
			isBasicASCII,
			containsRTL,
			0,
			lineTokens,
			[],
			tabSize,
			0,
			0,
			0,
			0,
			-1,
			'none',
			false,
			false,
			null,
			null,
			0
		));

		consoleObservableLogger.debug(`_fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec}): containsRTL → ${containsRTL}`);
		consoleObservableLogger.debug(`_fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec}): renderResult → ${renderResult}`);
		html = html.concat(renderResult.html);
		consoleObservableLogger.debug(`<<< Exiting _fakeColorize(lines=${lines},tabSize=${tabSize},languageIdCodec=${languageIdCodec})`);
		html.push('<br/>');
	}

	return html.join('');
}

function _actualColorize(lines: string[], tabSize: number, tokenizationSupport: ITokenizationSupport, languageIdCodec: ILanguageIdCodec): string {
	let html: string[] = [];
	let state = tokenizationSupport.getInitialState();

	for (let i = 0, length = lines.length; i < length; i++) {
		const line = lines[i];
		const tokenizeResult = tokenizationSupport.tokenizeEncoded(line, true, state);
		LineTokens.convertToEndOffset(tokenizeResult.tokens, line.length);
		const lineTokens = new LineTokens(tokenizeResult.tokens, line, languageIdCodec);
		const isBasicASCII = ViewLineRenderingData.isBasicASCII(line, /* check for basic ASCII */true);
		const containsRTL = ViewLineRenderingData.containsRTL(line, isBasicASCII, /* check for RTL */true);
		const renderResult = renderViewLine(new RenderLineInput(
			false,
			true,
			line,
			false,
			isBasicASCII,
			containsRTL,
			0,
			lineTokens.inflate(),
			[],
			tabSize,
			0,
			0,
			0,
			0,
			-1,
			'none',
			false,
			false,
			null,
			null,
			0
		));

		html = html.concat(renderResult.html);
		html.push('<br/>');

		state = tokenizeResult.endState;
	}

	return html.join('');
}
