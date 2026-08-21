import logger from "../utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LanguageModes, Settings, LanguageModeRange, TextDocument, Range, TextEdit, FormattingOptions, Position } from './languageModes.js';
import { pushAll } from '../utils/arrays.js';
import { isEOL } from '../utils/strings.js';

export async function format(languageModes: LanguageModes, document: TextDocument, formatRange: Range, formattingOptions: FormattingOptions, settings: Settings | undefined, enabledModes: { [mode: string]: boolean }) {
	logger.debug(`>>> Entering format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes})`);
	const result: TextEdit[] = [];

	const endPos = formatRange.end;
	let endOffset = document.offsetAt(endPos);
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): endOffset → ${endOffset}`);
	const content = document.getText();
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): content → ${content}`);
	if (endPos.character === 0 && endPos.line > 0 && endOffset !== content.length) {
		// if selection ends after a new line, exclude that new line
		const prevLineStart = document.offsetAt(Position.create(endPos.line - 1, 0));
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): prevLineStart → ${prevLineStart}`);
		while (isEOL(content, endOffset - 1) && endOffset > prevLineStart) {
			endOffset--;
		}
		formatRange = Range.create(formatRange.start, document.positionAt(endOffset));
	}


	// run the html formatter on the full range and pass the result content to the embedded formatters.
	// from the final content create a single edit
	// advantages of this approach are
	//  - correct indents in the html document
	//  - correct initial indent for embedded formatters
	//  - no worrying of overlapping edits

	// make sure we start in html
	const allRanges = languageModes.getModesInRange(document, formatRange);
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): allRanges → ${allRanges}`);
	let i = 0;
	let startPos = formatRange.start;
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): startPos → ${startPos}`);
	const isHTML = (range: LanguageModeRange) => range.mode && range.mode.getId() === 'html';

	while (i < allRanges.length && !isHTML(allRanges[i])) {
		const range = allRanges[i];
		if (!range.attributeValue && range.mode && range.mode.format) {
			const edits = await range.mode.format(document, Range.create(startPos, range.end), formattingOptions, settings);
			pushAll(result, edits);
		}
		startPos = range.end;
		i++;
	}
	if (i === allRanges.length) {
		return result;
	}
	// modify the range
	formatRange = Range.create(startPos, formatRange.end);

	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): formatRange → ${formatRange}`);
	// perform a html format and apply changes to a new document
	const htmlMode = languageModes.getMode('html')!;
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): htmlMode → ${htmlMode}`);
	const htmlEdits = await htmlMode.format!(document, formatRange, formattingOptions, settings);
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): htmlEdits → ${htmlEdits}`);
	let htmlFormattedContent = TextDocument.applyEdits(document, htmlEdits);
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): htmlFormattedContent → ${htmlFormattedContent}`);
	if (formattingOptions.insertFinalNewline && endOffset === content.length && !htmlFormattedContent.endsWith('\n')) {
		htmlFormattedContent = htmlFormattedContent + '\n';
		htmlEdits.push(TextEdit.insert(endPos, '\n'));
	}
	const newDocument = TextDocument.create(document.uri + '.tmp', document.languageId, document.version, htmlFormattedContent);
	logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): newDocument → ${newDocument}`);
	try {
		// run embedded formatters on html formatted content: - formatters see correct initial indent
		const afterFormatRangeLength = document.getText().length - document.offsetAt(formatRange.end); // length of unchanged content after replace range
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): afterFormatRangeLength → ${afterFormatRangeLength}`);
		const newFormatRange = Range.create(formatRange.start, newDocument.positionAt(htmlFormattedContent.length - afterFormatRangeLength));
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): newFormatRange → ${newFormatRange}`);
		const embeddedRanges = languageModes.getModesInRange(newDocument, newFormatRange);
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): embeddedRanges → ${embeddedRanges}`);

		const embeddedEdits: TextEdit[] = [];

		for (const r of embeddedRanges) {
			const mode = r.mode;
			if (mode && mode.format && enabledModes[mode.getId()] && !r.attributeValue) {
				const edits = await mode.format(newDocument, r, formattingOptions, settings);
				logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): edits → ${edits}`);
				for (const edit of edits) {
					embeddedEdits.push(edit);
				}
			}
		}

		if (embeddedEdits.length === 0) {
			pushAll(result, htmlEdits);
			return result;
		}

		// apply all embedded format edits and create a single edit for all changes
		const resultContent = TextDocument.applyEdits(newDocument, embeddedEdits);
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): resultContent → ${resultContent}`);
		const resultReplaceText = resultContent.substring(document.offsetAt(formatRange.start), resultContent.length - afterFormatRangeLength);
		logger.debug(`format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes}): resultReplaceText → ${resultReplaceText}`);

		result.push(TextEdit.replace(formatRange, resultReplaceText));
		logger.debug(`<<< Exiting format(languageModes=${languageModes},document=${document},formatRange=${formatRange},formattingOptions=${formattingOptions},settings=${settings},enabledModes=${enabledModes})`);
		return result;
	} finally {
		languageModes.onDocumentRemoved(newDocument);
	}

}
