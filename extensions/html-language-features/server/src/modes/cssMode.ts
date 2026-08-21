import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LanguageModelCache, getLanguageModelCache } from '../languageModelCache.js';
import { Stylesheet, LanguageService as CSSLanguageService } from 'vscode-css-languageservice';
import { LanguageMode, Workspace, Color, TextDocument, Position, Range, CompletionList, DocumentContext, Diagnostic } from './languageModes.js';
import { HTMLDocumentRegions, CSS_STYLE_RULE } from './embeddedSupport.js';

export function getCSSMode(cssLanguageService: CSSLanguageService, documentRegions: LanguageModelCache<HTMLDocumentRegions>, workspace: Workspace): LanguageMode {
	logger.debug(`>>> Entering getCSSMode(cssLanguageService=${cssLanguageService},documentRegions=${documentRegions},workspace=${workspace})`);
	const embeddedCSSDocuments = getLanguageModelCache<TextDocument>(10, 60, document => documentRegions.get(document).getEmbeddedDocument('css'));
	logger.debug(`getCSSMode(cssLanguageService=${cssLanguageService},documentRegions=${documentRegions},workspace=${workspace}): embeddedCSSDocuments → ${embeddedCSSDocuments}`);
	const cssStylesheets = getLanguageModelCache<Stylesheet>(10, 60, document => cssLanguageService.parseStylesheet(document));

	return {
		getId() {
			logger.debug('>>> Entering getId()');
			logger.debug('<<< Exiting getId()');
			return 'css';
		},
		async doValidation(document: TextDocument, settings = workspace.settings) {
			logger.debug(`>>> Entering doValidation(document=${document},settings=${settings})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`<<< Exiting doValidation(document=${document},settings=${settings})`);
			return (cssLanguageService.doValidation(embedded, cssStylesheets.get(embedded), settings && settings.css) as Diagnostic[]);
		},
		async doComplete(document: TextDocument, position: Position, documentContext: DocumentContext, _settings = workspace.settings) {
			logger.debug(`>>> Entering doComplete(document=${document},position=${position},documentContext=${documentContext},_settings=${_settings})`);
			const embedded = embeddedCSSDocuments.get(document);
			const stylesheet = cssStylesheets.get(embedded);
			logger.debug(`doComplete(document=${document},position=${position},documentContext=${documentContext},_settings=${_settings}): stylesheet → ${stylesheet}`);
			return cssLanguageService.doComplete2(embedded, position, stylesheet, documentContext, _settings?.css?.completion) || CompletionList.create();
		},
		async doHover(document: TextDocument, position: Position, settings = workspace.settings) {
			logger.debug(`>>> Entering doHover(document=${document},position=${position},settings=${settings})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`doHover(document=${document},position=${position},settings=${settings}): embedded → ${embedded}`);
			return cssLanguageService.doHover(embedded, position, cssStylesheets.get(embedded), settings?.css?.hover);
		},
		async findDocumentHighlight(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering findDocumentHighlight(document=${document},position=${position})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`findDocumentHighlight(document=${document},position=${position}): embedded → ${embedded}`);
			return cssLanguageService.findDocumentHighlights(embedded, position, cssStylesheets.get(embedded));
		},
		async findDocumentSymbols(document: TextDocument) {
			logger.debug(`>>> Entering findDocumentSymbols(document=${document})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`findDocumentSymbols(document=${document}): embedded → ${embedded}`);
			return cssLanguageService.findDocumentSymbols(embedded, cssStylesheets.get(embedded)).filter(s => s.name !== CSS_STYLE_RULE);
		},
		async findDefinition(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering findDefinition(document=${document},position=${position})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`findDefinition(document=${document},position=${position}): embedded → ${embedded}`);
			return cssLanguageService.findDefinition(embedded, position, cssStylesheets.get(embedded));
		},
		async findReferences(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering findReferences(document=${document},position=${position})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`findReferences(document=${document},position=${position}): embedded → ${embedded}`);
			return cssLanguageService.findReferences(embedded, position, cssStylesheets.get(embedded));
		},
		async findDocumentColors(document: TextDocument) {
			logger.debug(`>>> Entering findDocumentColors(document=${document})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`findDocumentColors(document=${document}): embedded → ${embedded}`);
			return cssLanguageService.findDocumentColors(embedded, cssStylesheets.get(embedded));
		},
		async getColorPresentations(document: TextDocument, color: Color, range: Range) {
			logger.debug(`>>> Entering getColorPresentations(document=${document},color=${color},range=${range})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`getColorPresentations(document=${document},color=${color},range=${range}): embedded → ${embedded}`);
			return cssLanguageService.getColorPresentations(embedded, cssStylesheets.get(embedded), color, range);
		},
		async getFoldingRanges(document: TextDocument) {
			logger.debug(`>>> Entering getFoldingRanges(document=${document})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`getFoldingRanges(document=${document}): embedded → ${embedded}`);
			return cssLanguageService.getFoldingRanges(embedded, {});
		},
		async getSelectionRange(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering getSelectionRange(document=${document},position=${position})`);
			const embedded = embeddedCSSDocuments.get(document);
			logger.debug(`getSelectionRange(document=${document},position=${position}): embedded → ${embedded}`);
			return cssLanguageService.getSelectionRanges(embedded, [position], cssStylesheets.get(embedded))[0];
		},
		onDocumentRemoved(document: TextDocument) {
			logger.debug(`>>> Entering onDocumentRemoved(document=${document})`);
			embeddedCSSDocuments.onDocumentRemoved(document);
			cssStylesheets.onDocumentRemoved(document);
			logger.debug(`<<< Exiting onDocumentRemoved(document=${document})`);
		},
		dispose() {
			logger.debug('>>> Entering dispose()');
			embeddedCSSDocuments.dispose();
			cssStylesheets.dispose();
			logger.debug('<<< Exiting dispose()');
		}
	};
}
