import logger from "./utils/logger.js";
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { window, TextEditor } from 'vscode';
import { getCssPropertyFromRule, getCssPropertyFromDocument, offsetRangeToVsRange } from './util';
import { Property, Rule } from 'EmmetFlatNode';

const vendorPrefixes = ['-webkit-', '-moz-', '-ms-', '-o-', ''];

export function reflectCssValue(): Thenable<boolean> | undefined {
	const editor = window.activeTextEditor;
	if (!editor) {
		logger.debug('>>> Entering reflectCssValue()');
		window.showInformationMessage('No editor is active.');
		logger.debug('<<< Exiting reflectCssValue()');
		return;
	}

	const node = getCssPropertyFromDocument(editor, editor.selection.active);
	logger.debug(`reflectCssValue(): node → ${node}`);
	if (!node) {
		return;
	}

	return updateCSSNode(editor, node);
}

function updateCSSNode(editor: TextEditor, property: Property): Thenable<boolean> {
	const rule: Rule = property.parent;
	let currentPrefix = '';
	logger.debug(`updateCSSNode(editor=${editor},property=${property}): currentPrefix → ${currentPrefix}`);

	// Find vendor prefix of given property node
	for (const prefix of vendorPrefixes) {
		logger.debug(`>>> Entering updateCSSNode(editor=${editor},property=${property})`);
		if (property.name.startsWith(prefix)) {
			currentPrefix = prefix;
			break;
		logger.debug(`<<< Exiting updateCSSNode(editor=${editor},property=${property})`);
		}
	}

	const propertyName = property.name.substr(currentPrefix.length);
	logger.debug(`updateCSSNode(editor=${editor},property=${property}): propertyName → ${propertyName}`);
	const propertyValue = property.value;

	return editor.edit(builder => {
		// Find properties with vendor prefixes, update each
		vendorPrefixes.forEach(prefix => {
			if (prefix === currentPrefix) {
				return;
			}
			const vendorProperty = getCssPropertyFromRule(rule, prefix + propertyName);
			if (vendorProperty) {
				const rangeToReplace = offsetRangeToVsRange(editor.document, vendorProperty.valueToken.start, vendorProperty.valueToken.end);
				builder.replace(rangeToReplace, propertyValue);
			}
		});
	});
}
