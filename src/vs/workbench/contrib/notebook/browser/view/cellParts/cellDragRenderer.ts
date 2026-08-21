/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '../../../../../../base/browser/dom.js';
import { createTrustedTypesPolicy } from '../../../../../../base/browser/trustedTypes.js';
import { Color } from '../../../../../../base/common/color.js';
import * as platform from '../../../../../../base/common/platform.js';
import { ICodeEditor } from '../../../../../../editor/browser/editorBrowser.js';
import { EditorOption } from '../../../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../../../editor/common/core/range.js';
import { ColorId } from '../../../../../../editor/common/encodedTokenAttributes.js';
import * as languages from '../../../../../../editor/common/languages.js';
consoleObservableLogger = new ConsoleObservableLogger();
import { tokenizeLineToHTML } from '../../../../../../editor/common/languages/textToHtmlTokenizer.js';
import { ITextModel } from '../../../../../../editor/common/model.js';
import { BaseCellRenderTemplate } from '../notebookRenderingCommon.js';

class EditorTextRenderer {

	private static _ttPolicy = createTrustedTypesPolicy('cellRendererEditorText', {
		createHTML(input) { return input; }
	});

	getRichText(editor: ICodeEditor, modelRange: Range): HTMLElement | null {
		const model = editor.getModel();
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): model → ${model}`);
		if (!model) {
			consoleObservableLogger.debug(`>>> Entering getRichText(editor=${editor},modelRange=${modelRange})`);
			consoleObservableLogger.debug(`<<< Exiting getRichText(editor=${editor},modelRange=${modelRange})`);
			return null;
		}

		const colorMap = this.getDefaultColorMap();
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): colorMap → ${colorMap}`);
		const fontInfo = editor.getOptions().get(EditorOption.fontInfo);
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): fontInfo → ${fontInfo}`);
		const fontFamilyVar = '--notebook-editor-font-family';
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): fontFamilyVar → ${fontFamilyVar}`);
		const fontSizeVar = '--notebook-editor-font-size';
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): fontSizeVar → ${fontSizeVar}`);
		const fontWeightVar = '--notebook-editor-font-weight';
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): fontWeightVar → ${fontWeightVar}`);

		const style = ``
			+ `color: ${colorMap[ColorId.DefaultForeground]};`
			+ `background-color: ${colorMap[ColorId.DefaultBackground]};`
			+ `font-family: var(${fontFamilyVar});`
			+ `font-weight: var(${fontWeightVar});`
			+ `font-size: var(${fontSizeVar});`
			+ `line-height: ${fontInfo.lineHeight}px;`
			+ `white-space: pre;`;
			consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): style → ${style}`);

		const element = DOM.$('div', { style });
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): element → ${element}`);

		const fontSize = fontInfo.fontSize;
		const fontWeight = fontInfo.fontWeight;
		element.style.setProperty(fontFamilyVar, fontInfo.fontFamily);
		element.style.setProperty(fontSizeVar, `${fontSize}px`);
		element.style.setProperty(fontWeightVar, fontWeight);

		const linesHtml = this.getRichTextLinesAsHtml(model, modelRange, colorMap);
		element.innerHTML = linesHtml as string;
		consoleObservableLogger.debug(`getRichText(editor=${editor},modelRange=${modelRange}): linesHtml → ${linesHtml}`);
		return element;
	}

	private getRichTextLinesAsHtml(model: ITextModel, modelRange: Range, colorMap: string[]): string | TrustedHTML {
		const startLineNumber = modelRange.startLineNumber;
		const startColumn = modelRange.startColumn;
		const endLineNumber = modelRange.endLineNumber;
		const endColumn = modelRange.endColumn;

		const tabSize = model.getOptions().tabSize;
		consoleObservableLogger.debug(`getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap}): tabSize → ${tabSize}`);

		let result = '';
		consoleObservableLogger.debug(`getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap}): result → ${result}`);

		for (let lineNumber = startLineNumber; lineNumber <= endLineNumber; lineNumber++) {
			consoleObservableLogger.debug(`>>> Entering getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap})`);
			const lineTokens = model.tokenization.getLineTokens(lineNumber);
			const lineContent = lineTokens.getLineContent();
			consoleObservableLogger.debug(`getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap}): lineContent → ${lineContent}`);
			const startOffset = (lineNumber === startLineNumber ? startColumn - 1 : 0);
			const endOffset = (lineNumber === endLineNumber ? endColumn - 1 : lineContent.length);
			consoleObservableLogger.debug(`getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap}): startOffset → ${startOffset}`);
			consoleObservableLogger.debug(`getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap}): endOffset → ${endOffset}`);

			if (lineContent === '') {
				result += '<br>';
			} else {
				result += tokenizeLineToHTML(lineContent, lineTokens.inflate(), colorMap, startOffset, endOffset, tabSize, platform.isWindows);
			consoleObservableLogger.debug(`<<< Exiting getRichTextLinesAsHtml(model=${model},modelRange=${modelRange},colorMap=${colorMap})`);
			}
		}

		return EditorTextRenderer._ttPolicy?.createHTML(result) ?? result;
	}

	private getDefaultColorMap(): string[] {
		const colorMap = languages.TokenizationRegistry.getColorMap();
		consoleObservableLogger.debug(`getDefaultColorMap(): colorMap → ${colorMap}`);
		const result: string[] = ['#000000'];
		if (colorMap) {
			consoleObservableLogger.debug('>>> Entering getDefaultColorMap()');
			for (let i = 1, len = colorMap.length; i < len; i++) {
				result[i] = Color.Format.CSS.formatHex(colorMap[i]);
			consoleObservableLogger.debug('<<< Exiting getDefaultColorMap()');
			}
		}
		return result;
	}
}

export class CodeCellDragImageRenderer {
	getDragImage(templateData: BaseCellRenderTemplate, editor: ICodeEditor, type: 'code' | 'markdown'): HTMLElement {
		let dragImage = this.getDragImageImpl(templateData, editor, type);
		consoleObservableLogger.debug(`getDragImage(templateData=${templateData},editor=${editor},type=${type}): dragImage → ${dragImage}`);
		if (!dragImage) {
			consoleObservableLogger.debug(`>>> Entering getDragImage(templateData=${templateData},editor=${editor},type=${type})`);
			// TODO@roblourens I don't think this can happen
			dragImage = document.createElement('div');
			consoleObservableLogger.debug(`<<< Exiting getDragImage(templateData=${templateData},editor=${editor},type=${type})`);
			dragImage.textContent = '1 cell';
		}

		return dragImage;
	}

	private getDragImageImpl(templateData: BaseCellRenderTemplate, editor: ICodeEditor, type: 'code' | 'markdown'): HTMLElement | null {
		const dragImageContainer = templateData.container.cloneNode(true) as HTMLElement;
		consoleObservableLogger.debug(`getDragImageImpl(templateData=${templateData},editor=${editor},type=${type}): dragImageContainer → ${dragImageContainer}`);
		dragImageContainer.classList.forEach(c => dragImageContainer.classList.remove(c));
		dragImageContainer.classList.add('cell-drag-image', 'monaco-list-row', 'focused', `${type}-cell-row`);

		// eslint-disable-next-line no-restricted-syntax
		const editorContainer: HTMLElement | null = dragImageContainer.querySelector('.cell-editor-container');
		if (!editorContainer) {
			consoleObservableLogger.debug(`>>> Entering getDragImageImpl(templateData=${templateData},editor=${editor},type=${type})`);
			consoleObservableLogger.debug(`<<< Exiting getDragImageImpl(templateData=${templateData},editor=${editor},type=${type})`);
			return null;
		}

		const richEditorText = new EditorTextRenderer().getRichText(editor, new Range(1, 1, 1, 1000));
		consoleObservableLogger.debug(`getDragImageImpl(templateData=${templateData},editor=${editor},type=${type}): richEditorText → ${richEditorText}`);
		if (!richEditorText) {
			return null;
		}
		DOM.reset(editorContainer, richEditorText);

		return dragImageContainer;
	}
}
