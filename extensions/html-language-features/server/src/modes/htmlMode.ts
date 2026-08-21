import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getLanguageModelCache } from '../languageModelCache.js';
import {
	LanguageService as HTMLLanguageService, HTMLDocument, DocumentContext, FormattingOptions,
	HTMLFormatConfiguration, SelectionRange,
	TextDocument, Position, Range, FoldingRange,
	LanguageMode, Workspace, Settings
} from './languageModes.js';

export function getHTMLMode(htmlLanguageService: HTMLLanguageService, workspace: Workspace): LanguageMode {
	const htmlDocuments = getLanguageModelCache<HTMLDocument>(10, 60, document => htmlLanguageService.parseHTMLDocument(document));
	return {
		getId() {
			logger.debug(`>>> Entering getHTMLMode(htmlLanguageService=${htmlLanguageService},workspace=${workspace})`);
			logger.debug(`<<< Exiting getHTMLMode(htmlLanguageService=${htmlLanguageService},workspace=${workspace})`);
			return 'html';
		},
		async getSelectionRange(document: TextDocument, position: Position): Promise<SelectionRange> {
			logger.debug(`>>> Entering getSelectionRange(document=${document},position=${position})`);
			logger.debug(`<<< Exiting getSelectionRange(document=${document},position=${position})`);
			return htmlLanguageService.getSelectionRanges(document, [position])[0];
		},
		doComplete(document: TextDocument, position: Position, documentContext: DocumentContext, settings = workspace.settings) {
			logger.debug(`>>> Entering doComplete(document=${document},position=${position},documentContext=${documentContext},settings=${settings})`);
			const htmlSettings = settings?.html;
			const options = merge(htmlSettings?.suggest, {});
			options.hideAutoCompleteProposals = htmlSettings?.autoClosingTags === true;
			options.attributeDefaultValue = htmlSettings?.completion?.attributeDefaultValue ?? 'doublequotes';

			const htmlDocument = htmlDocuments.get(document);
			logger.debug(`doComplete(document=${document},position=${position},documentContext=${documentContext},settings=${settings}): options → ${options}`);
			logger.debug(`doComplete(document=${document},position=${position},documentContext=${documentContext},settings=${settings}): htmlDocument → ${htmlDocument}`);
			const completionList = htmlLanguageService.doComplete2(document, position, htmlDocument, documentContext, options);
			logger.debug(`doComplete(document=${document},position=${position},documentContext=${documentContext},settings=${settings}): completionList → ${completionList}`);
			return completionList;
		},
		async doHover(document: TextDocument, position: Position, settings?: Settings) {
			logger.debug(`>>> Entering doHover(document=${document},position=${position},settings=${settings})`);
			logger.debug(`<<< Exiting doHover(document=${document},position=${position},settings=${settings})`);
			return htmlLanguageService.doHover(document, position, htmlDocuments.get(document), settings?.html?.hover);
		},
		async findDocumentHighlight(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering findDocumentHighlight(document=${document},position=${position})`);
			logger.debug(`<<< Exiting findDocumentHighlight(document=${document},position=${position})`);
			return htmlLanguageService.findDocumentHighlights(document, position, htmlDocuments.get(document));
		},
		async findDocumentLinks(document: TextDocument, documentContext: DocumentContext) {
			logger.debug(`>>> Entering findDocumentLinks(document=${document},documentContext=${documentContext})`);
			logger.debug(`<<< Exiting findDocumentLinks(document=${document},documentContext=${documentContext})`);
			return htmlLanguageService.findDocumentLinks(document, documentContext);
		},
		async findDocumentSymbols(document: TextDocument) {
			logger.debug(`>>> Entering findDocumentSymbols(document=${document})`);
			logger.debug(`<<< Exiting findDocumentSymbols(document=${document})`);
			return htmlLanguageService.findDocumentSymbols(document, htmlDocuments.get(document));
		},
		async format(document: TextDocument, range: Range, formatParams: FormattingOptions, settings = workspace.settings) {
			logger.debug(`>>> Entering format(document=${document},range=${range},formatParams=${formatParams},settings=${settings})`);
			const formatSettings: HTMLFormatConfiguration = merge(settings?.html?.format, {});
			if (formatSettings.contentUnformatted) {
				formatSettings.contentUnformatted = formatSettings.contentUnformatted + ',script';
			} else {
				formatSettings.contentUnformatted = 'script';
			}
			merge(formatParams, formatSettings);
			logger.debug(`<<< Exiting format(document=${document},range=${range},formatParams=${formatParams},settings=${settings})`);
			return htmlLanguageService.format(document, range, formatSettings);
		},
		async getFoldingRanges(document: TextDocument): Promise<FoldingRange[]> {
			logger.debug(`>>> Entering getFoldingRanges(document=${document})`);
			logger.debug(`<<< Exiting getFoldingRanges(document=${document})`);
			return htmlLanguageService.getFoldingRanges(document);
		},
		async doAutoInsert(document: TextDocument, position: Position, kind: 'autoQuote' | 'autoClose', settings = workspace.settings) {
			logger.debug(`>>> Entering doAutoInsert(document=${document},position=${position},kind=${kind},settings=${settings})`);
			const offset = document.offsetAt(position);
			const text = document.getText();
			if (kind === 'autoQuote') {
				logger.debug(`doAutoInsert(document=${document},position=${position},kind=${kind},settings=${settings}): offset → ${offset}`);
				if (offset > 0 && text.charAt(offset - 1) === '=') {
					const htmlSettings = settings?.html;
					const options = merge(htmlSettings?.suggest, {});
					logger.debug(`doAutoInsert(document=${document},position=${position},kind=${kind},settings=${settings}): options → ${options}`);
					options.attributeDefaultValue = htmlSettings?.completion?.attributeDefaultValue ?? 'doublequotes';

					logger.debug(`doAutoInsert(document=${document},position=${position},kind=${kind},settings=${settings}): options.attributeDefaultValue → ${options.attributeDefaultValue}`);
					return htmlLanguageService.doQuoteComplete(document, position, htmlDocuments.get(document), options);
				}
			} else if (kind === 'autoClose') {
				if (offset > 0 && text.charAt(offset - 1).match(/[>\/]/g)) {
					return htmlLanguageService.doTagComplete(document, position, htmlDocuments.get(document));
				}
			}
			logger.debug(`doAutoInsert(document=${document},position=${position},kind=${kind},settings=${settings}): text → ${text}`);
			return null;
		},
		async doRename(document: TextDocument, position: Position, newName: string) {
			logger.debug(`>>> Entering doRename(document=${document},position=${position},newName=${newName})`);
			const htmlDocument = htmlDocuments.get(document);
			logger.debug(`doRename(document=${document},position=${position},newName=${newName}): htmlDocument → ${htmlDocument}`);
			return htmlLanguageService.doRename(document, position, newName, htmlDocument);
		},
		async onDocumentRemoved(document: TextDocument) {
			logger.debug(`>>> Entering onDocumentRemoved(document=${document})`);
			htmlDocuments.onDocumentRemoved(document);
			logger.debug(`<<< Exiting onDocumentRemoved(document=${document})`);
		},
		async findMatchingTagPosition(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering findMatchingTagPosition(document=${document},position=${position})`);
			const htmlDocument = htmlDocuments.get(document);
			logger.debug(`findMatchingTagPosition(document=${document},position=${position}): htmlDocument → ${htmlDocument}`);
			return htmlLanguageService.findMatchingTagPosition(document, position, htmlDocument);
		},
		async doLinkedEditing(document: TextDocument, position: Position) {
			logger.debug(`>>> Entering doLinkedEditing(document=${document},position=${position})`);
			const htmlDocument = htmlDocuments.get(document);
			logger.debug(`doLinkedEditing(document=${document},position=${position}): htmlDocument → ${htmlDocument}`);
			return htmlLanguageService.findLinkedEditingRanges(document, position, htmlDocument);
		},
		dispose() {
			logger.debug('>>> Entering dispose()');
			htmlDocuments.dispose();
			logger.debug('<<< Exiting dispose()');
		}
	};
}

function merge(src: any, dst: any): any {
	if (src) {
		logger.debug(`>>> Entering merge(src=${src},dst=${dst})`);
		for (const key in src) {
			if (src.hasOwnProperty(key)) {
				dst[key] = src[key];
			}
		logger.debug(`<<< Exiting merge(src=${src},dst=${dst})`);
		}
	}
	return dst;
}
